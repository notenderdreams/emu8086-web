import { describe, expect, it } from 'vitest';
import { assemble } from '../../src/assembler/assembler';
import { Machine } from '../../src/debug/machine';

const source = `org 100h
    mov ah, 3Ch
    mov cx, 0
    lea dx, fname
    int 21h
    jc fail
    mov bx, ax
    mov ah, 40h
    mov cx, 5
    lea dx, text
    int 21h
    mov ax, 4200h
    mov cx, 0
    mov dx, 0
    int 21h
    mov ah, 3Fh
    mov cx, 16
    lea dx, buffer
    int 21h
    mov si, ax
    mov ah, 3Eh
    int 21h
    mov ah, 3Dh
    mov al, 0
    lea dx, missing
    int 21h
fail:
    ret
fname   db 'test.txt', 0
missing db 'none.txt', 0
text    db 'Hello'
buffer  db 16 dup(0)`;

function load() {
  const result = assemble(source);
  expect(result.diagnostics).toEqual([]);
  const m = new Machine();
  m.load(result, 'test.asm');
  return m;
}
const file = (m: Machine) => m.env.state.files.get('TEST.TXT');

describe('INT 21h file services', () => {
  it('creates, writes, rewinds, reads back and reports a missing file', () => {
    const m = load();
    m.run(1000);
    expect(String.fromCharCode(...file(m)!)).toBe('Hello');
    expect(m.cpu.regs[6]).toBe(5); // SI: bytes read
    expect(m.cpu.regs[0]).toBe(2); // AX: file not found
    expect(m.env.state.handles.size).toBe(0);
  });

  it('keeps the disk across reset, and step back undoes a write', () => {
    const m = load();
    while (!file(m)?.length) m.step();
    m.stepBack();
    expect(file(m)).toHaveLength(0);
    m.step();
    m.reset();
    expect(file(m)).toHaveLength(5);
  });
});

describe('INT 21h/3Ch with every handle in use', () => {
  it('fails without emptying the existing file', () => {
    const result = assemble(`org 100h
    mov di, 15
again:
    mov ah, 3Dh
    mov al, 0
    lea dx, fname
    int 21h
    dec di
    jnz again
    mov ah, 3Ch
    mov cx, 0
    lea dx, fname
    int 21h
    ret
fname db 'keep.txt', 0`);
    expect(result.diagnostics).toEqual([]);
    const m = new Machine();
    m.env.state = { ...m.env.state, files: new Map([['KEEP.TXT', new Uint8Array(3)]]) };
    m.load(result, 'test.asm');
    m.run(1000);
    expect(m.env.state.handles.size).toBe(15);
    expect(m.cpu.regs[0]).toBe(4); // AX: too many open files
    expect(m.env.state.files.get('KEEP.TXT')).toHaveLength(3);
  });
});

describe('INT 21h file calls on standard handles', () => {
  it('stops instead of reporting a made-up error when reading standard input', () => {
    const result = assemble(`org 100h
    mov ah, 3Fh
    mov bx, 0
    mov cx, 1
    mov dx, 200h
    int 21h
    ret`);
    const m = new Machine();
    m.load(result, 'test.asm');
    const { stop } = m.run(1000);
    expect(stop?.reason).toBe('unsupported');
    expect(stop?.message).toContain('standard handle 0');
  });
});
