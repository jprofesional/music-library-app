// Moving and resizing the song list's columns with the mouse: drag a header to move its column, drag its edge to
// resize it. Mouse events rather than HTML drag and drop, like the table editor; a click without moving sorts.
import { useRef, useState, type MouseEvent as ReactMouseEvent } from 'react';
import type { SongColumn } from '../../api';
import { MIN_WIDTH, moveColumn, setWidth } from '../../song-columns';

/**
 * @param columns the columns shown (album pages leave one out)
 * @param saved the saved layout, which moves and widths are applied to
 */
export function useColumnDrag(columns: SongColumn[], saved: SongColumn[], save: (columns: SongColumn[]) => void) {
  const [liveWidth, setLiveWidth] = useState<{ id: string; width: number } | null>(null);
  // A header being dragged: `to` is where it would land (before that column; columns.length = at the end).
  const [drag, setDrag] = useState<{ from: number; to: number } | null>(null);
  const headRow = useRef<HTMLTableRowElement>(null);
  /** True right after a drag, so the click that ends it does not also sort. */
  const dragged = useRef(false);

  const startResize = (e: ReactMouseEvent, col: SongColumn) => {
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
      if (Math.abs(width - startW) >= 2) save(setWidth(saved, col.id, width));
    };
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
  };

  /** Index in the saved list of a shown column (album pages hide one, so indexes differ). */
  const savedIndex = (shownIndex: number) =>
    shownIndex >= columns.length ? saved.length : saved.findIndex((c) => c.id === columns[shownIndex].id);

  const startMove = (e: ReactMouseEvent, from: number) => {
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
      if (to !== null) save(moveColumn(saved, savedIndex(from), savedIndex(to)));
      setTimeout(() => (dragged.current = false));
    };
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
  };

  /** A column's width, following the mouse while it is being resized. */
  const widthOf = (c: SongColumn) => (liveWidth?.id === c.id ? liveWidth.width : c.width);

  return { headRow, drag, dragged, startMove, startResize, widthOf };
}
