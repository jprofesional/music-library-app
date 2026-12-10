import { displayTitle, formatDuration } from '../api';
import { usePlayer } from '../player';
import { AddToPlaylist } from './common';
import { CloseIcon, DownIcon, UpIcon } from './icons';

export function QueuePanel({ onClose }: { onClose(): void }) {
  const p = usePlayer();
  return (
    <aside className="queue-panel" aria-label="Play queue">
      <div className="panel-head">
        <h2>Queue</h2>
        <div className="row">
          {p.queue.length > 0 && <AddToPlaylist tracks={() => p.queue.map((q) => q.track)} />}
          {p.queue.length > 0 && (
            <button className="link-btn" onClick={p.clear}>
              Clear
            </button>
          )}
          <button className="icon-btn" onClick={onClose} aria-label="Close queue">
            <CloseIcon />
          </button>
        </div>
      </div>
      {!p.queue.length && <div className="muted pad">The queue is empty. Use “Add to queue” on songs or albums.</div>}
      <ol className="queue-list">
        {p.queue.map((item, i) => (
          <li key={item.uid} className={i === p.index ? 'current' : ''}>
            <button className="queue-item" onDoubleClick={() => p.playAt(i)} onClick={() => p.playAt(i)} title="Play">
              <div className="ellipsis">{displayTitle(item.track)}</div>
              <div className="muted small ellipsis">
                {item.track.artist ?? ''} {item.track.duration ? `· ${formatDuration(item.track.duration)}` : ''}
              </div>
            </button>
            <div className="queue-actions">
              <button className="icon-btn" onClick={() => p.move(i, -1)} disabled={i === 0} aria-label="Move up">
                <UpIcon />
              </button>
              <button className="icon-btn" onClick={() => p.move(i, 1)} disabled={i === p.queue.length - 1} aria-label="Move down">
                <DownIcon />
              </button>
              <button className="icon-btn" onClick={() => p.remove(i)} aria-label="Remove from queue">
                <CloseIcon width={16} height={16} />
              </button>
            </div>
          </li>
        ))}
      </ol>
    </aside>
  );
}
