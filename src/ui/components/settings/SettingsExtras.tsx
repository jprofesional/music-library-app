// Settings for filter value sorting, the tag editor's first tab and online tag lookup.
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { DEFAULT_EDITOR_FIELDS, type SortDir, type ValueSort } from '../../api';
import { useApp } from '../../app-context';
import { fieldLabel, KNOWN_FIELDS } from '../../i18n/fieldLabel';
import { CloseIcon, DownIcon, PlusIcon } from '../icons';

const FIELD_NAME = /^[A-Z0-9_.:-](?:[A-Z0-9 _.:-]{0,62}[A-Z0-9_.:-])?$/;

/** Default order of filter values; shown inside the "Search filters" card. */
export function FilterSortSettings() {
  const { t } = useTranslation();
  const { ui, saveUi } = useApp();
  const fs = ui.filterSort;
  const changed = Object.keys(ui.filterSortByKey).length;
  const dirSelect = (by: ValueSort, value: SortDir, onChange: (d: SortDir) => void) => (
    <select value={value} onChange={(e) => onChange(e.target.value as SortDir)}>
      {(by === 'count' ? (['desc', 'asc'] as SortDir[]) : (['asc', 'desc'] as SortDir[])).map((d) => (
        <option key={d} value={d}>
          {t(`filters.dir.${by}_${d}` as 'filters.dir.count_asc')}
        </option>
      ))}
    </select>
  );

  return (
    <div className="settings-sub">
      <h3>{t('settings.filters.sortTitle')}</h3>
      <p className="muted small">{t('settings.filters.sortDescription')}</p>
      <div className="settings-grid">
        <span>{t('settings.filters.sortBy')}</span>
        <div className="segmented small" role="group" aria-label={t('settings.filters.sortBy')}>
          {(['count', 'name'] as ValueSort[]).map((by) => (
            <button key={by} className={fs.by === by ? 'on' : ''} aria-pressed={fs.by === by} onClick={() => saveUi({ filterSort: { ...fs, by } })}>
              {by === 'count' ? t('filters.sortCount') : t('filters.sortName')}
            </button>
          ))}
        </div>
        <span>{t('settings.filters.countDir')}</span>
        {dirSelect('count', fs.countDir, (countDir) => saveUi({ filterSort: { ...fs, countDir } }))}
        <span>{t('settings.filters.nameDir')}</span>
        {dirSelect('name', fs.nameDir, (nameDir) => saveUi({ filterSort: { ...fs, nameDir } }))}
      </div>
      {changed > 0 && (
        <button className="link-btn" onClick={() => saveUi({ filterSortByKey: {} })}>
          {t('settings.filters.resetPerFilter', { count: changed })}
        </button>
      )}
    </div>
  );
}

/** Tags on the tag editor's first tab, in order. */
export function EditorFieldsSettings() {
  const { t } = useTranslation();
  const { ui, saveUi } = useApp();
  const [newField, setNewField] = useState('');
  const list = ui.editorFields;
  const save = (next: string[]) => saveUi({ editorFields: next });
  const move = (i: number, by: number) => {
    const next = [...list];
    [next[i], next[i + by]] = [next[i + by], next[i]];
    save(next);
  };
  const add = () => {
    const key = newField.trim().toUpperCase();
    if (!FIELD_NAME.test(key) || list.includes(key)) return;
    save([...list, key]);
    setNewField('');
  };
  const isDefault = list.join() === DEFAULT_EDITOR_FIELDS.join();

  return (
    <section className="card" id="settings-editor-fields">
      <h2>{t('settings.editorFields.title')}</h2>
      <p className="muted">{t('settings.editorFields.description')}</p>
      <ol className="field-order">
        {list.map((key, i) => {
          const label = fieldLabel(key);
          return (
            <li key={key}>
              <span className="ellipsis" title={key}>
                {label}
                {label.toUpperCase() !== key && <span className="muted small"> {key}</span>}
              </span>
              <button className="icon-btn" disabled={i === 0} onClick={() => move(i, -1)} aria-label={t('settings.editorFields.moveUp', { field: label })}>
                <DownIcon style={{ transform: 'rotate(180deg)' }} />
              </button>
              <button className="icon-btn" disabled={i === list.length - 1} onClick={() => move(i, 1)} aria-label={t('settings.editorFields.moveDown', { field: label })}>
                <DownIcon />
              </button>
              <button className="icon-btn" onClick={() => save(list.filter((k) => k !== key))} aria-label={t('settings.editorFields.remove', { field: label })}>
                <CloseIcon />
              </button>
            </li>
          );
        })}
      </ol>
      {!list.length && <p className="muted small">{t('settings.editorFields.empty')}</p>}
      <form
        className="inline-form add-field"
        onSubmit={(e) => {
          e.preventDefault();
          add();
        }}
      >
        <input
          list="editor-known-fields"
          placeholder={t('settings.editorFields.addPlaceholder')}
          value={newField}
          onChange={(e) => setNewField(e.target.value.toUpperCase())}
          aria-label={t('settings.editorFields.add')}
        />
        <datalist id="editor-known-fields">
          {KNOWN_FIELDS.filter((k) => !list.includes(k)).map((k) => (
            <option key={k} value={k}>
              {fieldLabel(k)}
            </option>
          ))}
        </datalist>
        <button className="btn" type="submit" disabled={!FIELD_NAME.test(newField.trim()) || list.includes(newField.trim())}>
          <PlusIcon /> {t('settings.editorFields.add')}
        </button>
      </form>
      {!isDefault && (
        <button className="link-btn" onClick={() => save(DEFAULT_EDITOR_FIELDS)}>
          {t('settings.editorFields.reset')}
        </button>
      )}
    </section>
  );
}

/** Turns online tag lookup on or off (FR-56). Off by default: nothing is sent until the user allows it. */
export function OnlineLookupSettings() {
  const { t } = useTranslation();
  const { ui, saveUi, editing } = useApp();
  const sources = editing?.sources ?? [];
  if (!sources.length) return null;
  return (
    <section className="card" id="settings-lookup">
      <h2>{t('settings.lookup.title')}</h2>
      <p className="muted">{t('settings.lookup.description')}</p>
      <label className="check-row">
        <input type="checkbox" checked={ui.onlineLookup} onChange={(e) => saveUi({ onlineLookup: e.target.checked })} />
        {t('settings.lookup.enable')}
      </label>
      <p className="muted small">
        {t('settings.lookup.sources')}{' '}
        {sources.map((s, i) => (
          <span key={s.id}>
            {i > 0 && ', '}
            <a href={s.homepage} target="_blank" rel="noreferrer">
              {s.name}
            </a>
          </span>
        ))}
      </p>
    </section>
  );
}
