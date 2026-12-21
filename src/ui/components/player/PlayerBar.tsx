import { useTranslation } from 'react-i18next';
import { displayTitle, formatDuration } from '../../api';
import { useApp } from '../../app-context';
import { usePlayer } from '../../player';
import { Cover } from '../common';
import { NextIcon, PauseIcon, PlayIcon, PrevIcon, QueueIcon, StopIcon, VolumeIcon } from '../icons';

export function PlayerBar({ queueOpen, onToggleQueue }: { queueOpen: boolean; onToggleQueue(): void }) {
  const p = usePlayer();
  const { go } = useApp();
  const { t } = useTranslation();
  const track = p.current;

  return (
    <footer className="player-bar">
      <div className="now-playing">
        {track ? (
          <>
            <Cover trackId={track.id} size={52} />
            <div className="np-text">
              <div className="ellipsis np-title" title={displayTitle(track)}>
                {displayTitle(track)}
              </div>
              <div className="muted small ellipsis">
                {track.artist ?? t('common.unknownArtist')}
                {track.album && (
                  <>
                    {' · '}
                    {track.album_id ? (
                      <a href="#" onClick={(e) => (e.preventDefault(), go({ name: 'album', id: track.album_id! }))}>
                        {track.album}
                      </a>
                    ) : (
                      track.album
                    )}
                  </>
                )}
              </div>
            </div>
          </>
        ) : (
          <div className="muted small">{t('player.nothingPlaying')}</div>
        )}
      </div>

      <div className="transport">
        <div className="buttons">
          <button className="icon-btn" onClick={p.prev} disabled={!track} aria-label={t('player.previous')} title={t('player.previous')}>
            <PrevIcon width={22} height={22} />
          </button>
          <button className="round-btn" onClick={p.toggle} disabled={!p.queue.length} aria-label={p.playing ? t('common.pause') : t('common.play')} title={p.playing ? t('common.pause') : t('common.play')}>
            {p.playing ? <PauseIcon width={24} height={24} /> : <PlayIcon width={24} height={24} />}
          </button>
          <button className="icon-btn" onClick={p.stop} disabled={!track} aria-label={t('player.stop')} title={t('player.stop')}>
            <StopIcon width={22} height={22} />
          </button>
          <button className="icon-btn" onClick={p.next} disabled={p.index + 1 >= p.queue.length} aria-label={t('player.next')} title={t('player.next')}>
            <NextIcon width={22} height={22} />
          </button>
        </div>
        <div className="seek">
          <span className="small muted time">{formatDuration(p.time) || '0:00'}</span>
          <input
            type="range"
            min={0}
            max={p.duration || 0}
            step={0.5}
            value={Math.min(p.time, p.duration || 0)}
            onChange={(e) => p.seek(Number(e.target.value))}
            disabled={!track}
            aria-label={t('player.seek')}
          />
          <span className="small muted time">{formatDuration(p.duration) || '0:00'}</span>
        </div>
        {p.errorTitle && <div className="player-error small">{t('player.cannotPlay', { title: p.errorTitle })}</div>}
      </div>

      <div className="player-side">
        <VolumeIcon />
        <input
          type="range"
          min={0}
          max={1}
          step={0.01}
          value={p.volume}
          onChange={(e) => p.setVolume(Number(e.target.value))}
          aria-label={t('player.volume')}
          className="volume"
        />
        <button className={`icon-btn ${queueOpen ? 'on' : ''}`} onClick={onToggleQueue} aria-label={t('player.queue')} title={t('player.queue')}>
          <QueueIcon width={22} height={22} />
          {p.queue.length > 0 && <span className="badge">{p.queue.length}</span>}
        </button>
      </div>
    </footer>
  );
}
