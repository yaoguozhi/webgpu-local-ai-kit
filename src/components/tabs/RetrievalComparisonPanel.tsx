import { useState } from 'react';
import { Play } from 'lucide-react';
import { RETRIEVAL_CASES } from '../../data/sampleDocs';
import type { LocalAIController } from '../../hooks/useLocalAI';
import type { RetrievalComparison, SearchMode } from '../../kit/types';

const modes = ['fulltext', 'vector', 'hybrid'] as const;
const labels: Record<SearchMode, string> = { fulltext: '全文', vector: '向量', hybrid: '混合' };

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
        <span>检索效果对比 · {RETRIEVAL_CASES.length} 道示例题</span>
        <button className="btn" onClick={run}
          disabled={busy || RETRIEVAL_CASES.length === 0 || !ai.embeddingInfo || !ai.ragStats.chunkCount || ai.indexing || ai.embeddingLoading}>
          <Play size={14} /> {busy ? '评测中…' : '运行对比'}
        </button>
      </div>
      {error && <p role="alert">{error}</p>}
      {current && <>
        <div className="grid-3">
          {modes.map(mode => {
            const runs = results.flatMap(result => result.runs.filter(run => run.mode === mode));
            const hits = runs.filter(run => run.matched).length;
            const meanMs = runs.reduce((total, run) => total + run.searchMs, 0) / runs.length;
            return <div key={mode} className="metric-box">
              <div>{labels[mode]} · Top 3 命中率</div>
              <strong>{Math.round(hits / runs.length * 100)}%</strong>
              <div className="muted">{hits}/{runs.length} 题 · 平均 {meanMs.toFixed(1)} ms</div>
            </div>;
          })}
        </div>
        <label className="form-group">查看题目
          <select value={selected} onChange={event => setSelected(Number(event.target.value))}>
            {results.map((item, index) => <option key={item.expectedDocId} value={index}>{item.question}</option>)}
          </select>
        </label>
        <p>预期原文 · {current.expectedDocId.replace(/^sample_/, '')} ·「{current.expectedText}」</p>
        <div className="grid-3">
          {current.runs.map(run => <div key={run.mode}>
            <strong>{labels[run.mode]} · {run.matched ? '命中' : '未命中'}</strong>
            <span className="muted"> · {run.searchMs} ms</span>
            {run.hits.length === 0 && <p className="muted">无结果</p>}
            <ol>{run.hits.map(hit => <li key={hit.id}>
              <details><summary>{hit.title} · #{hit.chunkIndex}</summary><p>{hit.content}</p></details>
            </li>)}</ol>
          </div>)}
        </div>
      </>}
    </section>
  );
}
