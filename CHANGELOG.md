# 更新日志 (Changelog)

本项目遵循语义化版本规范记录所有重要变更。

## [v1.0.5] - 2026-12-23

### 🛡️ 修复流式回复触发 React ErrorBoundary 崩溃（`Something went wrong!`）
- **零破坏式独立贴纸渲染**：彻底移除对 React 宿主 `<p>` 节点的 `el.replaceChildren(...)` 操作，改为通过 `.ag-meme-host-standalone` 隐藏原生文本并追加受控 `<span class="ag-standalone-bubble-meme" data-ag-meme-injected="true">`，保留 React 全部原始 `Text` 节点引用，彻底杜绝回复结束协调时抛出 `NotFoundError: removeChild`。
- **零破坏式行内图文混排**：彻底移除 `replaceChild(frag, textNode)`，改为原地保留 React 原始 `Text` 节点（仅更新其前缀 `nodeValue`）并在其后方维护带 `data-ag-meme-injected="true"` 标记的贴纸与文本节点，且 `MutationObserver` 自动忽略自身注入节点。

---

## [v1.0.4] - 2026-12-23

### 🐛 Antigravity 2.43.0+ 助手回复与流式渲染修复
- **修复助手回复表情无法渲染**：新版 Antigravity 助手 Markdown 段落类名变更导致旧选择器（`.prose p`、`[class*="markdown"] p`）失效。现放宽匹配至 `.whitespace-pre-wrap, p, li, blockquote` 并增加非标准容器行内替换兜底，同时严格排除 `code` / `pre`、输入框与弹窗区域。
- **支持流式输出实时渲染**：为 `MutationObserver` 开启 `characterData: true` 并捕获新增 `TEXT_NODE`，同时移除 `dataset.agMemeRendered` 永久锁，解决助手流式逐字输出 `[表情: xxx]` 时无法实时转为贴纸的问题。
- **底栏按钮排版对齐**：优化表情按钮在底栏水平 flex 工具条中的挂载位置，并统一为 `16px` 图标尺寸。

---

## [v1.0.3] - 2026-12-22

### 🐛 Antigravity 2.42.0+ 架构兼容修复
- **兼容 `WebContentsView` (`hubContents`)**：Antigravity `2.42.0` 起主界面由传统 `BrowserWindow.webContents` 迁移至 `BaseWindow` + `WebContentsView` (`hubContents`)，导致旧版 `win.webContents.on('dom-ready', ...)` 注入 Hook 失效、表情包抽屉无法加载。
- **修复 2.42.0 底栏按钮挂载选择器失效**：旧版写死 `button[aria-label="Add context"]` 在 2.42.0 输入栏中已变更，现升级为多级锚点探测（`Add context` → `button[data-testid="model-selector-trigger"]` → `.agy-composer-footer` / `[data-testid="agent-input-box"]` 首按钮），并为输入框编辑器增加 `[contenteditable="true"]` 兜底与 `-webkit-app-region: no-drag`。
- **新增零依赖 Hook 修补器 `patch-hook.cjs`**：自动检测并升级 `app.asar` 内 `dist/utils.js` 的 `custom-theme` 注入 Hook，优先绑定 `hubContents` 并回退兼容旧版 `win.webContents`，内置原版 `app.asar` 自动备份、语法校验 (`node --check`) 与 `--check` / `--dry-run` / `--uninstall` 支持。
- **升级 `install.ps1`**：写入 `custom-theme/current.js` 后自动校验并升级 `app.asar` 注入 Hook；若客户端正在运行占用文件，会给出清晰的退出重试提示。

---

## [v1.0.2] - 2026-11-23

### 🛡️ 稳定性与安全性重构
- **安装/卸载自动备份与回滚**：`install.ps1` 与 `uninstall.ps1` 在修改 `current.js` 前自动生成 `.bak.<时间戳>` 备份文件，写入异常时自动回滚还原，避免损坏宿主客户端启动文件。
- **图片压缩与存储升级**：自定义导入图片自动经 Canvas 缩放至最大 `160px` 并压缩为 WebP，同时将图库存储升级为 **IndexedDB**（首次启动自动迁移并清理旧版 `localStorage` 数据），彻底告别 5MB 容量上限溢出。
- **导入边界容错**：修复选中包含非图片文件或损坏图片时 `loaded === files.length` 导致导入挂起的边界 Bug，改用预过滤 + `Promise.allSettled` 容错处理。
- **DOM 增量扫描**：移除每秒全量轮询 `setInterval`，改为 `MutationObserver` + `requestAnimationFrame` 仅针对新增 DOM 子树增量渲染。
- **安全 DOM 构建**：移除卡片渲染、空状态和图文混排中的 `innerHTML` 字符串拼接，改用 `document.createElement`、`textContent` 及 `TreeWalker` 文本节点替换，消除文件名 XSS 风险。

### 📦 工程化完善
- 新增标准 MIT `LICENSE` 与 `requirements.txt`（`Pillow>=10.0.0`）。
- 统一同步 `package.json`、`build.py` 打包头注释与 `CHANGELOG.md` 版本号至 `v1.0.2`。
- 更新 `README.md`，嵌入 `picker_preview.png` / `sticker_preview.png` 预览图并补充文本标记渲染与客户端注入原理说明。

---

## [v1.0.1] - 2026-11-23

### ✨ 功能与体验优化
- **用户发送表情尺寸重构**：
  - 单张纯表情消息：从 `108px` 调整为 **`120px × 120px`** 高清无框贴纸；
  - 连续多张纯表情消息：不再误判为行内小表情，自动横向排列为 **`96px × 96px`** 贴纸组；
  - 图文混排消息：行内表情从 `26px` 放大至 **`52px × 52px`**（支持居中对齐与柔和投影），二次元大头贴细节清晰可读。
- **助手回复表情精准识别（`.ag-chat-sticker`）**：
  - 放弃脆弱的全局 `.group\/media` CSS 转义匹配，改为在 `renderChatMemes()` 中通过 DOM 扫描 `[class*="group/media"]` 并比对 `img[alt]`（匹配预设图库、自定义收藏及 `表情:` / `meme:` / `sticker:` 前缀）动态挂载 `.ag-chat-sticker` 类名；
  - 彻底兼容实际 DOM 中 `.group/media` 与 `<img>` 之间的多层 `div` 嵌套，同时**完全避免普通技术截图、图表被误缩成 140px**；
  - 贴纸容器去除多余边框/阴影与底部冗余说明，图片悬浮操作按钮默认隐藏、悬停时浮现。

### 🐛 Bug 修复与安装迁移
- 修复旧版模板字符串内 `.group\/media` 反斜杠转义丢失导致整段贴纸尺寸 CSS 被浏览器忽略的问题。
- 升级 `install.ps1` 与 `uninstall.ps1`：自动检测并清理历史遗留的 `CASEY MEME INJECTOR` 注入块，避免新旧脚本冲突（`__antigravityMemeSystemLoaded` 抢占拦截）导致更新不生效。

---

## [v1.0.0] - 2026-11-23

### 🎉 首次发布
- 发布完全解耦、中立化的 Google Antigravity 原生表情包抽屉插件；
- 支持底栏微笑触发按钮、5 列紧凑网格布局、实时关键词搜索、本地图片导入至「我的收藏」（`localStorage` 本地存储）；
- 提供一键压缩打包脚本 `build.py` 及 Windows 一键安装/卸载脚本 `install.bat` / `uninstall.bat`。
