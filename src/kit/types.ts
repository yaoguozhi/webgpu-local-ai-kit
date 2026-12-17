export type ComputeTier =
  | 'webgpu-fp16'
  | 'webgpu-fp32'
  | 'wasm-fallback'
  | 'cloud-only';

export interface AdapterInfoSummary {
  vendor?: string;
  architecture?: string;
  device?: string;
  description?: string;
  isFallbackAdapter?: boolean;
}

export interface AdapterLimitsSummary {
  maxBufferSizeMB?: number;
  maxStorageBufferBindingSizeMB?: number;
  maxComputeWorkgroupsPerDimension?: number;
}

export interface HardwareCapabilities {
  webgpuSupported: boolean;
  shaderF16Supported: boolean;
  wasmSimdSupported: boolean;
  crossOriginIsolated: boolean;
  opfsSupported: boolean;
  cacheApiSupported: boolean;
  recommendedTier: ComputeTier;
  adapterInfo: AdapterInfoSummary | null;
  limits: AdapterLimitsSummary | null;
  notes: string[];
}

export type MirrorPreset = 'modelscope' | 'hf-mirror' | 'huggingface' | 'custom';

export interface WebLLMMirrorOptions {
  preset: MirrorPreset;
  customHost?: string;
}

export interface WebLLMModelSummary {
  model_id: string;
  model: string;
  model_lib: string;
  vram_required_MB?: number;
}

export type VramIdleTimeoutSec = 0 | 30 | 300 | 900 | 1800;

export interface RuntimeFootprint {
  webllmChunkLoaded: boolean;
  aiWorkerActive: boolean;
  llmWorkerActive: boolean;
  loadedLlmModelId: string | null;
  estimatedVramMB: number | null;
}

export interface ModelDownloadProgress {
  source: 'embedding' | 'llm';
  status: string;
  file?: string;
  progress?: number;
  loaded?: number;
  total?: number;
  text?: string;
}

export interface EmbeddingInitConfig {
  modelId: string;
  device: 'auto' | 'webgpu' | 'wasm';
  remoteHost: string;
  revision?: string;
  /** Path template appended to remoteHost, e.g. HF: '{model}/resolve/{revision}/' */
  remotePathTemplate?: string;
}

export interface EmbeddingInitResult {
  modelId: string;
  activeDevice: 'webgpu' | 'wasm';
  dimension: number;
  loadTimeMs: number;
  indexNotice?: string;
}

export interface RagDocumentInput {
  id?: string;
  title: string;
  content: string;
}

export interface RagChunkRecord {
  id: string;
  docId: string;
  title: string;
  content: string;
  chunkIndex: number;
}

export type SearchMode = 'hybrid' | 'vector' | 'fulltext';

export interface RetrievalCase {
  question: string;
  expectedDocId: string;
  expectedText: string;
}

export interface RetrievalRun {
  mode: SearchMode;
  hits: RagSearchHit[];
  searchMs: number;
  matched: boolean;
}

export interface RetrievalComparison extends RetrievalCase {
  runs: RetrievalRun[];
}

export interface RagSearchHit extends RagChunkRecord {
  score: number;
}

export interface RagIndexStats {
  docCount: number;
  chunkCount: number;
  dimension: number | null;
  lastEmbedMs: number | null;
}

export type RoutePolicy = 'auto' | 'force-local' | 'force-cloud';

export type CloudPrivacyMode = 'redact-pii' | 'strict-block';

export type SensitiveEntityKind =
  | 'SECRET'
  | 'ID_CARD'
  | 'PHONE'
  | 'EMAIL'
  | 'INTERNAL_IP';

export interface RedactionEntry {
  placeholder: string;
  tokenKey: string;
  kind: SensitiveEntityKind;
  label: string;
  original: string;
  masked: string;
  count: number;
}

export interface RedactionAudit {
  entries: RedactionEntry[];
  totalReplacements: number;
  restoredCount: number;
  outboundUserPreview: string;
}

export interface CloudApiConfig {
  baseUrl: string;
  apiKey: string;
  model: string;
}

export interface RouteDecision {
  target: 'local-webgpu' | 'cloud-api' | 'cloud-redacted' | 'blocked';
  reason: string;
}

export type ChatMessage = { role: 'system' | 'user' | 'assistant'; content: string };

export interface GenerationMetrics {
  target: 'local-webgpu' | 'cloud-api' | 'cloud-redacted';
  model: string;
  finishReason?: string;
  ttftMs: number | null;
  totalMs: number;
  tpotMs?: number | null;
  outputChars: number;
  promptTokens?: number | null;
  completionTokens?: number | null;
  prefillTokensPerSec?: number | null;
  decodeTokensPerSec?: number | null;
  tokensPerSec: number | null;
  tokenSource?: 'exact' | 'estimated';
}

export interface ChatTurn {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  thinking?: { text: string; pending: boolean };
  interrupted?: boolean;
  routeDecision?: RouteDecision;
  metrics?: GenerationMetrics;
  citations?: RagSearchHit[];
  redactionAudit?: RedactionAudit;
}

export interface CacheStats {
  opfsFiles: Array<{ name: string; sizeBytes: number }>;
  cacheNames: Array<{ name: string; entriesCount: number }>;
  storageEstimate: { usageMB: number; quotaMB: number } | null;
}
