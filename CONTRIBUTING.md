# Contributing to Vibe Working

Bug reports, interface improvements, documentation and adapter fixtures are welcome. Chinese and English are both fine.

## Reproduce a change

Use Node.js 24 and pnpm 11.3.0. The native application also needs macOS, Xcode Command Line Tools and Rust. See the [quick start](README.en.md#quick-start).

```sh
pnpm install --frozen-lockfile
pnpm test
pnpm build
cargo test --locked --manifest-path src-tauri/Cargo.toml
```

The normal suite uses fixtures and temporary stores. No provider sign-in is required. For an optional local Codex handshake only, run the following command. It starts a local app-server and stops before dispatching a turn.

```sh
cargo test --locked --manifest-path src-tauri/Cargo.toml --test codex_handshake -- --ignored
```

Other ignored tests inspect installed binaries, live tmux panes and local session files. Avoid running all ignored tests on a shared machine.

## Before opening a pull request

- Use a small, focused change and describe the user-visible behavior.
- Include a regression test for state changes or transcript parsing. For UI work, attach a preview screenshot with sample data.
- Keep existing migrations intact. Add a migration and test older backup imports when changing the schema.
- Preserve manual task creation, explicit dispatch and the distinction between terminal activity and completion.
- Never include real transcripts, credentials, screenshots of private projects, databases or raw provider logs. See [Security](SECURITY.md).

For a bug, include reproduction steps, expected and observed results, architecture, macOS version and relevant CLI versions. For a new integration, describe how it identifies a session and which actions it can verify.
