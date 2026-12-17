import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

const VIRTUAL_WEBLLM_CATALOG_ID = 'virtual:webllm-catalog';
const RESOLVED_WEBLLM_CATALOG_ID = '\0virtual:webllm-catalog';

const PREFERRED_WEBLLM_MODELS = [
  'Qwen2.5-0.5B-Instruct-q4f16_1-MLC',
  'Qwen2.5-1.5B-Instruct-q4f16_1-MLC',
  'Qwen2.5-3B-Instruct-q4f16_1-MLC',
  'Llama-3.2-1B-Instruct-q4f16_1-MLC',
  'SmolLM2-360M-Instruct-q4f16_1-MLC',
];

function estimateTokenLength(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  const cjkCount = (trimmed.match(/[\u3400-\u9fff\uf900-\ufaff]/g) ?? []).length;
  const rest = trimmed.replace(/[\u3400-\u9fff\uf900-\ufaff]/g, ' ').trim();
  const asciiWords = rest ? rest.split(/\s+/).length : 0;
  return Math.max(1, Math.round(cjkCount * 0.85 + asciiWords * 1.3));
}

function webllmCatalogPlugin(): Plugin {
  let cachedModuleCode: string | null = null;

  return {
    name: 'webllm-lightweight-catalog',
    resolveId(id) {
      if (id === VIRTUAL_WEBLLM_CATALOG_ID) {
        return RESOLVED_WEBLLM_CATALOG_ID;
      }
      return undefined;
    },
    async load(id) {
      if (id !== RESOLVED_WEBLLM_CATALOG_ID) return undefined;
      if (cachedModuleCode) return cachedModuleCode;

      const webllm = (await import('@mlc-ai/web-llm')) as {
        ModelType: { embedding: number; VLM: number };
        prebuiltAppConfig: {
          model_list: Array<{
            model_id: string;
            model: string;
            model_lib: string;
            vram_required_MB?: number;
            model_type?: number;
          }>;
        };
      };

      const filtered = webllm.prebuiltAppConfig.model_list
        .filter(
          (m) =>
            (m.vram_required_MB ?? 9999) <= 2600 &&
            m.model_type !== webllm.ModelType.embedding &&
            m.model_type !== webllm.ModelType.VLM &&
            !/embed/i.test(m.model_id)
        )
        .sort((a, b) => {
          const idxA = PREFERRED_WEBLLM_MODELS.indexOf(a.model_id);
          const idxB = PREFERRED_WEBLLM_MODELS.indexOf(b.model_id);
          if (idxA !== -1 && idxB !== -1) return idxA - idxB;
          if (idxA !== -1) return -1;
          if (idxB !== -1) return 1;
          return (a.vram_required_MB ?? 9999) - (b.vram_required_MB ?? 9999);
        })
        .map((m) => ({
          model_id: m.model_id,
          model: m.model,
          model_lib: m.model_lib,
          vram_required_MB: m.vram_required_MB,
        }));

      cachedModuleCode = `export const LIGHTWEIGHT_WEBLLM_MODELS = ${JSON.stringify(filtered)};`;
      return cachedModuleCode;
    },
  };
}

