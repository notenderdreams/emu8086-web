import { describe, expect, it } from 'vitest';
import { assemble } from '../../src/assembler/assembler';
import { Machine } from '../../src/debug/machine';

describe('LED display on port 199', () => {
  it('shows the last word written, and step back restores it', () => {
    const result = assemble('#start=LED_Display.exe#\norg 100h\nmov ax, 1234\nout 199, ax\nmov ax, -5678\nout 199, ax\nret');
    expect(result.diagnostics).toEqual([]);
    expect(result.device).toBe('led');
    const m = new Machine();
    m.load(result, 'test.asm');
    m.step();
    m.step();
    expect(m.ledDisplay).toBe(1234);
    m.step();
    m.step();
    expect(m.ledDisplay).toBe(-5678);
    m.stepBack();
    expect(m.ledDisplay).toBe(1234);
    m.reset();
    expect(m.ledDisplay).toBe(0);
  });
});
