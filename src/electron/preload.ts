// Exposes a minimal, safe bridge to the UI (window.mla). Everything else goes through the local HTTP API.
import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('mla', {
  platform: process.platform,
  /** Opens the native folder picker; the UI passes the (translated) dialog title. */
  pickFolder: (title: string): Promise<string | null> => ipcRenderer.invoke('pick-folder', String(title ?? '')),
  /** Tells the main process which UI language is active, for native dialogs. */
  setLanguage: (language: string): void => ipcRenderer.send('ui-language', String(language ?? '')),
  /** App version and whether automatic updates can work in this build. */
  updatesInfo: (): Promise<{ version: string; supported: boolean; reason: 'dev' | 'env' | null }> =>
    ipcRenderer.invoke('updates-info'),
  /** Applies the "check for updates automatically" setting (the UI also saves it through the API). */
  setAutoUpdate: (enabled: boolean): void => ipcRenderer.send('auto-update', enabled === true),
  /** Makes the title bar, menus and dialogs follow the app's color scheme (FR-62). */
  setColorScheme: (source: string, background: string): void =>
    ipcRenderer.send('color-scheme', String(source ?? ''), String(background ?? '')),
});
