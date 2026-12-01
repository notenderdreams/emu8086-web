import { describe, expect, it } from 'vitest';
import { assemble } from '../../src/assembler/assembler';
import { Machine } from '../../src/debug/machine';

describe('thermometer on ports 125 and 127', () => {
  it('heats while the heater is on, cools while it is off, and is readable', () => {
    const result = assemble('#start=Thermometer.exe#\norg 100h\nmov al, 1\nout 127, al\nin al, 125\nret');
    expect(result.diagnostics).toEqual([]);
    expect(result.device).toBe('thermometer');
    const m = new Machine();
    m.load(result, 'test.asm');
    const start = m.temperature;
    m.step();
    m.step();
    m.tickThermometer();
    m.tickThermometer();
    expect(m.temperature).toBe(start + 2);
    m.step();
    expect(m.cpu.regs[0] & 0xff).toBe(start + 2);
    m.reset();
    expect(m.temperature).toBe(start);
    m.tickThermometer();
    expect(m.temperature).toBe(start - 1);
  });
});
