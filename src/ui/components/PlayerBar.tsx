import { displayTitle, formatDuration } from '../api';
import { useApp } from '../app-context';
import { usePlayer } from '../player';
import { Cover } from './common';
import { NextIcon, PauseIcon, PlayIcon, PrevIcon, QueueIcon, StopIcon, VolumeIcon } from './icons';

export function PlayerBar({ queueOpen, onToggleQueue }: { queueOpen: boolean; onToggleQueue(): void }) {
  const p = usePlayer();
  const { go } = useApp();
  const t = p.current;

  return (
    <footer className="player-bar">
      <div className="now-playing">
        {t ? (
          <>
            <Cover trackId={t.id} size={52} />
            <div className="np-text">
              <div className="ellipsis np-title" title={displayTitle(t)}>
                {displayTitle(t)}
              </div>
              <div className="muted small ellipsis">
                {t.artist ?? 'Unknown artist'}
                {t.album && (
                  <>
                    {' · '}
                    {t.album_id ? (
                      <a href="#" onClick={(e) => (e.preventDefault(), go({ name: 'album', id: t.album_id! }))}>
                        {t.album}
                      </a>
                    ) : (
                      t.album
                    )}
                  </>
                )}
              </div>
            </div>
          </>
        ) : (
          <div className="muted small">Nothing playing</div>
        )}
      </div>

      <div className="transport">
        <div className="buttons">
          <button className="icon-btn" onClick={p.prev} disabled={!t} aria-label="Previous" title="Previous">
            <PrevIcon width={22} height={22} />
          </button>
          <button className="round-btn" onClick={p.toggle} disabled={!p.queue.length} aria-label={p.playing ? 'Pause' : 'Play'} title={p.playing ? 'Pause' : 'Play'}>
            {p.playing ? <PauseIcon width={24} height={24} /> : <PlayIcon width={24} height={24} />}
          </button>
          <button className="icon-btn" onClick={p.stop} disabled={!t} aria-label="Stop" title="Stop">
            <StopIcon width={22} height={22} />
          </button>
          <button className="icon-btn" onClick={p.next} disabled={p.index + 1 >= p.queue.length} aria-label="Next" title="Next">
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
            disabled={!t}
            aria-label="Seek"
          />
          <span className="small muted time">{formatDuration(p.duration) || '0:00'}</span>
        </div>
        {p.error && <div className="player-error small">{p.error}</div>}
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
          aria-label="Volume"
          className="volume"
        />
        <button className={`icon-btn ${queueOpen ? 'on' : ''}`} onClick={onToggleQueue} aria-label="Queue" title="Queue">
          <QueueIcon width={22} height={22} />
          {p.queue.length > 0 && <span className="badge">{p.queue.length}</span>}
        </button>
      </div>
    </footer>
  );
}
