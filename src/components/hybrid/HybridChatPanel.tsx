import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { Send, Square } from 'lucide-react';
import type { LocalAIController } from '../../hooks/useLocalAI';

interface HybridChatPanelProps {
  ai: LocalAIController;
}

export function HybridChatPanel({ ai }: HybridChatPanelProps) {
  const [chatInput, setChatInput] = useState(
    '[隐私] 总结一下文档中关于 WebGPU 降级和显存释放的注意事项'
  );
  const [useRagContext, setUseRagContext] = useState(true);
  const chatBoxRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (chatBoxRef.current) {
      chatBoxRef.current.scrollTop = chatBoxRef.current.scrollHeight;
    }
  }, [ai.chatTurns]);

  const handleSendChat = () => {
    const trimmed = chatInput.trim();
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
      handleSendChat();
    }
  };

  return (
    <section className="card">
      <div className="card-title">
        <span>端云混合对话 + Benchmark 实时观测</span>
        <label className="muted" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <input
            type="checkbox"
            checked={useRagContext}
            onChange={(e) => setUseRagContext(e.target.checked)}
          />
          挂载本地 RAG 检索上下文（{ai.ragStats.chunkCount} chunks）
        </label>
      </div>

      <div className="chat-box" ref={chatBoxRef}>
        {ai.chatTurns.length === 0 ? (
          <div className="muted">
            加载任意端侧 WebLLM 模型或填入云端 API Key 后即可开始对话，每条回复会自动记录路由原因、TTFT 首字延迟和 tokens/s。
          </div>
        ) : (
          ai.chatTurns.map((turn) => (
            <div key={turn.id} className={`msg ${turn.role}`}>
              {turn.routeDecision && (
                <div style={{ marginBottom: 6, display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                  <span
                    className={`pill ${
                    turn.routeDecision.target === 'blocked' ? 'warn' :
                    turn.routeDecision.target === 'local-webgpu' ? 'ok' : 'info'
                    }`}
                  >
                  {turn.routeDecision.target === 'blocked' ? '已拦截' : turn.routeDecision.target}
                  </span>
                {turn.routeDecision.target !== 'blocked' && <span className="muted">{turn.routeDecision.reason}</span>}
                </div>
              )}

              <div>{turn.content || (turn.role === 'assistant' ? '思考生成中...' : '')}</div>

              {turn.metrics && (
                <div className="muted mono" style={{ marginTop: 8, fontSize: 11 }}>
                  model={turn.metrics.model} · TTFT={turn.metrics.ttftMs ?? '-'}ms · total=
                  {turn.metrics.totalMs}ms · speed={turn.metrics.tokensPerSec ?? '-'} tok/s
                </div>
              )}

              {turn.citations && turn.citations.length > 0 && (
                <div className="muted" style={{ marginTop: 6, fontSize: 11 }}>
                  引用本地片段：
                  {turn.citations
                    .map((c) => `${c.title}#${c.chunkIndex}(${c.score})`)
                    .join(' | ')}
                </div>
              )}
            </div>
          ))
        )}
      </div>

      <div className="form-group">
        <textarea
          value={chatInput}
          onChange={(e) => setChatInput(e.target.value)}
          onKeyDown={handleChatKeyDown}
          placeholder="输入问题...（Enter 发送，Shift + Enter 换行）"
        />
      </div>

      <div className="btn-row">
        <button
          className="btn primary"
          disabled={ai.streaming || !chatInput.trim()}
          onClick={handleSendChat}
        >
          <Send size={14} /> 发送
        </button>
        {ai.streaming && (
          <button className="btn danger" onClick={ai.abortGeneration}>
            <Square size={14} /> 中断生成
          </button>
        )}
        <button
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
