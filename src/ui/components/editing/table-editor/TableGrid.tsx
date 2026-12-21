// The table editor's grid: header, row numbers, file names and cells, with the cell being edited. Only the visible rows
// are drawn. It owns what only drawing needs (scrolling, dragging a column header); the table's data and what the
// keys and mouse do stay in TableEditor, which it reports to.
import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type RefObject } from 'react';
import { useTranslation } from 'react-i18next';
import { api } from '../../../api';
import { fieldLabel } from '../../../i18n/fieldLabel';
import { useNumberFormat } from '../../../i18n/format';
import type { Suggestions } from '../../../lookup-model';
import { cellText, isEdited, type Edits, type PendingCovers, type Range } from '../../../table-model';
import { EditIcon } from '../../icons';
import { COL_W, FILE_W, HEAD_H, NUM_W, OVERSCAN, ROW_H, type Cell, type Row } from './rows';

interface Props {
  rows: Row[];
  columns: string[];
  edits: Edits;
  suggestions: Suggestions;
  covers: PendingCovers;
  sel: Range;
  active: Cell;
  /** The text of the cell being edited, or null. */
  editor: { text: string } | null;
  /** Show the button that opens a song in the tag editor. */
  canOpenEditor: boolean;
  /** Hidden text box that keeps the keyboard focus: typed text arrives there and starts an edit. */
  captureRef: RefObject<HTMLTextAreaElement | null>;
  /** `page`: how many rows a Page Up / Page Down moves. */
  onKeyDown(e: ReactKeyboardEvent<HTMLDivElement>, page: number): void;
  copySelection(): string;
  onCut(): void;
  onPaste(text: string): void;
  /** Selects from `anchor` to `active`; without an anchor, extends the selection to `active`. */
  select(anchor: Cell | null, active: Cell): void;
  moveTo(cell: Cell, extend?: boolean): void;
  onStartEdit(text?: string): void;
  onEditorChange(text: string): void;
  onFinishEdit(move?: Cell): void;
  onCancelEdit(): void;
  onOpenEditor(trackId: number): void;
  /** Moves column `from` to `gap` (0 = before the first column). */
  onPlaceColumn(from: number, gap: number): void;
}

