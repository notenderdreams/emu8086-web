import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const tauri = vi.hoisted(() => ({
  close: null as null | ((e: { preventDefault(): void }) => Promise<void>),
  choice: '',
  write: async (_path: string) => {},
  update: null as null | { version: string; download(): Promise<void>; install(): Promise<void> },
  relaunched: 0,
}));

vi.mock('@tauri-apps/api/path', () => ({ appDataDir: async () => '/data', join: async (...p: string[]) => p.join('/') }));
vi.mock('@tauri-apps/api/window', () => ({
  getCurrentWindow: () => ({
    setTitle: async () => {},
    onCloseRequested: async (fn: typeof tauri.close) => void (tauri.close = fn),
    onDragDropEvent: async () => {},
  }),
}));
vi.mock('@tauri-apps/plugin-updater', () => ({ check: async () => tauri.update }));
vi.mock('@tauri-apps/plugin-process', () => ({ relaunch: async () => void tauri.relaunched++ }));
vi.mock('@tauri-apps/plugin-dialog', () => ({ message: async () => tauri.choice, open: async () => null, save: async () => null }));
vi.mock('@tauri-apps/plugin-fs', () => ({
  mkdir: async () => {}, readDir: async () => [], readFile: async () => new Uint8Array(), readTextFile: async () => '',
  remove: async () => {}, writeFile: (path: string) => tauri.write(path), writeTextFile: async () => {},
}));

import { checkForUpdate, discardChanges, loadDocument, openHandle, saveFile } from '../../src/ui/actions';
import { checkForUpdate as checkAtStartup, hostName, initDesktop } from '../../src/ui/desktop';
import { store } from '../../src/ui/store';

let text = '';
store.editor = { getText: () => text, setText: (t) => void (text = t), gotoLine() {}, focus() {}, setDiagnostics() {}, command() {} };

const handle = (name: string, content: string) => ({
  name,
  getFile: async () => new File([content], name),
  createWritable: vi.fn(async () => ({ write: async () => {}, close: async () => {} })),
});
const open = async (h: ReturnType<typeof handle>) => {
  store.dirty = false;
  openHandle(h);
  await vi.waitFor(() => expect(store.fileName).toBe(h.name));
};

beforeAll(async () => {
  await initDesktop({ openHandle, save: async () => {}, discard: discardChanges });
});

describe('closing the window', () => {
  it('"Don\'t save" goes back to the saved file', async () => {
    await open(handle('a.asm', 'saved'));
    text = 'edited';
    store.dirty = true;
    tauri.choice = "Don't save";
    const preventDefault = vi.fn();
    await tauri.close!({ preventDefault });
    expect(preventDefault).not.toHaveBeenCalled();
    expect(text).toBe('saved');
    expect(store.dirty).toBe(false);
  });

  it('waits for virtual disk writes', async () => {
    let finish!: () => void;
    tauri.write = () => new Promise<void>((resolve) => void (finish = resolve));
    const env = store.session.machine.env;
    env.state = { ...env.state, files: new Map([['A.TXT', new Uint8Array(1)]]) };
    store.session.reset();
    store.dirty = false;
    let closed = false;
    const closing = tauri.close!({ preventDefault() {} }).then(() => void (closed = true));
    await new Promise((resolve) => setTimeout(resolve));
    expect(closed).toBe(false);
    finish();
    await closing;
  });

  it('keeps writing the other files when one write fails', async () => {
    const written: string[] = [];
    tauri.write = async (path) => {
      if (path.endsWith('BAD')) throw new Error('disk full');
      written.push(path);
    };
    const env = store.session.machine.env;
    env.state = { ...env.state, files: new Map([['BAD', new Uint8Array(1)], ['GOOD', new Uint8Array(1)]]) };
    store.session.reset();
    store.dirty = false;
    await tauri.close!({ preventDefault() {} });
    expect(written).toEqual(['/data/vdrive/GOOD']);
  });
});

describe('loading a source without a file handle', () => {
  it('does not let Save write over the previously opened file', async () => {
    const previous = handle('old.asm', 'old');
    await open(previous);
    // the emulator "Load" button takes this path
    loadDocument('new', 'new.asm');
    vi.stubGlobal('window', {});
    await saveFile();
    vi.unstubAllGlobals();
    expect(previous.createWritable).not.toHaveBeenCalled();
  });
});

describe('virtual disk host names', () => {
  it.each(['CON', 'NUL.TXT', 'COM1', 'LPT9.A', 'A.', '..'])('escapes %s, which Windows rejects or alters', (name) => {
    const host = hostName(name);
    expect(host).not.toMatch(/^(CON|PRN|AUX|NUL|COM\d|LPT\d)(\.|$)|\.$|^\./i);
    expect(decodeURIComponent(host)).toBe(name);
  });

  it('leaves ordinary names alone', () => {
    expect(['CONFIG.SYS', 'TEST.TXT'].map(hostName)).toEqual(['CONFIG.SYS', 'TEST.TXT']);
  });
});

describe('check for an update', () => {
  const release = () => (tauri.update = { version: '9.0.0', download: async () => {}, install: vi.fn(async () => {}) });
  const accept = async () => {
    await vi.waitFor(() => expect(store.confirm?.text).toContain('9.0.0 is available'));
    store.confirm!.buttons![0].action!();
  };

  beforeEach(() => {
    store.confirm = null;
    store.message = null;
    tauri.relaunched = 0;
    tauri.write = async () => {};
    vi.stubGlobal('isTauri', true);
  });
  afterEach(() => void vi.unstubAllGlobals());

  it('installs and restarts after confirmation', async () => {
    const update = release();
    store.dirty = false;
    checkForUpdate();
    await accept();
    await vi.waitFor(() => expect(tauri.relaunched).toBe(1));
    expect(update.install).toHaveBeenCalled();
  });

  it('does not restart over unsaved changes', async () => {
    const update = release();
    store.dirty = true;
    checkForUpdate();
    await accept();
    expect(store.message?.text).toContain('save');
    expect(update.install).not.toHaveBeenCalled();
    expect(tauri.relaunched).toBe(0);
  });

  it('says so when there is nothing newer, but not at start-up', async () => {
    tauri.update = null;
    await checkAtStartup(true);
    expect(store.message).toBeNull();
    checkForUpdate();
    await vi.waitFor(() => expect(store.message?.text).toContain('latest version'));
  });
});
