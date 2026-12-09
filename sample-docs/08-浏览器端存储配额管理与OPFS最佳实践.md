# 浏览器端存储配额管理与 OPFS 最佳实践

## 1. 三种客户端存储介质选型边界
在构建 Local-First 应用与浏览器端侧 AI 时，严禁把几百 MB 的二进制权重直接塞进 `localStorage`（上限仅 5MB 且阻塞主线程），应按职责分层存储：
- **`CacheStorage`（Cache API）**：最适合存储 HTTP 拉取的 ONNX 权重、`.wasm` 算子包与分词器 JSON。与 `fetch()` 天然契合，Transformers.js 与 WebLLM 默认优先使用它缓存模型分片。
- **`OPFS`（Origin Private File System）**：浏览器私有沙箱文件系统，支持在 Web Worker 中通过 `createSyncAccessHandle()` 进行接近原生磁盘速度的随机读写。最适合运行 `SQLite-WASM`、`PGlite` 数据库文件或超大模型分片流式落盘。
- **`IndexedDB`**：适合存储结构化业务记录、会话历史以及 `Orama` 序列化后的本地混合索引 JSON 快照。

## 2. 配额监控与防浏览器自动驱逐（Eviction）
浏览器在磁盘空间紧张时会按 LRU 策略静默清理非持久化站点的存储。工程规范要求：
1. 首次开启离线知识库或下载超过 `200 MB` 模型前，调用 `navigator.storage.persist()` 申请持久化存储权限；
2. 下载前调用 `navigator.storage.estimate()` 检查剩余可用配额（`quota - usage`），当剩余空间不足目标模型体积的 **1.5 倍**时，提前弹窗提示用户一键清理旧模型缓存。
