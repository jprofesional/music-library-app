import { useTranslation } from 'react-i18next';
import { api, type Album } from '../../api';
import { useApp } from '../../app-context';
import { usePlayer } from '../../player';
import { AddToPlaylist, Cover } from '../common';
import { AddQueueIcon, PlayIcon } from '../icons';

export function AlbumGrid({ albums }: { albums: Album[] }) {
  const { go } = useApp();
  const { t } = useTranslation();
  const player = usePlayer();
  const tracksOf = async (id: number) => (await api.album(id)).tracks;

  return (
    <div className="album-grid">
      {albums.map((a) => (
        <div key={a.id} className="album-card">
          <div className="album-cover-wrap" onClick={() => go({ name: 'album', id: a.id })}>
            <Cover trackId={a.cover_track_id} size={160} />
            <div className="album-hover">
              <button
                className="round-btn"
                aria-label={t('album.play', { name: a.name })}
                onClick={async (e) => {
                  e.stopPropagation();
                  player.playNow(await tracksOf(a.id));
                }}
              >
                <PlayIcon width={24} height={24} />
              </button>
            </div>
          </div>
          <div className="album-meta">
            <a href="#" className="album-name ellipsis" title={a.name} onClick={(e) => (e.preventDefault(), go({ name: 'album', id: a.id }))}>
              {a.name}
            </a>
            <div className="muted small ellipsis" title={a.artist ?? ''}>
              {a.artist ?? t('common.unknownArtist')}
              {a.year ? ` · ${a.year}` : ''}
            </div>
            <div className="muted small album-foot">
              <span>
                {a.matched_tracks != null && a.matched_tracks !== a.track_count
                  ? t('album.matchCount', { count: a.matched_tracks, total: a.track_count })
                  : t('common.songCount', { count: a.track_count })}
              </span>
              <span className="album-actions">
                <button
                  className="icon-btn"
                  title={t('common.addToQueue')}
                  aria-label={t('album.addToQueue')}
                  onClick={async () => player.enqueue(await tracksOf(a.id))}
                >
                  <AddQueueIcon />
                </button>
                <AddToPlaylist tracks={() => tracksOf(a.id)} />
              </span>
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}
