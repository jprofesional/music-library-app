import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { api, type Playlist } from './api';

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
}

const AppContext = createContext<AppApi | null>(null);

export function AppProvider({ children }: { children: ReactNode }) {
  const [history, setHistory] = useState<View[]>([{ name: 'search' }]);
  const [playlists, setPlaylists] = useState<Playlist[]>([]);
  const [libraryVersion, setLibraryVersion] = useState(0);
  const [infoTrackId, setInfoTrackId] = useState<number | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const refreshPlaylists = useCallback(async () => setPlaylists(await api.playlists()), []);
  useEffect(() => {
    void refreshPlaylists();
  }, [refreshPlaylists]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3000);
    return () => clearTimeout(t);
  }, [toast]);

  // Stable callbacks, so effects that depend on them don't re-run on every render.
  const go = useCallback((view: View) => setHistory((h) => (view.name === 'search' ? [view] : [...h, view])), []);
  const back = useCallback(() => setHistory((h) => (h.length > 1 ? h.slice(0, -1) : h)), []);
  const bumpLibrary = useCallback(() => setLibraryVersion((v) => v + 1), []);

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
  };
  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp(): AppApi {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
