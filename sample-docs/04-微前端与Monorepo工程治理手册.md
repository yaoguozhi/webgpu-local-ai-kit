# 微前端与 Monorepo 工程治理手册

## 1. 仓库目录拓扑约定
团队统一采用 `pnpm workspace + Turborepo` 管理多包工程，顶层目录职责固定：
- `apps/*`：独立可部署的业务应用（宿主工作台、管理后台、独立预览站）；
- `packages/ui`：基于统一 Design Token 的无业务逻辑基础组件库；
- `packages/ai-kit`：框架无关的端侧推理、混合路由与本地检索 SDK（禁止反向依赖 `react` 或业务路由）；
- `packages/shared-types`：前后端共享 Zod Schema 与 OpenAPI 自动生成的接口契约类型。

## 2. 依赖隔离与版本锁死原则
1. **禁止幽灵依赖**：保持 pnpm 默认严格 `node_modules` 符号链接结构，严禁配置 `shamefully-hoist=true`。
2. **核心运行时单例**：通过根 `package.json` 的 `pnpm.overrides` 强制锁定 `react`、`react-dom` 与 `typescript` 版本，避免多实例导致 Hooks 上下文报错。
3. **单向依赖流**：仅允许 `apps/* -> packages/*`，严禁 `packages/*` 之间出现环形依赖；CI 中由 `madge --circular` 每日定时巡检。
