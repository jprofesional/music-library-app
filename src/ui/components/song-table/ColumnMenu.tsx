// The song list's column menu (BL-5): show, hide and order columns, add any tag as a column, or go back to the default
// layout. Opened by right-clicking a header or with the ⋯ button.
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api, DEFAULT_SONG_COLUMNS, type SongColumn } from '../../api';
import { tagLabel } from '../../i18n/tagLabel';
import { BUILT_IN_COLUMNS, MAX_COLUMNS, moveColumn, tagColumn, toggleColumn } from '../../song-columns';
import { DownIcon, UpIcon } from '../icons';

/** Column menu: show, hide and order columns, add any tag as a column, or go back to the default layout. */
export function ColumnMenu({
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
