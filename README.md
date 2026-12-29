<p align="center">
  <img src="src-tauri/icons/128x128@2x.png" alt="Vibe Working 三花猫" width="92">
</p>

<h1 align="center">Vibe Working</h1>

<p align="center"><strong>把分散在终端里的 AI 对话，放回它们正在解决的任务下面。</strong></p>

<p align="center">
  <a href="README.en.md">English</a> ·
  <a href="#快速开始">快速开始</a> ·
  <a href="docs/guide.md">使用指南</a> ·
  <a href="CONTRIBUTING.md">参与开发</a>
</p>

<p align="center">
  <a href="https://github.com/jity16/VibeWorking/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/jity16/VibeWorking/actions/workflows/ci.yml/badge.svg"></a>
  <img alt="macOS 13+" src="https://img.shields.io/badge/macOS-13%2B-272727">
  <a href="LICENSE"><img alt="MIT" src="https://img.shields.io/badge/license-MIT-29755e"></a>
</p>

你在一个终端让 Codex 改交互，在另一个终端让 Claude Code 检查键盘导航，Gemini 又给了一份性能分析。第二天回来，你还记得哪几个窗口属于同一个任务吗？

Vibe Working 是一款本地优先的 macOS 工作台。把会话关联到任务后，你可以在同一行下面看进度、读历史对话、回到终端。只想记一条待办时，写下标题按回车就够了。

[![将 Gemini 会话关联到已有任务，展开三条会话并查看 Markdown 原文](docs/media/demo.gif)](https://github.com/jity16/VibeWorking/raw/main/docs/media/sessions.mp4)

**操作演示**　[记待办与手动完成 · 23 秒 MP4](https://github.com/jity16/VibeWorking/raw/main/docs/media/tasks.mp4)　·　[整理多个会话 · 20 秒 MP4](https://github.com/jity16/VibeWorking/raw/main/docs/media/sessions.mp4)　·　[静态截图](docs/workspace.png)

演示使用浏览器预览的示例数据，配有中英文字幕。桌面版首次启动时任务库为空。

## 在工作台里能做什么

| 场景 | 操作 |
| --- | --- |
| 有个想法，暂时不想做 | 按 ⌘N 输入标题，回车保存。⇧Enter 连续录入。需要时再点「交给 Agent」。 |
| 一个项目分散在几个目录 | 绑定代码库、子目录或 Git worktree。每次执行可以单选工作目录。 |
| 同一个任务开了几段对话 | 从在线会话或历史记录点「关联」，勾选一个或多个任务。展开任务直接读对话。 |
| 离开电脑后回来 | 看「需要你处理」和「离开期间」，检查审批、失败、待验收事项及已保存的执行结果。 |
| Agent 发现了后续工作 | 查看建议和来源，决定加入待办或忽略。加入待办不会自动执行。 |

## 快速开始

需要 Git、Node.js 和 pnpm。推荐 Node.js 24 与 pnpm 11.3.0。仓库已提交前后端依赖锁文件。

### 先试浏览器预览

无需 Rust、模型账号或 API Key。安装好 Node.js 后，如果还没有 pnpm，可以运行 `npm install -g pnpm@11.3.0`。

```sh
git clone https://github.com/jity16/VibeWorking.git
cd VibeWorking
pnpm install --frozen-lockfile
pnpm dev
```

打开 [localhost:1420](http://localhost:1420)。可以修改示例、关联会话、阅读 Markdown。浏览器数据留在当前浏览器的 localStorage，和桌面版相互独立。

### 运行 macOS 桌面版

需要 macOS 13 或更新版本、Xcode Command Line Tools 和稳定版 Rust。沿用上面的项目目录，先结束正在运行的 `pnpm dev`，Tauri 会自行启动前端。

```sh
pnpm tauri dev
```

生成本机应用并打开：

```sh
pnpm tauri build
open "src-tauri/target/release/bundle/macos/Vibe Working.app"
```

### 接入本机 Agent

只用待办功能可以跳过这一步。按需安装对应 CLI，先在终端完成登录，再到「设置 → 本地 Agent」检查路径。路径检测不会验证额度或登录状态。

| 工具 | 本机依赖 | 执行方式 |
| --- | --- | --- |
| Codex | `codex`、`tmux` | 通过本地 Unix 套接字连接 app-server，可定位终端 |
| Claude Code | `claude`、`tmux` | 交互式会话，通过 hooks 记录进度 |
| Gemini CLI | `gemini` 及其运行环境 | 单次执行，从标准输入接收任务，读取 JSON 结果 |

## 使用前须知

- **数据与隐私**　应用数据保存在 `~/Library/Application Support/Vibe Working/`。桌面版会读取本机 tmux 窗格、进程信息和 Agent 会话文件。执行任务时，CLI 可能将内容发送给对应模型服务。可选的提示词优化会发送任务及项目上下文。
- **完成判定**　可关闭自动勾选。启用时依据同批 Agent 的成功回报及核验说明，应用不会独立复跑测试。需要亲自验收的工作请保留人工检查。
- **识别边界**　外部实时会话发现依赖 tmux。部分 Codex 会话通过工作目录和启动时间推断。桌面标签由用户填写，不会自动切换 macOS Spaces。
- **分享前检查**　代理密钥保存在 macOS 钥匙串。导出仍可能包含任务、提示词、路径和输出，请勿直接上传备份或私人对话。

[使用指南](docs/guide.md) · [架构与数据流](docs/architecture.md) · [备份与恢复](docs/session-recovery.md) · [反馈问题](https://github.com/jity16/VibeWorking/issues) · [MIT 许可证](LICENSE)
