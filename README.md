# WebGPU Local AI Kit

> 面向大前端的**浏览器端侧智能与端云混合推理**技术储备底座（React 19 + TypeScript + Vite）。

本项目按“**第 2 周即可封板验证、第 3 周起可持续扩展**”的模块化思路设计，旨在验证零后端推理成本、数据不出域的本地 RAG、WebGPU 硬件降级策略以及端云混合路由架构，方便后续新业务直接抽取复用。

---

## 核心特性

- **WebGPU 与运行时能力探测**：自动检测 `navigator.gpu`、`shader-f16` 扩展、`maxBufferSize` / `maxStorageBufferBindingSize`、WASM SIMD、COOP/COEP 隔离状态与 OPFS 可用性，输出推荐计算层级（`webgpu-fp16` / `webgpu-fp32` / `wasm-fallback` / `cloud-only`）。
- **零主线程阻塞的双 Worker 架构**：
  - **AI Worker**（`Comlink` 封装）：运行 `@huggingface/transformers` 特征提取管线（优先 `webgpu`，失败自动回退 `wasm`）与 `@orama/orama` 本地混合向量库。
  - **LLM Worker**：运行 `@mlc-ai/web-llm` 的 `WebWorkerMLCEngineHandler`，隔离大模型权重加载与流式解码。
- **本地 RAG 混合检索与持久化**：内置中英文 Markdown 重叠分块器与基于 `Intl.Segmenter('zh-CN')` 的中英双语分词器，支持 BM25 全文 + 向量余弦相似度 `hybrid` 混合检索，并将 Orama 索引快照自动持久化到 IndexedDB。
- **国内免代理直连与本地缓存管理**：
  - **ONNX Runtime 本地同源托管**：通过 `scripts/copy-ort-wasm.mjs` 自动将 ONNX Runtime WebGPU/WASM 运行时复制到 `public/ort/`，彻底摆脱对 `cdn.jsdelivr.net` 的依赖；
  - **ModelScope 魔搭双引擎直连（默认）**：同时改写 Transformers.js 与 WebLLM (`mlc-ai/*`) 权重地址走魔搭国内 CDN，并为 WebLLM 算子 `.wasm` 提供 `ghfast.top` → `gh-proxy.com` → `raw.githubusercontent.com` 多级自动回退；
  - 可查看 CacheStorage、OPFS 占用，并单独清理工作台支持的模型缓存文件。
- **端云混合路由与可逆隐私脱敏代理（Hybrid Router + Redact & Restore）**：
  - 支持 `auto` / `force-local` / `force-cloud` 路由策略与 `redact-pii` / `strict-block` 云端隐私模式；
  - **端侧脱敏上云 + 流式还原**：在无可用本地大模型或长文本分流场景下，浏览器自动将手机号、身份证、邮箱、`sk-...` 密钥及内网 IP 替换为 `{{PHONE_1}}` 等内存占位符后再外发云端，并在 SSE 流式返回过程中带缓冲防抖实时还原真实明文，提供可视化脱敏审计抽屉；
  - 对携带 `[隐私]` / `[保密]` / `[内网]` 整篇密级标记的请求始终硬阻断上云；内置免 Key 本地模拟云端 SSE 网关（`/api/mock-cloud/v1`）及 DeepSeek / 通义千问快捷模板。
- **显存生命周期与首屏按需分包**：
  - **首屏主包极限瘦身**：通过构建期轻量模型目录虚拟模块（`virtual:webllm-catalog`）+ `import('@mlc-ai/web-llm')` 动态分包 + 双 Worker 懒启动，首屏主包从 `6.0 MB` 降至 `~200 KB` 级别，未启用本地生成前零大模型 SDK 与零 Worker 线程开销；
  - **真实阶段级推理遥测**：基于 `stream_options.include_usage` 输出精确 Prompt/Completion Token 数、首字延迟（TTFT）、Prefill 吞吐（`tok/s`）、Decode 解码吞吐（`tok/s`）与单 Token 间隔（TPOT `ms/tok`）；
  - **空闲显存自动释放（VRAM Idle TTL）**：支持可配置空闲倒计时自动调用 `unload()` 释放 WebGPU 显存并销毁 `llm.worker` 回收 WASM 堆内存（磁盘缓存保留，支持秒级重载）。

