import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api, FOLDER_FILTER_KEY, type ResultType, type SortDir, type TagFilter, type TagKey, type ValueSort } from '../api';
import { useApp } from '../app-context';
import { useNumberFormat } from '../i18n/format';
import { tagLabel } from '../i18n/tagLabel';
import { Popover } from './common';
import { folderName, FolderFilterEditor } from './FolderFilter';
import { CloseIcon, DownIcon } from './icons';

interface Props {
  tagKeys: TagKey[];
  filterKeys: string[];
  filters: TagFilter[];
  onFilters(filters: TagFilter[]): void;
  types: ResultType[];
  onTypes(types: ResultType[]): void;
}

export function FilterBar({ tagKeys, filterKeys, filters, onFilters, types, onTypes }: Props) {
  const { t } = useTranslation();
  const nf = useNumberFormat();
  const byKey = new Map(tagKeys.map((k) => [k.key, k]));
  // The folder filter is not a tag, but sits among the tag filters (FR-18).
  byKey.set(FOLDER_FILTER_KEY, { key: FOLDER_FILTER_KEY, label: tagLabel(FOLDER_FILTER_KEY), trackCount: 0, numeric: false });
  const shown = filterKeys.map((k) => byKey.get(k)).filter((k): k is TagKey => !!k);
  const setFilter = (key: string, f: TagFilter | null) => onFilters([...filters.filter((x) => x.key !== key), ...(f ? [f] : [])]);
  const toggleType = (type: ResultType) => {
    const next = types.includes(type) ? types.filter((x) => x !== type) : [...types, type];
    if (next.length) onTypes(next);
  };

  /** Short text for an active filter: "Rock, Pop +2", "1990–1999", "≥ 120". */
  const summary = (f: TagFilter | undefined): string | null => {
    if (!f) return null;
    const names = f.key === FOLDER_FILTER_KEY ? (f.values ?? []).map(folderName) : (f.values ?? []);
    const picked = [...(f.blank ? [t('filters.blank')] : []), ...names];
    if (picked.length) {
      const first = picked.slice(0, 2).join(', ');
      return picked.length > 2 ? `${first} ${t('filters.moreCount', { count: picked.length - 2 })}` : first;
    }
    if (f.min != null || f.max != null) {
      if (f.min != null && f.max != null) return f.min === f.max ? nf(f.min) : `${nf(f.min)}–${nf(f.max)}`;
      return f.min != null ? `≥ ${nf(f.min)}` : `≤ ${nf(f.max!)}`;
    }
    return null;
  };

  return (
    <div className="filter-bar">
      <div className="segmented" role="group" aria-label={t('filters.showResults')}>
        {(['album', 'song'] as ResultType[]).map((type) => (
          <button key={type} className={types.includes(type) ? 'on' : ''} aria-pressed={types.includes(type)} onClick={() => toggleType(type)}>
            {t(`filters.types.${type}`)}
          </button>
        ))}
      </div>
      <div className="filter-chips">
        {shown.map((k) => {
          const label = tagLabel(k.key, k.label);
          const active = filters.find((f) => f.key === k.key);
          const text = summary(active);
          return (
            <Popover
              key={k.key}
              button={
                <button className={`chip ${text ? 'active' : ''}`}>
                  {text ? `${label}:` : label}
                  {text ? <b>{text}</b> : null}
                  {text ? (
                    <span
                      className="chip-x"
                      role="button"
                      aria-label={t('filters.clearOne', { label })}
                      onClick={(e) => {
                        e.stopPropagation();
                        setFilter(k.key, null);
                      }}
                    >
                      <CloseIcon width={14} height={14} />
                    </span>
                  ) : (
                    <DownIcon width={16} height={16} />
                  )}
                </button>
              }
            >
              {(close) =>
                k.key === FOLDER_FILTER_KEY ? (
                  <FolderFilterEditor label={label} value={active} onChange={(f) => setFilter(k.key, f)} close={close} />
                ) : (
                  <FilterEditor tag={k} label={label} value={active} onChange={(f) => setFilter(k.key, f)} close={close} />
                )
              }
            </Popover>
          );
        })}
        {filters.length > 0 && (
          <button className="link-btn" onClick={() => onFilters([])}>
            {t('filters.clearAll')}
          </button>
        )}
      </div>
    </div>
  );
}

