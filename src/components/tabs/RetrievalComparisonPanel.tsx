import { useState } from 'react';
import { ChevronDown, Play } from 'lucide-react';
import { RETRIEVAL_CASES } from '../../data/sampleDocs';
import type { LocalAIController } from '../../hooks/useLocalAI';
import type { RetrievalComparison, SearchMode } from '../../kit/types';

const modes = ['fulltext', 'vector', 'hybrid'] as const;
const labels: Record<SearchMode, string> = {
  fulltext: '全文 BM25',
  vector: '纯向量语义',
  hybrid: 'Hybrid 混合',
};

export function RetrievalComparisonPanel({ ai }: { ai: LocalAIController }) {
  const [results, setResults] = useState<RetrievalComparison[]>([]);
  const [selected, setSelected] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const current = results[selected];

  async function run() {
    setBusy(true);
    setError('');
    setResults([]);
    setSelected(0);
    try {
      setResults(await ai.compareRetrieval(RETRIEVAL_CASES));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card comparison" aria-label="检索效果对比">
      <div className="card-title">
        <span>检索效果基准评测 · {RETRIEVAL_CASES.length} 道黄金测试题（Top-3 召回率）</span>
        <button
          type="button"
          className="btn btn-sm primary"
          onClick={() => void run()}
          disabled={
            busy ||
            RETRIEVAL_CASES.length === 0 ||
            !ai.embeddingInfo ||
            !ai.ragStats.chunkCount ||
            ai.indexing ||
            ai.embeddingLoading
          }
        >
          <Play size={13} /> {busy ? '评测运行中…' : '运行对比评测'}
        </button>
      </div>

      {error && (
        <div role="alert" className="callout err">
          {error}
        </div>
      )}

      {!current && !error && (
        <div className="empty-well">
          注入 15 篇示例文档后点击「运行对比评测」，将在本地批量对比全文、向量与混合三种模式在{' '}
          {RETRIEVAL_CASES.length} 道题上的 Top-3 准确命中率与平均延迟。
        </div>
      )}

      {current && (
        <>
          <div className="grid-3" style={{ marginBottom: 14 }}>
            {modes.map((mode) => {
              const runs = results.flatMap((result) =>
                result.runs.filter((item) => item.mode === mode)
              );
              const hits = runs.filter((item) => item.matched).length;
              const pct = Math.round((hits / runs.length) * 100);
              const meanMs =
                runs.reduce((total, item) => total + item.searchMs, 0) / runs.length;
              return (
                <div key={mode} className="metric-box">
                  <div className="metric-label">{labels[mode]} · Top-3 命中率</div>
                  <div className="metric-val">{pct}%</div>
                  <div className="progress-track" style={{ marginTop: 8 }}>
                    <div className="progress-fill" style={{ width: `${pct}%` }} />
                  </div>
                  <div className="metric-sub">
                    命中 {hits}/{runs.length} 题 · 平均 {meanMs.toFixed(1)} ms
                  </div>
                </div>
              );
            })}
          </div>

          <div className="form-group">
            <label className="form-label" htmlFor="eval-case-select">
              逐题对照检查
            </label>
            <select
              id="eval-case-select"
              value={selected}
              onChange={(event) => setSelected(Number(event.target.value))}
            >
              {results.map((item, index) => (
                <option key={item.expectedDocId} value={index}>
                  #{index + 1} · {item.question}
                </option>
              ))}
            </select>
          </div>

          <div className="expected-callout">
            <span className="muted">预期来源文档：</span>
            <span className="code-tag">{current.expectedDocId.replace(/^sample_/, '')}</span>
            <span className="muted">必含原文片段：</span>
            <span className="expected-quote">{current.expectedText}</span>
          </div>

          <div className="grid-3">
            {current.runs.map((modeRun) => (
              <div key={modeRun.mode} className="comparison-col">
                <div className="comparison-col-head">
                  <span style={{ fontWeight: 600 }}>{labels[modeRun.mode]}</span>
                  <div className="btn-row">
                    <span className="muted mono">{modeRun.searchMs} ms</span>
                    <span className={`state-tag ${modeRun.matched ? 'ok' : 'warn'}`}>
                      {modeRun.matched ? '命中' : '未命中'}
                    </span>
                  </div>
                </div>

                {modeRun.hits.length === 0 ? (
                  <p className="muted" style={{ margin: 0 }}>
                    无召回结果
                  </p>
                ) : (
                  <ol className="comparison-list">
                    {modeRun.hits.map((hit, idx) => (
                      <li key={hit.id}>
                        <details className="hit-detail">
                          <summary>
                            <span>
                              #{idx + 1} {hit.title} · #{hit.chunkIndex}
                            </span>
                            <ChevronDown size={13} className="muted" />
                          </summary>
                          <p>{hit.content}</p>
                        </details>
                      </li>
                    ))}
                  </ol>
                )}
              </div>
            ))}
          </div>
        </>
      )}
    </section>
  );
}
