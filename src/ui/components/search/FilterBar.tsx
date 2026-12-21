import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api, FOLDER_FILTER_KEY, type ResultType, type SearchScope, type SortDir, type TagFilter, type TagKey, type ValueSort } from '../../api';
import { useApp } from '../../app-context';
import { useNumberFormat } from '../../i18n/format';
import { tagLabel } from '../../i18n/tagLabel';
import { Popover, Spinner } from '../common';
import { folderName, FolderFilterEditor } from './FolderFilter';
import { CloseIcon, DownIcon } from '../icons';

interface Props {
  tagKeys: TagKey[];
  filterKeys: string[];
  /** The search text: filter values are counted within the search. */
  q: string;
  filters: TagFilter[];
  onFilters(filters: TagFilter[]): void;
  types: ResultType[];
  onTypes(types: ResultType[]): void;
}

/** What a filter showed the last time it was open, shown again (with its counts loading) when it is reopened. */
interface ShownValues {
  values: { value: string; count: number }[];
  blank: number | null;
}

export function FilterBar({ tagKeys, filterKeys, q, filters, onFilters, types, onTypes }: Props) {
  const { t } = useTranslation();
  const lastShown = useRef(new Map<string, ShownValues>());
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
                  <FolderFilterEditor
                    label={label}
                    value={active}
                    scope={{ q, filters }}
                    onChange={(f) => setFilter(k.key, f)}
                    close={close}
                  />
                ) : (
                  <FilterEditor
                    tag={k}
                    label={label}
                    value={active}
                    scope={{ q, filters }}
                    lastShown={lastShown.current}
                    onChange={(f) => setFilter(k.key, f)}
                    close={close}
                  />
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
  scope,
  lastShown,
  onChange,
  close,
}: {
  tag: TagKey;
  label: string;
  value?: TagFilter;
  /** The search the values are counted within; this filter's own selection is left out by the server. */
  scope: SearchScope;
  lastShown: Map<string, ShownValues>;
  onChange(f: TagFilter | null): void;
  close(): void;
}) {
  const { t, i18n } = useTranslation();
  const nf = useNumberFormat();
  const { ui, saveUi } = useApp();
  const [prefix, setPrefix] = useState('');
  // Until the counts for the current search arrive, what was shown last time is shown with loading symbols.
  const [values, setValues] = useState(() => lastShown.get(tag.key)?.values ?? []);
  const [blankCount, setBlankCount] = useState<number | null>(() => lastShown.get(tag.key)?.blank ?? null);
  const [counting, setCounting] = useState(true);
  const [countingBlank, setCountingBlank] = useState(true);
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

  // Counted again whenever the filter is opened or the search changes, in two requests: the values first, then the
  // songs without this tag (Blank), which takes longer on large libraries.
  const otherFilters = (scope.filters ?? []).filter((f) => f.key !== tag.key);
  const scopeKey = JSON.stringify([scope.q ?? '', otherFilters]);
  useEffect(() => {
    const outdated = new AbortController();
    setCounting(true);
    const timer = setTimeout(() => {
      const inScope = { q: scope.q, filters: otherFilters };
      api
        .tagValuesIn(tag.key, inScope, prefix, sort.by, sort.dir, outdated.signal)
        .then((r) => {
          setValues(r.values);
          setRange(r.range);
          setCounting(false);
          if (!prefix) lastShown.set(tag.key, { values: r.values, blank: lastShown.get(tag.key)?.blank ?? null });
        })
        .catch(() => undefined); // cancelled, or the next change asks again
    }, 150);
    return () => {
      clearTimeout(timer);
      outdated.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tag.key, prefix, sort.by, sort.dir, scopeKey]);
  useEffect(() => {
    const outdated = new AbortController();
    setCountingBlank(true);
    api
      .blankIn(tag.key, { q: scope.q, filters: otherFilters }, outdated.signal)
      .then((r) => {
        setBlankCount(r.blank);
        setCountingBlank(false);
        lastShown.set(tag.key, { values: lastShown.get(tag.key)?.values ?? [], blank: r.blank });
      })
      .catch(() => undefined); // cancelled, or the next change asks again
    return () => outdated.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tag.key, scopeKey]);

  const update = (vals: Set<string>, blank: boolean) =>
    onChange(vals.size || blank ? { key: tag.key, ...(vals.size ? { values: [...vals] } : {}), ...(blank ? { blank } : {}) } : null);
  const toggle = (v: string) => {
    const next = new Set(selected);
    if (next.has(v)) next.delete(v);
    else next.add(v);
    update(next, blankOn);
  };
  // "Blank" is always first. It hides while searching (search matches real values) unless it is selected, and when
  // no song lacks the tag.
  const showBlank = (blankOn || (blankCount ?? 0) > 0) && (!prefix || blankOn);
  // Selected values that no song of the current search has still show (with 0), so they can be unticked.
  const listed = new Set(values.map((v) => v.value));
  const shownValues = counting || prefix ? values : [...values, ...[...selected].filter((v) => !listed.has(v)).map((v) => ({ value: v, count: 0 }))];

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
            <span className="muted small">{countingBlank || blankCount == null ? <Spinner /> : nf(blankCount)}</span>
          </label>
        )}
        {shownValues.map((v) => (
          <label key={v.value} className="value-item">
            <input type="checkbox" checked={selected.has(v.value)} onChange={() => toggle(v.value)} />
            <span className="ellipsis" title={v.value}>
              {v.value}
            </span>
            <span className="muted small">{counting ? <Spinner /> : nf(v.count)}</span>
          </label>
        ))}
        {!shownValues.length && !showBlank && (
          <div className="muted small pad">{counting ? <Spinner /> : t('filters.noValues')}</div>
        )}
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
