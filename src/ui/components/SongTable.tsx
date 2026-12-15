// The song list on the search page, album pages and playlists (BL-5). Its columns are the user's choice (any tag
// can be one): drag a header to move it, drag its edge to resize, click it to sort, right-click a header (or use
// the ⋯ button) for the column menu. One layout is shared by every list; album pages leave out the Album column.
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { api, DEFAULT_SONG_COLUMNS, displayTitle, formatDuration, type SongColumn, type SongSort, type Track } from '../api';
import { useApp } from '../app-context';
import { tagLabel } from '../i18n/tagLabel';
import { usePlayer } from '../player';
import {
  BUILT_IN_COLUMNS, isTagColumn, MAX_COLUMNS, MIN_WIDTH, moveColumn, nextSort, NUMERIC_COLUMNS, setWidth, sortTracks, tagColumn,
  tagKeyOf, toggleColumn, type TagValues,
} from '../song-columns';
import { AddToPlaylist } from './common';
import { AddQueueIcon, CloseIcon, DownIcon, EditIcon, InfoIcon, PlayIcon, RenameIcon, TableIcon, TrashIcon, UpIcon } from './icons';

interface Props {
  tracks: Track[];
  showAlbum?: boolean;
  showTrackNo?: boolean;
  /** Sorting done by the caller (the search page sorts on the server). Without it, headers sort the list here. */
  sort?: SongSort;
  onSort?: (sort: SongSort) => void;
  /** Called with the index (in `tracks`) of the row to play; defaults to playing the list as shown from that row. */
  onPlay?: (index: number) => void;
  onRemove?: (index: number) => void;
  onMove?: (index: number, delta: number) => void;
}

const TAG_FETCH = 1000;

