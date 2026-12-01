/**
 * The emulated machine: memory + CPU + DOS environment + debugger state.
 *
 * `step()` is atomic: it executes exactly one instruction, journals every
 * memory write (address, previous byte) and snapshots registers and service
 * state, so `stepBack()` restores the exact previous machine state
 * (docs/adr/ADR-005-step-back.md).
 */
import { CPU, CpuFault, CS, IF, ROM_SEGMENT } from '../cpu/cpu';
import { Memory, physical } from '../cpu/memory';
import { disassemble, type Disassembled } from '../cpu/disasm';
import type { AssembleResult, SourceMapEntry } from '../assembler/types';
import {
  BIN_LOAD_SEGMENT, COM_LOAD_SEGMENT, DosEnvironment, type ServiceState, type StopEvent,
} from '../dos/environment';

export const DEFAULT_HISTORY_LIMIT = 50_000;
const HISTORY_WRITE_BUDGET = 8_000_000; // journaled numbers kept across all history entries

interface HistoryEntry {
  /** Prefixes stepped over but not yet applied (EMU8086 stepping). */
  prefix: [number, number, number];
  halted: boolean;
  count: number;
  writes: number[];
  state: ServiceState;
  stop: StopEvent | null;
  waiting: boolean;
  lastLine: number | null;
  /** Shared between steps until a device changes. */
  devices: DeviceState;
}

const DEVICE_KEYS = ['trafficLights', 'ledDisplay', 'printout', 'temperature', 'heaterOn', 'simpleByte', 'simpleWord'] as const;
type DeviceState = Pick<Machine, (typeof DEVICE_KEYS)[number]>;
const NO_WRITES: number[] = [];

/** 8 general + 4 segment registers, ip and flags. */
const REGS = 14;
const NO_PREFIX_STATE: [number, number, number] = [-1, 0, -1];

/**
 * Fixed-capacity ring buffer: O(1) push, pop-newest and drop-oldest. Registers of all entries share one buffer:
 * a typed array per step costs several times its 28 bytes of payload.
 */
class HistoryRing {
  private items: (HistoryEntry | undefined)[];
  private regs: Uint16Array;
  private start = 0;
  length = 0;
  /** Journaled numbers held by all entries. */
  writes = 0;

  constructor(readonly capacity: number) {
    this.items = new Array(Math.max(0, capacity));
    this.regs = new Uint16Array(Math.max(0, capacity) * REGS);
  }

  push(e: HistoryEntry, regs: Uint16Array): void {
    if (this.capacity <= 0) return;
    if (this.length === this.capacity) this.dropOldest();
    const slot = (this.start + this.length) % this.capacity;
    this.items[slot] = e;
    this.regs.set(regs, slot * REGS);
    this.length++;
    this.writes += e.writes.length;
    while (this.writes > HISTORY_WRITE_BUDGET && this.length > 1) this.dropOldest();
  }

  /** `regs` of the result is a view that stays valid until the next push. */
  pop(): { entry: HistoryEntry; regs: Uint16Array } | undefined {
    if (!this.length) return undefined;
    const i = (this.start + this.length - 1) % this.capacity;
    const e = this.items[i]!;
    this.items[i] = undefined;
    this.length--;
    this.writes -= e.writes.length;
    return { entry: e, regs: this.regs.subarray(i * REGS, (i + 1) * REGS) };
  }

  private dropOldest(): void {
    const e = this.items[this.start]!;
    this.items[this.start] = undefined;
    this.start = (this.start + 1) % this.capacity;
    this.length--;
    this.writes -= e.writes.length;
  }
}

export interface LoadedProgram {
  fileName: string;
  /** e.g. "lab1_5.com_" — EMU8086 marks emulator-built executables with "_". */
  executableName: string;
  result: AssembleResult;
  loadSegment: number;
  /** Physical address → source line for every emitted byte. */
  lineByAddress: Map<number, SourceMapEntry>;
}

export interface StepOutcome {
  executed: boolean;
  stop: StopEvent | null;
  waiting: boolean;
  sleepMs?: number;
}

/** Almost every step has no pending prefix: share one tuple for those. */
function compactPrefix(p: [number, number, number]): [number, number, number] {
  const none = p[0] === NO_PREFIX_STATE[0] && p[1] === NO_PREFIX_STATE[1] && p[2] === NO_PREFIX_STATE[2];
  return none ? NO_PREFIX_STATE : p;
}

