import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { Send, Square } from 'lucide-react';
import type { LocalAIController } from '../../hooks/useLocalAI';

const QUICK_PROMPTS = [
  '[隐私] 总结一下文档中关于 WebGPU 降级和显存释放的注意事项',
  '接口报错 ERR_RAG_50308 该如何降级处理？',
  '线上发生 P0 级白屏故障，多快必须接警与止血？',
];

interface HybridChatPanelProps {
  ai: LocalAIController;
}

export function HybridChatPanel({ ai }: HybridChatPanelProps) {
  const [chatInput, setChatInput] = useState(QUICK_PROMPTS[0]);
  const [useRagContext, setUseRagContext] = useState(true);
  const chatBoxRef = useRef<HTMLDivElement | null>(null);
  const justSubmittedRef = useRef(false);

  useEffect(() => {
    if (chatBoxRef.current) {
      chatBoxRef.current.scrollTop = chatBoxRef.current.scrollHeight;
    }
  }, [ai.chatTurns]);

  const handleSendChat = (rawInput?: string) => {
    const trimmed = (rawInput ?? chatInput).trim();
    if (!trimmed || ai.streaming) return;
    setChatInput('');
    void ai.sendMessage(trimmed, useRagContext);
  };

  const handleChatKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (
      event.key === 'Enter' &&
      !event.shiftKey &&
      !event.nativeEvent.isComposing &&
      event.nativeEvent.keyCode !== 229
    ) {
      event.preventDefault();
      const currentValue = event.currentTarget.value;
      if (!currentValue.trim() || ai.streaming) return;
      justSubmittedRef.current = true;
      handleSendChat(currentValue);
    }
  };

  return (
    <section className="card">
      <div className="card-title">
        <span>端云混合对话 + Benchmark 实时观测</span>
        <label className="checkbox-label">
          <input
            type="checkbox"
            checked={useRagContext}
            onChange={(e) => setUseRagContext(e.target.checked)}
          />
          挂载本地 RAG 上下文（{ai.ragStats.chunkCount} chunks）
        </label>
      </div>

      <div className="chat-box" ref={chatBoxRef}>
        {ai.chatTurns.length === 0 ? (
          <div className="chat-empty">
            <p>
              加载本地 WebLLM 模型或配置云端 API 后开始对话。每轮回复均实时记录路由决策原因、TTFT
              首字延迟与生成吞吐。
            </p>
            <div className="chip-row" style={{ justifyContent: 'center' }}>
              {QUICK_PROMPTS.map((sample) => (
                <button
                  key={sample}
                  type="button"
                  className="chip-btn"
                  onClick={() => setChatInput(sample)}
                >
                  {sample.length > 26 ? `${sample.slice(0, 26)}…` : sample}
                </button>
              ))}
            </div>
          </div>
        ) : (
          ai.chatTurns.map((turn) => (
            <div key={turn.id} className={`msg ${turn.role}`}>
              {turn.routeDecision && (
                <div className="msg-header">
                  <span
                    className={`pill ${
                      turn.routeDecision.target === 'blocked'
                        ? 'warn'
                        : turn.routeDecision.target === 'local-webgpu'
                          ? 'ok'
                          : 'info'
                    }`}
                  >
                    <span className="status-dot" />
                    {turn.routeDecision.target === 'blocked'
                      ? '已拦截'
                      : turn.routeDecision.target}
                  </span>
                  {turn.routeDecision.target !== 'blocked' && (
                    <span className="muted">{turn.routeDecision.reason}</span>
                  )}
                </div>
              )}

              <div>{turn.content || (turn.role === 'assistant' ? '正在生成回复…' : '')}</div>

              {((turn.citations && turn.citations.length > 0) || turn.metrics) && (
                <div className="msg-footer">
                  {turn.citations && turn.citations.length > 0 && (
                    <div className="citation-row">
                      <span>引用切片：</span>
                      {turn.citations.map((c) => (
                        <span key={c.id} className="code-tag">
                          {c.title} #{c.chunkIndex} ({c.score})
                        </span>
                      ))}
                    </div>
                  )}

                  {turn.metrics && (
                    <div className="telemetry-line">
                      <span>model: {turn.metrics.model}</span>
                      <span>TTFT: {turn.metrics.ttftMs ?? '-'} ms</span>
                      <span>total: {turn.metrics.totalMs} ms</span>
                      <span>speed: {turn.metrics.tokensPerSec ?? '-'} tok/s</span>
                    </div>
                  )}
                </div>
              )}
            </div>
          ))
        )}
      </div>

      <div className="form-group">
        <textarea
          aria-label="提问输入框"
          value={chatInput}
          onChange={(e) => {
            if (justSubmittedRef.current) {
              justSubmittedRef.current = false;
              if (e.target.value === '\n' || e.target.value === '\r\n') {
                setChatInput('');
                return;
              }
            }
            setChatInput(e.target.value);
          }}
          onKeyDown={handleChatKeyDown}
          onKeyUp={() => {
            justSubmittedRef.current = false;
          }}
          placeholder="输入问题…（Enter 发送，Shift + Enter 换行）"
        />
      </div>

      <div className="btn-row">
        <button
          type="button"
          className="btn primary"
          disabled={ai.streaming || !chatInput.trim()}
          onClick={() => handleSendChat()}
        >
          <Send size={14} /> 发送
        </button>
        {ai.streaming && (
          <button type="button" className="btn danger" onClick={ai.abortGeneration}>
            <Square size={14} /> 中断生成
          </button>
        )}
        <button
          type="button"
          className="btn"
          disabled={ai.streaming || ai.chatTurns.length === 0}
          onClick={() => ai.setChatTurns([])}
        >
          清空对话
        </button>
      </div>
    </section>
  );
}
