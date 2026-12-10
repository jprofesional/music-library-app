import { useEffect, useState } from 'react';
import { api, type ResultType, type TagFilter, type TagKey } from '../api';
import { Popover } from './common';
import { CloseIcon, DownIcon } from './icons';

interface Props {
  tagKeys: TagKey[];
  filterKeys: string[];
  filters: TagFilter[];
  onFilters(filters: TagFilter[]): void;
  types: ResultType[];
  onTypes(types: ResultType[]): void;
}

function summary(f: TagFilter | undefined): string | null {
  if (!f) return null;
  if (f.values?.length) return f.values.length > 2 ? `${f.values.slice(0, 2).join(', ')} +${f.values.length - 2}` : f.values.join(', ');
  if (f.min != null || f.max != null) {
    if (f.min != null && f.max != null) return f.min === f.max ? `${f.min}` : `${f.min}–${f.max}`;
    return f.min != null ? `≥ ${f.min}` : `≤ ${f.max}`;
  }
  return null;
}

export function FilterBar({ tagKeys, filterKeys, filters, onFilters, types, onTypes }: Props) {
  const byKey = new Map(tagKeys.map((k) => [k.key, k]));
  const shown = filterKeys.map((k) => byKey.get(k)).filter((k): k is TagKey => !!k);
  const setFilter = (key: string, f: TagFilter | null) => onFilters([...filters.filter((x) => x.key !== key), ...(f ? [f] : [])]);
  const toggleType = (t: ResultType) => {
    const next = types.includes(t) ? types.filter((x) => x !== t) : [...types, t];
    if (next.length) onTypes(next);
  };

  return (
    <div className="filter-bar">
      <div className="segmented" role="group" aria-label="Show results">
        {(['album', 'song'] as ResultType[]).map((t) => (
          <button key={t} className={types.includes(t) ? 'on' : ''} aria-pressed={types.includes(t)} onClick={() => toggleType(t)}>
            {t === 'album' ? 'Albums' : 'Songs'}
          </button>
        ))}
      </div>
      <div className="filter-chips">
        {shown.map((k) => {
          const active = filters.find((f) => f.key === k.key);
          const text = summary(active);
          return (
            <Popover
              key={k.key}
              button={
                <button className={`chip ${text ? 'active' : ''}`}>
                  {text ? `${k.label}:` : k.label}
                  {text ? <b>{text}</b> : null}
                  {text ? (
                    <span
                      className="chip-x"
                      role="button"
                      aria-label={`Clear ${k.label}`}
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
              {(close) => <FilterEditor tag={k} value={active} onChange={(f) => setFilter(k.key, f)} close={close} />}
            </Popover>
          );
        })}
        {filters.length > 0 && (
          <button className="link-btn" onClick={() => onFilters([])}>
            Clear filters
          </button>
        )}
      </div>
    </div>
  );
}

function FilterEditor({ tag, value, onChange, close }: { tag: TagKey; value?: TagFilter; onChange(f: TagFilter | null): void; close(): void }) {
  const [prefix, setPrefix] = useState('');
  const [values, setValues] = useState<{ value: string; count: number }[]>([]);
  const [range, setRange] = useState<{ min: number | null; max: number | null }>({ min: null, max: null });
  const [min, setMin] = useState(value?.min?.toString() ?? '');
  const [max, setMax] = useState(value?.max?.toString() ?? '');
  const selected = new Set(value?.values ?? []);

  useEffect(() => {
    const t = setTimeout(() => {
      void api.tagValues(tag.key, prefix).then((r) => {
        setValues(r.values);
        setRange(r.range);
      });
    }, 150);
    return () => clearTimeout(t);
  }, [tag.key, prefix]);

  const toggle = (v: string) => {
    const next = new Set(selected);
    if (next.has(v)) next.delete(v);
    else next.add(v);
    onChange(next.size ? { key: tag.key, values: [...next] } : null);
  };

  return (
    <div className="filter-editor">
      <div className="menu-title">{tag.label}</div>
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
          <input type="number" placeholder={range.min != null ? `From (${range.min})` : 'From'} value={min} onChange={(e) => setMin(e.target.value)} />
          <span>–</span>
          <input type="number" placeholder={range.max != null ? `To (${range.max})` : 'To'} value={max} onChange={(e) => setMax(e.target.value)} />
          <button className="btn small" type="submit">
            Apply range
          </button>
        </form>
      )}
      <input className="filter-search" placeholder={`Find ${tag.label.toLowerCase()}…`} value={prefix} onChange={(e) => setPrefix(e.target.value)} autoFocus />
      <div className="value-list">
        {values.map((v) => (
          <label key={v.value} className="value-item">
            <input type="checkbox" checked={selected.has(v.value)} onChange={() => toggle(v.value)} />
            <span className="ellipsis" title={v.value}>
              {v.value}
            </span>
            <span className="muted small">{v.count}</span>
          </label>
        ))}
        {!values.length && <div className="muted small pad">No values</div>}
      </div>
      <div className="editor-foot">
        <button className="link-btn" onClick={() => (onChange(null), setMin(''), setMax(''))}>
          Clear
        </button>
        <button className="btn small" onClick={close}>
          Done
        </button>
      </div>
    </div>
  );
}