export class Machine {
  readonly mem = new Memory();
  readonly cpu = new CPU(this.mem);
  readonly env = new DosEnvironment(this.mem, this.cpu);
  program: LoadedProgram | null = null;
  /** Terminal stop (exit/halt/fault…); null while the program can continue. */
  stopEvent: StopEvent | null = null;
  /** Blocked inside a keyboard service. */
  waiting = false;
  /**
   * Most recent source line that CS:IP pointed at. EMU8086 keeps it
   * highlighted while execution is inside the BIOS/DOS ROM or the PSP.
   */
  lastLine: number | null = null;
  readonly breakpoints = new Set<number>();
  private history = new HistoryRing(DEFAULT_HISTORY_LIMIT);
  private devices: DeviceState | null = null;
  /** Registers before the step being executed. */
  private readonly stepRegs = new Uint16Array(REGS);
  /** Monotonic counter of state changes for UI subscribers. */
  revision = 0;
  /** Port I/O and service log (debug window). */
  readonly log: string[] = [];

  /** Output word of the traffic lights device (port 4): three lamps for each of four signals. */
  trafficLights = 0;
  /** Signed number on the LED display device (port 199). */
  ledDisplay = 0;
  /** Paper of the printer device (port 130). */
  printout: string = '';
  /** Thermometer device: temperature on port 125, heater switch on port 127. */
  temperature = 15;
  heaterOn = false;
  /** Simple test panel: a byte on port 110 and a word on port 112, set by the user or the program. */
  simpleByte = 0;
  simpleWord = 0;

  constructor() {
    this.cpu.allow186 = true;
    this.cpu.emu8086 = true; // prefix stepping, REP one iteration per step, EMU8086 undefined flags
    this.env.log = (line) => this.addLog(line);
    this.cpu.ports = {
      input: (port, word) => {
        if (port === 110 && !word) return this.simpleByte;
        if (port === 112 && word) return this.simpleWord;
        if (port === 125) return this.temperature & 0xff;
        if (port === 130) return 0; // always ready
        if (port === 4) return word ? this.trafficLights : this.trafficLights & 0xff;
        if (port === 5 && !word) return this.trafficLights >> 8;
        // EMU8086 4.08 reads 0 from ports without a virtual device (checked for 60h, 61h, 70h, 0 and 3F8h)
        this.addLog(`IN ${word ? 'AX' : 'AL'}, port ${port.toString(16).toUpperCase()}h: no device attached, read 0`);
        return 0;
      },
      output: (port, value, word) => {
        if (port === 110 && !word) { this.simpleByte = value; return; }
        if (port === 112 && word) { this.simpleWord = value; return; }
        if (port === 127) { this.heaterOn = (value & 1) === 1; return; }
        if (port === 130) { this.print(value & 0xff); return; }
        if (port === 199) { this.ledDisplay = word ? (value << 16) >> 16 : value; return; }
        if (port === 4) { this.trafficLights = word ? value : (this.trafficLights & 0xff00) | value; return; }
        if (port === 5 && !word) { this.trafficLights = (this.trafficLights & 0xff) | (value << 8); return; }
        this.addLog(`OUT port ${port.toString(16).toUpperCase()}h, ${value.toString(16).toUpperCase()}h (${word ? 'word' : 'byte'}): no device attached, ignored`);
      },
    };
    this.env.initMachine();
  }

  /** BEL and CR print nothing, BS erases the last character, LF starts a new line. */
  private print(code: number): void {
    if (code === 7 || code === 13) return;
    if (code === 8) this.printout = this.printout.slice(0, -1);
    else this.printout = (this.printout + String.fromCharCode(code)).slice(-4000);
  }

  /** One second of device time: one degree up with the heater on, one down (to 0) with it off. */
  tickThermometer(): void {
    this.temperature = this.heaterOn ? Math.min(127, this.temperature + 1) : Math.max(0, this.temperature - 1);
  }

  addLog(line: string): void {
    this.log.push(line);
    if (this.log.length > 2000) this.log.splice(0, this.log.length - 2000);
  }

