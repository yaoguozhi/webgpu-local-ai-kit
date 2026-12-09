# 跨端桌面应用 Tauri 2 打包与自动更新指南

## 1. 为什么新工具类桌面端优先选 Tauri 2
相比传统内嵌完整 Chromium + Node.js 的 Electron 方案（安装包动辄 `90 MB+`、空载内存 `250 MB+`），Tauri 2 直接复用操作系统原生 WebView（macOS `WKWebView`、Windows `WebView2`）：
- 安装包体积可压缩至 **`5 MB ~ 12 MB`**；
- Rust 后端与前端通过强类型 IPC Command 通信，天然支持本地文件系统高速扫描、系统托盘驻留及端侧 `wgpu` / `llama.cpp` 原生推理扩展。

## 2. 最小权限（Capabilities）安全红线
严禁在 `src-tauri/capabilities/default.json` 中通配开启全盘读写（`fs:allow-all`）或任意 Shell 执行权限！
- 本地知识库桌面版仅允许访问应用专属数据目录（`$APPDATA`）以及用户通过原生文件选择框（File Dialog）显式授权的目录句柄；
- 所有暴露给前端的 `#[tauri::command]` 必须校验路径规范化（防止 `../` 目录穿越）。

## 3. 双端签名与增量热更新规范
1. **macOS 发版**：必须使用 Apple Developer ID Application 证书签名并通过 `xcrun notarytool` 公证（Notarization），否则用户双击会弹出“无法验证开发者”拦截；
2. **自动更新（Updater）**：启用 `tauri-plugin-updater` 强制校验 Ed25519 公钥签名，静态资源或前端小迭代优先下发签名校验后的增量包。
