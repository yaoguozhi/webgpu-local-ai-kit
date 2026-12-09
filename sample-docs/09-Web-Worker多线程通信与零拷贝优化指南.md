# Web Worker 多线程通信与零拷贝优化指南

## 1. 跨线程通信序列化开销陷阱
主线程与 Web Worker 之间的 `postMessage` 默认采用结构化克隆算法（Structured Clone）。当单次传递几十 KB 的检索结果时耗时可忽略（`< 1 ms`），但如果每帧高频拷贝数十 MB 的原始图像像素、音频 PCM 波形或大规模浮点向量矩阵，序列化耗时将直接吞噬多线程带来的算力收益。

## 2. 高性能数据传输三条铁律
1. **使用 `Comlink` 统一强类型 RPC**：业务代码禁止散落裸 `worker.onmessage` 与魔法字符串 `switch/case`，一律通过 `Comlink.wrap<WorkerApi>()` 暴露 Promise 接口，回调进度函数用 `Comlink.proxy()` 包装。
2. **大块二进制优先走 `Transferable` 零拷贝转移**：传递 `ArrayBuffer`、`ImageBitmap` 时将其放入 `Transfer` 列表，在微秒级完成内存所有权移交（注意移交后原线程不可再读写该 Buffer）。
3. **跨源隔离配置用 `credentialless` 替代 `require-corp`**：开启多线程 WASM（`SharedArrayBuffer`）需要设置 `Cross-Origin-Opener-Policy: same-origin`；嵌入策略统一配置为 `Cross-Origin-Embedder-Policy: credentialless`，避免第三方模型镜像 CDN 因缺少 `CORP` 响应头而被浏览器拦截。
