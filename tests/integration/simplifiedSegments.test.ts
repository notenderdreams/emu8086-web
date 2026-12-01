import { describe, expect, it } from 'vitest';
import { assemble } from '../../src/assembler/assembler';
import { Machine } from '../../src/debug/machine';

function run(source: string) {
  const result = assemble(source);
  expect(result.diagnostics).toEqual([]);
  const machine = new Machine();
  machine.load(result, 'test.asm');
  const outcome = machine.run(1000);
  const text = Array.from({ length: 12 }, (_, i) => String.fromCharCode(machine.mem.read8(0xb8000 + i * 2))).join('');
  return { text, outcome };
}

const body = `.DATA
test_str DB 'Hello world!', 0DH, 0AH, '$'
.CODE
MAIN PROC
    MOV AX, @DATA
    MOV DS, AX
    LEA DX, test_str
    MOV AH, 9
    INT 21H
MAIN ENDP
END MAIN
RET`;

describe('simplified segment directives', () => {
  it('runs a data-before-code program that ORGs at 100h', () => {
    const { text, outcome } = run(`org 0100H\n${body}`);
    expect(text).toBe('Hello world!');
    expect(outcome.stop).not.toBeNull();
  });

  it('runs a .MODEL SMALL program without ORG', () => {
    expect(run(`.MODEL SMALL\n.STACK 100H\n${body}`).text).toBe('Hello world!');
  });
});

describe('.STARTUP and .EXIT', () => {
  it('sets DS, starts at .STARTUP and exits with the given code', () => {
    const { text, outcome } = run(`.MODEL SMALL
.DATA
m DB 'Hello world!$'
.CODE
.STARTUP
    LEA DX, m
    MOV AH, 9
    INT 21H
.EXIT 3
END`);
    expect(text).toBe('Hello world!');
    expect(outcome.stop).toMatchObject({ reason: 'exit', exitCode: 3 });
  });
});
