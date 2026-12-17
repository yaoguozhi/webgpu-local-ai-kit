import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { Brain, Check, ChevronDown, Copy, Send, ShieldCheck, Square, X } from 'lucide-react';
import type { LocalAIController } from '../../hooks/useLocalAI';
import { getReplyInterruption } from '../../kit/assistantReply';
import type { RouteDecision } from '../../kit/types';
import { AssistantMarkdown } from './AssistantMarkdown';

const INTERRUPTION_LABELS = {
  cancelled: '已中断',
  length: '已达到输出长度限制，回答被截断',
  thinking: '思考过程被中断',
};

const QUICK_PROMPTS = [
  '请核查节点 192.168.10.45 上密钥 sk-live9876543210abcdef 的限流告警并通知 13812345678',
  '[隐私] 总结一下文档中关于 WebGPU 降级和显存释放的注意事项',
  '接口报错 ERR_RAG_50308 该如何降级处理？',
  '线上发生 P0 级白屏故障，多快必须接警与止血？',
];

function formatRouteBadge(decision: RouteDecision): { className: string; label: string } {
  switch (decision.target) {
    case 'blocked':
      return { className: 'pill warn', label: '已拦截' };
    case 'local-webgpu':
      return { className: 'pill ok', label: 'local-webgpu' };
    case 'cloud-redacted':
      return { className: 'pill redact', label: '端侧脱敏上云' };
    default:
      return { className: 'pill info', label: 'cloud-api' };
  }
}

function CopyAnswerButton({ content }: { content: string }) {
  const [status, setStatus] = useState<'idle' | 'copied' | 'failed'>('idle');

  useEffect(() => {
    if (status === 'idle') return;
    const timer = window.setTimeout(() => setStatus('idle'), 2000);
    return () => window.clearTimeout(timer);
  }, [status]);

  const copyAnswer = async () => {
    try {
      await navigator.clipboard.writeText(content);
      setStatus('copied');
    } catch {
      setStatus('failed');
    }
  };

  const Icon = { idle: Copy, copied: Check, failed: X }[status];
  const label = { idle: '复制回答原文', copied: '已复制', failed: '复制失败，请手动复制' }[status];
  return (
    <button type="button" className="copy-answer" title={label} aria-label={label} onClick={copyAnswer}>
      <Icon size={15} />
    </button>
  );
}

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
    <section className="card chat-panel">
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
              加载本地 WebLLM 模型或配置云端 API 后开始对话。支持无显卡场景下将敏感实体在浏览器本地脱敏上云并流式还原。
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
          ai.chatTurns.map((turn, index) => {
            const badge = turn.routeDecision ? formatRouteBadge(turn.routeDecision) : null;
            const isAssistant = turn.role === 'assistant';
            const streaming = isAssistant && ai.streaming && index === ai.chatTurns.length - 1;
            const retrieving = streaming && !turn.routeDecision;
            const blocked = turn.routeDecision?.target === 'blocked';
            const hasAnswer = isAssistant && !retrieving && !blocked && turn.content.trim().length > 0;
            const thinking = streaming && turn.thinking?.pending;
            const interruption = getReplyInterruption(turn);
            return (
              <div key={turn.id} className={`msg ${turn.role}`}>
                {turn.routeDecision && badge && (
                  <div className="msg-header">
                    <span className={badge.className}>
                      <span className="status-dot" />
                      {badge.label}
                    </span>
                    {!blocked && <span className="muted">{turn.routeDecision.reason}</span>}
                    {hasAnswer && !streaming && <CopyAnswerButton content={turn.content} />}
                  </div>
                )}

                {turn.thinking && (
                  <details className="msg-thinking">
                    <summary>
                      <Brain size={14} />
                      {thinking ? '正在思考…' : '思考过程'}
                      <ChevronDown size={13} />
                    </summary>
                    <div className="msg-text">{turn.thinking.text}</div>
                  </details>
                )}

                {hasAnswer && (
                  <AssistantMarkdown content={turn.content} streaming={streaming} />
                )}
                {!hasAnswer && !thinking && !interruption && (
                  <div className="msg-text">
                    {isAssistant && !blocked && !retrieving
                      ? (streaming ? '正在生成回复…' : '模型未返回正文')
                      : turn.content}
                  </div>
                )}
                {interruption && (
                  <div className="muted" role="status">{INTERRUPTION_LABELS[interruption]}</div>
                )}

                {turn.redactionAudit && (
                  <details className="redaction-audit">
                    <summary>
                      <span className="audit-summary-left">
                        <ShieldCheck size={13} color="#34d399" />
                        端侧脱敏审计 · 外发前拦截替换 {turn.redactionAudit.totalReplacements} 处（
                        {turn.redactionAudit.entries.length} 类实体），流式已还原{' '}
                        {turn.redactionAudit.restoredCount} 处
                      </span>
                      <ChevronDown size={13} className="muted" />
                    </summary>

                    <div className="audit-body">
                      <div className="audit-section">
                        <div className="audit-label">本地内存映射表（真实明文未离开浏览器）</div>
                        <div className="audit-tags">
                          {turn.redactionAudit.entries.map((entry) => (
                            <span key={entry.placeholder} className="code-tag">
                              {entry.placeholder} ⇄ {entry.label}({entry.original})
                            </span>
                          ))}
                        </div>
                      </div>

                      <div className="audit-section">
                        <div className="audit-label">云端实际接收的脱敏报文（HTTP Outbound Payload）</div>
                        <div className="audit-payload">{turn.redactionAudit.outboundUserPreview}</div>
                      </div>
                    </div>
                  </details>
                )}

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
                        {turn.metrics.promptTokens != null &&
                          turn.metrics.completionTokens != null && (
                            <span>
                              tokens:{' '}
                              {turn.metrics.tokenSource === 'estimated' ? '~' : ''}
                              {turn.metrics.promptTokens} in →{' '}
                              {turn.metrics.tokenSource === 'estimated' ? '~' : ''}
                              {turn.metrics.completionTokens} out
                              {turn.metrics.tokenSource === 'exact' ? ' (exact)' : ''}
                            </span>
                          )}
                        <span>TTFT: {turn.metrics.ttftMs ?? '-'} ms</span>
                        <span>
                          Prefill: {turn.metrics.prefillTokensPerSec ?? '-'} tok/s
                        </span>
                        <span>
                          Decode:{' '}
                          {turn.metrics.decodeTokensPerSec ?? turn.metrics.tokensPerSec ?? '-'}{' '}
                          tok/s
                        </span>
                        {turn.metrics.tpotMs != null && (
                          <span>TPOT: {turn.metrics.tpotMs} ms/tok</span>
                        )}
                        <span>E2E: {turn.metrics.totalMs} ms</span>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })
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
