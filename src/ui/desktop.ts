/**
 * Tauri integration: native file dialogs, the virtual disk as a real folder,
 * the window title, the unsaved-changes guard and updates. Every caller checks isTauri()
 * first, so the plain Vite build keeps using the browser APIs.
 */
import { appDataDir, join } from '@tauri-apps/api/path';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { message, open, save } from '@tauri-apps/plugin-dialog';
import { mkdir, readDir, readFile, readTextFile, remove, writeFile, writeTextFile } from '@tauri-apps/plugin-fs';
import { relaunch } from '@tauri-apps/plugin-process';
import { check, type Update } from '@tauri-apps/plugin-updater';
import { APP_VERSION } from '../version';
import { store } from './store';

const baseName = (path: string) => path.split(/[\\/]/).pop()!;
const cancelled = () => new DOMException('cancelled', 'AbortError');
const SOURCE_FILTERS = [{ name: 'Assembly source', extensions: ['asm', 'inc', 'txt'] }];

/** A path from a native dialog, shaped like a File System Access API handle. */
export function handleFor(path: string) {
  const name = baseName(path);
  return {
    name,
    path,
    getFile: async () => new File([await readTextFile(path)], name),
    createWritable: async () => ({
      write: (data: BlobPart) => writeTextFile(path, String(data)),
      close: async () => {},
    }),
  };
}

export async function showOpenFilePicker() {
  const path = await open({ multiple: false, filters: SOURCE_FILTERS });
  if (!path) throw cancelled();
  return [handleFor(path)];
}

export async function showSaveFilePicker(o: { suggestedName: string }) {
  const path = await save({ defaultPath: o.suggestedName, filters: SOURCE_FILTERS });
  if (!path) throw cancelled();
  return handleFor(path);
}

/** "Save as" for generated files (executables, HTML export). */
export async function saveBytes(name: string, data: BlobPart): Promise<void> {
  const path = await save({ defaultPath: name });
  if (path) await writeFile(path, new Uint8Array(await new Blob([data]).arrayBuffer()));
}

/**
 * DOS names come from the running program, so they are escaped into a single
 * flat file name: no separators, no "." or "..", nothing Windows rejects.
 */
export const hostName = (dosName: string) =>
  encodeURIComponent(dosName)
    .replace(/\*/g, '%2A')
    .replace(/^\./, '%2E')
    // Windows drops a trailing dot and reserves the device names, with or without an extension
    .replace(/\.$/, '%2E')
    .replace(/^(?=(CON|PRN|AUX|NUL|COM\d|LPT\d)(\.|$))./i, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);

function dosName(host: string): string {
  try {
    return decodeURIComponent(host).toUpperCase();
  } catch {
    return host.toUpperCase();
  }
}

/** Virtual disk writes still on their way to the host. */
let queue = Promise.resolve();

/** Loads the virtual disk from <app data>/vdrive and writes later changes back. */
async function mountDisk(): Promise<void> {
  const dir = await join(await appDataDir(), 'vdrive');
  await mkdir(dir, { recursive: true });
  const files = new Map<string, Uint8Array>();
  const hosts = new Map<string, string>(); // DOS name -> file name on the host
  for (const e of await readDir(dir)) {
    if (!e.isFile || e.name.startsWith('.')) continue;
    files.set(dosName(e.name), await readFile(await join(dir, e.name)));
    hosts.set(dosName(e.name), e.name);
  }
  const env = store.session.machine.env;
  env.state = { ...env.state, files };

  let synced: ReadonlyMap<string, Uint8Array> = files;
  const sync = () => {
    const next = env.state.files;
    if (next === synced) return;
    const prev = synced;
    synced = next;
    // one failure must not drop the other changes
    const attempt = (change: () => Promise<void>) =>
      change().catch((err) => store.session.machine.addLog(`virtual disk: ${err}`));
    queue = queue.then(async () => {
      for (const [name, data] of next) {
        if (prev.get(name) === data) continue;
        await attempt(async () => {
          const host = hosts.get(name) ?? hostName(name);
          hosts.set(name, host);
          await writeFile(await join(dir, host), data);
        });
      }
      for (const name of prev.keys()) {
        if (next.has(name)) continue;
        await attempt(async () => {
          await remove(await join(dir, hosts.get(name) ?? hostName(name)));
          hosts.delete(name);
        });
      }
    });
  };
  store.session.subscribe(sync);
}

/** What the window needs from the editor commands; passed in to avoid an import cycle. */
interface Commands {
  openHandle(handle: ReturnType<typeof handleFor>): void;
  save(): Promise<void>;
  discard(): Promise<void>;
}

async function bindWindow(commands: Commands): Promise<void> {
  const win = getCurrentWindow();
  let title = '';
  const retitle = () => {
    const next = `${store.dirty ? '* ' : ''}${store.fileName} - emu8086`;
    if (next !== title) void win.setTitle((title = next));
  };
  store.subscribe(retitle);
  retitle();
  await win.onCloseRequested(async (event) => {
    store.persistDocument();
    if (store.dirty && !(await settleDocument(commands))) return event.preventDefault();
    // the window is destroyed as soon as this returns
    await queue;
  });
  await win.onDragDropEvent(({ payload }) => {
    if (payload.type === 'drop' && payload.paths[0]) commands.openHandle(handleFor(payload.paths[0]));
  });
}

/** Asks about unsaved changes; false keeps the window open. */
async function settleDocument(commands: Commands): Promise<boolean> {
  const buttons = { yes: 'Save', no: "Don't save", cancel: 'Cancel' };
  const choice = await message(`Save changes to ${store.fileName}?`, { title: 'emu8086', kind: 'warning', buttons });
  if (choice === buttons.no) {
    await commands.discard();
    return true;
  }
  if (choice === buttons.yes) await commands.save();
  // still dirty: cancelled, or the save was abandoned or failed
  return !store.dirty;
}

const notice = (icon: 'info' | 'warn', text: string) => store.showMessage({ title: 'message', icon, text });

/** Installs a downloaded release. Restarting skips the close guard, so unsaved edits block it. */
async function installUpdate(update: Update): Promise<void> {
  const blocked = () => {
    if (store.dirty) notice('warn', `save ${store.fileName} first, then check for an update again.`);
    return store.dirty;
  };
  if (blocked()) return;
  try {
    notice('info', `downloading emu8086 ${update.version}...`);
    await update.download();
    // the user may have typed while it was downloading
    if (blocked()) return;
    store.persistDocument();
    await queue;
    await update.install();
    await relaunch();
  } catch (err) {
    notice('warn', `the update failed:\n${err}`);
  }
}

/** Looks for a newer GitHub release. The check at start-up is silent unless there is one. */
export async function checkForUpdate(atStartup = false): Promise<void> {
  try {
    const update = await check();
    if (!update) {
      if (!atStartup) notice('info', `emu8086 ${APP_VERSION} is the latest version.`);
      return;
    }
    store.askConfirm({
      title: 'message',
      icon: 'info',
      text: `emu8086 ${update.version} is available (you have ${APP_VERSION}).\ndownload it and restart now?`,
      buttons: [{ label: 'update', default: true, action: () => void installUpdate(update) }, { label: 'later' }],
    });
  } catch (err) {
    if (!atStartup) notice('warn', `could not check for an update:\n${err}`);
  }
}

export async function initDesktop(commands: Commands): Promise<void> {
  await Promise.all([mountDisk(), bindWindow(commands)]);
}
