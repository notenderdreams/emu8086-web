# Agent guide

8086 assembler, emulator and debugger: TypeScript + React, desktop shell in Tauri. Commands, layout and how to
add features: [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md).

## Rules

- Use Bun (`bun`, `bunx`), never npm or npx.
- Before committing: `bun run typecheck` and `bun run test`. For UI changes also `bun run test:e2e`.
- One commit per feature or fix. Commit or push only when asked.
- Behaviour follows EMU8086 4.08. Say when something is assumed and not verified against it.
- Unsupported features must stop with a clear message, never fake a result.
- `fixtures/` and `tests/unit/documentation.sha256.json` are reference data: do not edit or delete them to make
  a test pass.
- Do not change `LICENSE`, copyright lines or third-party notices' terms. The licence forbids public hosting and
  redistribution without permission: do not deploy or publish.
- Never ship the `mcp` feature in a release build.
- Tauri MCP bridge: dev only. `bun run dev` enables it on `127.0.0.1:9223`; connect with `driver_session`. The
  plugin stays pinned to `=0.12.0` (newer versions do not resolve with tauri 2.13), so the version warning on
  connect is expected.
- Check `git status` first: other sessions may be editing this folder. Commit only your own files.