---

## 技术栈

| 领域 | 选型 | 说明 |
| :--- | :--- | :--- |
| 前端框架 | React 19 + TypeScript 5.8+ | 严格模式（`strict: true`），框架无关内核与 UI 彻底解耦 |
| 构建工具 | Vite 6 | ES Module Worker 打包 + COOP/COEP 响应头配置 |
| 端侧小模型 & Embedding | `@huggingface/transformers` | 负责本地轻量向量化（可扩展视觉/语音等专精小模型） |
| 端侧大模型推理 | `@mlc-ai/web-llm` | WebGPU 加速生成、流式输出、低显存模型筛选 |
| 浏览器向量检索 | `@orama/orama` | 全文（BM25）+ 向量 + Hybrid 混合检索与快照序列化 |
| Worker 通信 | `comlink` | 主线程与 AI Worker 之间的强类型 RPC 调用 |
| 图标 | `lucide-react` | 轻量 UI 图标库 |

---

## 项目结构

```text
webgpu-local-ai-kit/
├── index.html
├── package.json
├── tsconfig.json
├── tsconfig.app.json
├── tsconfig.node.json
├── vite.config.ts                  # ES Worker、COOP/COEP credentialless 与模拟云端 SSE 网关
├── scripts/
│   └── copy-ort-wasm.mjs           # 自动拷贝 ONNX Runtime JSEP WASM 到 public/ort/
├── sample-docs/                    # 15 篇示例研发知识库 Markdown 文档（自动扫描入库）
├── docs/
│   └── benchmark-template.md       # 第 2 周封板压测与 ADR 架构决策记录模板
└── src/
    ├── main.tsx
    ├── index.css                   # 深色工作台基础样式
    ├── App.tsx                     # 顶层工作台容器（仅负责 Tab 编排）
    ├── vite-env.d.ts
    ├── data/
    │   └── sampleDocs.ts           # 基于 import.meta.glob 动态扫描 sample-docs/
    ├── components/
    │   ├── WorkbenchHeader.tsx     # 顶部品牌栏、实时算力状态徽标与 Tab 导航
    │   ├── probe/
    │   │   ├── HardwareProbeCard.tsx
    │   │   └── MirrorAndCacheCard.tsx
    │   ├── hybrid/
    │   │   ├── HybridConfigCard.tsx
    │   │   └── HybridChatPanel.tsx
    │   └── tabs/
    │       ├── ProbeTab.tsx        # Tab 1：硬件探测与镜像 / 缓存底座
    │       ├── RagTab.tsx          # Tab 2：本地 RAG 混合检索实验室
    │       └── HybridTab.tsx       # Tab 3：端侧生成与端云混合路由
    ├── hooks/
    │   └── useLocalAI.ts           # 薄 React Hook 绑定层
    └── kit/                        # 框架无关 SDK 内核（可独立抽包复用）
        ├── types.ts                # 全局类型定义
        ├── gpuProbe.ts             # WebGPU / WASM SIMD / 存储能力探测
        ├── modelCache.ts           # Cache API & OPFS 缓存统计与清理
        ├── chunker.ts              # 中英文 Markdown 重叠分块器
        ├── privacy.ts              # 端侧敏感实体识别、内存映射脱敏与跨帧 SSE 流式还原
        ├── telemetry.ts            # Token 计量兜底估算与空闲倒计时格式化
        ├── router.ts               # 端云混合路由策略 & OpenAI 兼容 SSE 流式客户端
        ├── client.ts               # 统一管理双 Worker 与生命周期的 LocalAIClient
        └── workers/
            ├── ai.worker.ts        # Transformers.js Embedding + Orama 混合检索引擎
            └── llm.worker.ts       # WebLLM WebWorkerMLCEngineHandler
```

---

## 快速开始

### 环境要求

- **Node.js** `>= 20`
- **pnpm**（推荐）
- 现代桌面或移动端浏览器（推荐最新版 Chrome / Edge / Safari / Firefox，支持 WebGPU 更佳）

### 安装与运行

