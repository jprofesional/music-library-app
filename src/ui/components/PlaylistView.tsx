import { useCallback, useEffect, useState } from 'react';
import { api, formatDuration, type Playlist, type PlaylistItem } from '../api';
import { useApp } from '../app-context';
import { usePlayer } from '../player';
import { Empty } from './common';
import { AddQueueIcon, ListIcon, PlayIcon, TrashIcon } from './icons';
import { SongTable } from './SongTable';

export function PlaylistView({ id }: { id: number }) {
  const { refreshPlaylists, go, notify, libraryVersion } = useApp();
  const player = usePlayer();
  const [pl, setPl] = useState<(Playlist & { items: PlaylistItem[] }) | null>(null);
  const [renaming, setRenaming] = useState(false);
  const [name, setName] = useState('');

  const reload = useCallback(async () => {
    const p = await api.playlist(id);
    setPl(p);
    setName(p.name);
  }, [id]);

  useEffect(() => {
    reload().catch(() => go({ name: 'search' }));
  }, [reload, libraryVersion, go]);

  if (!pl) return <div className="view muted pad">Loading…</div>;
  const total = pl.items.reduce((s, t) => s + (t.duration ?? 0), 0);

  const remove = async (i: number) => {
    await api.removeFromPlaylist(id, pl.items[i].item_id);
    await Promise.all([reload(), refreshPlaylists()]);
  };
  const move = async (i: number, delta: number) => {
    const ids = pl.items.map((x) => x.item_id);
    [ids[i], ids[i + delta]] = [ids[i + delta], ids[i]];
    await api.reorderPlaylist(id, ids);
    await reload();
  };

  return (
    <div className="view">
      <div className="detail-head">
        <div className="cover placeholder" style={{ width: 180, height: 180 }}>
          <ListIcon width={72} height={72} />
        </div>
        <div>
          <div className="muted small upper">Playlist</div>
          {renaming ? (
            <form
              className="rename"
              onSubmit={async (e) => {
                e.preventDefault();
                if (!name.trim()) return;
                await api.renamePlaylist(id, name);
                setRenaming(false);
                await Promise.all([reload(), refreshPlaylists()]);
              }}
            >
              <input value={name} onChange={(e) => setName(e.target.value)} autoFocus />
              <button className="btn small" type="submit">
                Save
              </button>
              <button className="link-btn" type="button" onClick={() => setRenaming(false)}>
                Cancel
              </button>
            </form>
          ) : (
            <h1 onDoubleClick={() => setRenaming(true)} title="Double-click to rename">
              {pl.name}
            </h1>
          )}
          <div className="detail-sub">
            {pl.items.length} songs{total ? ` · ${formatDuration(total)}` : ''}
          </div>
          <div className="detail-actions">
            <button className="btn primary" disabled={!pl.items.length} onClick={() => player.playNow(pl.items)}>
              <PlayIcon /> Play
            </button>
            <button className="btn" disabled={!pl.items.length} onClick={() => player.enqueue(pl.items)}>
              <AddQueueIcon /> Add to queue
            </button>
            <button className="btn" onClick={() => setRenaming(true)}>
              Rename
            </button>
            <button
              className="btn danger"
              onClick={async () => {
                if (!confirm(`Delete playlist "${pl.name}"? The songs stay in your library.`)) return;
                await api.deletePlaylist(id);
                await refreshPlaylists();
                notify(`Deleted playlist "${pl.name}"`);
                go({ name: 'search' });
              }}
            >
              <TrashIcon /> Delete
            </button>
          </div>
        </div>
      </div>
      {pl.items.length ? (
        <SongTable tracks={pl.items} onRemove={remove} onMove={move} />
      ) : (
        <Empty>
          <p>This playlist is empty. Use the “Add to playlist” button on songs or albums to fill it.</p>
        </Empty>
      )}
    </div>
  );
}
