import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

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
        let hasRagContext = false;
        let model = 'mock-cloud-qwen-plus';
        try {
          const parsed = JSON.parse(rawBody) as {
            model?: string;
            messages?: Array<{ role: string; content: string }>;
          };
          if (parsed.model) model = parsed.model;
          const msgs = parsed.messages ?? [];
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
        const segments = replyText.match(/.{1,4}/gu) ?? [replyText];
        let idx = 0;
        const timer = setInterval(() => {
          if (idx >= segments.length) {
            clearInterval(timer);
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
  plugins: [react(), mockCloudOpenAiPlugin()],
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
