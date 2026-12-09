# 拾墨 · Markdown Notes

一款本地优先的浏览器笔记工作台。支持 Markdown、分类、置顶、双链、媒体、版本回退、编写热力图，以及 Windows 本地目录单向自动备份。

## 功能

- **默认首页**：近 30 天常用笔记、快速打开、新建入口、最近编辑和近 12 个月编写热力图。
- **命令中心与模板**：按 Ctrl+K 搜索笔记，输入 `>` 执行新建、保存版本、导出、打开回收站或设置；内置日记、会议、阅读和任务模板，自动生成本地日期与结构。
- **基础格式工具栏**：粗体、斜体、一级/二级标题、链接、行内代码、无序列表和引用，保留选中文本并始终写回 Markdown。
- **黑白灰现代界面**：除 Logo 外统一无彩色 UI，采用清晰微软雅黑、紧凑导航和居中阅读宽度；英文提示与代码保留 JetBrains Mono。
- **单页即时渲染**：无需切换编辑/预览模式，在同一文档中直接编辑标题、格式、任务、表格、双链和媒体；代码块提供边界、行号、快速复制和源码编辑，保存格式始终是 Markdown。
- **轻量展示**：默认移除页面/卡片进入动画和背景模糊，使用延迟搜索计算、可见区域渲染、媒体懒加载及按需版本历史。
- **图片与视频**：Ctrl+V 贴图、拖拽或选择本地媒体、HTTPS 视频直链；媒体作为 Blob 持久化。
- **分类与置顶**：每篇笔记一个主分类；支持在指定分类下直接新建、通过笔记快捷菜单移动分类；分类可重命名与删除（侧栏悬停操作或“管理”弹窗），删除分类时笔记自动归入未分类；置顶笔记固定在列表顶部。
- **双向关联**：输入 `[[` 补全笔记；稳定 ID 不受改名影响，并提供出链、反链和断链修复。
- **检索、替换与复制**：中文全局搜索、结果行号定位、页内搜索与替换当前/全部匹配、Ctrl+G 行列跳转、全选及复制完整源文。
- **版本维护**：自动快照、命名版本、逐行差异、只读历史预览和非破坏性回退。
- **应用内回收站**：删除先进入回收站，附件和版本一并保留，可恢复；只有彻底删除或清空回收站才永久清理。
- **备份恢复**：完整 ZIP、单篇 Markdown、本地目录单向自动备份；冲突 ID 重映射并修复引用。
- **个人博客发布**：当前笔记可发布/更新到 GitHub 博客仓库，文章、图片和视频合并为一个提交，由现有 Actions 使用 blog-generator 构建；支持远端冲突确认，Token 仅保存在内存。

## 发布到个人博客

1. 打开 **应用设置 → 个人博客发布**，填写博客仓库（如 `AlphaZx-CJY/blog`）、分支（默认 `main`）和博客公开地址。
2. 输入仅授予目标仓库 **Contents: Read and write** 的 fine-grained PAT。Token 只保存在当前页面内存中，不进入 IndexedDB、备份或日志，刷新后需要重新输入。
3. 在当前笔记工具栏点击 **发布**，确认标题、slug、日期、分类、标签和摘要后提交。再次发布会更新同一远端文章。
4. 应用将 Markdown 和附件转换为一个 Git 提交，推送到博客仓库的 `posts/` 与 `images/posts/`。随后由仓库现有 Actions 调用 `blog-generator` 生成并部署，成功页提供文章、提交和部署链接。

远端同名文章、远端手工修改和并发分支更新都有冲突保护，不会静默覆盖或强制推送。删除笔记不会删除已发布的博客文章。

## Windows 快速开始

### 一键启动

