import { describe, expect, it } from 'vitest';
import { assemble } from '../../src/assembler/assembler';
import { Machine } from '../../src/debug/machine';

describe('printer on port 130', () => {
  it('prints characters, handles backspace and newlines, and reads back as ready', () => {
    const chars = [72, 105, 88, 8, 13, 10, 33].map((c) => `mov al, ${c}\nout 130, al`).join('\n');
    const result = assemble(`#start=Printer.exe#\norg 100h\n${chars}\nin al, 130\nret`);
    expect(result.diagnostics).toEqual([]);
    expect(result.device).toBe('printer');
    const m = new Machine();
    m.load(result, 'test.asm');
    m.run(100);
    expect(m.printout).toBe('Hi\n!');
    expect(m.cpu.regs[0] & 0xff).toBe(0);
    m.reset();
    expect(m.printout).toBe('');
  });
});
