<p align="center"><img src="src-tauri/icons/128x128@2x.png" alt="Vibe Working calico cat" width="92"></p>
<h1 align="center">Vibe Working</h1>
<p align="center"><strong>Keep coding agent conversations with the tasks they belong to.</strong></p>
<p align="center"><a href="README.md">简体中文</a> · <a href="#quick-start">Quick start</a> · <a href="CONTRIBUTING.md">Contributing</a> · <a href="LICENSE">MIT</a></p>

Codex is implementing a change, Claude Code is reviewing keyboard navigation, and Gemini has a performance comparison. Link the three conversations to one task and pick up the work tomorrow without hunting for terminal windows.

Vibe Working is a local-first macOS app. The interface is currently in Simplified Chinese. A task can stay a personal to-do for its entire lifetime.

[![Linking a session, reviewing three conversations and switching between Markdown and source](docs/media/demo.gif)](https://github.com/jity16/VibeWorking/raw/main/docs/media/sessions.mp4)

[Capture and complete a task · 23s MP4](https://github.com/jity16/VibeWorking/raw/main/docs/media/tasks.mp4) · [Organize sessions · 20s MP4](https://github.com/jity16/VibeWorking/raw/main/docs/media/sessions.mp4) · [Screenshot](docs/workspace.png)

Both silent videos use the browser preview with sample data and English and Chinese captions. A new desktop database starts empty.

## Quick start

Use Git, Node.js 24 and pnpm 11.3.0. If necessary, install pnpm with `npm install -g pnpm@11.3.0`.

```sh
git clone https://github.com/jity16/VibeWorking.git
cd VibeWorking
pnpm install --frozen-lockfile
pnpm dev
```

Open [localhost:1420](http://localhost:1420). The editable preview uses browser localStorage, has no access to the desktop database and needs no credentials.

For the desktop app, use macOS 13+, Xcode Command Line Tools and stable Rust. Stop the standalone preview first. Run `pnpm tauri dev` to develop or build the app locally:

```sh
pnpm tauri build
open "src-tauri/target/release/bundle/macos/Vibe Working.app"
```

## A first project

1. Create a project with **新建项目**. Use **工作区** to bind additional folders or Git worktrees and select a default.
2. Press ⌘N, enter a title and press Enter. Shift+Enter keeps the form open. Use **交给 Agent** only when you want to delegate.
3. Use **关联** to link a session to tasks in its project. Open **会话记录** to read Markdown, search loaded messages or copy the source. Clicking a live pane shows a snapshot. The terminal icon focuses it.
4. Check **需要你处理** for approvals and reviews. **离开期间** lists saved outcomes. Accepting a proposed follow-up creates a to-do without launching an agent.

### Optional local tools

Sign in to each CLI separately. **设置 → 本地 Agent** checks executable paths only.

| Provider | Dependencies | How it runs |
| --- | --- | --- |
| Codex | `codex`, `tmux` | Local app-server over a Unix socket, with a terminal client |
| Claude Code | `claude`, `tmux` | Interactive session with progress hooks |
| Gemini CLI | `gemini` and its runtime | A single headless turn with stdin and JSON output |

## Privacy and limits

The desktop app reads local process metadata, tmux panes and provider transcripts. External live discovery requires tmux. Some Codex thread matches rely on directory and process start time. Desktop labels are manual. The app does not switch macOS Spaces.

The SQLite store is under `~/Library/Application Support/Vibe Working/`. Running a CLI can send project content to its provider. Optional prompt optimization sends your request and project context to your configured endpoint. Proxy keys use macOS Keychain. Backups can contain sensitive prompts, paths and output. Keep them private.

Automatic completion relies on successful reports with evidence from all managed runs in a batch. The app does not independently verify the evidence. Disable automatic completion when you want to review the result yourself.

[Architecture](docs/architecture.md) · [Backup and recovery](docs/session-recovery.md) · [Report an issue](https://github.com/jity16/VibeWorking/issues) · [License](LICENSE)
