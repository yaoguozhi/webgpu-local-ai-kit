# 生成式 UI（Generative UI）与 AG-UI 流式交互开发规范

## 1. 传输层与表现层解耦原则
在构建 AI-Native 工作台时，严禁让大模型直接吐出未经消毒的原始 HTML/JS 字符串插入页面（极易引发 XSS 与样式崩坏）。架构上必须拆分为两层：
- **事件流传输层（AG-UI 协议思路）**：通过单一 SSE 流统一承载文本增量（`TEXT_MESSAGE_CONTENT`）、工具调用参数流（`TOOL_CALL_ARGS`）以及前端状态增量补丁（`STATE_DELTA`）；
- **受控组件表现层（Component Registry）**：前端维护一份严格受 Zod Schema 校验的白名单组件注册表（如 `MetricSummaryCard`、`ApprovalConfirmForm`、`InteractiveChart`、`DiffPreviewCard`）。模型仅输出组件名与结构化 JSON Props，由前端安全渲染。

## 2. Human-in-the-Loop（高危动作人工确认拦截）
凡涉及写库、删除资源、发版部署、外发邮件或扣费的 Agent 工具调用，前端必须实施**挂起拦截机制**：
1. 服务端流下发 `interrupt` 待确认事件，前端立即在对话流内嵌渲染一张可编辑参数的「操作确认卡片」；
2. 用户核对（或微调表单参数）并点击「批准执行」后，前端携带确认签名回传恢复流；若用户点击「拒绝」，则向模型注入取消反馈并安全终止后续副作用。
