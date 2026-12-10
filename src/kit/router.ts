import type {
  ChatMessage,
  ChatTurn,
  CloudApiConfig,
  GenerationMetrics,
  HardwareCapabilities,
  RouteDecision,
  RoutePolicy,
} from './types';

const SENSITIVE_PATTERNS = [
  // Match real [隐私]/[保密]/[内网] markers while ignoring inline-code mentions like `[隐私]` in policy docs
  /(?:^|[^`])\[(?:隐私|保密|内网)\](?!`)/i,
  /\bsk-[A-Za-z0-9]{16,}\b/,
  /\b1[3-9]\d{9}\b/,
  /\b\d{17}[\dXx]\b/,
];

export function containsSensitiveData(text: string): boolean {
  return SENSITIVE_PATTERNS.some((pattern) => pattern.test(text));
}

export function completedChatHistory(turns: ChatTurn[]): ChatMessage[] {
  const messages: ChatMessage[] = [];
  for (let i = turns.length - 1; i > 0 && messages.length < 4; i--) {
    const answer = turns[i];
    const question = turns[i - 1];
    // Metrics are attached only after successful, uninterrupted generation.
    if (answer.role === 'assistant' && answer.metrics && question.role === 'user') {
      messages.unshift(
        { role: 'user', content: question.content },
        { role: 'assistant', content: answer.content }
      );
    }
  }
  return messages;
}

export function decideInferenceRoute(params: {
  policy: RoutePolicy;
  messages: ChatMessage[];
  capabilities: HardwareCapabilities | null;
  localLlmReady: boolean;
  cloudConfigured: boolean;
}): RouteDecision {
  const { policy, messages, capabilities, localLlmReady, cloudConfigured } = params;
  if (messages.some((message) => containsSensitiveData(message.content))) {
    if (!localLlmReady || policy === 'force-cloud') {
      return {
        target: 'blocked',
        reason: !localLlmReady
          ? '问题、历史消息或引用片段含敏感信息。请加载本地模型后重试。'
          : '当前请求含敏感信息。请切换到自动或本地模式后重试。',
      };
    }
    return { target: 'local-webgpu', reason: '请求含敏感信息，使用本地模型。' };
  }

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

  // Auto hybrid routing
  if (capabilities && !capabilities.webgpuSupported && cloudConfigured) {
    return {
      target: 'cloud-api',
      reason: '硬件降级：当前环境不支持 WebGPU，自动路由至云端接口',
    };
  }

  if (localLlmReady && messages.reduce((length, message) => length + message.content.length, 0) <= 1600) {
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
  onDelta: (fullText: string) => void;
  signal?: AbortSignal;
}): Promise<GenerationMetrics> {
  const { config, messages, onDelta, signal } = params;
  if (messages.some((message) => containsSensitiveData(message.content))) {
    throw new Error('请求含敏感信息，已阻止云端发送。');
  }
  const endpoint = `${config.baseUrl.replace(/\/+$/, '')}/chat/completions`;
  const startedAt = performance.now();
  let ttftMs: number | null = null;
  let fullText = '';

  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(config.apiKey ? { Authorization: `Bearer ${config.apiKey}` } : {}),
    },
    body: JSON.stringify({
      model: config.model,
      messages,
      stream: true,
      temperature: 0.4,
    }),
    signal,
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    throw new Error(`云端 API 请求失败 (${response.status}): ${errText || response.statusText}`);
  }

  const reader = response.body?.getReader();
  if (!reader) {
    throw new Error('云端 API 未返回可读流');
  }

  const decoder = new TextDecoder('utf-8');
  let buffer = '';

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    const lines = buffer.split('\n');
    buffer = lines.pop() ?? '';

    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line.startsWith('data:')) continue;
      const payload = line.slice(5).trim();
      if (payload === '[DONE]') continue;

      try {
        const parsed = JSON.parse(payload) as {
          choices?: Array<{ delta?: { content?: string } }>;
        };
        const delta = parsed.choices?.[0]?.delta?.content;
        if (delta) {
          if (ttftMs === null) {
            ttftMs = Math.round(performance.now() - startedAt);
          }
          fullText += delta;
          onDelta(fullText);
        }
      } catch {
        // Ignore partial or malformed SSE lines
      }
    }
  }

  const totalMs = Math.max(1, Math.round(performance.now() - startedAt));
  // Rough token estimate for mixed ZH/EN text when server doesn't emit usage
  const approxTokens = Math.max(1, Math.round(fullText.length / 2.2));
  const decodeSeconds = Math.max(0.05, (totalMs - (ttftMs ?? 0)) / 1000);

  return {
    target: 'cloud-api',
    model: config.model,
    ttftMs,
    totalMs,
    outputChars: fullText.length,
    tokensPerSec: Number((approxTokens / decodeSeconds).toFixed(1)),
  };
}
