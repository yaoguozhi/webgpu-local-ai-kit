import { useState, type ChangeEvent } from 'react';
import { FileText, Search, Upload } from 'lucide-react';
import { SAMPLE_DOCS } from '../../data/sampleDocs';
import type { LocalAIController } from '../../hooks/useLocalAI';
import type { SearchMode } from '../../kit/types';
import { RetrievalComparisonPanel } from './RetrievalComparisonPanel';

interface RagTabProps {
  ai: LocalAIController;
}

export function RagTab({ ai }: RagTabProps) {
  const [docTitle, setDocTitle] = useState('自定义研发笔记.md');
  const [docContent, setDocContent] = useState('');
  const [searchQuery, setSearchQuery] = useState('WebGPU 不支持时如何降级？');
  const [searchMode, setSearchMode] = useState<SearchMode>('hybrid');

  const handleFileUpload = async (event: ChangeEvent<HTMLInputElement>) => {
    const files = event.target.files;
    if (!files || files.length === 0) return;
    const docs = await Promise.all(
      Array.from(files).map(async (file) => ({
        id: `file_${file.name}_${file.lastModified}`,
        title: file.name,
        content: await file.text(),
      }))
    );
    await ai.indexDocuments(docs);
    event.target.value = '';
  };

  return (
    <div className="grid-2">
      <section className="card">
        <div className="card-title">
          <span>文档入库（Worker 内分块 + 本地向量化）</span>
          <div className="btn-row">
            <button
              className="btn primary"
              disabled={!ai.embeddingInfo || ai.indexing || SAMPLE_DOCS.length === 0}
              onClick={() => void ai.indexDocuments(SAMPLE_DOCS)}
            >
              <FileText size={14} />
              {ai.indexing ? '向量化中...' : `注入 ${SAMPLE_DOCS.length} 篇示例文档`}
            </button>
            <button className="btn danger" disabled={ai.embeddingLoading || ai.indexing || !ai.ragStats.chunkCount} onClick={() => void ai.clearRag()}>
              清空当前索引
            </button>
          </div>
        </div>

        {!ai.embeddingInfo && (
          <div
            className="pill warn"
            style={{ marginBottom: 12, borderRadius: 8, padding: '8px 10px' }}
          >
            请先在「1. 硬件探测与镜像 / 缓存底座」加载 Embedding 模型，再导入文档计算向量。
          </div>
        )}

        <div className="grid-3" style={{ marginBottom: 12 }}>
          <div className="metric-box">
            <div className="metric-label">已索引文档</div>
            <div className="metric-val">{ai.ragStats.docCount}</div>
          </div>
          <div className="metric-box">
            <div className="metric-label">总切片数 (Chunks)</div>
            <div className="metric-val">{ai.ragStats.chunkCount}</div>
          </div>
          <div className="metric-box">
            <div className="metric-label">最近向量化耗时</div>
            <div className="metric-val">
              {ai.ragStats.lastEmbedMs !== null ? `${ai.ragStats.lastEmbedMs} ms` : '-'}
            </div>
          </div>
        </div>

        <div className="form-group">
          <label className="form-label">批量导入本地 .md / .txt 文件</label>
          <label className="btn" style={{ width: 'fit-content' }}>
            <Upload size={14} /> 选择文件入库
            <input
              type="file"
              accept=".md,.txt,.json"
              multiple
              style={{ display: 'none' }}
              onChange={(e) => void handleFileUpload(e)}
            />
          </label>
        </div>

        <div className="form-group">
          <label className="form-label">或粘贴自定义文本入库</label>
          <input
            type="text"
            value={docTitle}
            onChange={(e) => setDocTitle(e.target.value)}
            placeholder="文档标题"
            style={{ marginBottom: 8 }}
          />
          <textarea
            value={docContent}
            onChange={(e) => setDocContent(e.target.value)}
            placeholder="在此粘贴技术文档或业务 FAQ..."
          />
        </div>

        <button
          className="btn primary"
          disabled={!ai.embeddingInfo || ai.indexing || !docContent.trim()}
          onClick={async () => {
            await ai.indexDocuments([{ title: docTitle || '未命名文档', content: docContent }]);
            setDocContent('');
          }}
        >
          分块并写入 Orama 本地索引
        </button>

        {ai.ragError && (
          <div
            className="pill err"
            style={{ marginTop: 12, borderRadius: 8, padding: '8px 10px' }}
          >
            {ai.ragError}
          </div>
        )}
      </section>

      <section className="card">
        <div className="card-title">
          <span>Orama 混合检索调试（BM25 + 向量相似度）</span>
          {ai.lastSearchMs !== null && <span className="pill info">耗时 {ai.lastSearchMs} ms</span>}
        </div>

        <div className="form-group">
          <label className="form-label">检索模式</label>
          <select
            value={searchMode}
            onChange={(e) => setSearchMode(e.target.value as SearchMode)}
          >
            <option value="hybrid">Hybrid 混合检索（BM25 0.35 + 向量 0.65）</option>
            <option value="vector">纯 Vector 语义检索</option>
            <option value="fulltext">纯 Fulltext 关键词检索</option>
          </select>
        </div>

        <div className="btn-row" style={{ marginBottom: 14 }}>
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            onKeyDown={(e) => {
              if (
                e.key === 'Enter' &&
                !e.nativeEvent.isComposing &&
                e.nativeEvent.keyCode !== 229
              ) {
                e.preventDefault();
                void ai.searchRag(searchQuery, searchMode);
              }
            }}
            placeholder="输入检索问题（Enter 检索）..."
            style={{ flex: 1 }}
          />
          <button
            className="btn primary"
            onClick={() => void ai.searchRag(searchQuery, searchMode)}
          >
            <Search size={14} /> 检索
          </button>
        </div>

        {ai.searchHits.length > 0 ? (
          ai.searchHits.map((hit) => (
            <div key={hit.id} className="hit-card">
              <div className="hit-meta">
                <span>
                  {hit.title} · Chunk #{hit.chunkIndex}
                </span>
                <span className="mono">score: {hit.score}</span>
              </div>
              <div style={{ fontSize: 13 }}>{hit.content}</div>
            </div>
          ))
        ) : (
          <p className="muted">暂无检索结果。请先入库示例文档后点击「检索」。</p>
        )}
      </section>
      <RetrievalComparisonPanel key={JSON.stringify([ai.embeddingInfo, ai.ragStats])} ai={ai} />
    </div>
  );
}