  // ------------------------------------------------------------- loading
  load(result: AssembleResult, fileName: string): void {
    if (!result.ok) throw new Error('cannot load a program that failed to assemble');
    const loadSegment = result.outputType === 'com'
      ? COM_LOAD_SEGMENT
      : (result.binf.LOAD_SEGMENT ?? result.binf.CS ?? BIN_LOAD_SEGMENT);
    const lineByAddress = new Map<number, SourceMapEntry>();
    for (const e of result.sourceMap) {
      for (let i = 0; i < e.length; i++) lineByAddress.set(physical(loadSegment, e.address + i), e);
    }
    this.breakpoints.clear();
    const stem = fileName.replace(/\.[^.]*$/, '') || 'noname';
    this.program = {
      fileName,
      executableName: `${stem}.${result.outputType}_`,
      result,
      loadSegment,
      lineByAddress,
    };
    this.reset();
  }

  /** Restores interrupt vectors, clears the screen and reloads the program (EMU8086 "reset"). */
  reset(): void {
    this.env.initMachine();
    this.stopEvent = null;
    this.waiting = false;
    this.trafficLights = 0;
    this.ledDisplay = 0;
    this.printout = '';
    this.temperature = 15;
    this.heaterOn = false;
    this.simpleByte = 0;
    this.simpleWord = 0;
    this.history = new HistoryRing(this.history.capacity);
    this.log.length = 0;
    const p = this.program;
    if (p) {
      if (p.result.outputType === 'com') this.env.loadCom(p.result.bytes, p.result.entry);
      else this.env.loadBin(p.result.bytes, p.result.origin, p.result.binf, p.result.entry, p.result.memoryPresets);
    } else {
      this.cpu.reset();
      this.cpu.sregs[CS] = BIN_LOAD_SEGMENT;
      this.cpu.setFlagsWord(IF);
    }
    this.mem.clearDirty();
    this.lastLine = this.currentSourceLine();
    this.revision++;
  }

  unload(): void {
    this.program = null;
    this.reset();
  }

  get canStep(): boolean {
    return this.program !== null && this.stopEvent === null;
  }

  get canStepBack(): boolean {
    return this.history.length > 0;
  }

  get historyLength(): number {
    return this.history.length;
  }

  // ------------------------------------------------------------- stepping
  step(): StepOutcome {
    if (!this.program) return { executed: false, stop: null, waiting: false };
    if (this.stopEvent) return { executed: false, stop: this.stopEvent, waiting: false };
    const cpu = this.cpu;
    const regs = this.stepRegs;
    regs.set(cpu.regs, 0);
    regs.set(cpu.sregs, 8);
    regs[12] = cpu.ip;
    regs[13] = cpu.flags;
    const entry: HistoryEntry = {
      prefix: compactPrefix(cpu.getPrefixState()),
      halted: cpu.halted,
      count: cpu.instructionCount,
      writes: [],
      state: this.env.state,
      stop: this.stopEvent,
      waiting: this.waiting,
      lastLine: this.lastLine,
      devices: this.snapshotDevices(),
    };
    this.mem.journal = entry.writes;
    let stop: StopEvent | null = null;
    let waiting = false;
    let sleepMs: number | undefined;
    this.env.pending = null;
    try {
      cpu.step();
    } catch (e) {
      if (!(e instanceof CpuFault)) {
        this.mem.journal = null;
        throw e;
      }
      stop = { reason: 'fault', message: `${e.message} at ${hex4(e.cs)}:${hex4(e.ip)}` };
    }
    this.mem.journal = null;
    const pending = this.env.pending as { stop?: StopEvent; waiting?: boolean; sleepMs?: number } | null;
    this.env.pending = null;
    if (pending?.stop) stop = pending.stop;
    if (pending?.waiting) waiting = true;
    if (pending?.sleepMs) sleepMs = pending.sleepMs;
    if (!stop && cpu.halted) stop = { reason: 'halt', message: 'the emulator is halted.' };

    if (waiting && entry.writes.length === 0 && entry.state === this.env.state) {
      // Blocked on the keyboard with no side effects: not a step.
      cpu.instructionCount = entry.count;
      this.waiting = true;
      this.revision++;
      return { executed: false, stop: null, waiting: true };
    }
    this.waiting = waiting;
    if (stop) this.stopEvent = stop;
    const line = this.currentSourceLine();
    if (line !== null) this.lastLine = line;
    this.pushHistory(entry);
    this.revision++;
    return { executed: true, stop, waiting, sleepMs };
  }

  private snapshotDevices(): DeviceState {
    const last = this.devices;
    if (last && DEVICE_KEYS.every((k) => last[k] === this[k])) return last;
    return (this.devices = Object.fromEntries(DEVICE_KEYS.map((k) => [k, this[k]])) as DeviceState);
  }

