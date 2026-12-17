import { getReplyInterruption } from './assistantReply';
import {
  containsSensitiveData,
  hasConfidentialClassificationTag,
  hasRedactablePii,
  redactMessagesForCloud,
} from './privacy';
import { estimateMessagesTokens, estimateTokenCount } from './telemetry';
import type {
  ChatMessage,
  ChatTurn,
  CloudApiConfig,
  CloudPrivacyMode,
  GenerationMetrics,
  HardwareCapabilities,
  RedactionAudit,
  RouteDecision,
  RoutePolicy,
} from './types';

export {
  containsSensitiveData,
  hasConfidentialClassificationTag,
  hasRedactablePii,
  redactMessagesForCloud,
};

export function completedChatHistory(turns: ChatTurn[]): ChatMessage[] {
  const messages: ChatMessage[] = [];
  for (let i = turns.length - 1; i > 0 && messages.length < 4; i--) {
    const answer = turns[i];
    const question = turns[i - 1];
    if (answer.role !== 'assistant' || question.role !== 'user') continue;
    if (!answer.metrics || getReplyInterruption(answer) || !answer.content.trim()) continue;
    messages.unshift(
      { role: 'user', content: question.content },
      { role: 'assistant', content: answer.content }
    );
  }
  return messages;
}

export function decideInferenceRoute(params: {
  policy: RoutePolicy;
  cloudPrivacyMode?: CloudPrivacyMode;
  messages: ChatMessage[];
  capabilities: HardwareCapabilities | null;
  localLlmReady: boolean;
  cloudConfigured: boolean;
}): RouteDecision {
  const {
    policy,
    cloudPrivacyMode = 'redact-pii',
    messages,
    capabilities,
    localLlmReady,
    cloudConfigured,
  } = params;

  const totalChars = messages.reduce((len, msg) => len + msg.content.length, 0);
  const hasSecretTag = messages.some((m) => hasConfidentialClassificationTag(m.content));
  const hasPii = messages.some((m) => hasRedactablePii(m.content));

  // 1. Explicit document/prompt confidentiality markers ([隐私]/[保密]/[内网]) can never leave device
  if (hasSecretTag) {
    if (!localLlmReady || policy === 'force-cloud') {
      return {
        target: 'blocked',
        reason: !localLlmReady
          ? '请求或引用片段含 [隐私]/[保密]/[内网] 密级标记，禁止上云；请加载本地 WebLLM 模型后重试。'
          : '请求含 [隐私]/[保密]/[内网] 密级标记，无法强制发往云端；请切换为 auto 或 force-local。',
      };
    }
    return {
      target: 'local-webgpu',
      reason: '密级标记触发：含 [隐私]/[保密]/[内网] 内容，锁死本地 WebGPU 推理',
    };
  }

  // 2. Structured PII / credentials / internal IPs (eligible for client-side Redact & Restore)
  if (hasPii) {
    if (policy === 'force-local') {
      return {
        target: 'local-webgpu',
        reason: '手动策略：强制本地 WebGPU 推理（敏感数据不出浏览器）',
      };
    }

    const canRunLocalComfortably =
      policy === 'auto' &&
      localLlmReady &&
      (!capabilities || capabilities.webgpuSupported) &&
      totalChars <= 1600;

    if (canRunLocalComfortably) {
      return {
        target: 'local-webgpu',
        reason: '隐私端侧优先：检出敏感字段且本地 WebLLM 已就绪，留存本机零出域推理',
      };
    }

    if (cloudPrivacyMode === 'strict-block') {
      if (policy === 'auto' && localLlmReady) {
        return {
          target: 'local-webgpu',
          reason: '严格阻断模式下禁止敏感字段上云，由本地 WebLLM 继续处理',
        };
      }
      return {
        target: 'blocked',
        reason: !localLlmReady
          ? '检出手机号/密钥/内网 IP 等敏感字段，当前「严格阻断」策略禁止上云；请切换为「端侧脱敏上云」或加载本地模型。'
          : '当前为「严格阻断」隐私策略，含敏感字段时已拦截强制云端请求（可切换为「端侧脱敏上云」）。',
      };
    }

    // cloudPrivacyMode === 'redact-pii'
    if (cloudConfigured) {
      return {
        target: 'cloud-redacted',
        reason:
          policy === 'force-cloud'
            ? '端侧脱敏上云：敏感实体已在浏览器替换为占位符，流式返回时本地实时还原'
            : !localLlmReady
              ? '本地模型未加载：敏感实体已在浏览器本地脱敏为占位符后借力云端，流式实时还原'
              : '长文本脱敏分流：敏感实体已在浏览器脱敏后交由云端大模型处理，流式实时还原',
      };
    }

    if (localLlmReady && policy !== 'force-cloud') {
      return {
        target: 'local-webgpu',
        reason: '未配置云端 API，敏感请求由本地 WebGPU 模型处理',
      };
    }

    return {
      target: 'blocked',
      reason:
        '检出敏感字段，但本地 WebLLM 未加载且云端兜底 API 未配置；请配置云端 API（将自动脱敏上云）或加载本地模型。',
    };
  }

  // 3. Standard non-sensitive routing
  if (policy === 'force-local') {
    return {
      target: 'local-webgpu',
      reason: '手动策略：强制本地 WebGPU 推理（数据不出浏览器）',
    };
  }

  if (policy === 'force-cloud') {
    return {
      target: 'cloud-api',
      reason: '手动策略：强制路由至云端 OpenAI 兼容接口',
    };
  }

  if (capabilities && !capabilities.webgpuSupported && cloudConfigured) {
    return {
      target: 'cloud-api',
      reason: '硬件降级：当前环境不支持 WebGPU，自动路由至云端接口',
    };
  }

  if (localLlmReady && totalChars <= 1600) {
    return {
      target: 'local-webgpu',
      reason: '端侧优先：本地 WebLLM 已就绪且输入适中，零后端成本执行',
    };
  }

  if (cloudConfigured) {
    return {
      target: 'cloud-api',
      reason: localLlmReady
        ? '长文本分流：输入较长，路由至云端高算力模型'
        : '本地模型未加载：自动回退至云端接口',
    };
  }

  return {
    target: 'local-webgpu',
    reason: '未配置云端 API，默认使用本地 WebGPU 引擎',
  };
}

