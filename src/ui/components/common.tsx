import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { api, type Track } from '../api';
import { useApp } from '../app-context';
import { useNumberFormat } from '../i18n/format';
import { AlbumIcon, PlaylistAddIcon, PlusIcon } from './icons';

/** Album cover from the embedded picture of a track, with a placeholder when there is none. */
export function Cover({ trackId, size = 48, className = '' }: { trackId: number | null; size?: number; className?: string }) {
  const { libraryVersion } = useApp();
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [trackId, libraryVersion]);
  const style = { width: size, height: size };
  if (trackId == null || failed) {
    return (
      <div className={`cover placeholder ${className}`} style={style}>
        <AlbumIcon width={size * 0.5} height={size * 0.5} />
      </div>
    );
  }
  return <img className={`cover ${className}`} style={style} src={api.coverUrl(trackId, libraryVersion)} alt="" loading="lazy" onError={() => setFailed(true)} />;
}

/** A button that opens a small floating panel; closes on outside click or Escape. */
export function Popover({
  button,
  children,
  align = 'left',
  title,
}: {
  button: ReactNode;
  children: (close: () => void) => ReactNode;
  align?: 'left' | 'right';
  title?: string;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);
  // Moved left when it doesn't fit on the right. After every render, as its button can move while it is open (a filter's
  // text grows as values are picked). The page may have scrolled sideways to show the panel's focused field: undone.
  const panel = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!panel.current || align !== 'left') return;
    const page = panel.current.closest('.main') ?? document.documentElement;
    page.scrollLeft = 0;
    panel.current.style.marginLeft = '';
    const over = panel.current.getBoundingClientRect().right - (page.getBoundingClientRect().left + page.clientWidth - 8);
    if (over > 0) panel.current.style.marginLeft = `${-Math.ceil(over)}px`;
  });
  return (
    <div className="popover-anchor" ref={ref}>
      <span onClick={() => setOpen((o) => !o)} title={title}>
        {button}
      </span>
      {open && (
        <div className={`popover ${align}`} ref={panel}>
          {children(() => setOpen(false))}
        </div>
      )}
    </div>
  );
}

/** "Add to playlist" menu: existing playlists plus creating a new one inline. */
export function AddToPlaylist({ tracks, label }: { tracks: () => Promise<Track[]> | Track[]; label?: string }) {
  const { playlists, refreshPlaylists, notify } = useApp();
  const { t } = useTranslation();
  const nf = useNumberFormat();
  const [name, setName] = useState('');

  const add = async (playlistId: number, playlistName: string, close: () => void) => {
    const list = await tracks();
    const { added } = await api.addToPlaylist(playlistId, list.map((track) => track.id));
    await refreshPlaylists();
    notify(t('playlist.added', { count: added, name: playlistName }));
    close();
  };

  return (
    <Popover
      align="right"
      title={t('common.addToPlaylist')}
      button={
        <button className={label ? 'btn' : 'icon-btn'} aria-label={t('common.addToPlaylist')}>
          <PlaylistAddIcon />
          {label && <span>{label}</span>}
        </button>
      }
    >
      {(close) => (
        <div className="menu">
          <div className="menu-title">{t('common.addToPlaylist')}</div>
          {playlists.map((p) => (
            <button key={p.id} className="menu-item" onClick={() => add(p.id, p.name, close)}>
              {p.name} <span className="muted">({nf(p.track_count)})</span>
            </button>
          ))}
          <form
            className="menu-new"
            onSubmit={async (e) => {
              e.preventDefault();
              if (!name.trim()) return;
              const pl = await api.createPlaylist(name);
              setName('');
              await add(pl.id, pl.name, close);
            }}
          >
            <input placeholder={t('common.newPlaylistPlaceholder')} value={name} onChange={(e) => setName(e.target.value)} autoFocus={!playlists.length} />
            <button className="icon-btn" type="submit" aria-label={t('common.createPlaylist')} disabled={!name.trim()}>
              <PlusIcon />
            </button>
          </form>
        </div>
      )}
    </Popover>
  );
}

/** A small greyed-out loading symbol, e.g. in place of a number that is still being counted. */
export function Spinner() {
  const { t } = useTranslation();
  return <span className="count-spinner" role="status" aria-label={t('common.loading')} />;
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="empty">{children}</div>;
}
