import { isTauri } from '@tauri-apps/api/core';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './ui/styles.css';
import { discardChanges, openHandle, restoreFileHandle, saveFile } from './ui/actions';
import { App } from './ui/App';
import { checkForUpdate, initDesktop } from './ui/desktop';
import { store } from './ui/store';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

if (isTauri()) {
  restoreFileHandle();
  initDesktop({ openHandle, save: () => saveFile(), discard: discardChanges }).catch((err) => store.showMessage({ title: 'message', icon: 'warn', text: `desktop integration failed:\n${err}` }));
  if (!import.meta.env.DEV) void checkForUpdate(true);
}
