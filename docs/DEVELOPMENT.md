# Development

## Requirements

- [Bun](https://bun.sh): package manager and script runner
- Node.js 22.12 or newer (CI uses the version in `.node-version`)
- Rust 1.92 or newer, for the desktop app
- macOS: Xcode Command Line Tools. Linux: `libwebkit2gtk-4.1-dev libappindicator3-dev librsvg2-dev patchelf`.
  Windows: see the [Tauri prerequisites](https://tauri.app/start/prerequisites/).

## Commands

| Command | Does |
|---|---|
| `bun install` | install dependencies |
| `bun run dev` | desktop app with live reload and the automation bridge (see below) |
| `bun run build` | desktop installer in `src-tauri/target/release/bundle/` |
| `bun run tauri build --bundles app` | macOS `.app` only |
| `bun run vite:dev` | web version at http://localhost:5173 |
| `bun run vite:build` | typecheck and web build in `dist/` |
| `bun run typecheck` | TypeScript only |
| `bun run test` | unit and integration tests (Vitest) |
| `bunx vitest run tests/integration/files.test.ts` | one test file |
| `bun run test:e2e` | browser tests (Playwright, Chromium and Firefox) |
| `bun run test:conformance` | 8088 hardware tests; downloads about 730 MB to `.cache/` |

Install the Playwright browsers once with `bunx playwright install chromium firefox`.

## Releases and auto-update

Installed apps read `latest.json` from the newest published GitHub release of the repository named in
`plugins.updater.endpoints` (`src-tauri/tauri.conf.json`). They check at start-up and from help → check for an
update, and only accept files signed with your key. Publishing builds needs the permission in LICENSE section 5(b).

Once:

1. `bunx tauri signer generate -w ~/.tauri/emu8086.key` and choose a password. Back both up: without them,
   installed apps can never be updated again.
2. Put the contents of `~/.tauri/emu8086.key.pub` into `plugins.updater.pubkey` and commit it.
3. `gh secret set TAURI_SIGNING_PRIVATE_KEY < ~/.tauri/emu8086.key`
4. `gh secret set TAURI_SIGNING_PRIVATE_KEY_PASSWORD` (asks for the value).

Each release:

1. Raise `version` in `package.json` and commit.
2. `git tag v<version> && git push origin v<version>`. The workflow builds a draft release.
3. Publish the draft on GitHub. Drafts and pre-releases are not offered to installed apps.

Copies installed before the updater was added must be reinstalled by hand once. `bun run build` makes no update
files and needs no key.

## Automation bridge

`bun run dev` enables the `mcp` Cargo feature and reads `src-tauri/tauri.mcp.conf.json` and
`src-tauri/mcp-capability.json`. The bridge listens on 127.0.0.1 and lets a local tool drive the app. Release
builds refuse to compile with it. Without those two files, use `bun run tauri dev`.

## Layout

| Path | Contents |
|---|---|
| `src/assembler/` | lexer, operand parser, multi-pass encoder |
| `src/cpu/` | 8086 interpreter, memory with write journal, disassembler |
| `src/dos/` | BIOS and DOS services, loaders, virtual disk |
| `src/devices/vga/` | 80×25 text mode |
| `src/debug/` | `Machine` (step and step back, device ports), run scheduler |
| `src/ui/` | React windows; `desktop.ts` is the Tauri integration |
| `src-tauri/` | desktop shell (Rust) |
| `tests/` | unit, integration, e2e, conformance |
| `fixtures/` | test programs and EMU8086 reference output; do not edit |

## Adding things

- **Directive or instruction:** `src/assembler/`, with a test in `tests/`.
- **DOS or BIOS service:** `src/dos/environment.ts`. Replace values in `state`, never mutate them, or step back
  breaks.
- **Virtual device:** port handlers and a field listed in `DEVICE_KEYS` in `src/debug/machine.ts`; a window in
  `src/ui/windows/ToolWindows.tsx`, registered in `store.ts`, `App.tsx` and the emulator menu; and the
  `#start=` name in the assembler.
- Update `docs/SUPPORT_MATRIX.md`.

## Release

Pushing a tag `vX.Y.Z` that matches `package.json` runs `.github/workflows/release.yml`, which builds macOS,
Linux and Windows installers into a **draft** release. Publishing it distributes the software: read section 5 of
[LICENSE](../LICENSE) first. The macOS build is only ad-hoc signed.

The desktop binary also contains Rust crates whose notices are **not** yet collected into `LICENSES.txt` (see
[third-party notices](THIRD_PARTY_NOTICES.md)). Do that before giving a build to anyone.