```bash
# 1. 安装依赖
pnpm install

# 2. 启动本地开发服务器（默认 http://localhost:5173）
pnpm dev

# 3. 类型检查
pnpm run typecheck

# 4. 生产构建与本地预览
pnpm run build
pnpm run preview
```

---

## 工作台使用指南

启动后页面包含三个核心页签，建议按顺序体验：

1. **1. 硬件探测与镜像 / 缓存底座**
   * 检查当前设备是否支持 WebGPU、`shader-f16` 及 `maxBufferSize` 上限。
   * 下载源默认使用 **ModelScope 魔搭（国内直连）**，也可切换官方源或内部 OSS/CDN。
   * 选择轻量 Embedding 模型（如 `Xenova/bge-small-zh-v1.5` 或 `onnx-community/all-MiniLM-L6-v2-ONNX`）并加载，可在页面下方观察 CacheStorage 与 OPFS 占用情况。
2. **2. 本地 RAG 混合检索实验室**
   * 点击「注入 15 篇示例文档」或上传本地 `.md` / `.txt` 文件。索引按模型、来源和修订版本存入 IndexedDB，切回模型可恢复对应索引。旧版快照缺少模型标识，需要重新导入原文。
   * 导入示例后点击「运行对比」。每题的前三条结果中，只有同时匹配预期文档和原文片段才计为命中。可逐题查看三种模式的结果、耗时和总体命中率。
   * 切换 `Hybrid` / `Vector` / `Fulltext` 模式测试中英文检索召回质量与耗时（ms）。
3. **3. 端侧生成与端云混合路由**
   * 从已过滤出的低显存 WebLLM 模型中选择一个加载（默认通过魔搭国内 CDN + GitHub WASM 加速源拉取并缓存到浏览器），同时可一键点击「填入本地模拟云端网关（免 Key 测分流）」或配置真实 DeepSeek / 通义千问 API Key。
   * 路由检查当前问题、最近两轮成功完成的问答和知识库片段。命中敏感规则时只允许本地推理，本地模型缺失或选择强制云端时会显示拦截原因。已拦截、失败和中断的问答只保留在页面记录中。

---

## 工程化注意事项

### 1. 为什么启用 `COOP` + `COEP: credentialless`？
在 [vite.config.ts](./vite.config.ts) 中设置了：
```http
Cross-Origin-Opener-Policy: same-origin
Cross-Origin-Embedder-Policy: credentialless
```
这样既能解锁 `SharedArrayBuffer` 以支持多线程 WASM 降级，又能避免传统 `require-corp` 策略拦截未携带 `CORP` 头的第三方模型镜像响应。

### 2. 国内网络下的模型托管建议
Hugging Face 主站在国内直连容易超时。做团队内网验证或生产化前，建议将验证通过的 ONNX / MLC 权重切片转存到自有对象存储（OSS/CDN），并在界面中选择「自定义 OSS / CDN 地址」填入域名。

### 3. 显存与内存边界
大模型或向量模型会占用大量 GPU Buffer 与 WASM 内存；切换模型或离开 AI 功能模块时，建议调用工作台提供的「释放模型显存 / 卸载并释放 VRAM」按钮以防止标签页崩溃。

---

## 两周+ 探索路线图与封板产物

- **第 1 周**：跑通 `gpuProbe` + 国内镜像模型加载 + OPFS/CacheStorage 持久化 + `Orama` 本地混合检索。
- **第 2 周（`v0.1` 封板）**：跑通 `WebLLM` 本地生成与 `Hybrid Router` 端云分流，结合不同测试设备填写 [docs/benchmark-template.md](./docs/benchmark-template.md) 形成压测数据与 ADR 结论。
- **第 3 周+（可选延伸）**：
  - 将 `src/kit/` 抽离发布为团队内部 NPM 包（如 `@internal/web-ai-kit`），保留 `src/hooks/` 作为框架薄封装；
  - 在 `ai.worker.ts` 中扩展端侧 Whisper 语音转写或图像本地脱敏（OCR / 分割）pipeline；
  - 接入 `wllama` 作为无 WebGPU 环境下纯 CPU 生成的兜底引擎。
