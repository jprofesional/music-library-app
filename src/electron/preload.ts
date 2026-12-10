// Exposes a minimal, safe bridge to the UI (window.mla). Everything else goes through the local HTTP API.
import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('mla', {
  platform: process.platform,
  pickFolder: (): Promise<string | null> => ipcRenderer.invoke('pick-folder'),
});