function mockCloudOpenAiPlugin(): Plugin {
  const attach = (middlewares: {
    use: (
      route: string,
      fn: (
        req: { method?: string; on: (ev: string, cb: (chunk?: unknown) => void) => void },
        res: {
          statusCode: number;
          setHeader: (k: string, v: string) => void;
          write: (chunk: string) => void;
          end: (chunk?: string) => void;
        }
      ) => void
    ) => void;
  }) => {
    middlewares.use('/api/mock-cloud/v1/chat/completions', (req, res) => {
      if (req.method !== 'POST') {
        res.statusCode = 405;
        res.end('Method Not Allowed');
        return;
      }

      let rawBody = '';
      req.on('data', (chunk) => {
        rawBody += String(chunk ?? '');
      });
      req.on('end', () => {
        let userPrompt = '';
        let promptAllText = '';
        let hasRagContext = false;
        let includeUsage = false;
        let model = 'mock-cloud-qwen-plus';
        try {
          const parsed = JSON.parse(rawBody) as {
            model?: string;
            messages?: Array<{ role: string; content: string }>;
            stream_options?: { include_usage?: boolean };
          };
          if (parsed.model) model = parsed.model;
          includeUsage = Boolean(parsed.stream_options?.include_usage);
          const msgs = parsed.messages ?? [];
          promptAllText = msgs.map((m) => m.content ?? '').join('\n');
          const sys = msgs.find((m) => m.role === 'system')?.content ?? '';
          hasRagContext = sys.includes('参考片段');
          const lastUser = [...msgs].reverse().find((m) => m.role === 'user');
          userPrompt = lastUser?.content ?? '';
        } catch {
          // Fallback if body is malformed
        }

        const placeholders = Array.from(
          new Set(userPrompt.match(/\{\{[A-Z0-9_]+\}\}/g) ?? [])
        );

        const replyText =
          placeholders.length > 0
            ? [
                `【模拟云端 SSE 网关 · ${model}】已完成云端高算力诊断（服务端仅接收到 ${placeholders.length} 个脱敏符号，原始明文由浏览器流式还原）：`,
                hasRagContext
                  ? '结合前端挂载的本地 Orama 检索片段，处置建议如下：'
                  : '云端处置建议如下：',
                `已核验 ${placeholders.join(' 与 ')} 的状态：触发限流或异常时请按规范启用指数退避与降级策略，并已生成发送至 ${placeholders[placeholders.length - 1]} 的跟进通知摘要。`,
              ].join('\n')
            : [
                `【模拟云端 SSE 网关 · ${model}】已收到云端分流请求。`,
                hasRagContext
                  ? '✅ 已检测到前端挂载的本地 Orama RAG 检索片段，无需上传全量知识库即可结合上下文作答：'
                  : 'ℹ️ 当前未挂载本地 RAG 上下文：',
                `针对问题「${userPrompt.slice(0, 60)}${userPrompt.length > 60 ? '...' : ''}」，在生产环境中此处可无缝替换为 DeepSeek / 通义千问 / 自建 vLLM 等任意 OpenAI 兼容推理接口。`,
              ].join('\n');

        res.statusCode = 200;
        res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
        res.setHeader('Cache-Control', 'no-cache, no-transform');
        res.setHeader('Connection', 'keep-alive');

        // Use 4-char chunks so multi-character placeholders like {{INTERNAL_IP_1}} split across SSE frames
        const segments = replyText.match(/.{1,4}/gsu) ?? [replyText];
        let idx = 0;
        const timer = setInterval(() => {
          if (idx >= segments.length) {
            clearInterval(timer);
            if (includeUsage) {
              const promptTokens = estimateTokenLength(promptAllText || userPrompt);
              const completionTokens = estimateTokenLength(replyText);
              const usagePayload = JSON.stringify({
                id: 'chatcmpl-mock',
                object: 'chat.completion.chunk',
                model,
                choices: [],
                usage: {
                  prompt_tokens: promptTokens,
                  completion_tokens: completionTokens,
                  total_tokens: promptTokens + completionTokens,
                },
              });
              res.write(`data: ${usagePayload}\n\n`);
            }
            res.write('data: [DONE]\n\n');
            res.end();
            return;
          }
          const payload = JSON.stringify({
            id: 'chatcmpl-mock',
            model,
            choices: [{ index: 0, delta: { content: segments[idx] } }],
          });
          res.write(`data: ${payload}\n\n`);
          idx += 1;
        }, 25);
      });
    });
  };

  return {
    name: 'mock-cloud-openai-sse',
    configureServer(server) {
      attach(server.middlewares as unknown as Parameters<typeof attach>[0]);
    },
    configurePreviewServer(server) {
      attach(server.middlewares as unknown as Parameters<typeof attach>[0]);
    },
  };
}

export default defineConfig({
  plugins: [react(), webllmCatalogPlugin(), mockCloudOpenAiPlugin()],
  worker: {
    format: 'es',
  },
  optimizeDeps: {
    // Exclude packages that ship complex dynamic WASM / WebGPU worker loaders
    exclude: ['@huggingface/transformers'],
  },
  server: {
    port: 5173,
    headers: {
      // credentialless unlocks SharedArrayBuffer for multi-threaded WASM
      // while avoiding CORP header blocks on Hugging Face / mirror CDNs.
      'Cross-Origin-Opener-Policy': 'same-origin',
      'Cross-Origin-Embedder-Policy': 'credentialless',
    },
  },
});
