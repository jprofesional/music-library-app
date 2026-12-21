import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { api, desktop, type EditCapabilities, type Playlist, type UiSettings } from './api';
import i18n, { applyLanguagePreference } from './i18n/index';
import { applyAppearance } from './theme';
import type { LanguagePreference } from './i18n/languages';

export type View =
  | { name: 'search' }
  | { name: 'album'; id: number }
  | { name: 'playlist'; id: number }
  | { name: 'settings' };

interface AppApi {
  view: View;
  go(view: View): void;
  /** Replaces the current view (no new history entry). */
  replace(view: View): void;
  back(): void;
  playlists: Playlist[];
  refreshPlaylists(): Promise<void>;
  /** Incremented after each finished scan so views can reload their data. */
  libraryVersion: number;
  bumpLibrary(): void;
  infoTrackId: number | null;
  showInfo(trackId: number | null): void;
  toast: Toast | null;
  /** Shows a short message; with an action (e.g. Undo) it stays a little longer. */
  notify(message: string, action?: ToastAction): void;
  /** What the server allows for metadata editing (null until loaded). */
  editing: EditCapabilities | null;
  /** Songs open in the tag editor / rename dialog (null = closed). */
  editTrackIds: number[] | null;
  openEditor(trackIds: number[] | null): void;
  renameTrackIds: number[] | null;
  openRename(trackIds: number[] | null): void;
  /** Songs open in the table editor (null = closed). */
  tableTrackIds: number[] | null;
  openTable(trackIds: number[] | null): void;
  /** Saved language preference ("system" or a language code). */
  languagePreference: LanguagePreference;
  setLanguagePreference(preference: LanguagePreference): Promise<void>;
  initialVolume: number;
  saveVolume(volume: number): void;
  /** Saved UI settings (filter sorting, editor tags…). */
  ui: UiSettings;
  /** Updates UI settings right away and saves them. */
  saveUi(patch: Partial<UiSettings>): void;
}

export interface ToastAction {
  label: string;
  run(): void;
}

export interface Toast {
  message: string;
  action?: ToastAction;
}

const AppContext = createContext<AppApi | null>(null);

export function AppProvider({ children, initialUi }: { children: ReactNode; initialUi: UiSettings }) {
  const [history, setHistory] = useState<View[]>([{ name: 'search' }]);
  const [playlists, setPlaylists] = useState<Playlist[]>([]);
  const [libraryVersion, setLibraryVersion] = useState(0);
  const [infoTrackId, setInfoTrackId] = useState<number | null>(null);
  const [toast, setToast] = useState<Toast | null>(null);
  const [editing, setEditing] = useState<EditCapabilities | null>(null);
  const [editTrackIds, setEditTrackIds] = useState<number[] | null>(null);
  const [renameTrackIds, setRenameTrackIds] = useState<number[] | null>(null);
  const [tableTrackIds, setTableTrackIds] = useState<number[] | null>(null);
  const [languagePreference, setPreference] = useState<LanguagePreference>(initialUi.language as LanguagePreference);
  const volumeTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const [ui, setUi] = useState<UiSettings>(initialUi);
  const saveUi = useCallback((patch: Partial<UiSettings>) => {
    setUi((u) => ({ ...u, ...patch }));
    void api.saveUiSettings(patch).catch(() => undefined);
  }, []);

  const refreshPlaylists = useCallback(async () => setPlaylists(await api.playlists()), []);
  useEffect(() => {
    void refreshPlaylists();
  }, [refreshPlaylists]);

  useEffect(() => {
    void api.editCapabilities().then(setEditing, () => setEditing({ editing: false, maxFiles: 0, sources: [] }));
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), toast.action ? 8000 : 3000);
    return () => clearTimeout(t);
  }, [toast]);

  const notify = useCallback((message: string, action?: ToastAction) => setToast({ message, action }), []);

  // Colors (FR-60 to FR-62): apply the scheme and accent, and keep the desktop window's native parts in step.
  useLayoutEffect(() => {
    applyAppearance(ui.colorScheme, ui.accent, ui.customColors, (_scheme, colors) =>
      desktop?.setColorScheme?.(ui.colorScheme === 'system' ? 'system' : colors.dark ? 'dark' : 'light', colors.bg),
    );
  }, [ui.colorScheme, ui.accent, ui.customColors]);

  // Keep the desktop shell (native dialogs) in the same language as the UI.
  useEffect(() => {
    const sync = (language: string) => desktop?.setLanguage(language);
    sync(i18n.language);
    i18n.on('languageChanged', sync);
    return () => i18n.off('languageChanged', sync);
  }, []);

  // Stable callbacks, so effects that depend on them don't re-run on every render.
  const go = useCallback((view: View) => setHistory((h) => (view.name === 'search' ? [view] : [...h, view])), []);
  const replace = useCallback((view: View) => setHistory((h) => [...h.slice(0, -1), view]), []);
  const back = useCallback(() => setHistory((h) => (h.length > 1 ? h.slice(0, -1) : h)), []);
  const bumpLibrary = useCallback(() => setLibraryVersion((v) => v + 1), []);

  const setLanguagePreference = useCallback(async (preference: LanguagePreference) => {
    setPreference(preference);
    await applyLanguagePreference(preference); // switches the UI immediately
    await api.saveUiSettings({ language: preference });
  }, []);

  const saveVolume = useCallback((volume: number) => {
    clearTimeout(volumeTimer.current);
    volumeTimer.current = setTimeout(() => void api.saveUiSettings({ volume }).catch(() => undefined), 500);
  }, []);

  const value: AppApi = {
    view: history[history.length - 1],
    go,
    replace,
    back,
    playlists,
    refreshPlaylists,
    libraryVersion,
    bumpLibrary,
    infoTrackId,
    showInfo: setInfoTrackId,
    toast,
    notify,
    editing,
    editTrackIds,
    openEditor: setEditTrackIds,
    renameTrackIds,
    openRename: setRenameTrackIds,
    tableTrackIds,
    openTable: setTableTrackIds,
    languagePreference,
    setLanguagePreference,
    initialVolume: initialUi.volume,
    saveVolume,
    ui,
    saveUi,
  };
  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp(): AppApi {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
