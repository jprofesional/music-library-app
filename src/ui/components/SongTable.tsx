import { displayTitle, formatDuration, type Track } from '../api';
import { useApp } from '../app-context';
import { usePlayer } from '../player';
import { AddToPlaylist } from './common';
import { AddQueueIcon, InfoIcon, PlayIcon, TrashIcon, UpIcon, DownIcon } from './icons';

interface Props {
  tracks: Track[];
  showAlbum?: boolean;
  showTrackNo?: boolean;
  /** Called with the index of the row to play; defaults to playing the list from that row. */
  onPlay?: (index: number) => void;
  onRemove?: (index: number) => void;
  onMove?: (index: number, delta: number) => void;
}

export function SongTable({ tracks, showAlbum = true, showTrackNo = false, onPlay, onRemove, onMove }: Props) {
  const player = usePlayer();
  const { go, showInfo } = useApp();
  const play = onPlay ?? ((i: number) => player.playNow(tracks, i));

  return (
    <div className="table-wrap">
    <table className="songs">
      <thead>
        <tr>
          <th className="col-num">{showTrackNo ? '#' : ''}</th>
          <th>Title</th>
          <th>Artist</th>
          {showAlbum && <th>Album</th>}
          <th className="col-year">Year</th>
          <th className="col-time">Time</th>
          <th className="col-actions" style={{ width: onMove || onRemove ? 190 : 110 }} />
        </tr>
      </thead>
      <tbody>
        {tracks.map((t, i) => {
          const isCurrent = player.current?.id === t.id;
          return (
            <tr key={`${t.id}-${i}`} className={isCurrent ? 'current' : ''} onDoubleClick={() => play(i)}>
              <td className="col-num">
                <button className="icon-btn row-play" onClick={() => play(i)} aria-label={`Play ${displayTitle(t)}`}>
                  <PlayIcon />
                </button>
                <span className="row-num">{showTrackNo ? (t.track_no ?? '') : i + 1}</span>
              </td>
              <td className="title-cell">
                <div className="ellipsis" title={t.rel_path}>
                  {displayTitle(t)}
                </div>
                {!t.title && <div className="muted small ellipsis">{t.rel_path}</div>}
              </td>
              <td className="ellipsis">{t.artist}</td>
              {showAlbum && (
                <td className="ellipsis">
                  {t.album_id ? (
                    <a href="#" onClick={(e) => (e.preventDefault(), go({ name: 'album', id: t.album_id! }))}>
                      {t.album}
                    </a>
                  ) : (
                    t.album
                  )}
                </td>
              )}
              <td className="col-year">{t.year ?? ''}</td>
              <td className="col-time">{formatDuration(t.duration)}</td>
              <td className="col-actions">
                <div className="row-actions">
                  <button className="icon-btn" title="Add to queue" aria-label="Add to queue" onClick={() => player.enqueue([t])}>
                    <AddQueueIcon />
                  </button>
                  <AddToPlaylist tracks={() => [t]} />
                  <button className="icon-btn" title="All tags" aria-label="Show all tags" onClick={() => showInfo(t.id)}>
                    <InfoIcon />
                  </button>
                  {onMove && (
                    <>
                      <button className="icon-btn" title="Move up" aria-label="Move up" onClick={() => onMove(i, -1)} disabled={i === 0}>
                        <UpIcon />
                      </button>
                      <button className="icon-btn" title="Move down" aria-label="Move down" onClick={() => onMove(i, 1)} disabled={i === tracks.length - 1}>
                        <DownIcon />
                      </button>
                    </>
                  )}
                  {onRemove && (
                    <button className="icon-btn" title="Remove" aria-label="Remove" onClick={() => onRemove(i)}>
                      <TrashIcon />
                    </button>
                  )}
                </div>
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
    </div>
  );
}
