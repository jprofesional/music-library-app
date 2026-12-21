// The table editor's panels under its toolbar: find and replace, track numbering, columns, and the review of online
// lookup suggestions. They hold no table state: they show what they are given and report what the user picks.
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { fieldLabel } from '../../../i18n/fieldLabel';
import { CloseIcon, PlusIcon } from '../../icons';

export type FindScope = 'selection' | 'all';

/** Find-and-replace form state. */
export function useFindState() {
  const [state, setState] = useState({ find: '', replace: '', matchCase: false, wholeCell: false, scope: 'all' as FindScope });
  return { ...state, set: (patch: Partial<typeof state>) => setState((s) => ({ ...s, ...patch })) };
}

export function FindPanel({ find, hits, onReplace }: { find: ReturnType<typeof useFindState>; hits: number; onReplace(): void }) {
  const { t } = useTranslation();
  return (
    <form
      className="te-panel"
      onSubmit={(e) => {
        e.preventDefault();
        onReplace();
      }}
    >
      <input placeholder={t('tableEditor.find')} aria-label={t('tableEditor.find')} value={find.find} onChange={(e) => find.set({ find: e.target.value })} autoFocus />
      <input placeholder={t('tableEditor.replaceWith')} aria-label={t('tableEditor.replaceWith')} value={find.replace} onChange={(e) => find.set({ replace: e.target.value })} />
      <select value={find.scope} onChange={(e) => find.set({ scope: e.target.value as FindScope })} aria-label={t('tableEditor.scope')}>
        <option value="selection">{t('tableEditor.scopeSelection')}</option>
        <option value="all">{t('tableEditor.scopeAll')}</option>
      </select>
      <label className="row">
        <input type="checkbox" checked={find.matchCase} onChange={(e) => find.set({ matchCase: e.target.checked })} /> {t('tableEditor.matchCase')}
      </label>
      <label className="row">
        <input type="checkbox" checked={find.wholeCell} onChange={(e) => find.set({ wholeCell: e.target.checked })} /> {t('tableEditor.wholeCell')}
      </label>
      <span className="muted small">{find.find ? t('tableEditor.willChange', { count: hits }) : ''}</span>
      <button className="btn small primary" type="submit" disabled={!hits}>
        {t('tableEditor.replaceAll')}
      </button>
    </form>
  );
}

export function NumberPanel({
  rowCount,
  perAlbum,
  onPerAlbum,
  onApply,
}: {
  rowCount: number;
  /** Start again at 1 for each album (kept while the table is open). */
  perAlbum: boolean;
  onPerAlbum(perAlbum: boolean): void;
  onApply(): void;
}) {
  const { t } = useTranslation();
  return (
    <div className="te-panel">
      <span className="muted small">{t('tableEditor.numberHint', { count: rowCount })}</span>
      <label className="row">
        <input type="checkbox" checked={perAlbum} onChange={(e) => onPerAlbum(e.target.checked)} /> {t('tableEditor.perAlbum')}
      </label>
      <button className="btn small primary" onClick={onApply}>
        {t('tableEditor.apply')}
      </button>
    </div>
  );
}

export function ColumnsPanel({
  columns,
  addable,
  onMove,
  onRemove,
  onAdd,
}: {
  columns: string[];
  /** Fields offered in the "add column" list. */
  addable: string[];
  /** Moves column `from` to `gap` (0 = before the first column). */
  onMove(from: number, gap: number): void;
  onRemove(field: string): void;
  onAdd(field: string): void;
}) {
  const { t } = useTranslation();
  const chipDrag = useRef<number | null>(null);
  return (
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
            if (from !== null) onMove(from, from < c ? c + 1 : c);
          }}
          onDragEnd={() => (chipDrag.current = null)}
        >
          {fieldLabel(f)}
          <span className="chip-x" role="button" aria-label={t('tableEditor.removeColumn', { field: fieldLabel(f) })} onClick={() => onRemove(f)}>
            <CloseIcon width={14} height={14} />
          </span>
        </span>
      ))}
      <form
        className="inline-form"
        onSubmit={(e) => {
          e.preventDefault();
          const input = e.currentTarget.elements.namedItem('field') as HTMLInputElement;
          onAdd(input.value);
          input.value = '';
        }}
      >
        <input name="field" list="te-fields" placeholder={t('tableEditor.addColumnPlaceholder')} aria-label={t('tableEditor.addColumn')} onChange={(e) => (e.target.value = e.target.value.toUpperCase())} />
        <datalist id="te-fields">
          {addable.map((f) => (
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
  );
}

/** Suggestions from an online lookup waiting to be accepted or rejected, and covers chosen to be saved. */
export function ReviewBar({
  suggestions,
  covers,
  selectionHasSuggestions,
  onReview,
  onDropCovers,
}: {
  suggestions: number;
  covers: number;
  selectionHasSuggestions: boolean;
  onReview(accept: boolean, all: boolean): void;
  onDropCovers(): void;
}) {
  const { t } = useTranslation();
  return (
    <div className="te-panel te-review" role="region" aria-label={t('lookup.reviewTitle')}>
      {suggestions > 0 && (
        <>
          <span className="small">
            <span className="te-suggest-key" aria-hidden="true" /> {t('lookup.reviewCount', { count: suggestions })}
          </span>
          <button className="btn small" onClick={() => onReview(true, false)} disabled={!selectionHasSuggestions} title={t('lookup.acceptSelectedHint')}>
            {t('lookup.acceptSelected')}
          </button>
          <button className="btn small" onClick={() => onReview(false, false)} disabled={!selectionHasSuggestions}>
            {t('lookup.rejectSelected')}
          </button>
          <button className="btn small primary" onClick={() => onReview(true, true)}>
            {t('lookup.acceptAll')}
          </button>
          <button className="btn small" onClick={() => onReview(false, true)}>
            {t('lookup.rejectAll')}
          </button>
        </>
      )}
      {covers > 0 && (
        <span className="small row te-review-cover">
          {t('lookup.coverPending', { count: covers })}
          <button className="link-btn" onClick={onDropCovers}>
            {t('lookup.coverRemove')}
          </button>
        </span>
      )}
    </div>
  );
}
