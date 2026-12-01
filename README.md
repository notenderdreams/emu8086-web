# emu8086

An Intel 8086 assembler, emulator and debugger in the style of the classic **EMU8086**, as a small desktop app
(Tauri) that also builds as a web page. It is an independent implementation, not affiliated with the original
EMU8086, and is built on [emu8086-web](https://github.com/sergiulefter/emu8086-web) by Sergiu Lefter.

![The emulator after six single steps of a program that writes "H" to video memory](docs/screenshots/02-professor-H-stepped.png)

## Quick start

Needs [Bun](https://bun.sh), Node.js 22.12 or newer, and Rust (desktop app only).

```bash
bun install
bun run build        # desktop installer in src-tauri/target/release/bundle/
bun run vite:dev     # or run it in a browser at http://localhost:5173
```

All commands: [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md).

## Features

- Every 8086 instruction, checked against hardware test data ([verification report](docs/VERIFICATION_REPORT.md))
- Editor with syntax highlighting, find/replace, bookmarks and errors with line and column
- COM, BIN and boot programs; macros and `INCLUDE 'emu8086.inc'`; `.MODEL`/`.DATA`/`.CODE`,
  `.STARTUP`/`.EXIT` and `SEGMENT`/`ENDS`
- Single step, step over, step back, run with delay, break points, run until
- Registers, flags, memory, stack and variables, all editable
- 80×25 colour text screen, DOS/BIOS interrupts, `INT 21h` file services (`3Ch`-`42h`)
- Virtual devices: traffic lights, LED display, printer, thermometer, simple I/O
- Desktop app: native open/save dialogs, and a virtual disk kept in a real folder

## Using it

1. Type or paste a program. Templates are under **new**, samples under **examples**.
2. Press **emulate** (F5) to assemble and load it.
3. Use **single step** (F8), **step back** (F6) and **run** (F9).

| Key | Action | Key | Action |
|---|---|---|---|
| F5 | compile and load in emulator | F9 | run / stop |
| F8 | single step | Shift+F8 | step over |
| F6 | step back | Ctrl+F8 | run until selected line |
| F4 | reload | F7 | show current instruction |
| F11 | debug log | F1 | EMU8086 documentation |

## Limitations

- No EXE files. `.MODEL` and `SEGMENT` programs share one 64 KB segment, so segment registers and addresses
  differ from EMU8086.
- No graphics modes, mouse, folder functions, stepper motor or robot.
- In the browser, files written by a program are lost on reload.
- Tested on macOS (desktop build). The Windows and Linux builds from CI have not been tried.

Details: [support matrix](docs/SUPPORT_MATRIX.md) and [known differences](docs/KNOWN_UI_DIFFERENCES.md).

## Documentation

- [Development, build and release](docs/DEVELOPMENT.md)
- [Architecture](docs/ARCHITECTURE.md) and [decision records](docs/adr/)
- [Support matrix](docs/SUPPORT_MATRIX.md), [known differences](docs/KNOWN_UI_DIFFERENCES.md)
- [Third-party notices](docs/THIRD_PARTY_NOTICES.md)
- [Changelog](CHANGELOG.md)

## License

The **emu8086-web Source-Available License v1.0** covers original material for which Sergiu Lefter controls
licensing rights. See [LICENSE](LICENSE); the following is a summary, and the licence text prevails.

- You may run, modify and self-host it for private use, including for an enrolled class or a defined team.
- Public hosting, selling, or redistributing copies (including desktop installers) beyond those permissions
  needs prior written permission.
- Versions up to **v1.3.5** (`d9f77b90500ae3ea8fad795499fffcb4568fced4`) remain available under
  [MIT](https://github.com/sergiulefter/emu8086-web/blob/d9f77b90500ae3ea8fad795499fffcb4568fced4/LICENSE).
- Contributions to the original project follow its [contribution terms](CONTRIBUTING.md).

EMU8086's documentation and macro library, the CC BY-SA 4.0 fonts and the dependencies keep their own terms:
see the [third-party notices](docs/THIRD_PARTY_NOTICES.md).
