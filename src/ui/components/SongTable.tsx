import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { displayTitle, formatDuration, type Track } from '../api';
import { useApp } from '../app-context';
import { usePlayer } from '../player';
import { AddToPlaylist } from './common';
import { AddQueueIcon, CloseIcon, DownIcon, EditIcon, InfoIcon, PlayIcon, RenameIcon, TableIcon, TrashIcon, UpIcon } from './icons';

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
  const { go, showInfo, editing, openEditor, openRename, openTable } = useApp();
  const { t } = useTranslation();
  const play = onPlay ?? ((i: number) => player.playNow(tracks, i));
  const canEdit = !!editing?.editing;

  // Selection (by track ID): click a box, Shift+click to select a range.
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const lastClicked = useRef<number | null>(null);
  useEffect(() => {
    // Keep only songs still listed (e.g. after a new search).
    setSelected((sel) => {
      const ids = new Set(tracks.map((tr) => tr.id));
      const next = new Set([...sel].filter((id) => ids.has(id)));
      return next.size === sel.size ? sel : next;
    });
  }, [tracks]);
  const toggle = (i: number, shift: boolean) => {
    setSelected((sel) => {
      const next = new Set(sel);
      const on = !sel.has(tracks[i].id);
      const from = shift && lastClicked.current !== null ? Math.min(lastClicked.current, i) : i;
      const to = shift && lastClicked.current !== null ? Math.max(lastClicked.current, i) : i;
      for (let k = from; k <= to; k++) {
        if (on) next.add(tracks[k].id);
        else next.delete(tracks[k].id);
      }
      return next;
    });
    lastClicked.current = i;
  };
  const allSelected = tracks.length > 0 && tracks.every((tr) => selected.has(tr.id));
  const selectedTracks = tracks.filter((tr, i) => selected.has(tr.id) && tracks.findIndex((x) => x.id === tr.id) === i);
  const selectedIds = selectedTracks.map((tr) => tr.id);

  return (
    <div className="table-wrap">
    {selected.size > 0 && (
      <div className="selection-bar" role="toolbar" aria-label={t('selection.label')}>
        <span>{t('selection.count', { count: selectedIds.length })}</span>
        <button className="btn small" onClick={() => player.enqueue(selectedTracks)}>
          <AddQueueIcon /> {t('common.addToQueue')}
        </button>
        <AddToPlaylist tracks={() => selectedTracks} label={t('common.addToPlaylist')} />
        {canEdit && (
          <>
            <button className="btn small" onClick={() => openEditor(selectedIds)}>
              <EditIcon /> {t('selection.editTags')}
            </button>
            <button className="btn small" onClick={() => openTable(selectedIds)}>
              <TableIcon /> {t('tableEditor.open')}
            </button>
            <button className="btn small" onClick={() => openRename(selectedIds)}>
              <RenameIcon /> {t('selection.rename')}
            </button>
          </>
        )}
        <button className="icon-btn" title={t('selection.clear')} aria-label={t('selection.clear')} onClick={() => setSelected(new Set())}>
          <CloseIcon />
        </button>
      </div>
    )}
    <table className="songs">
      <thead>
        <tr>
          <th className="col-check">
            <input
              type="checkbox"
              aria-label={t('selection.all')}
              checked={allSelected}
              onChange={() => setSelected(allSelected ? new Set() : new Set(tracks.map((tr) => tr.id)))}
            />
          </th>
          <th className="col-num">{showTrackNo ? t('table.number') : ''}</th>
          <th>{t('table.title')}</th>
          <th>{t('table.artist')}</th>
          {showAlbum && <th>{t('table.album')}</th>}
          <th className="col-year">{t('table.year')}</th>
          <th className="col-time">{t('table.time')}</th>
          <th className="col-actions" style={{ width: (onMove || onRemove ? 190 : 110) + (canEdit ? 30 : 0) }} />
        </tr>
      </thead>
      <tbody>
        {tracks.map((track, i) => {
          const isCurrent = player.current?.id === track.id;
          return (
            <tr key={`${track.id}-${i}`} className={`${isCurrent ? 'current' : ''} ${selected.has(track.id) ? 'selected' : ''}`} onDoubleClick={() => play(i)}>
              <td className="col-check">
                <input
                  type="checkbox"
                  aria-label={t('selection.select', { title: displayTitle(track) })}
                  checked={selected.has(track.id)}
                  onChange={() => undefined}
                  onClick={(e) => toggle(i, e.shiftKey)}
                />
              </td>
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
                  {canEdit && (
                    <button className="icon-btn" title={t('selection.editTags')} aria-label={t('selection.editTagsOf', { title: displayTitle(track) })} onClick={() => openEditor([track.id])}>
                      <EditIcon />
                    </button>
                  )}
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
