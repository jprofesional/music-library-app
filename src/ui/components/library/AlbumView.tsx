import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api, ApiError, formatDuration, type Album, type Track } from '../../api';
import { useApp } from '../../app-context';
import { errorMessage } from '../../i18n/errors';
import { usePlayer } from '../../player';
import { AddToPlaylist, Cover } from '../common';
import { AddQueueIcon, BackIcon, EditIcon, PlayIcon, RenameIcon, TableIcon } from '../icons';
import { SongTable } from '../song-table/SongTable';

export function AlbumView({ id }: { id: number }) {
  const { back, replace, libraryVersion, editing, openEditor, openRename, openTable } = useApp();
  const { t } = useTranslation();
  const player = usePlayer();
  const [album, setAlbum] = useState<(Album & { tracks: Track[] }) | null>(null);
  const [error, setError] = useState<unknown>(null);

  // Editing the album or album artist tags moves the songs to another album: follow them there.
  const shownTracks = useRef<number[]>([]);
  useEffect(() => {
    api.album(id).then(
      (a) => {
        shownTracks.current = a.tracks.map((tr) => tr.id);
        setAlbum(a);
      },
      async (e) => {
        if (e instanceof ApiError && e.code === 'NOT_FOUND' && shownTracks.current.length) {
          const moved = await api.track(shownTracks.current[0]).catch(() => null);
          if (moved?.album_id) return replace({ name: 'album', id: moved.album_id });
        }
        setError(e);
      },
    );
  }, [id, libraryVersion, replace]);

  if (error) return <div className="view error-box">{errorMessage(error)}</div>;
  if (!album) return <div className="view muted pad">{t('common.loading')}</div>;
  const total = album.tracks.reduce((s, track) => s + (track.duration ?? 0), 0);

  return (
    <div className="view">
      <button className="link-btn back" onClick={back}>
        <BackIcon /> {t('common.back')}
      </button>
      <div className="detail-head">
        <Cover trackId={album.cover_track_id} size={180} />
        <div>
          <div className="muted small upper">{t('album.label')}</div>
          <h1>{album.name}</h1>
          <div className="detail-sub">
            {album.artist ?? t('common.unknownArtist')}
            {album.year ? ` · ${album.year}` : ''} · {t('common.songCount', { count: album.tracks.length })}
            {total ? ` · ${formatDuration(total)}` : ''}
          </div>
          <div className="detail-actions">
            <button className="btn primary" onClick={() => player.playNow(album.tracks)}>
              <PlayIcon /> {t('common.play')}
            </button>
            <button className="btn" onClick={() => player.enqueue(album.tracks)}>
              <AddQueueIcon /> {t('common.addToQueue')}
            </button>
            <AddToPlaylist tracks={() => album.tracks} label={t('common.addToPlaylist')} />
            {editing?.editing && (
              <>
                <button className="btn" onClick={() => openEditor(album.tracks.map((tr) => tr.id))}>
                  <EditIcon /> {t('album.editTags')}
                </button>
                <button className="btn" onClick={() => openTable(album.tracks.map((tr) => tr.id))}>
                  <TableIcon /> {t('tableEditor.open')}
                </button>
                <button className="btn" onClick={() => openRename(album.tracks.map((tr) => tr.id))}>
                  <RenameIcon /> {t('selection.rename')}
                </button>
              </>
            )}
          </div>
        </div>
      </div>
      <SongTable tracks={album.tracks} showAlbum={false} showTrackNo />
    </div>
  );
}
