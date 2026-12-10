import { useTranslation } from 'react-i18next';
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
  const { t } = useTranslation();
  const play = onPlay ?? ((i: number) => player.playNow(tracks, i));

  return (
    <div className="table-wrap">
    <table className="songs">
      <thead>
        <tr>
          <th className="col-num">{showTrackNo ? t('table.number') : ''}</th>
          <th>{t('table.title')}</th>
          <th>{t('table.artist')}</th>
          {showAlbum && <th>{t('table.album')}</th>}
          <th className="col-year">{t('table.year')}</th>
          <th className="col-time">{t('table.time')}</th>
          <th className="col-actions" style={{ width: onMove || onRemove ? 190 : 110 }} />
        </tr>
      </thead>
      <tbody>
        {tracks.map((track, i) => {
          const isCurrent = player.current?.id === track.id;
          return (
            <tr key={`${track.id}-${i}`} className={isCurrent ? 'current' : ''} onDoubleClick={() => play(i)}>
              <td className="col-num">
                <button className="icon-btn row-play" onClick={() => play(i)} aria-label={t('table.play', { title: displayTitle(track) })}>
                  <PlayIcon />
                </button>
                <span className="row-num">{showTrackNo ? (track.track_no ?? '') : i + 1}</span>
              </td>
              <td className="title-cell">
                <div className="ellipsis" title={track.rel_path}>
                  {displayTitle(track)}
                </div>
                {!track.title && <div className="muted small ellipsis">{track.rel_path}</div>}
              </td>
              <td className="ellipsis">{track.artist}</td>
              {showAlbum && (
                <td className="ellipsis">
                  {track.album_id ? (
                    <a href="#" onClick={(e) => (e.preventDefault(), go({ name: 'album', id: track.album_id! }))}>
                      {track.album}
                    </a>
                  ) : (
                    track.album
                  )}
                </td>
              )}
              <td className="col-year">{track.year ?? ''}</td>
              <td className="col-time">{formatDuration(track.duration)}</td>
              <td className="col-actions">
                <div className="row-actions">
                  <button className="icon-btn" title={t('common.addToQueue')} aria-label={t('common.addToQueue')} onClick={() => player.enqueue([track])}>
                    <AddQueueIcon />
                  </button>
                  <AddToPlaylist tracks={() => [track]} />
                  <button className="icon-btn" title={t('common.allTags')} aria-label={t('common.showAllTags')} onClick={() => showInfo(track.id)}>
                    <InfoIcon />
                  </button>
                  {onMove && (
                    <>
                      <button className="icon-btn" title={t('common.moveUp')} aria-label={t('common.moveUp')} onClick={() => onMove(i, -1)} disabled={i === 0}>
                        <UpIcon />
                      </button>
                      <button className="icon-btn" title={t('common.moveDown')} aria-label={t('common.moveDown')} onClick={() => onMove(i, 1)} disabled={i === tracks.length - 1}>
                        <DownIcon />
                      </button>
                    </>
                  )}
                  {onRemove && (
                    <button className="icon-btn" title={t('common.remove')} aria-label={t('common.remove')} onClick={() => onRemove(i)}>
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
