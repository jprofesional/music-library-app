// Table editor (BL-4): songs as rows, tags as columns, values edited in the cells like a spreadsheet. Nothing is
// written until Save, and one save is one undoable entry in the edit history. Only visible rows are drawn.
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { api, type EditStatus } from '../api';
import { useApp } from '../app-context';
import { runEditJob } from '../edit-job';
import { errorMessage } from '../i18n/errors';
import { fieldLabel, KNOWN_FIELDS } from '../i18n/fieldLabel';
import { useNumberFormat } from '../i18n/format';
import {
  countSuggestions, dropSuggestions, groupRows, leadingNumber, mergeSuggestions, suggestedFields, suggestionsFor, takeSuggestions,
  type Suggestions,
} from '../lookup-model';
import {
  applyChanges, autoNumber, cellText, changesFor, countEditedRows, fillDown, findReplace, isEdited, moveColumn, normRange, parseTsv,
  pasteTargets, saveItems, toTsv, type CellChange, type Edits, type PendingCovers, type TableRow,
} from '../table-model';
import { LONG_FIELDS } from '../values';
import { EditErrors, ProgressBar, useEditDoneToast } from './edit-common';
import { CloseIcon, EditIcon, PlusIcon, UndoIcon } from './icons';
import { LookupDialog, type LookupDialogGroup, type LookupFill } from './LookupDialog';

const ROW_H = 30;
const HEAD_H = 34;
const NUM_W = 52;
const FILE_W = 240;
const COL_W = 180;
const OVERSCAN = 10;
// Rows are read in small requests, three at a time, so the progress bar moves often and the core is never idle.
const CHUNK = 16;
const IN_FLIGHT = 3;
const FIELD_NAME = /^[A-Z0-9_.:-](?:[A-Z0-9 _.:-]{0,62}[A-Z0-9_.:-])?$/;
// Columns added for lookup suggestions come in this order; other fields go after them.
const LOOKUP_FIELD_ORDER = [
  'TITLE', 'ARTIST', 'ALBUM', 'ALBUMARTIST', 'DATE', 'TRACKNUMBER', 'DISCNUMBER', 'GENRE', 'LABEL', 'MUSICBRAINZ_TRACKID',
  'MUSICBRAINZ_RELEASETRACKID', 'MUSICBRAINZ_ARTISTID', 'MUSICBRAINZ_ALBUMID', 'MUSICBRAINZ_ALBUMARTISTID', 'MUSICBRAINZ_RELEASEGROUPID',
];
const fieldRank = (f: string) => {
  const i = LOOKUP_FIELD_ORDER.indexOf(f);
  return i < 0 ? LOOKUP_FIELD_ORDER.length : i;
};

interface Row extends TableRow {
  path: string;
  name: string;
  errorCode?: string;
  hasCover: boolean;
}

type Cell = { r: number; c: number };
type Panel = 'find' | 'number' | 'columns' | null;

async function readRows(ids: number[], onProgress?: (done: number) => void): Promise<Row[]> {
  const chunks: Row[][] = [];
  let next = 0;
  let done = 0;
  const worker = async () => {
    while (next * CHUNK < ids.length) {
      const n = next++;
      const { files } = await api.readForEdit(ids.slice(n * CHUNK, (n + 1) * CHUNK));
      chunks[n] = files.map((f) => ({
        trackId: f.trackId,
        fields: f.fields,
        error: f.error?.message,
        errorCode: f.error?.code,
        path: f.path,
        name: f.path.split(/[\\/]/).pop() ?? f.path,
        hasCover: !!f.cover,
      }));
      done += files.length;
      onProgress?.(done);
    }
  };
  await Promise.all(Array.from({ length: IN_FLIGHT }, worker));
  return chunks.flat();
}