export async function streamCloudChatCompletion(params: {
  config: CloudApiConfig;
  messages: ChatMessage[];
  redactPii?: boolean;
  onDelta: (fullText: string) => void;
  signal?: AbortSignal;
}): Promise<{ metrics: GenerationMetrics; redactionAudit?: RedactionAudit }> {
  const { config, messages, redactPii = false, onDelta, signal } = params;
  const session = redactPii ? redactMessagesForCloud(messages) : null;
  const outboundMessages = session ? session.outboundMessages : messages;

  // Hard network-boundary invariant: never allow raw sensitive text in outbound HTTP body
  if (outboundMessages.some((message) => containsSensitiveData(message.content))) {
    throw new Error('安全熔断：待外发报文中检出未脱敏敏感信息，已阻止云端发送。');
  }

  const endpoint = `${config.baseUrl.replace(/\/+$/, '')}/chat/completions`;
  const startedAt = performance.now();
  let ttftMs: number | null = null;
  let rawFullText = '';
  let finishReason: string | undefined;
  let cloudUsage: { promptTokens: number; completionTokens: number } | null = null;

  const postCompletion = (includeUsage: boolean) =>
    fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(config.apiKey ? { Authorization: `Bearer ${config.apiKey}` } : {}),
      },
      body: JSON.stringify({
        model: config.model,
        messages: outboundMessages,
        stream: true,
        ...(includeUsage ? { stream_options: { include_usage: true } } : {}),
        temperature: 0.4,
      }),
      signal,
    });

  let response = await postCompletion(true);
  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    if (response.status === 400 && /stream_options/i.test(errText)) {
      response = await postCompletion(false);
    } else {
      throw new Error(`云端 API 请求失败 (${response.status}): ${errText || response.statusText}`);
    }
  }

  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    throw new Error(`云端 API 请求失败 (${response.status}): ${errText || response.statusText}`);
  }

  const reader = response.body?.getReader();
  if (!reader) {
    throw new Error('云端 API 未返回可读流');
  }

  const processSseLine = (rawLine: string) => {
    const line = rawLine.trim();
    if (!line.startsWith('data:')) return;
    const payload = line.slice(5).trim();
    if (payload === '[DONE]') return;

    try {
      const parsed = JSON.parse(payload) as {
        choices?: Array<{ delta?: { content?: string }; finish_reason?: string | null }>;
        usage?: { prompt_tokens?: number; completion_tokens?: number };
      };
      if (
        parsed.usage &&
        typeof parsed.usage.prompt_tokens === 'number' &&
        typeof parsed.usage.completion_tokens === 'number'
      ) {
        cloudUsage = {
          promptTokens: parsed.usage.prompt_tokens,
          completionTokens: parsed.usage.completion_tokens,
        };
      }
      const choice = parsed.choices?.[0];
      if (choice?.finish_reason) finishReason = choice.finish_reason;
      const delta = choice?.delta?.content;
      if (delta) {
        if (ttftMs === null) {
          ttftMs = Math.round(performance.now() - startedAt);
        }
        rawFullText += delta;
        const liveText = session
          ? session.restoreStreamText(rawFullText, false).text
          : rawFullText;
        onDelta(liveText);
      }
    } catch {
      // Ignore partial or malformed SSE lines
    }
  };

  const decoder = new TextDecoder('utf-8');
  let buffer = '';

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    const lines = buffer.split('\n');
    buffer = lines.pop() ?? '';

    for (const rawLine of lines) {
      processSseLine(rawLine);
    }
  }

  if (buffer.trim()) {
    processSseLine(buffer);
  }

  let finalText = rawFullText;
  let redactionAudit: RedactionAudit | undefined;
  if (session) {
    const finalPass = session.restoreStreamText(rawFullText, true);
    finalText = finalPass.text;
    onDelta(finalText);
    if (session.entries.length > 0) {
      redactionAudit = {
        entries: session.entries,
        totalReplacements: session.totalReplacements,
        restoredCount: finalPass.restoredCount,
        outboundUserPreview: session.outboundUserPreview,
      };
    }
  }

  const totalMs = Math.max(1, Math.round(performance.now() - startedAt));
  const usedUsage = cloudUsage as { promptTokens: number; completionTokens: number } | null;
  const promptTokens = usedUsage
    ? usedUsage.promptTokens
    : estimateMessagesTokens(outboundMessages);
  const completionTokens = usedUsage
    ? usedUsage.completionTokens
    : estimateTokenCount(rawFullText);
  const decodeSeconds = Math.max(0.05, (totalMs - (ttftMs ?? 0)) / 1000);
  const decodeTokensPerSec =
    completionTokens > 0 ? Number((completionTokens / decodeSeconds).toFixed(1)) : null;
  const prefillTokensPerSec =
    ttftMs && ttftMs > 0 && promptTokens > 0
      ? Number((promptTokens / (ttftMs / 1000)).toFixed(1))
      : null;
  const tpotMs =
    completionTokens > 1
      ? Number(((totalMs - (ttftMs ?? 0)) / (completionTokens - 1)).toFixed(1))
      : null;

  return {
    metrics: {
      target: redactionAudit ? 'cloud-redacted' : 'cloud-api',
      model: config.model,
      finishReason,
      ttftMs,
      totalMs,
      tpotMs,
      outputChars: finalText.length,
      promptTokens,
      completionTokens,
      prefillTokensPerSec,
      decodeTokensPerSec,
      tokensPerSec: decodeTokensPerSec,
      tokenSource: usedUsage ? 'exact' : 'estimated',
    },
    redactionAudit,
  };
}
