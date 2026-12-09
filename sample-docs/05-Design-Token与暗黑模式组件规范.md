# Design Token 与暗黑模式组件规范

## 1. 三层语义化 Token 命名体系
前端样式禁止直接书写裸 HEX / RGB 色值（如 `#161e2e`），必须引用语义化 CSS Custom Properties：
- **基础层（Primitive）**：定义色板刻度（如 `--blue-500`、`--slate-900`），仅在主题定义文件内部可见；
- **语义层（Semantic）**：按界面职责命名，包括背景层级（`--bg`、`--bg-elevated`、`--bg-card`）、边框（`--border`、`--border-strong`）、文字（`--text`、`--text-muted`）与状态语义色（`--success`、`--warn`、`--danger`）；
- **组件层（Component）**：仅在复杂复合组件（如代码高亮编辑器、流式消息气泡）确需特殊微调时基于语义层派生。

## 2. 无障碍对比度与零闪烁主题切换
1. 正文文本与卡片背景的对比度在亮色与暗色双模式下均须达到 **WCAG AA 标准（`>= 4.5:1`）**，次要说明文字不得低于 `3.2:1`。
2. 为防止页面刷新瞬间出现“白光刺眼闪烁（FOUC）”，必须在 `index.html` 的 `<head>` 内置一段小于 1KB 的同步内联脚本，在首帧绘制前读取 `localStorage` 中的主题偏好并挂载 `data-theme="dark"` 属性。