export function TableEditor({ trackIds }: { trackIds: number[] }) {
  const { t } = useTranslation();
  const nf = useNumberFormat();
  const { openTable, openEditor, bumpLibrary, libraryVersion, editing, ui } = useApp();
  const doneToast = useEditDoneToast();

  const [rows, setRows] = useState<Row[] | null>(null);
  const [loaded, setLoaded] = useState(0);
  const [loadError, setLoadError] = useState<unknown>(null);
  const [columns, setColumns] = useState<string[]>(() => ui.editorFields.filter((f) => !LONG_FIELDS.has(f)));
  const [edits, setEdits] = useState<Edits>({});
  const [undoStack, setUndoStack] = useState<CellChange[][]>([]);
  const [redoStack, setRedoStack] = useState<CellChange[][]>([]);
  const [active, setActive] = useState<Cell>({ r: 0, c: 0 });
  const [anchor, setAnchor] = useState<Cell>({ r: 0, c: 0 });
  const [editor, setEditor] = useState<{ text: string } | null>(null);
  const [panel, setPanel] = useState<Panel>(null);
  // A column header being dragged: `gap` is where it would land (0 = before the first column).
  const [colDrag, setColDrag] = useState<{ from: number; gap: number } | null>(null);
  const chipDrag = useRef<number | null>(null);
  const [scroll, setScroll] = useState({ top: 0, height: 600 });
  const [status, setStatus] = useState<EditStatus | null>(null);
  const [finished, setFinished] = useState<EditStatus | null>(null);
  const [saveError, setSaveError] = useState<unknown>(null);
  // Online lookup (FR-55 to FR-59): suggested values to review, and covers chosen to be saved.
  const [suggestions, setSuggestions] = useState<Suggestions>({});
  const [covers, setCovers] = useState<PendingCovers>({});
  const [lookupGroups, setLookupGroups] = useState<LookupDialogGroup[] | null>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  // Keeps the keyboard focus: typing (including accents and dead keys) arrives here as text and starts an edit.
  const captureRef = useRef<HTMLTextAreaElement>(null);
  const dragging = useRef(false);
  const versionRef = useRef(libraryVersion);

  const running = status?.state === 'running';
  const canEdit = !!editing?.editing && !running && rows !== null;

  useEffect(() => {
    readRows(trackIds, setLoaded).then(setRows, setLoadError);
  }, [trackIds]);

  // When the files change outside the table (Undo in the message, a save in the tag editor opened from a row, a
  // scan), the rows are read again. Unsaved edits in the table are kept.
  useEffect(() => {
    if (versionRef.current === libraryVersion) return;
    versionRef.current = libraryVersion;
    void readRows(trackIds).then((fresh) => {
      const byId = new Map(fresh.map((r) => [r.trackId, r]));
      setRows((rs) => rs?.map((r) => byId.get(r.trackId) ?? r) ?? rs);
    });
  }, [libraryVersion, trackIds]);

  const rowCount = rows?.length ?? 0;
  const sel = normRange(anchor, active);
  const editedRows = countEditedRows(edits);
  const editedCells = useMemo(() => Object.values(edits).reduce((n, f) => n + Object.keys(f).length, 0), [edits]);
  const suggestionCount = useMemo(() => countSuggestions(suggestions), [suggestions]);
  const coverCount = Object.keys(covers).length;
  const songsToSave = useMemo(() => new Set([...Object.keys(edits), ...Object.keys(covers)]).size, [edits, covers]);
  const hasChanges = editedCells > 0 || coverCount > 0;

  // --- Changing cells ----------------------------------------------------------------------------
  const commit = useCallback((changes: CellChange[]) => {
    if (!changes.length) return;
    setEdits((e) => applyChanges(e, changes));
    setUndoStack((u) => [...u.slice(-199), changes]);
    setRedoStack([]);
  }, []);

  const setCells = (cells: { row: number; field: string; text: string }[]) => {
    if (!rows) return;
    const changes = changesFor(edits, rows, cells);
    commit(changes);
    // A value typed, pasted or filled by hand replaces the cell's suggestion.
    setSuggestions((s) => dropSuggestions(s, cells.map((c) => ({ trackId: rows[c.row]?.trackId, field: c.field }))));
  };

  const undo = () => {
    const last = undoStack[undoStack.length - 1];
    if (!last) return;
    setEdits((e) => applyChanges(e, last, 'before'));
    setUndoStack((u) => u.slice(0, -1));
    setRedoStack((r) => [...r, last]);
  };
  const redo = () => {
    const next = redoStack[redoStack.length - 1];
    if (!next) return;
    setEdits((e) => applyChanges(e, next));
    setRedoStack((r) => r.slice(0, -1));
    setUndoStack((u) => [...u, next]);
  };

  const selectedCells = () => {
    const out: { row: number; field: string }[] = [];
    for (let r = sel.r1; r <= sel.r2; r++) for (let c = sel.c1; c <= sel.c2; c++) out.push({ row: r, field: columns[c] });
    return out;
  };
  /** Rows the bulk helpers work on: the selected rows, or every row when only one cell is selected. */
  const targetRows = () => {
    const all = sel.r1 === sel.r2;
    return Array.from({ length: all ? rowCount : sel.r2 - sel.r1 + 1 }, (_, i) => (all ? i : sel.r1 + i));
  };

  // --- Moving around -----------------------------------------------------------------------------
  const clampCell = (cell: Cell): Cell => ({
    r: Math.max(0, Math.min(rowCount - 1, cell.r)),
    c: Math.max(0, Math.min(columns.length - 1, cell.c)),
  });
  const moveTo = (cell: Cell, extend = false) => {
    const next = clampCell(cell);
    setActive(next);
    if (!extend) setAnchor(next);
  };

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
  }, [rows]);

  const focusGrid = () => captureRef.current?.focus({ preventScroll: true });

  const startEdit = (text?: string) => {
    if (!canEdit || !rows || !columns.length || rows[active.r]?.error) return;
    setEditor({ text: text ?? cellText(edits, rows[active.r], columns[active.c]) });
  };
  // Enter/Tab finish the edit and then blur fires too: the ref makes sure it is saved only once.
  const editorOpen = useRef(false);
  editorOpen.current = !!editor;
  const finishEdit = (move?: Cell) => {
    if (!editorOpen.current) return;
    editorOpen.current = false;
    if (editor && rows) setCells([{ row: active.r, field: columns[active.c], text: editor.text }]);
    setEditor(null);
    if (move) moveTo(move);
    focusGrid();
  };

  const close = () => {
    if (running) return;
    if ((hasChanges || suggestionCount) && !confirm(t('tableEditor.discard'))) return;
    openTable(null);
  };

  const onKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (editor || !rows) return;
    const mod = e.metaKey || e.ctrlKey;
    const key = e.key;
    const go = (dr: number, dc: number) => {
      e.preventDefault();
      moveTo({ r: active.r + dr, c: active.c + dc }, e.shiftKey);
    };
    if (mod && key.toLowerCase() === 'z') {
      e.preventDefault();
      if (e.shiftKey) redo();
      else undo();
    } else if (mod && key.toLowerCase() === 'y') {
      e.preventDefault();
      redo();
    } else if (mod && key.toLowerCase() === 'd') {
      e.preventDefault();
      if (canEdit) setCells(fillDown(edits, rows, columns, sel));
    } else if (mod && key.toLowerCase() === 'a') {
      e.preventDefault();
      setAnchor({ r: 0, c: 0 });
      setActive({ r: rowCount - 1, c: columns.length - 1 });
    } else if (mod) {
      return; // copy, cut and paste arrive as clipboard events
    } else if (key === 'ArrowUp') go(-1, 0);
    else if (key === 'ArrowDown') go(1, 0);
    else if (key === 'ArrowLeft') go(0, -1);
    else if (key === 'ArrowRight') go(0, 1);
    else if (key === 'PageDown' || key === 'PageUp') {
      const page = Math.max(1, Math.floor((scroll.height - HEAD_H) / ROW_H) - 1);
      go(key === 'PageDown' ? page : -page, 0);
    } else if (key === 'Home') go(0, -active.c);
    else if (key === 'End') go(0, columns.length - 1 - active.c);
    else if (key === 'Tab') {
      e.preventDefault();
      moveTo({ r: active.r, c: active.c + (e.shiftKey ? -1 : 1) });
    } else if (key === 'Enter' || key === 'F2') {
      e.preventDefault();
      startEdit();
    } else if (key === 'Delete' || key === 'Backspace') {
      e.preventDefault();
      if (canEdit) setCells(selectedCells().map((c) => ({ ...c, text: '' })));
    } else if (key === 'Escape') {
      if (panel) setPanel(null);
      else if (sel.r1 !== sel.r2 || sel.c1 !== sel.c2) setAnchor(active);
      else close();
    }
    // Other keys type text: it arrives in the capture box (onInput below) and replaces the cell, as in a spreadsheet.
  };

  const copySelection = () =>
    rows
      ? toTsv(
          Array.from({ length: sel.r2 - sel.r1 + 1 }, (_, i) =>
            Array.from({ length: sel.c2 - sel.c1 + 1 }, (_, j) => cellText(edits, rows[sel.r1 + i], columns[sel.c1 + j])),
          ),
        )
      : '';

  // --- Columns -----------------------------------------------------------------------------------
  const presentFields = useMemo(() => {
    const set = new Set<string>();
    for (const r of rows ?? []) for (const k of Object.keys(r.fields)) set.add(k);
    return set;
  }, [rows]);
  const addableFields = useMemo(
    () =>
      [...new Set([...KNOWN_FIELDS, ...presentFields])]
        .filter((f) => !LONG_FIELDS.has(f) && !columns.includes(f))
        .sort((a, b) => fieldLabel(a).localeCompare(fieldLabel(b))),
    [presentFields, columns],
  );
  const addColumn = (field: string) => {
    const key = field.trim().toUpperCase();
    if (!FIELD_NAME.test(key) || columns.includes(key) || LONG_FIELDS.has(key)) return;
    setColumns((cols) => [...cols, key]);
  };
  const placeColumn = (from: number, gap: number) => {
    const moved = moveColumn(columns, from, gap);
    if (moved.index === from) return;
    setColumns(moved.columns);
    setAnchor({ r: 0, c: moved.index });
    setActive({ r: Math.max(0, rowCount - 1), c: moved.index });
  };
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
      if (gap !== null) placeColumn(from, gap);
      focusGrid();
    };
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
  };
  const removeColumn = (field: string) => {
    setColumns((cols) => cols.filter((c) => c !== field));
    moveTo({ r: active.r, c: Math.min(active.c, columns.length - 2) });
  };

  // --- Saving ------------------------------------------------------------------------------------
  const save = async () => {
    if (!rows || !hasChanges) return;
    setSaveError(null);
    setFinished(null);
    const items = saveItems(edits, covers);
    try {
      const final = await runEditJob(() => api.saveTable(items), setStatus);
      bumpLibrary();
      versionRef.current += 1; // our own save: no extra re-read from the effect above
      const fresh = await readRows(items.map((i) => i.trackId));
      const byId = new Map(fresh.map((r) => [r.trackId, r]));
      setRows((rs) => rs?.map((r) => byId.get(r.trackId) ?? r) ?? rs);
      setEdits({});
      setCovers({});
      setUndoStack([]);
      setRedoStack([]);
      if (final.failed) setFinished(final);
      const saved = final.done - final.failed;
      if (saved) doneToast(final, t('editor.saved', { count: saved }));
    } catch (e) {
      setSaveError(e);
    } finally {
      setStatus(null);
      focusGrid();
    }
  };

  // --- Online lookup -----------------------------------------------------------------------------
  const sources = editing?.sources ?? [];
  const openLookup = () => {
    if (!rows) return;
    const groups = groupRows(edits, rows, targetRows()).map((g) => ({
      ...g,
      songs: g.rows.map((r) => ({
        trackId: rows[r].trackId,
        name: rows[r].name,
        title: cellText(edits, rows[r], 'TITLE'),
        track: leadingNumber(cellText(edits, rows[r], 'TRACKNUMBER')),
        disc: leadingNumber(cellText(edits, rows[r], 'DISCNUMBER')),
        hasCover: rows[r].hasCover,
      })),
    }));
    if (groups.length) setLookupGroups(groups);
  };

  const fillFromLookup = (group: LookupDialogGroup, fill: LookupFill) => {
    if (!rows) return;
    const groupRowsList = group.rows.map((r) => rows[r]);
    const next = suggestionsFor(edits, groupRowsList, fill.release, fill.match);
    setSuggestions((s) => mergeSuggestions(s, next));
    const missing = suggestedFields(next).filter((f) => !columns.includes(f) && !LONG_FIELDS.has(f));
    if (missing.length) setColumns((cols) => [...cols, ...missing.sort((a, b) => fieldRank(a) - fieldRank(b))]);
    setCovers((c) => {
      const out = { ...c };
      for (const row of groupRowsList) {
        if (fill.useCover) out[row.trackId] = { source: fill.source, releaseId: fill.release.id };
        else delete out[row.trackId];
      }
      return out;
    });
  };

  /** Accepts (writes into the cells as edits) or rejects the suggestions of the selected cells, or of all cells. */
  const review = (accept: boolean, all: boolean) => {
    if (!rows) return;
    const { taken, rest } = takeSuggestions(suggestions, rows, all ? null : selectedCells());
    setSuggestions(rest);
    if (accept && taken.length) commit(changesFor(edits, rows, taken));
    focusGrid();
  };
  const selectionHasSuggestions = rows
    ? selectedCells().some(({ row, field }) => suggestions[rows[row]?.trackId]?.[field] !== undefined)
    : false;

  // --- Drawing -----------------------------------------------------------------------------------
  const first = Math.max(0, Math.floor(scroll.top / ROW_H) - OVERSCAN);
  const last = Math.min(rowCount, Math.ceil((scroll.top + scroll.height) / ROW_H) + OVERSCAN);
  const template = `${NUM_W}px ${FILE_W}px ${columns.map(() => `${COL_W}px`).join(' ')}`;
  const width = NUM_W + FILE_W + columns.length * COL_W;

  const findState = useFindState();
  const findHits =
    panel === 'find' && rows
      ? findReplace(edits, rows, findState.scope === 'all' ? rows.map((_, i) => i) : targetRows(), findState.scope === 'all' ? columns : columns.slice(sel.c1, sel.c2 + 1), findState)
      : [];
  const [perAlbum, setPerAlbum] = useState(true);

  return (
    <div className="table-editor" role="dialog" aria-modal="true" aria-label={t('tableEditor.title')}>
      <div className="te-head">
        <div className="ellipsis">
          <div className="muted small upper">{t('tableEditor.title')}</div>
          <h2 className="ellipsis">{t('editor.titleMany', { count: trackIds.length })}</h2>
        </div>
        <div className="te-tools" role="toolbar">
          <button className="btn small" onClick={undo} disabled={!undoStack.length || running} title={t('tableEditor.undoHint')}>
            <UndoIcon /> {t('tableEditor.undo')}
          </button>
          <button className="btn small" onClick={redo} disabled={!redoStack.length || running}>
            <UndoIcon style={{ transform: 'scaleX(-1)' }} /> {t('tableEditor.redo')}
          </button>
          <span className="te-sep" />
          <button className="btn small" onClick={() => rows && setCells(fillDown(edits, rows, columns, sel))} disabled={!canEdit || sel.r1 === sel.r2} title={t('tableEditor.fillDownHint')}>
            {t('tableEditor.fillDown')}
          </button>
          <button className={`btn small ${panel === 'find' ? 'on' : ''}`} onClick={() => setPanel(panel === 'find' ? null : 'find')} disabled={!canEdit}>
            {t('tableEditor.findReplace')}
          </button>
          <button className={`btn small ${panel === 'number' ? 'on' : ''}`} onClick={() => setPanel(panel === 'number' ? null : 'number')} disabled={!canEdit}>
            {t('tableEditor.number')}
          </button>
          <button className={`btn small ${panel === 'columns' ? 'on' : ''}`} onClick={() => setPanel(panel === 'columns' ? null : 'columns')} disabled={!rows}>
            {t('tableEditor.columns')}
          </button>
          {sources.length > 0 && (
            <>
              <span className="te-sep" />
              <button className="btn small" onClick={openLookup} disabled={!canEdit} title={t('lookup.openHint')}>
                {t('lookup.open')}
              </button>
            </>
          )}
        </div>
        <button className="icon-btn" onClick={close} aria-label={t('common.close')} disabled={running}>
          <CloseIcon />
        </button>
      </div>

      {panel === 'find' && (
        <form
          className="te-panel"
          onSubmit={(e) => {
            e.preventDefault();
            setCells(findHits);
          }}
        >
          <input placeholder={t('tableEditor.find')} aria-label={t('tableEditor.find')} value={findState.find} onChange={(e) => findState.set({ find: e.target.value })} autoFocus />
          <input placeholder={t('tableEditor.replaceWith')} aria-label={t('tableEditor.replaceWith')} value={findState.replace} onChange={(e) => findState.set({ replace: e.target.value })} />
          <select value={findState.scope} onChange={(e) => findState.set({ scope: e.target.value as 'selection' | 'all' })} aria-label={t('tableEditor.scope')}>
            <option value="selection">{t('tableEditor.scopeSelection')}</option>
            <option value="all">{t('tableEditor.scopeAll')}</option>
          </select>
          <label className="row">
            <input type="checkbox" checked={findState.matchCase} onChange={(e) => findState.set({ matchCase: e.target.checked })} /> {t('tableEditor.matchCase')}
          </label>
          <label className="row">
            <input type="checkbox" checked={findState.wholeCell} onChange={(e) => findState.set({ wholeCell: e.target.checked })} /> {t('tableEditor.wholeCell')}
          </label>
          <span className="muted small">{findState.find ? t('tableEditor.willChange', { count: findHits.length }) : ''}</span>
          <button className="btn small primary" type="submit" disabled={!findHits.length}>
            {t('tableEditor.replaceAll')}
          </button>
        </form>
      )}

      {panel === 'number' && (
        <div className="te-panel">
          <span className="muted small">{t('tableEditor.numberHint', { count: targetRows().length })}</span>
          <label className="row">
            <input type="checkbox" checked={perAlbum} onChange={(e) => setPerAlbum(e.target.checked)} /> {t('tableEditor.perAlbum')}
          </label>
          <button
            className="btn small primary"
            onClick={() => {
              if (!rows) return;
              if (!columns.includes('TRACKNUMBER')) setColumns((cols) => [...cols, 'TRACKNUMBER']);
              setCells(autoNumber(edits, rows, targetRows(), { perAlbum }));
            }}
          >
            {t('tableEditor.apply')}
          </button>
        </div>
      )}

      {panel === 'columns' && (
        <div className="te-panel wrap">
          {columns.map((f, c) => (
            <span
              key={f}
              className="chip active te-chip"
              draggable
              title={t('tableEditor.reorderHint')}
              onDragStart={(e) => {
                chipDrag.current = c;
                e.dataTransfer.effectAllowed = 'move';
                e.dataTransfer.setData('text/plain', f);
              }}
              onDragOver={(e) => chipDrag.current !== null && e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                const from = chipDrag.current;
                chipDrag.current = null;
                if (from !== null) placeColumn(from, from < c ? c + 1 : c);
              }}
              onDragEnd={() => (chipDrag.current = null)}
            >
              {fieldLabel(f)}
              <span className="chip-x" role="button" aria-label={t('tableEditor.removeColumn', { field: fieldLabel(f) })} onClick={() => removeColumn(f)}>
                <CloseIcon width={14} height={14} />
              </span>
            </span>
          ))}
          <form
            className="inline-form"
            onSubmit={(e) => {
              e.preventDefault();
              const input = e.currentTarget.elements.namedItem('field') as HTMLInputElement;
              addColumn(input.value);
              input.value = '';
            }}
          >
            <input name="field" list="te-fields" placeholder={t('tableEditor.addColumnPlaceholder')} aria-label={t('tableEditor.addColumn')} onChange={(e) => (e.target.value = e.target.value.toUpperCase())} />
            <datalist id="te-fields">
              {addableFields.map((f) => (
                <option key={f} value={f}>
                  {fieldLabel(f)}
                </option>
              ))}
            </datalist>
            <button className="btn small" type="submit">
              <PlusIcon /> {t('tableEditor.addColumn')}
            </button>
          </form>
        </div>
      )}

      {loadError != null && <div className="error-box te-msg">{errorMessage(loadError)}</div>}
      {!editing?.editing && editing && <div className="error-box te-msg">{t('errors.READ_ONLY')}</div>}
      {saveError != null && <div className="error-box te-msg">{errorMessage(saveError)}</div>}
      {finished && (
        <div className="te-msg">
          <EditErrors status={finished} />
        </div>
      )}
      {(suggestionCount > 0 || coverCount > 0) && (
        <div className="te-panel te-review" role="region" aria-label={t('lookup.reviewTitle')}>
          {suggestionCount > 0 && (
            <>
              <span className="small">
                <span className="te-suggest-key" aria-hidden="true" /> {t('lookup.reviewCount', { count: suggestionCount })}
              </span>
              <button className="btn small" onClick={() => review(true, false)} disabled={!selectionHasSuggestions} title={t('lookup.acceptSelectedHint')}>
                {t('lookup.acceptSelected')}
              </button>
              <button className="btn small" onClick={() => review(false, false)} disabled={!selectionHasSuggestions}>
                {t('lookup.rejectSelected')}
              </button>
              <button className="btn small primary" onClick={() => review(true, true)}>
                {t('lookup.acceptAll')}
              </button>
              <button className="btn small" onClick={() => review(false, true)}>
                {t('lookup.rejectAll')}
              </button>
            </>
          )}
          {coverCount > 0 && (
            <span className="small row te-review-cover">
              {t('lookup.coverPending', { count: coverCount })}
              <button className="link-btn" onClick={() => setCovers({})}>
                {t('lookup.coverRemove')}
              </button>
            </span>
          )}
        </div>
      )}

      {!rows ? (
        <div className="te-loading">
          <div className="edit-progress">
            <div className="edit-progress-bar" style={{ width: `${trackIds.length ? Math.round((loaded / trackIds.length) * 100) : 0}%` }} />
            <span className="small muted">{t('tableEditor.loading', { done: loaded, total: trackIds.length })}</span>
          </div>
        </div>
      ) : (
        <div
          className="te-grid"
          ref={gridRef}
          onMouseDownCapture={(e) => e.target === e.currentTarget && focusGrid()}
          onKeyDown={onKeyDown}
          onScroll={(e) => setScroll({ top: e.currentTarget.scrollTop, height: e.currentTarget.clientHeight })}
          onCopy={(e) => {
            if (editor) return;
            e.preventDefault();
            e.clipboardData.setData('text/plain', copySelection());
          }}
          onCut={(e) => {
            if (editor) return;
            e.preventDefault();
            e.clipboardData.setData('text/plain', copySelection());
            if (canEdit) setCells(selectedCells().map((c) => ({ ...c, text: '' })));
          }}
          onPaste={(e) => {
            if (editor || !canEdit) return;
            e.preventDefault();
            setCells(pasteTargets(parseTsv(e.clipboardData.getData('text/plain')), sel, rowCount, columns));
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
              if (text) startEdit(text);
            }}
            onCompositionEnd={(e) => {
              const text = e.currentTarget.value;
              e.currentTarget.value = '';
              if (text) startEdit(text);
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
                    if (e.shiftKey) setActive({ r: rowCount - 1, c });
                    else {
                      setAnchor({ r: 0, c });
                      setActive({ r: rowCount - 1, c });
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
                      if (e.shiftKey) setActive({ r, c: columns.length - 1 });
                      else {
                        setAnchor({ r, c: 0 });
                        setActive({ r, c: columns.length - 1 });
                      }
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
                    {editing?.editing && !row.error && (
                      <button
                        className="icon-btn te-open"
                        aria-label={t('tableEditor.openEditor', { title: row.name })}
                        title={t('tableEditor.openEditor', { title: row.name })}
                        onClick={() => openEditor([row.trackId])}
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
                          finishEdit();
                          dragging.current = true;
                          moveTo({ r, c }, e.shiftKey);
                          focusGrid();
                        }}
                        onMouseEnter={() => dragging.current && setActive({ r, c })}
                        onDoubleClick={() => startEdit()}
                      >
                        {isActive && editor ? (
                          <input
                            className="te-input"
                            value={editor.text}
                            autoFocus
                            onFocus={(e) => e.currentTarget.setSelectionRange(e.currentTarget.value.length, e.currentTarget.value.length)}
                            onChange={(e) => setEditor({ text: e.target.value })}
                            onBlur={() => finishEdit()}
                            onKeyDown={(e) => {
                              e.stopPropagation();
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                finishEdit({ r: r + (e.shiftKey ? -1 : 1), c });
                              } else if (e.key === 'Tab') {
                                e.preventDefault();
                                finishEdit({ r, c: c + (e.shiftKey ? -1 : 1) });
                              } else if (e.key === 'Escape') {
                                e.preventDefault();
                                editorOpen.current = false;
                                setEditor(null);
                                focusGrid();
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
      )}

      <div className="te-foot">
        <ProgressBar status={status} />
        {!status && (
          <span className="muted small">
            {rows
              ? editedCells
                ? t('tableEditor.changed', { cells: editedCells, count: editedRows })
                : coverCount
                  ? t('lookup.coverPending', { count: coverCount })
                  : t('tableEditor.hint')
              : ''}
          </span>
        )}
        <div className="row">
          <button className="btn" onClick={close} disabled={running}>
            {hasChanges ? t('common.cancel') : t('common.close')}
          </button>
          <button className="btn primary" onClick={save} disabled={!hasChanges || !canEdit}>
            {songsToSave ? t('editor.saveMany', { count: songsToSave }) : t('common.save')}
          </button>
        </div>
      </div>

      {lookupGroups && (
        <LookupDialog
          groups={lookupGroups}
          sources={sources}
          onFill={fillFromLookup}
          onClose={() => {
            setLookupGroups(null);
            focusGrid();
          }}
        />
      )}
    </div>
  );
}

/** Find-and-replace form state. */
function useFindState() {
  const [state, setState] = useState({ find: '', replace: '', matchCase: false, wholeCell: false, scope: 'all' as 'selection' | 'all' });
  return { ...state, set: (patch: Partial<typeof state>) => setState((s) => ({ ...s, ...patch })) };
}
