// Table editor (BL-4): songs as rows, tags as columns, values edited in the cells like a spreadsheet. Nothing is
// written until Save, and one save is one undoable entry in the edit history. Only visible rows are drawn.
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { api, type EditStatus } from '../../../api';
import { useApp } from '../../../app-context';
import { runEditJob } from '../../../edit-job';
import { errorMessage } from '../../../i18n/errors';
import { fieldLabel, KNOWN_FIELDS } from '../../../i18n/fieldLabel';
import {
  countSuggestions, dropSuggestions, groupRows, leadingNumber, mergeSuggestions, suggestedFields, suggestionsFor, takeSuggestions,
  type Suggestions,
} from '../../../lookup-model';
import {
  applyChanges, autoNumber, cellText, changesFor, countEditedRows, fillDown, findReplace, moveColumn, normRange, parseTsv,
  pasteTargets, saveItems, toTsv, type CellChange, type Edits, type PendingCovers,
} from '../../../table-model';
import { LONG_FIELDS } from '../../../values';
import { EditErrors, ProgressBar, useEditDoneToast } from '../edit-common';
import { CloseIcon, UndoIcon } from '../../icons';
import { LookupDialog, type LookupDialogGroup, type LookupFill } from '../LookupDialog';
import { ColumnsPanel, FindPanel, NumberPanel, ReviewBar, useFindState } from './panels';
import { fieldRank, readRows, type Cell, type Row } from './rows';
import { TableGrid } from './TableGrid';

const FIELD_NAME = /^[A-Z0-9_.:-](?:[A-Z0-9 _.:-]{0,62}[A-Z0-9_.:-])?$/;

type Panel = 'find' | 'number' | 'columns' | null;

export function TableEditor({ trackIds }: { trackIds: number[] }) {
  const { t } = useTranslation();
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
  const [perAlbum, setPerAlbum] = useState(true);
  const [status, setStatus] = useState<EditStatus | null>(null);
  const [finished, setFinished] = useState<EditStatus | null>(null);
  const [saveError, setSaveError] = useState<unknown>(null);
  // Online lookup (FR-55 to FR-59): suggested values to review, and covers chosen to be saved.
  const [suggestions, setSuggestions] = useState<Suggestions>({});
  const [covers, setCovers] = useState<PendingCovers>({});
  const [lookupGroups, setLookupGroups] = useState<LookupDialogGroup[] | null>(null);
  // Keeps the keyboard focus: typing (including accents and dead keys) arrives here as text and starts an edit.
  const captureRef = useRef<HTMLTextAreaElement>(null);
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

  const onKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>, page: number) => {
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
    else if (key === 'PageDown' || key === 'PageUp') go(key === 'PageDown' ? page : -page, 0); else if (key === 'Home') go(0, -active.c);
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
  const findState = useFindState();
  const findHits =
    panel === 'find' && rows
      ? findReplace(edits, rows, findState.scope === 'all' ? rows.map((_, i) => i) : targetRows(), findState.scope === 'all' ? columns : columns.slice(sel.c1, sel.c2 + 1), findState)
      : [];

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

      {panel === 'find' && <FindPanel find={findState} hits={findHits.length} onReplace={() => setCells(findHits)} />}
      {panel === 'number' && (
        <NumberPanel
          rowCount={targetRows().length}
          perAlbum={perAlbum}
          onPerAlbum={setPerAlbum}
          onApply={() => {
            if (!rows) return;
            if (!columns.includes('TRACKNUMBER')) setColumns((cols) => [...cols, 'TRACKNUMBER']);
            setCells(autoNumber(edits, rows, targetRows(), { perAlbum }));
          }}
        />
      )}
      {panel === 'columns' && (
        <ColumnsPanel columns={columns} addable={addableFields} onMove={placeColumn} onRemove={removeColumn} onAdd={addColumn} />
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
        <ReviewBar
          suggestions={suggestionCount}
          covers={coverCount}
          selectionHasSuggestions={selectionHasSuggestions}
          onReview={review}
          onDropCovers={() => setCovers({})}
        />
      )}

      {!rows ? (
        <div className="te-loading">
          <div className="edit-progress">
            <div className="edit-progress-bar" style={{ width: `${trackIds.length ? Math.round((loaded / trackIds.length) * 100) : 0}%` }} />
            <span className="small muted">{t('tableEditor.loading', { done: loaded, total: trackIds.length })}</span>
          </div>
        </div>
      ) : (
        <TableGrid
          rows={rows}
          columns={columns}
          edits={edits}
          suggestions={suggestions}
          covers={covers}
          sel={sel}
          active={active}
          editor={editor}
          canOpenEditor={!!editing?.editing}
          captureRef={captureRef}
          onKeyDown={onKeyDown}
          copySelection={copySelection}
          onCut={() => canEdit && setCells(selectedCells().map((c) => ({ ...c, text: '' })))}
          onPaste={(text) => canEdit && setCells(pasteTargets(parseTsv(text), sel, rowCount, columns))}
          select={(from, to) => {
            if (from) setAnchor(from);
            setActive(to);
          }}
          moveTo={moveTo}
          onStartEdit={startEdit}
          onEditorChange={(text) => setEditor({ text })}
          onFinishEdit={finishEdit}
          onCancelEdit={() => {
            editorOpen.current = false;
            setEditor(null);
            focusGrid();
          }}
          onOpenEditor={(id) => openEditor([id])}
          onPlaceColumn={placeColumn}
        />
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
