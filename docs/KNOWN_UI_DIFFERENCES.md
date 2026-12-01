# Known differences from EMU8086 and limitations

> Part of **emu8086-web**, the free online 8086 assembler, emulator and debugger: [open the live emulator](https://emu8086.sergiulefter.com/) · [README and FAQ](../README.md) · [architecture](ARCHITECTURE.md) · [support matrix](SUPPORT_MATRIX.md) · [known differences](KNOWN_UI_DIFFERENCES.md) · [verification report](VERIFICATION_REPORT.md)

emu8086-web reproduces the EMU8086 4.08 classroom workflow. It is not a byte-for-byte clone. This file lists
every known difference. "Not supported" always means the control is greyed out, or the action stops with an
explicit message. Nothing is faked.

## Deliberate differences
- **Host**: the application runs in a browser tab. The task bar at the bottom is an addition: in-page windows need
  somewhere to restore minimised windows from, and it also offers cascade, tile and reset layout.
- **Editor close button** minimises the editor instead of quitting, because the editor is the main window.
- **Comment/uncomment block** use Ctrl+Alt+Q / Ctrl+Alt+W. Browsers reserve Ctrl+W (close tab) and, on Linux,
  Ctrl+Q (quit).
- **F11**: some browsers use it for full screen before the page sees it. In that case use view → log and
  debug.exe emulation.
- **reload** assembles the current editor source again and restarts it. EMU8086 reloads the executable file from disk, which after a recompile amounts to the same thing.
  If the new source has errors, the old program is not run.
- **Break points**: several break points can be set. EMU8086 4.08 keeps a single one.
- **Emulator status line** (ready / running / waiting for keyboard input) at the bottom of the emulator window is
  an addition. It replaces EMU8086's separate "waiting for input" panel.
- **Keyboard buffer indicator** shows `n/15`, the real BIOS ring-buffer capacity. EMU8086 shows `n/16`.
- **Examples**: the example set is original (hello, add/subtract, sum, compare, bases, palindrome, simple i/o, video
  memory). EMU8086's own examples are proprietary and are not bundled, and there are no device examples.
- **Icons and artwork** are original drawings in the same spirit. EMU8086 icons are not copied.
- **Options dialog** offers step delay, instruction limit per run, auto-show screen, screen font and window layout.
  It does not offer EMU8086's editor colour and font customisation.
- **Help**: F1, the help button and help → documentation and tutorials open EMU8086 4.08's own HTML
  documentation at `/documentation/` in a separate browser tab. The notice frame and individual help pages show
  the copyright notice and emu8086.com link. On the live site, Cloudflare serves the pages without the `.html`
  extension (`/documentation/help`). Because the documentation describes EMU8086 itself, some of what it covers is
  not available here: see this file and `SUPPORT_MATRIX.md`. help → check for an update only reports that the web
  version is always current. `.RADIX` and `#MEM` use source directives and the existing editor/emulator views;
  no feature-specific controls have been added. See `research/EMU8086_DIRECTIVE_UI_RESEARCH.md`.
- **Menus** list the same items as EMU8086 4.08. Items that cannot work in a browser are greyed out with a tooltip:
  keystroke macros, fasm, set output directory, the stepper motor, robot and VGA state devices, and the virtual
  floppy items. The file menu has no
  recent-files list and no exit item.
- **Fonts**: IBM VGA 8×14 stands in for the Windows "Terminal" font, and IBM VGA 9×16 is used for the screen
  (int10h.org, CC BY-SA 4.0). UI text uses Segoe UI or Tahoma when installed, otherwise a sans-serif fallback
  such as DejaVu Sans on Linux.

## Not supported yet (greyed out, or an explicit message)
- EXE output (`.MODEL` and `SEGMENT` programs run as one 64 KB segment, with no separate data or stack segment), `#fasm#`, `DQ`/`DT`, the `LABEL` directive,
  FPU instructions.
- INCLUDE can open only the bundled `emu8086.inc`: a browser has no folders, so your own include files are reported
  as not found. Macro error messages are worded differently from EMU8086's but appear on the same line.
- Graphics video modes (INT 10h AH=00h with AL=13h), pixel services, mouse (INT 33h), disk services (INT 13h),
  folder and other file functions (INT 21h 39h–3Bh, 43h–57h), printer (INT 17h, INT 21h/05h).
- The stepper motor, robot and VGA state devices, virtual floppy drives, external debug.exe or command prompt, stop on condition, ALU and FPU
  windows, saving/loading emulator state, command-line parameters, recent-file lists, check for update.
- Hardware interrupts (timer, keyboard IRQ). Programs read the keyboard through INT 16h or INT 21h, whose
  buffer is filled from the emulator screen.

## Behaviour notes
- Single-stepping follows EMU8086 4.08 step for step (recorded from its debug.exe emulation, see
  `fixtures/traces`): a prefix such as `REPE` or `ES:` is its own step, and a REP string instruction does one
  iteration per step. Registers and flags, including the ones the 8086 leaves undefined, match at every recorded
  step. Three display bugs of EMU8086's debug log are deliberately not copied, because the program runs the same:
  - right after an INT returns, short-jump targets are shown 100h too high (`JMP 020Ah` for a jump to 010Ah);
  - the value note of `[BX + DI] + disp16` uses a wrong address;
  - that note says `DS:` for `[BP]` operands. We write `DS:` too, but read the value from SS like the CPU.
- `IN` from a port without a device reads 0, as in EMU8086.
- `#MEM` source directives are honored for BIN/boot programs. External `.binf` sidecars are not imported or
  exported, so open the original `.asm` source to retain its memory presets. COM use is rejected explicitly.
- `CX` holds the program size when a COM program starts. This follows 4.08 screenshots; there is no explicit
  documentation for it.
- At startup and after INT 10h AH=00h (set video mode), video memory holds NUL characters with attribute `07h`, as in
  EMU8086 4.08: untouched cells read `00 07`.
- Attribute bit 7 means a bright background. Blinking is not emulated, as in EMU8086.
- Step Back does not undo external events: keys typed, *clear screen*, or edits made in the register, memory,
  flags and variables windows. History holds 50 000 steps.
- Each Run is limited to 5 000 000 instructions by default (configurable in options, or unlimited). EMU8086 has no
  such limit; the limit keeps runaway loops from running indefinitely.
- Window positions are not pixel-identical to EMU8086. Default sizes are chosen for 1366×768 and 1440×900.