  private pushHistory(entry: HistoryEntry): void {
    if (entry.writes.length === 0) entry.writes = NO_WRITES;
    this.history.push(entry, this.stepRegs);
  }

  /** Maximum number of steps kept for Step Back (0 disables history). Clears the current history. */
  get historyLimit(): number {
    return this.history.capacity;
  }

  set historyLimit(n: number) {
    this.history = new HistoryRing(Math.max(0, Math.floor(n)));
  }

  /** Reverts the most recent step exactly. Returns false when there is no history. */
  stepBack(): boolean {
    const popped = this.history.pop();
    if (!popped) return false;
    const { entry: e, regs } = popped;
    const w = e.writes;
    for (let i = w.length - 2; i >= 0; i -= 2) this.mem.bytes[w[i]] = w[i + 1];
    this.mem.version++;
    if (w.length) {
      let lo = Infinity;
      let hi = -1;
      for (let i = 0; i < w.length; i += 2) {
        lo = Math.min(lo, w[i]);
        hi = Math.max(hi, w[i]);
      }
      this.mem.dirtyLow = Math.min(this.mem.dirtyLow, lo);
      this.mem.dirtyHigh = Math.max(this.mem.dirtyHigh, hi);
    }
    const c = this.cpu;
    c.regs.set(regs.subarray(0, 8));
    c.sregs.set(regs.subarray(8, 12));
    c.ip = regs[12];
    c.flags = regs[13];
    c.setPrefixState(e.prefix);
    c.halted = e.halted;
    c.instructionCount = e.count;
    this.env.state = e.state;
    this.stopEvent = e.stop;
    this.waiting = e.waiting;
    this.lastLine = e.lastLine;
    Object.assign(this, e.devices);
    this.revision++;
    return true;
  }

  /**
   * Executes up to `maxInstructions` instructions, stopping at breakpoints
   * (except at the starting address), terminal events, keyboard waits and
   * sleeps.
   */
  run(
    maxInstructions: number, deadline = Infinity, now: () => number = () => performance.now(), skipFirstBreakpoint = true,
  ): StepOutcome & { count: number; breakpoint: boolean } {
    let count = 0;
    let first = skipFirstBreakpoint;
    while (count < maxInstructions) {
      if (!first && this.breakpoints.size && this.breakpoints.has(this.currentAddress())) {
        return { executed: count > 0, stop: null, waiting: false, count, breakpoint: true };
      }
      first = false;
      const r = this.step();
      if (r.executed) count++;
      if (r.stop || r.waiting || r.sleepMs) return { ...r, count, breakpoint: false };
      if ((count & 0x3ff) === 0 && now() > deadline) break;
    }
    return { executed: count > 0, stop: null, waiting: false, count, breakpoint: false };
  }

  // ------------------------------------------------------------- queries
  currentAddress(): number {
    return physical(this.cpu.sregs[CS], this.cpu.ip);
  }

  /** Source line of the instruction at CS:IP (only when it starts an emitted statement). */
  currentSourceLine(): number | null {
    const p = this.program;
    if (!p) return null;
    const e = p.lineByAddress.get(this.currentAddress());
    if (!e || e.isData) return null;
    return e.line;
  }

  /** Source line that emitted the byte at a physical address (instruction or data), if any. */
  sourceLineAt(address: number): number | null {
    return this.program?.lineByAddress.get(address)?.line ?? null;
  }

  /** Physical start address of the first instruction emitted for a source line. */
  addressOfLine(line: number): number | null {
    const p = this.program;
    if (!p) return null;
    const e = p.result.sourceMap.find((m) => m.line === line && !m.isData);
    return e ? physical(p.loadSegment, e.address) : null;
  }

  disassembleAt(segment: number, offset: number): Disassembled {
    return disassemble((o) => this.mem.read8(physical(segment, o)), offset, segment);
  }

  /** Disassembles `count` instructions starting at segment:offset. */
  disassembleFrom(segment: number, offset: number, count: number): { offset: number; d: Disassembled }[] {
    const out: { offset: number; d: Disassembled }[] = [];
    let off = offset & 0xffff;
    for (let i = 0; i < count; i++) {
      const d = this.disassembleAt(segment, off);
      out.push({ offset: off, d });
      off = (off + d.length) & 0xffff;
    }
    return out;
  }

  isInRom(): boolean {
    return this.cpu.sregs[CS] === ROM_SEGMENT;
  }
}

export function hex4(v: number): string {
  return (v & 0xffff).toString(16).toUpperCase().padStart(4, '0');
}
