import { describe, expect, it } from 'vitest';
import { assemble } from '../../src/assembler/assembler';
import { Machine } from '../../src/debug/machine';

describe('simple I/O panel on ports 110 and 112', () => {
  it('reads what the user set and latches what the program writes', () => {
    const result = assemble('#start=Simple.exe#\norg 100h\nin al, 110\ninc al\nout 110, al\nmov ax, 1234h\nout 112, ax\nret');
    expect(result.diagnostics).toEqual([]);
    expect(result.device).toBe('simple');
    const m = new Machine();
    m.load(result, 'test.asm');
    m.simpleByte = 7;
    m.run(100);
    expect(m.simpleByte).toBe(8);
    expect(m.simpleWord).toBe(0x1234);
  });
});
