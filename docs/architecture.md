# Architecture

The desktop app has one React workbench and one Rust backend. The browser preview replaces the Tauri bridge with a separate localStorage implementation.

```mermaid
flowchart LR
  UI[React workbench] --> B[bridge.ts]
  B -->|Browser| P[Preview store]
  B -->|Desktop| C[Tauri commands]
  C --> D[(SQLite)]
  C --> S[Discovery and history]
  C --> A[Agent manager]
  C --> O[Optional optimizer]
  O --> K[macOS Keychain]
  A --> X[Codex app-server]
  A --> Y[Claude Code hooks]
  A --> Z[Gemini CLI]
  A --> D
```

## Where changes belong

| Concern | Entry points |
| --- | --- |
| Task list, editing and delegation | `src/App.tsx`, `src/components/Create.tsx`, `src/components/Inspector.tsx` |
| Session identity and links | `src/lib/organize.ts`, `src-tauri/src/links.rs` |
| Provider history and live discovery | `history.rs`, `sessions.rs`, `discovery.rs`, `terminal.rs` under `src-tauri/src/` |
| Dispatch and events | `agents.rs`, `gemini.rs`, `state.rs`, `retry.rs` |
| Completion and proposals | `followup.rs`, `src/components/Followup.tsx` |
| Schema and backups | `db.rs`, `persistence.rs`, `migrations/` |

## Identity and state

A project has a primary directory and optional additional roots. A task belongs to a project. The same conversation can be referenced by multiple tasks within that project through `task_links`. Removing a reference preserves the transcript. The original task of a managed run is separate from editable references.

A managed session records its own ID and, when available, a provider ID. A live pane identifies a terminal. External Codex thread matching uses the working directory and a narrow time window around process start. A unique match can still be wrong after a resume. Without a provider ID the UI can use a process instance, which does not survive a restart.

A run snapshots the working directory and the delivered prompt, including the run-specific reporting instruction. SQLite keeps draft prompts separate from adopted versions. Execution status, connectivity, control mode and attention are separate dimensions. A pane repaint alone cannot prove completion.

## Process boundaries

- Codex uses JSON-RPC over a Unix-domain WebSocket. A tmux client opens the thread in a terminal.
- Claude Code receives the prompt as an argument. Per-run hooks write JSONL events under the application support directory. Arguments may be visible to other local process-inspection tools.
- Gemini CLI receives input on stdin and returns JSON. The optional manual desktop handoff uses the clipboard and creates no managed run.
- The optional optimizer supports Responses and Chat Completions. Its configured key is stored in macOS Keychain. CLI authentication belongs to each provider.

## Completion

A managed batch groups overlapping runs of one task. The app checks the final report identifier, provider outcome, completion flag, evidence and manual-review setting. Evidence is text supplied by an agent. The app cannot verify that a reported test actually ran. Pending suggestions are separate from tasks until accepted. No suggestion executes itself.

See [Recovery](session-recovery.md) and [test coverage](requirements.md).
