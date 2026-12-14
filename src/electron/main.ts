// Electron main process: starts the core server in a utility process and shows the UI in a window.
import { app, BrowserWindow, dialog, ipcMain, shell, utilityProcess, type UtilityProcess } from 'electron';
import { randomBytes } from 'node:crypto';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import updater from 'electron-updater';
import { DesktopMessages } from './messages.js';

const here = dirname(fileURLToPath(import.meta.url)); // .../dist/electron
// Packaged builds get their icon from electron-builder. Unpackaged runs (npm run electron/dev)
// would show Electron's default icon, so point them at the same build/icon.png.
const devIcon = app.isPackaged ? undefined : join(here, '..', '..', 'build', 'icon.png');
const serverScript = join(here, '../core/server.js');
// The UI is unpacked from the asar archive (see electron-builder.yml) so the server can serve it as plain files.
const uiDir = join(here, '../ui').replace(`app.asar${'/'}`, 'app.asar.unpacked/').replace('app.asar\\', 'app.asar.unpacked\\');

const token = randomBytes(24).toString('hex');
const messages = new DesktopMessages(join(uiDir, 'locales'));
let core: UtilityProcess | null = null;
let corePort: number | null = null;
let mainWindow: BrowserWindow | null = null;
let quitting = false;

// Auto-update from GitHub Releases, only in installed builds. Users turn it off in Settings → Updates
// (stored with the other UI settings); MLA_DISABLE_UPDATES=1 turns it off for good.
const updatesReason: 'dev' | 'env' | null = !app.isPackaged ? 'dev' : process.env.MLA_DISABLE_UPDATES === '1' ? 'env' : null;
let updatesChecked = false;

/** Reads the user's setting from the core. If it cannot be read, no check is made. */
async function autoUpdateEnabled(): Promise<boolean> {
  try {
    const res = await fetch(`http://127.0.0.1:${corePort}/api/settings/ui`, { headers: { 'x-mla-token': token } });
    if (!res.ok) return false;
    return ((await res.json()) as { autoUpdate?: unknown }).autoUpdate !== false;
  } catch {
    return false;
  }
}

function applyAutoUpdate(enabled: boolean) {
  if (updatesReason) return;
  // An update downloaded earlier in this session is not installed on quit once the user turned updates off.
  updater.autoUpdater.autoInstallOnAppQuit = enabled;
  if (!enabled || updatesChecked) return;
  updatesChecked = true;
  // On macOS this requires a signed app; failures are logged and never interrupt the user.
  updater.autoUpdater.checkForUpdatesAndNotify().catch((err: Error) => console.warn('Update check failed:', err.message));
}

function startCore(): Promise<number> {
  return new Promise((resolve, reject) => {
    core = utilityProcess.fork(serverScript, [], {
      serviceName: 'Music Library core',
      stdio: 'inherit',
      env: {
        ...process.env,
        MLA_DB: join(app.getPath('userData'), 'library.db'),
        MLA_HOST: '127.0.0.1',
        MLA_PORT: '0',
        MLA_TOKEN: token,
        MLA_LOCAL_ONLY: '1',
        MLA_UI_DIR: uiDir,
        // Node runs 4 file reads at a time by default; the tag editors fetch 16 files at once (prefetchTags).
        UV_THREADPOOL_SIZE: process.env.UV_THREADPOOL_SIZE ?? '16',
      },
    });
    const timeout = setTimeout(() => reject(new Error(messages.t('coreTimeout'))), 30000);
    core.on('message', (msg: { type?: string; port?: number }) => {
      if (msg?.type === 'listening' && msg.port) {
        clearTimeout(timeout);
        resolve(msg.port);
      }
    });
    core.on('exit', (code) => {
      clearTimeout(timeout);
      core = null;
      if (!quitting) {
        dialog.showErrorBox('Music Library', messages.t('coreStopped', { code: String(code) }));
        app.quit();
      }
      reject(new Error(`core exited with code ${code}`));
    });
  });
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 900,
    minHeight: 560,
    title: 'Music Library',
    backgroundColor: '#121417',
    ...(devIcon && process.platform !== 'darwin' ? { icon: devIcon } : {}),
    show: false,
    webPreferences: {
      preload: join(here, 'preload.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      // Off: on Linux Chromium would download spell-check dictionaries from Google (see PRIVACY.md).
      spellcheck: false,
    },
  });
  const origin = `http://127.0.0.1:${corePort}`;
  mainWindow.once('ready-to-show', () => mainWindow?.show());
  // Keep the window on the local app; open any external link in the system browser.
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//.test(url) && !url.startsWith(origin)) void shell.openExternal(url);
    return { action: 'deny' };
  });
  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (!url.startsWith(origin)) event.preventDefault();
  });
  void mainWindow.loadURL(`${origin}/?token=${token}`);
  mainWindow.on('closed', () => (mainWindow = null));
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  ipcMain.handle('pick-folder', async (_event, title: unknown) => {
    const res = await dialog.showOpenDialog(mainWindow!, {
      title: typeof title === 'string' ? title.slice(0, 200) : undefined,
      properties: ['openDirectory'],
    });
    return res.canceled ? null : (res.filePaths[0] ?? null);
  });

  ipcMain.handle('updates-info', () => ({ version: app.getVersion(), supported: updatesReason === null, reason: updatesReason }));
  ipcMain.on('auto-update', (_event, enabled: unknown) => {
    if (typeof enabled === 'boolean') applyAutoUpdate(enabled);
  });

  // The UI reports its active language so native dialogs match it.
  ipcMain.on('ui-language', (_event, language: unknown) => {
    if (typeof language === 'string') messages.setLanguage(language);
  });

  app.whenReady().then(async () => {
    if (devIcon && process.platform === 'darwin') app.dock?.setIcon(devIcon);
    // Until the UI reports its language, follow the operating system.
    messages.setLanguage(...app.getPreferredSystemLanguages(), app.getLocale());
    try {
      corePort = await startCore();
    } catch (err) {
      dialog.showErrorBox('Music Library', messages.t('coreFailed', { message: (err as Error).message }));
      app.quit();
      return;
    }
    createWindow();
    app.on('activate', () => {
      if (!BrowserWindow.getAllWindows().length) createWindow();
    });

    if (!updatesReason) applyAutoUpdate(await autoUpdateEnabled());
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });

  app.on('before-quit', () => {
    quitting = true;
    core?.kill();
  });
}
