// Exposes a minimal, safe bridge to the UI (window.mla). Everything else goes through the local HTTP API.
import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('mla', {
  platform: process.platform,
  /** Opens the native folder picker; the UI passes the (translated) dialog title. */
  pickFolder: (title: string): Promise<string | null> => ipcRenderer.invoke('pick-folder', String(title ?? '')),
  /** Tells the main process which UI language is active, for native dialogs. */
  setLanguage: (language: string): void => ipcRenderer.send('ui-language', String(language ?? '')),
});
