import { describe, expect, it } from 'vitest';
import { assemble } from '../../src/assembler/assembler';
import { Machine } from '../../src/debug/machine';

function load(source: string) {
  const result = assemble(source);
  expect(result.diagnostics).toEqual([]);
  const machine = new Machine();
  machine.load(result, 'test.asm');
  return { result, machine };
}

describe('traffic lights on port 4', () => {
  it('latches a word, reads it back, and step back restores it', () => {
    const { result, machine } = load('#start=Traffic_Lights.exe#\norg 100h\nmov ax, 249h\nout 4, ax\nin ax, 4\nmov bx, ax\nret');
    expect(result.device).toBe('traffic-lights');
    machine.step();
    machine.step();
    expect(machine.trafficLights).toBe(0x249);
    machine.stepBack();
    expect(machine.trafficLights).toBe(0);
    machine.run(100);
    expect(machine.cpu.regs[3]).toBe(0x249);
  });

  it('takes byte writes to ports 4 and 5, and reset turns the lamps off', () => {
    const { machine } = load('org 100h\nmov al, 49h\nout 4, al\nmov al, 2\nout 5, al\nret');
    machine.run(100);
    expect(machine.trafficLights).toBe(0x249);
    machine.reset();
    expect(machine.trafficLights).toBe(0);
  });
});