安装 [Node.js](https://nodejs.org/) 后，双击 `start-windows.bat`。首次运行会安装依赖，随后自动打开默认浏览器。

也可以手动执行：

```powershell
npm install
npm run dev -- --open
```

访问 `http://localhost:5173`。推荐使用 Windows 最新版 Edge 或 Chrome；本地目录写入不依赖其他浏览器提供的兼容能力。

### 生产构建

```powershell
npm run build
npm run preview -- --open
```

## 数据保存在哪里

正文、分类、媒体、版本和统计均存储在当前浏览器的 **IndexedDB**。应用没有服务器，也不会把笔记上传到 GitHub。

请注意：

- 刷新不会丢失数据，但清理浏览器站点数据会删除本地内容。
- 域名、协议、端口和 GitHub Pages 仓库路径都是站点来源的一部分。换地址后可能看到另一套空数据，请先备份。
- 不同浏览器、不同设备之间不会自动同步。
- 建议同时保留目录备份或定期导出 ZIP。

## 本地目录自动备份

打开右下角 **应用设置** → **选择备份目录**。授权后，应用在所选位置创建：

```text
MarkdownNotesBackup/
├── manifest.json
├── categories.json
├── activity.json
├── stats.json
├── notes/<noteId>/
│   ├── meta.json
│   ├── note.md
│   └── versions/
└── assets/
```

行为说明：

1. 方向固定为 **应用 → 目录**，不监听、不合并目录里的手工修改。
2. 内容变更后自动增量写入；只有 `manifest.json` 最后提交成功才显示“已同步”。
3. 新浏览器会话可能需要点击“恢复授权”，这是浏览器的安全要求。
4. 删除的已备份内容移入 `_trash/<时间>/`，不会清空所选目录或删除未知文件。
5. 目录备份失败不会影响 IndexedDB 中的原文，状态栏会单独显示错误。
6. “从目录恢复”是显式操作，不会变成持续双向同步。

File System Access API 需要 HTTPS 或 localhost。无法使用目录 API 时，请用完整 ZIP 导入/导出。

## 版本规则

- 编辑前保留基线；连续编辑期间每 5 分钟最多一个自动版本，切换笔记时结束编辑会话。
- Ctrl+S 创建可命名的手动版本。
- 默认保留每篇最近 100 个自动版本，手动版本不自动清理，可在设置中调整。
- 回退前先保存当前状态，再恢复历史标题、正文和分类；不会删除后续历史。
- 历史分类已经删除时，恢复为“未分类”并保留其他内容。

## 快捷键

| 操作 | 快捷键 |
| --- | --- |
| 快速打开笔记 | `Ctrl+K` |
| 全局搜索 | `Ctrl+Shift+F` |
| 页内搜索 | `Ctrl+F` |
| 上一个 / 下一个匹配 | `Shift+Enter` / `Enter` |
| Markdown 源文行号或行列跳转 | `Ctrl+G` |
| 保存命名版本 | `Ctrl+S` |
| 全选当前 Markdown | 编辑器内 `Ctrl+A` |
| 新建笔记 | `Ctrl+Alt+N` |
| 关闭搜索或对话框 | `Esc` |

## 开发与验证

```powershell
npm run typecheck     # TypeScript 严格检查
npm test              # Vitest 单元/数据层测试
npm run build         # 类型检查 + 生产构建
```

真实 Edge 交互验收（先在一个终端运行 `npm run dev`，再在另一个终端执行）：

```powershell
npm run test:e2e
```

也可通过 `E2E_BASE_URL` 验证其他地址：

```powershell
$env:E2E_BASE_URL = "http://127.0.0.1:4173/markdown-notes/"
npm run test:e2e
```

E2E 覆盖黑白灰首页、侧栏/底栏/顶栏对齐、日期位置、卡片与热力图间距、单页即时渲染、中英文字体、自动保存、版本回退、任务与表格直接编辑、媒体 Blob、分类、双链、搜索、跳行、源文复制、置顶、热力图和 390px 移动布局。原生目录选择器通过模拟句柄做自动化测试，真实目录授权仍需在 Edge/Chrome 中人工确认。

## 部署 GitHub Pages

仓库已包含 `.github/workflows/deploy.yml`：

1. 将项目推送到 GitHub，默认分支为 `main`。
2. 打开仓库 **Settings → Pages**。
3. **Build and deployment / Source** 选择 **GitHub Actions**。
4. 推送 `main` 或手动运行 **Deploy Markdown Notes to GitHub Pages** 工作流。
5. 工作流完成后，在 Actions 输出或 Pages 设置中打开站点地址。

项目页地址通常为 `https://<用户名>.github.io/<仓库名>/`。应用使用相对静态资源和 Hash 导航，无需配置服务端重写，也不应将笔记仓库路径误认为数据同步位置。

## 技术栈

React · TypeScript · Vite · CodeMirror 6 · Marked · DOMPurify · Dexie / IndexedDB · JSZip · Playwright
