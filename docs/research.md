# Integration references

These are starting points for contributors changing an adapter. CLI flags, event schemas and local storage formats can vary by installed version.

- [Codex app-server](https://developers.openai.com/codex/app-server/) covers the handshake, thread lifecycle and turn events. Compare the schema with the RPC calls in `agents.rs`.
- [Claude Code hooks](https://code.claude.com/docs/en/hooks) describes lifecycle payloads. Check the event name and final assistant message before treating a turn as complete.
- [Gemini CLI headless mode](https://geminicli.com/docs/cli/headless/) covers standard input, JSON responses and exit status.
- [tmux documentation](https://github.com/tmux/tmux/wiki) explains sessions, windows, panes and attached clients. Pane output is observational.
- [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/) lists platform build requirements.

Use synthetic transcripts for parser tests. Provider storage is an implementation detail and can change independently of a public API.
