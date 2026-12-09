# 浏览器端侧 AI 压测与架构决策记录（ADR + Benchmark 模板）

> 建议在第 2 周封板（`v0.1`）时填完这份记录。哪怕后续业务暂不使用，这也是一份可直接拿去技术评审的硬核产出。

## 1. 测试环境矩阵

| 设备标签 | 硬件 / GPU | OS & 浏览器版本 | WebGPU 状态 | `shader-f16` | `maxBufferSize` |
| :--- | :--- | :--- | :--- | :--- | :--- |
| 开发机（已实测） | Apple Silicon (`apple / metal-3`) | macOS / Chromium | ✅ 支持 | ✅ 支持 | 4096 MB |
| 普通集显本 | 例：Intel Iris Xe | Windows 11 / Edge | 待填 | - | - |
| 移动端 | 例：iPhone 15 / Android | iOS Safari / Chrome | 待填 | - | - |

## 2. Embedding + 本地检索实测数据（Transformers.js + Orama）

- **测试模型**：`Xenova/bge-small-zh-v1.5`（512 维，WebGPU 后端）
- **镜像源**：ModelScope 魔搭国内直连（`https://www.modelscope.cn`）+ 本地同源 `/ort/` WASM
- **首次冷加载耗时**（下载 + 初始化）：`68,124 ms`（开发机实测）
- **二次热启动耗时**（命中 CacheStorage）：`192 ms`（开发机实测，提速 ~350 倍）
- **向量化入库耗时**：3 篇示例文档 `149 ms`；单篇增量文档 `11 ms`
- **WebGPU vs WASM 推理对比**（单次 50 段文本向量化）：
  - WebGPU 耗时：`___ ms`
  - WASM CPU 降级耗时：`___ ms`
- **Orama 检索耗时**（中文分词 `Intl.Segmenter`）：`Hybrid 11 ms` / `Vector 11 ms` / `Fulltext 0 ms`（`N = 4` chunks 基线；可继续扩充至 `N = 500`）

## 3. 端侧生成实测数据（WebLLM vs 云端 API）

- **测试模型**：`Qwen2.5-0.5B-Instruct-q4f16_1-MLC`（ModelScope 权重 + GitHub WASM 加速）
- **首字延迟 TTFT**（挂载 Top-3 本地 RAG 上下文）：`1,624 ms`（开发机实测）
- **生成吞吐**：`17.0 tokens/s`（总耗时 `8,907 ms`，开发机实测）
- **峰值内存 / Tab 稳定性**：`___ MB`（是否触发过 OOM / Context Lost）
- **JSON Mode 结构化输出准确率**（10 次抽样）：`___ / 10`

## 4. 架构决策结论（ADR）

- **适合走端侧 WebGPU 的业务场景**：
  - （例如：本地隐私脱敏、几十 MB 级语义搜索/OCR/去背景、低频离线辅助）
- **不建议硬塞端侧、应走端云混合或纯云端的场景**：
  - （例如：首次打开需秒开且无模型预热、复杂长上下文推理、低端移动端设备）
- **降级策略结论**：
  - WebGPU 不可用时，Embedding 走 `WASM`，生成任务路由至 `Cloud OpenAI-Compatible API`（或 `wllama` 超小模型）。
