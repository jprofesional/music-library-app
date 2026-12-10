import { useEffect, useState } from 'react';
import { api, formatDuration, type Album, type Track } from '../api';
import { useApp } from '../app-context';
import { usePlayer } from '../player';
import { AddToPlaylist, Cover } from './common';
import { AddQueueIcon, BackIcon, PlayIcon } from './icons';
import { SongTable } from './SongTable';

export function AlbumView({ id }: { id: number }) {
  const { back, libraryVersion } = useApp();
  const player = usePlayer();
  const [album, setAlbum] = useState<(Album & { tracks: Track[] }) | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.album(id).then(setAlbum, (e: Error) => setError(e.message));
  }, [id, libraryVersion]);

  if (error) return <div className="view error-box">{error}</div>;
  if (!album) return <div className="view muted pad">Loading…</div>;
  const total = album.tracks.reduce((s, t) => s + (t.duration ?? 0), 0);

  return (
    <div className="view">
      <button className="link-btn back" onClick={back}>
        <BackIcon /> Back
      </button>
      <div className="detail-head">
        <Cover trackId={album.cover_track_id} size={180} />
        <div>
          <div className="muted small upper">Album</div>
          <h1>{album.name}</h1>
          <div className="detail-sub">
            {album.artist ?? 'Unknown artist'}
            {album.year ? ` · ${album.year}` : ''} · {album.tracks.length} songs{total ? ` · ${formatDuration(total)}` : ''}
          </div>
          <div className="detail-actions">
            <button className="btn primary" onClick={() => player.playNow(album.tracks)}>
              <PlayIcon /> Play
            </button>
            <button className="btn" onClick={() => player.enqueue(album.tracks)}>
              <AddQueueIcon /> Add to queue
            </button>
            <AddToPlaylist tracks={() => album.tracks} label="Add to playlist" />
          </div>
        </div>
      </div>
      <SongTable tracks={album.tracks} showAlbum={false} showTrackNo />
    </div>
  );
}