export function SongTable({ tracks, showAlbum = true, showTrackNo = false, sort, onSort, onPlay, onRemove, onMove }: Props) {
  const player = usePlayer();
  const { go, showInfo, editing, openEditor, openRename, openTable, ui, saveUi, libraryVersion } = useApp();
  const { t, i18n } = useTranslation();
  const canEdit = !!editing?.editing;

  // --- Columns ---------------------------------------------------------------------------------
  const saved = ui.songColumns?.length ? ui.songColumns : DEFAULT_SONG_COLUMNS;
  const columns = useMemo(() => {
    const shown = saved.filter((c) => showAlbum || c.id !== 'album');
    return shown.length ? shown : [{ id: 'title', width: null }];
  }, [saved, showAlbum]);
  const saveColumns = (next: SongColumn[]) => saveUi({ songColumns: next });
  const [liveWidth, setLiveWidth] = useState<{ id: string; width: number } | null>(null);
  const [drag, setDrag] = useState<{ from: number; to: number } | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);

  // Values of tag columns, fetched for the listed songs.
  const tagKeys = useMemo(() => columns.filter((c) => isTagColumn(c.id)).map((c) => tagKeyOf(c.id)), [columns]);
  const [tagValues, setTagValues] = useState<TagValues>({});
  const idsKey = tracks.map((tr) => tr.id).join(',');
  useEffect(() => {
    if (!tagKeys.length || !tracks.length) return;
    let live = true;
    const ids = [...new Set(tracks.map((tr) => tr.id))];
    const parts = Array.from({ length: Math.ceil(ids.length / TAG_FETCH) }, (_, i) => ids.slice(i * TAG_FETCH, (i + 1) * TAG_FETCH));
    void Promise.all(parts.map((p) => api.trackTagValues(p, tagKeys))).then(
      (results) => live && setTagValues(Object.assign({}, ...results.map((r) => r.values))),
      () => undefined,
    );
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [idsKey, tagKeys.join('\u0000'), libraryVersion]);

  // --- Sorting -----------------------------------------------------------------------------------
  // Without `onSort` (album pages, playlists) the list sorts here and a third click goes back to its own order.
  const [localSort, setLocalSort] = useState<SongSort | null>(null);
  const activeSort = onSort ? (sort ?? null) : localSort;
  const rows = useMemo(
    () => (onSort ? tracks.map((track, index) => ({ track, index })) : sortRows(tracks, localSort, tagValues)),
    [tracks, onSort, localSort, tagValues],
  );
  const clickSort = (id: string) => {
    const next = nextSort(activeSort, id, !onSort);
    if (onSort) onSort(next!);
    else setLocalSort(next);
  };
  const shownTracks = rows.map((r) => r.track);
  const play = (i: number) => (onPlay ? onPlay(rows[i].index) : player.playNow(shownTracks, i));

  // --- Selection (by track ID): click a box, Shift+click to select a range. ----------------------
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const lastClicked = useRef<number | null>(null);
  useEffect(() => {
    setSelected((sel) => {
      const ids = new Set(tracks.map((tr) => tr.id));
      const next = new Set([...sel].filter((id) => ids.has(id)));
      return next.size === sel.size ? sel : next;
    });
  }, [tracks]);
  const toggle = (i: number, shift: boolean) => {
    setSelected((sel) => {
      const next = new Set(sel);
      const on = !sel.has(shownTracks[i].id);
      const from = shift && lastClicked.current !== null ? Math.min(lastClicked.current, i) : i;
      const to = shift && lastClicked.current !== null ? Math.max(lastClicked.current, i) : i;
      for (let k = from; k <= to; k++) {
        if (on) next.add(shownTracks[k].id);
        else next.delete(shownTracks[k].id);
      }
      return next;
    });
    lastClicked.current = i;
  };
  const allSelected = tracks.length > 0 && tracks.every((tr) => selected.has(tr.id));
  const selectedTracks = shownTracks.filter((tr, i) => selected.has(tr.id) && shownTracks.findIndex((x) => x.id === tr.id) === i);
  const selectedIds = selectedTracks.map((tr) => tr.id);

  // --- Header interactions -------------------------------------------------------------------------
  const label = (id: string) => (isTagColumn(id) ? tagLabel(tagKeyOf(id)) : t(`table.columns.${id}` as 'table.columns.title'));
  const startResize = (e: React.MouseEvent, col: SongColumn) => {
    e.preventDefault();
    e.stopPropagation();
    const th = (e.currentTarget as HTMLElement).parentElement!;
    const startX = e.clientX;
    const startW = th.getBoundingClientRect().width;
    let width = startW;
    const move = (ev: MouseEvent) => {
      width = Math.max(MIN_WIDTH, startW + ev.clientX - startX);
      setLiveWidth({ id: col.id, width });
    };
    const up = () => {
      window.removeEventListener('mousemove', move);
      window.removeEventListener('mouseup', up);
      setLiveWidth(null);
      if (Math.abs(width - startW) >= 2) saveColumns(setWidth(saved, col.id, width));
    };
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
  };
  /** Index in the saved list of a shown column (album pages hide one, so indexes differ). */
  const savedIndex = (shownIndex: number) =>
    shownIndex >= columns.length ? saved.length : saved.findIndex((c) => c.id === columns[shownIndex].id);
  // Dragging a header moves its column (mouse events, like the table editor; a click without moving sorts).
  const headRow = useRef<HTMLTableRowElement>(null);
  const dragged = useRef(false);
  const startMove = (e: React.MouseEvent, from: number) => {
    if (e.button !== 0) return;
    e.preventDefault(); // no text selection while dragging
    const startX = e.clientX;
    let to: number | null = null;
    const gapAt = (x: number) => {
      const heads = [...(headRow.current?.querySelectorAll<HTMLElement>('th.col-head') ?? [])];
      const i = heads.findIndex((h) => x < h.getBoundingClientRect().left + h.getBoundingClientRect().width / 2);
      return i < 0 ? heads.length : i;
    };
    const move = (ev: MouseEvent) => {
      if (to === null && Math.abs(ev.clientX - startX) < 6) return;
      to = gapAt(ev.clientX);
      dragged.current = true;
      setDrag({ from, to });
    };
    const up = () => {
      window.removeEventListener('mousemove', move);
      window.removeEventListener('mouseup', up);
      setDrag(null);
      if (to !== null) saveColumns(moveColumn(saved, savedIndex(from), savedIndex(to)));
      // The click that ends a drag must not also sort.
      setTimeout(() => (dragged.current = false));
    };
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
  };
  const widthOf = (c: SongColumn) => (liveWidth?.id === c.id ? liveWidth.width : c.width);
  const actionsWidth = (onMove || onRemove ? 190 : 110) + (canEdit ? 30 : 0);
  const minWidth = 34 + 48 + actionsWidth + columns.reduce((n, c) => n + (widthOf(c) ?? 110), 0);

  const cell = (id: string, track: Track): ReactNode => {
    if (isTagColumn(id)) {
      const text = (tagValues[track.id]?.[tagKeyOf(id)] ?? []).join('; ');
      return <span title={text}>{text}</span>;
    }
    switch (id) {
      case 'title':
        return (
          <>
            <div className="ellipsis" title={track.rel_path}>
              {displayTitle(track)}
            </div>
            {!track.title && <div className="muted small ellipsis">{track.rel_path}</div>}
          </>
        );
      case 'album':
        return track.album_id ? (
          <a href="#" onClick={(e) => (e.preventDefault(), go({ name: 'album', id: track.album_id! }))}>
            {track.album}
          </a>
        ) : (
          track.album
        );
      case 'artist': return track.artist;
      case 'albumartist': return track.album_artist;
      case 'track': return track.track_no;
      case 'disc': return track.disc_no;
      case 'year': return track.year;
      case 'genre': return track.genre;
      case 'time': return formatDuration(track.duration);
      case 'filename': return <span title={track.rel_path}>{track.filename}</span>;
      case 'folder': {
        const folder = track.rel_path.slice(0, Math.max(0, track.rel_path.length - track.filename.length - 1));
        return <span title={folder}>{folder}</span>;
      }
      case 'format': return track.format?.toUpperCase();
      case 'bitrate': return track.bitrate ? t('table.kbps', { value: Math.round(track.bitrate > 10000 ? track.bitrate / 1000 : track.bitrate) }) : '';
      case 'added': return track.added_at ? new Date(track.added_at * 1000).toLocaleDateString(i18n.language) : '';
      default: return null;
    }
  };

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
      <table className="songs" style={{ minWidth }}>
        <colgroup>
          <col style={{ width: 34 }} />
          <col style={{ width: 48 }} />
          {columns.map((c) => (
            <col key={c.id} style={widthOf(c) ? { width: widthOf(c)! } : undefined} />
          ))}
          <col style={{ width: actionsWidth }} />
        </colgroup>
        <thead
          onContextMenu={(e) => {
            e.preventDefault();
            setMenu({ x: e.clientX, y: e.clientY });
          }}
        >
          <tr ref={headRow}>
            <th className="col-check">
              <input
                type="checkbox"
                aria-label={t('selection.all')}
                checked={allSelected}
                onChange={() => setSelected(allSelected ? new Set() : new Set(tracks.map((tr) => tr.id)))}
              />
            </th>
            <th className="col-num">{showTrackNo ? t('table.number') : ''}</th>
            {columns.map((c, i) => {
              const sorted = activeSort?.key === c.id ? activeSort.dir : null;
              const dropBefore = drag && drag.to === i && drag.from !== i && drag.from + 1 !== i;
              const dropAfter = drag && drag.to === columns.length && i === columns.length - 1 && drag.from !== i;
              return (
                <th
                  key={c.id}
                  className={`col-head ${NUMERIC_COLUMNS.has(c.id) ? 'num' : ''} ${drag?.from === i ? 'moving' : ''} ${dropBefore ? 'drop-before' : ''} ${dropAfter ? 'drop-after' : ''}`}
                  aria-sort={sorted === 'asc' ? 'ascending' : sorted === 'desc' ? 'descending' : 'none'}
                  onMouseDown={(e) => startMove(e, i)}
                >
                  <button className="col-sort" onClick={() => !dragged.current && clickSort(c.id)} title={t('table.sortHint')}>
                    <span className="ellipsis">{label(c.id)}</span>
                    {sorted && (sorted === 'asc' ? <UpIcon width={14} height={14} /> : <DownIcon width={14} height={14} />)}
                  </button>
                  <span
                    className="col-resize"
                    aria-hidden="true"
                    onMouseDown={(e) => startResize(e, c)}
                    onDoubleClick={() => saveColumns(setWidth(saved, c.id, null))}
                    title={t('table.resizeHint')}
                  />
                </th>
              );
            })}
            <th className="col-actions">
              <button
                className="icon-btn col-menu-btn"
                aria-label={t('table.menu.open')}
                title={t('table.menu.open')}
                aria-haspopup="dialog"
                aria-expanded={!!menu}
                onClick={(e) => {
                  const r = e.currentTarget.getBoundingClientRect();
                  setMenu(menu ? null : { x: r.right, y: r.bottom + 4 });
                }}
              >
                ⋯
              </button>
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map(({ track, index }, i) => {
            const isCurrent = player.current?.id === track.id;
            return (
              <tr key={`${track.id}-${index}`} className={`${isCurrent ? 'current' : ''} ${selected.has(track.id) ? 'selected' : ''}`} onDoubleClick={() => play(i)}>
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
                {columns.map((c) => (
                  <td key={c.id} className={`${c.id === 'title' ? 'title-cell' : 'ellipsis'} ${NUMERIC_COLUMNS.has(c.id) ? 'num' : ''}`}>
                    {cell(c.id, track)}
                  </td>
                ))}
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
                    {/* Moving only makes sense in the playlist's own order, not while it is sorted by a column. */}
                    {onMove && !activeSort && (
                      <>
                        <button className="icon-btn" title={t('common.moveUp')} aria-label={t('common.moveUp')} onClick={() => onMove(index, -1)} disabled={index === 0}>
                          <UpIcon />
                        </button>
                        <button className="icon-btn" title={t('common.moveDown')} aria-label={t('common.moveDown')} onClick={() => onMove(index, 1)} disabled={index === tracks.length - 1}>
                          <DownIcon />
                        </button>
                      </>
                    )}
                    {onRemove && (
                      <button className="icon-btn" title={t('common.remove')} aria-label={t('common.remove')} onClick={() => onRemove(index)}>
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
      {menu && (
        <ColumnMenu
          at={menu}
          columns={saved}
          label={label}
          onChange={saveColumns}
          onClose={() => setMenu(null)}
          sortedInPage={!onSort && !!localSort}
          onClearSort={() => setLocalSort(null)}
        />
      )}
    </div>
  );
}

/** Rows sorted by a column, with each row's index in the original list (for play, move and remove). */
function sortRows(tracks: Track[], sort: SongSort | null, tags: TagValues) {
  const indexed = tracks.map((track, index) => ({ ...track, __index: index }));
  return sortTracks(indexed, sort, tags).map((tr) => ({ track: tr as Track, index: tr.__index }));
}

/** Column menu: show, hide and order columns, add any tag as a column, or go back to the default layout. */
function ColumnMenu({
  at,
  columns,
  label,
  onChange,
  onClose,
  sortedInPage,
  onClearSort,
}: {
  at: { x: number; y: number };
  columns: SongColumn[];
  label: (id: string) => string;
  onChange: (columns: SongColumn[]) => void;
  onClose: () => void;
  sortedInPage: boolean;
  onClearSort: () => void;
}) {
  const { t } = useTranslation();
  const ref = useRef<HTMLDivElement>(null);
  const [tagKeys, setTagKeys] = useState<{ key: string; label: string }[]>([]);
  const [newTag, setNewTag] = useState('');
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    const onClose = () => closeRef.current();
    void api.tags().then((r) => setTagKeys(r.keys.map((k) => ({ key: k.key, label: tagLabel(k.key, k.label) }))), () => undefined);
    const onDown = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && onClose();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    ref.current?.querySelector<HTMLElement>('input:not(:disabled), button:not(:disabled)')?.focus();
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, []);

  // Keep the menu inside the window.
  const style = { left: Math.max(8, Math.min(at.x - 300, window.innerWidth - 320)), top: Math.max(8, Math.min(at.y, window.innerHeight - 440)) };
  const shownIds = new Set(columns.map((c) => c.id));
  const hidden = BUILT_IN_COLUMNS.filter((id) => !shownIds.has(id));
  const addable = tagKeys.filter((k) => !shownIds.has(tagColumn(k.key)));
  const addTag = () => {
    const typed = newTag.trim();
    const key = tagKeys.find((k) => k.key === typed || k.label === typed)?.key ?? typed;
    if (!key) return;
    onChange(toggleColumn(columns, tagColumn(key)));
    setNewTag('');
  };
  const isDefault = JSON.stringify(columns) === JSON.stringify(DEFAULT_SONG_COLUMNS);

  return (
    <div className="column-menu" ref={ref} style={style} role="dialog" aria-label={t('table.menu.title')}>
      <div className="muted small upper">{t('table.menu.shown')}</div>
      <ul>
        {columns.map((c, i) => (
          <li key={c.id}>
            <label className="check-row">
              <input type="checkbox" checked disabled={columns.length === 1} onChange={() => onChange(toggleColumn(columns, c.id))} />
              <span className="ellipsis">{label(c.id)}</span>
            </label>
            <button className="icon-btn" aria-label={t('table.menu.moveLeft', { column: label(c.id) })} title={t('table.menu.moveLeft', { column: label(c.id) })} disabled={i === 0} onClick={() => onChange(moveColumn(columns, i, i - 1))}>
              <UpIcon width={16} height={16} />
            </button>
            <button className="icon-btn" aria-label={t('table.menu.moveRight', { column: label(c.id) })} title={t('table.menu.moveRight', { column: label(c.id) })} disabled={i === columns.length - 1} onClick={() => onChange(moveColumn(columns, i, i + 2))}>
              <DownIcon width={16} height={16} />
            </button>
          </li>
        ))}
      </ul>
      {hidden.length > 0 && (
        <>
          <div className="muted small upper">{t('table.menu.more')}</div>
          <ul>
            {hidden.map((id) => (
              <li key={id}>
                <label className="check-row">
                  <input type="checkbox" checked={false} disabled={columns.length >= MAX_COLUMNS} onChange={() => onChange(toggleColumn(columns, id))} />
                  <span className="ellipsis">{label(id)}</span>
                </label>
              </li>
            ))}
          </ul>
        </>
      )}
      <form
        className="inline-form"
        onSubmit={(e) => {
          e.preventDefault();
          addTag();
        }}
      >
        <input list="song-column-tags" value={newTag} onChange={(e) => setNewTag(e.target.value)} placeholder={t('table.menu.addTag')} aria-label={t('table.menu.addTag')} />
        <datalist id="song-column-tags">
          {addable.map((k) => (
            <option key={k.key} value={k.key}>
              {k.label}
            </option>
          ))}
        </datalist>
        <button className="btn small" type="submit" disabled={!newTag.trim() || columns.length >= MAX_COLUMNS}>
          {t('table.menu.add')}
        </button>
      </form>
      <div className="row wrap column-menu-foot">
        {sortedInPage && (
          <button className="link-btn" onClick={onClearSort}>
            {t('table.menu.ownOrder')}
          </button>
        )}
        <button className="link-btn" disabled={isDefault} onClick={() => onChange(DEFAULT_SONG_COLUMNS)}>
          {t('table.menu.reset')}
        </button>
      </div>
    </div>
  );
}
