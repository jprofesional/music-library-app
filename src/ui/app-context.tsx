import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { api, desktop, type Playlist, type UiSettings } from './api';
import i18n, { applyLanguagePreference } from './i18n';
import type { LanguagePreference } from './i18n/languages';

export type View =
  | { name: 'search' }
  | { name: 'album'; id: number }
  | { name: 'playlist'; id: number }
  | { name: 'settings' };

interface AppApi {
  view: View;
  go(view: View): void;
  back(): void;
  playlists: Playlist[];
  refreshPlaylists(): Promise<void>;
  /** Incremented after each finished scan so views can reload their data. */
  libraryVersion: number;
  bumpLibrary(): void;
  infoTrackId: number | null;
  showInfo(trackId: number | null): void;
  toast: string | null;
  notify(message: string): void;
  /** Saved language preference ("system" or a language code). */
  languagePreference: LanguagePreference;
  setLanguagePreference(preference: LanguagePreference): Promise<void>;
  initialVolume: number;
  saveVolume(volume: number): void;
}

const AppContext = createContext<AppApi | null>(null);

export function AppProvider({ children, initialUi }: { children: ReactNode; initialUi: UiSettings }) {
  const [history, setHistory] = useState<View[]>([{ name: 'search' }]);
  const [playlists, setPlaylists] = useState<Playlist[]>([]);
  const [libraryVersion, setLibraryVersion] = useState(0);
  const [infoTrackId, setInfoTrackId] = useState<number | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [languagePreference, setPreference] = useState<LanguagePreference>(initialUi.language as LanguagePreference);
  const volumeTimer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const refreshPlaylists = useCallback(async () => setPlaylists(await api.playlists()), []);
  useEffect(() => {
    void refreshPlaylists();
  }, [refreshPlaylists]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3000);
    return () => clearTimeout(t);
  }, [toast]);

  // Keep the desktop shell (native dialogs) in the same language as the UI.
  useEffect(() => {
    const sync = (language: string) => desktop?.setLanguage(language);
    sync(i18n.language);
    i18n.on('languageChanged', sync);
    return () => i18n.off('languageChanged', sync);
  }, []);

  // Stable callbacks, so effects that depend on them don't re-run on every render.
  const go = useCallback((view: View) => setHistory((h) => (view.name === 'search' ? [view] : [...h, view])), []);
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
    back,
    playlists,
    refreshPlaylists,
    libraryVersion,
    bumpLibrary,
    infoTrackId,
    showInfo: setInfoTrackId,
    toast,
    notify: setToast,
    languagePreference,
    setLanguagePreference,
    initialVolume: initialUi.volume,
    saveVolume,
  };
  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp(): AppApi {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
