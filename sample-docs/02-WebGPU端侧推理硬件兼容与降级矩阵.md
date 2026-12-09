# WebGPU 端侧推理硬件兼容与降级矩阵

## 1. 硬件能力探测分级标准
端侧 AI 模块启动时不得直接拉取大模型权重，必须先执行 `navigator.gpu.requestAdapter()` 采集硬件特征并按四档分级：
- **Tier 1（`webgpu-fp16`）**：支持 WebGPU 且具备 `shader-f16` 半精度扩展、`maxBufferSize >= 1024 MB`（典型设备：Apple M1~M4 全系 Mac、RTX/RX 独显 PC）。可运行 `0.5B ~ 3B` 量化生成模型与多模态小模型。
- **Tier 2（`webgpu-fp32`）**：支持 WebGPU 但缺少 `shader-f16` 或 `maxBufferSize` 介于 `512 MB ~ 1024 MB`（部分早期核显）。仅推荐运行百 MB 级 Embedding、OCR 或图像分割模型。
- **Tier 3（`wasm-fallback`）**：WebGPU 不可用或被企业策略禁用，但浏览器支持 `WASM SIMD`。Embedding 自动切换至多线程/单线程 WASM CPU 执行，对话生成任务直接转交云端 API。
- **Tier 4（`cloud-only`）**：老旧移动设备或低内存 WebView，端侧能力全部关闭，统一走服务端接口兜底。

## 2. 显存回收与防崩溃约束
JS 垃圾回收器无法及时感知 GPU 显存压力。工程代码中必须遵守两条铁律：
1. 路由切换或抽屉关闭超过 `5 分钟`未活跃时，主动调用 `pipeline.dispose()` 或 `engine.unload()` 销毁显存缓冲区；
2. 监听 `GPUDevice.lost` 事件，一旦发生驱动重置或显存驱逐，自动标记当前会话降级至云端通道并上报埋点。