export function TableGrid(p: Props) {
  const { t } = useTranslation();
  const nf = useNumberFormat();
  const { rows, columns, edits, suggestions, covers, sel, active, editor, captureRef } = p;
  const gridRef = useRef<HTMLDivElement>(null);
  const [scroll, setScroll] = useState({ top: 0, height: 600 });
  // A column header being dragged: `gap` is where it would land (0 = before the first column).
  const [colDrag, setColDrag] = useState<{ from: number; gap: number } | null>(null);
  const dragging = useRef(false);
  const rowCount = rows.length;
  const focusGrid = () => captureRef.current?.focus({ preventScroll: true });

  // Keep the active cell in view (rows outside the drawn window are scrolled to first).
  useEffect(() => {
    const grid = gridRef.current;
    if (!grid) return;
    const top = active.r * ROW_H;
    const viewTop = grid.scrollTop;
    const viewBottom = viewTop + grid.clientHeight - HEAD_H;
    if (top < viewTop) grid.scrollTop = top;
    else if (top + ROW_H > viewBottom) grid.scrollTop = top + ROW_H - (grid.clientHeight - HEAD_H);
    const id = requestAnimationFrame(() =>
      grid.querySelector(`[data-cell="${active.r}:${active.c}"]`)?.scrollIntoView({ block: 'nearest', inline: 'nearest' }),
    );
    return () => cancelAnimationFrame(id);
  }, [active]);

  useEffect(() => {
    const grid = gridRef.current;
    if (!grid) return;
    const update = () => setScroll({ top: grid.scrollTop, height: grid.clientHeight });
    update();
    captureRef.current?.focus({ preventScroll: true }); // keys go to the table, not to the page behind it
    const ro = new ResizeObserver(update);
    ro.observe(grid);
    return () => ro.disconnect();
  }, [rows, captureRef]);

  // Dragging a header moves the column; a click without moving only selects it.
  const startColumnDrag = (startX: number, from: number) => {
    let gap: number | null = null;
    const gapAt = (clientX: number) => {
      const grid = gridRef.current;
      if (!grid) return from;
      const rect = grid.getBoundingClientRect();
      const visibleX = clientX - rect.left;
      if (visibleX > rect.width - 40) grid.scrollLeft += 24;
      else if (visibleX < NUM_W + FILE_W + 24) grid.scrollLeft -= 24;
      const x = Math.max(visibleX, NUM_W + FILE_W) + grid.scrollLeft - NUM_W - FILE_W;
      return Math.max(0, Math.min(columns.length, Math.round(x / COL_W)));
    };
    const move = (ev: MouseEvent) => {
      if (gap === null && Math.abs(ev.clientX - startX) < 5) return;
      gap = gapAt(ev.clientX);
      setColDrag({ from, gap });
    };
    const up = () => {
      window.removeEventListener('mousemove', move);
      window.removeEventListener('mouseup', up);
      setColDrag(null);
      if (gap !== null) p.onPlaceColumn(from, gap);
      focusGrid();
    };
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
  };

  const first = Math.max(0, Math.floor(scroll.top / ROW_H) - OVERSCAN);
  const last = Math.min(rowCount, Math.ceil((scroll.top + scroll.height) / ROW_H) + OVERSCAN);
  const template = `${NUM_W}px ${FILE_W}px ${columns.map(() => `${COL_W}px`).join(' ')}`;
  const width = NUM_W + FILE_W + columns.length * COL_W;
  const page = Math.max(1, Math.floor((scroll.height - HEAD_H) / ROW_H) - 1);

  return (
    <div
      className="te-grid"
      ref={gridRef}
      onMouseDownCapture={(e) => e.target === e.currentTarget && focusGrid()}
      onKeyDown={(e) => p.onKeyDown(e, page)}
      onScroll={(e) => setScroll({ top: e.currentTarget.scrollTop, height: e.currentTarget.clientHeight })}
      onCopy={(e) => {
        if (editor) return;
        e.preventDefault();
        e.clipboardData.setData('text/plain', p.copySelection());
      }}
      onCut={(e) => {
        if (editor) return;
        e.preventDefault();
        e.clipboardData.setData('text/plain', p.copySelection());
        p.onCut();
      }}
      onPaste={(e) => {
        if (editor) return;
        e.preventDefault();
        p.onPaste(e.clipboardData.getData('text/plain'));
      }}
      onMouseUp={() => (dragging.current = false)}
      onMouseLeave={() => (dragging.current = false)}
    >
      <textarea
        ref={captureRef}
        className="te-capture"
        aria-label={t('tableEditor.title')}
        onInput={(e) => {
          if ((e.nativeEvent as InputEvent).isComposing) return;
          const text = e.currentTarget.value;
          e.currentTarget.value = '';
          if (text) p.onStartEdit(text);
        }}
        onCompositionEnd={(e) => {
          const text = e.currentTarget.value;
          e.currentTarget.value = '';
          if (text) p.onStartEdit(text);
        }}
      />
      <div style={{ width, height: HEAD_H + rowCount * ROW_H, position: 'relative' }}>
        <div className="te-row te-header" style={{ gridTemplateColumns: template }}>
          <div className="te-num te-sticky0">#</div>
          <div className="te-file te-sticky1">{t('tableEditor.file')}</div>
          {columns.map((f, c) => (
            <div
              key={f}
              className={`te-colhead ${c >= sel.c1 && c <= sel.c2 ? 'sel' : ''} ${colDrag?.from === c ? 'moving' : ''}`}
              title={`${f} · ${t('tableEditor.reorderHint')}`}
              onMouseDown={(e) => {
                e.preventDefault();
                if (e.button !== 0) return;
                if (e.shiftKey) p.select(null, { r: rowCount - 1, c });
                else {
                  p.select({ r: 0, c }, { r: rowCount - 1, c });
                  startColumnDrag(e.clientX, c);
                }
                focusGrid();
              }}
            >
              {fieldLabel(f)}
            </div>
          ))}
        </div>
        {colDrag && <div className="te-drop" style={{ left: NUM_W + FILE_W + colDrag.gap * COL_W - 1, height: HEAD_H + rowCount * ROW_H }} />}
        {rows.slice(first, last).map((row, i) => {
          const r = first + i;
          const rowSel = r >= sel.r1 && r <= sel.r2;
          return (
            <div key={row.trackId} className={`te-row ${row.error ? 'error' : ''}`} style={{ gridTemplateColumns: template, top: HEAD_H + r * ROW_H }}>
              <div
                className={`te-num te-sticky0 ${rowSel ? 'sel' : ''}`}
                onMouseDown={(e) => {
                  e.preventDefault();
                  if (e.shiftKey) p.select(null, { r, c: columns.length - 1 });
                  else p.select({ r, c: 0 }, { r, c: columns.length - 1 });
                  focusGrid();
                }}
              >
                {nf(r + 1)}
              </div>
              <div className="te-file te-sticky1" title={
                  row.error
                    ? t('tableEditor.unreadable', {
                        message: t(`editor.errors.${row.errorCode ?? 'EDIT_FAILED'}` as 'editor.errors.EDIT_FAILED', { message: row.error, defaultValue: row.error }),
                      })
                    : row.path
                }>
                <span className="ellipsis">{row.name}</span>
                {covers[row.trackId] && (
                  <img className="te-newcover" src={api.lookupCoverUrl(covers[row.trackId])} alt="" title={t('lookup.newCover')} />
                )}
                {p.canOpenEditor && !row.error && (
                  <button
                    className="icon-btn te-open"
                    aria-label={t('tableEditor.openEditor', { title: row.name })}
                    title={t('tableEditor.openEditor', { title: row.name })}
                    onClick={() => p.onOpenEditor(row.trackId)}
                  >
                    <EditIcon width={16} height={16} />
                  </button>
                )}
              </div>
              {columns.map((f, c) => {
                const inSel = rowSel && c >= sel.c1 && c <= sel.c2;
                const isActive = active.r === r && active.c === c;
                const changed = isEdited(edits, row, f);
                const suggested = suggestions[row.trackId]?.[f];
                const text = suggested ?? cellText(edits, row, f);
                return (
                  <div
                    key={f}
                    data-cell={`${r}:${c}`}
                    className={`te-cell ${inSel ? 'sel' : ''} ${isActive ? 'active' : ''} ${changed ? 'changed' : ''} ${suggested !== undefined ? 'suggested' : ''}`}
                    title={
                      suggested !== undefined
                        ? t('lookup.suggestedValue', { value: suggested, current: cellText(edits, row, f) || '–' })
                        : changed
                          ? t('tableEditor.wasValue', { value: cellText({}, row, f) || '–' })
                          : undefined
                    }
                    onMouseDown={(e) => {
                      if (isActive && editor) return;
                      e.preventDefault();
                      p.onFinishEdit();
                      dragging.current = true;
                      p.moveTo({ r, c }, e.shiftKey);
                      focusGrid();
                    }}
                    onMouseEnter={() => dragging.current && p.select(null, { r, c })}
                    onDoubleClick={() => p.onStartEdit()}
                  >
                    {isActive && editor ? (
                      <input
                        className="te-input"
                        value={editor.text}
                        autoFocus
                        onFocus={(e) => e.currentTarget.setSelectionRange(e.currentTarget.value.length, e.currentTarget.value.length)}
                        onChange={(e) => p.onEditorChange(e.target.value)}
                        onBlur={() => p.onFinishEdit()}
                        onKeyDown={(e) => {
                          e.stopPropagation();
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            p.onFinishEdit({ r: r + (e.shiftKey ? -1 : 1), c });
                          } else if (e.key === 'Tab') {
                            e.preventDefault();
                            p.onFinishEdit({ r, c: c + (e.shiftKey ? -1 : 1) });
                          } else if (e.key === 'Escape') {
                            e.preventDefault();
                            p.onCancelEdit();
                          }
                        }}
                      />
                    ) : (
                      <span className="ellipsis">{text}</span>
                    )}
                  </div>
                );
              })}
            </div>
          );
        })}
      </div>
    </div>
  );
}