function FilterEditor({
  tag,
  label,
  value,
  onChange,
  close,
}: {
  tag: TagKey;
  label: string;
  value?: TagFilter;
  onChange(f: TagFilter | null): void;
  close(): void;
}) {
  const { t, i18n } = useTranslation();
  const nf = useNumberFormat();
  const { ui, saveUi } = useApp();
  const [prefix, setPrefix] = useState('');
  const [values, setValues] = useState<{ value: string; count: number }[]>([]);
  const [blankCount, setBlankCount] = useState(0);
  // This filter's own sort if the user picked one, else the default from Settings.
  const sort = ui.filterSortByKey[tag.key] ?? {
    by: ui.filterSort.by,
    dir: ui.filterSort.by === 'count' ? ui.filterSort.countDir : ui.filterSort.nameDir,
  };
  const setSort = (by: ValueSort, dir: SortDir) => saveUi({ filterSortByKey: { ...ui.filterSortByKey, [tag.key]: { by, dir } } });
  const pickSortBy = (by: ValueSort) => by !== sort.by && setSort(by, by === 'count' ? ui.filterSort.countDir : ui.filterSort.nameDir);
  const [range, setRange] = useState<{ min: number | null; max: number | null }>({ min: null, max: null });
  const [min, setMin] = useState(value?.min?.toString() ?? '');
  const [max, setMax] = useState(value?.max?.toString() ?? '');
  const selected = new Set(value?.values ?? []);
  const blankOn = !!value?.blank;

  useEffect(() => {
    const timer = setTimeout(() => {
      void api.tagValues(tag.key, prefix, sort.by, sort.dir).then((r) => {
        setValues(r.values);
        setBlankCount(r.blank);
        setRange(r.range);
      });
    }, 150);
    return () => clearTimeout(timer);
  }, [tag.key, prefix, sort.by, sort.dir]);

  const update = (vals: Set<string>, blank: boolean) =>
    onChange(vals.size || blank ? { key: tag.key, ...(vals.size ? { values: [...vals] } : {}), ...(blank ? { blank } : {}) } : null);
  const toggle = (v: string) => {
    const next = new Set(selected);
    if (next.has(v)) next.delete(v);
    else next.add(v);
    update(next, blankOn);
  };
  // "Blank" is always first. It hides while searching (search matches real values) unless it is selected.
  const showBlank = blankCount > 0 && (!prefix || blankOn);

  return (
    <div className="filter-editor">
      <div className="menu-title">{label}</div>
      {tag.numeric && (
        <form
          className="range-row"
          onSubmit={(e) => {
            e.preventDefault();
            const lo = min === '' ? undefined : Number(min);
            const hi = max === '' ? undefined : Number(max);
            onChange(lo == null && hi == null ? null : { key: tag.key, min: lo, max: hi });
            close();
          }}
        >
          <input
            type="number"
            lang={i18n.language}
            placeholder={range.min != null ? t('filters.fromMin', { value: range.min }) : t('filters.from')}
            value={min}
            onChange={(e) => setMin(e.target.value)}
          />
          <span>–</span>
          <input
            type="number"
            lang={i18n.language}
            placeholder={range.max != null ? t('filters.toMax', { value: range.max }) : t('filters.to')}
            value={max}
            onChange={(e) => setMax(e.target.value)}
          />
          <button className="btn small" type="submit">
            {t('filters.applyRange')}
          </button>
        </form>
      )}
      <div className="sort-row">
        <div className="segmented small" role="group" aria-label={t('filters.sortBy')}>
          {(['count', 'name'] as ValueSort[]).map((by) => (
            <button key={by} className={sort.by === by ? 'on' : ''} aria-pressed={sort.by === by} onClick={() => pickSortBy(by)}>
              {by === 'count' ? t('filters.sortCount') : tag.numeric ? t('filters.sortValue') : t('filters.sortName')}
            </button>
          ))}
        </div>
        <button
          className="btn small"
          onClick={() => setSort(sort.by, sort.dir === 'asc' ? 'desc' : 'asc')}
          title={t('filters.toggleDir')}
        >
          {t(`filters.dir.${sort.by}_${sort.dir}${sort.by === 'name' && tag.numeric ? '_num' : ''}` as 'filters.dir.count_asc')}
        </button>
      </div>
      <input
        className="filter-search"
        placeholder={t('filters.find', { label: label.toLocaleLowerCase(i18n.language) })}
        value={prefix}
        onChange={(e) => setPrefix(e.target.value)}
        autoFocus
      />
      <div className="value-list">
        {showBlank && (
          <label className="value-item blank-item">
            <input type="checkbox" checked={blankOn} onChange={() => update(selected, !blankOn)} />
            <span className="ellipsis">
              <i>{t('filters.blank')}</i>
            </span>
            <span className="muted small">{nf(blankCount)}</span>
          </label>
        )}
        {values.map((v) => (
          <label key={v.value} className="value-item">
            <input type="checkbox" checked={selected.has(v.value)} onChange={() => toggle(v.value)} />
            <span className="ellipsis" title={v.value}>
              {v.value}
            </span>
            <span className="muted small">{nf(v.count)}</span>
          </label>
        ))}
        {!values.length && !showBlank && <div className="muted small pad">{t('filters.noValues')}</div>}
      </div>
      <div className="editor-foot">
        <button className="link-btn" onClick={() => (onChange(null), setMin(''), setMax(''))}>
          {t('common.clear')}
        </button>
        <button className="btn small" onClick={close}>
          {t('common.done')}
        </button>
      </div>
    </div>
  );
}
