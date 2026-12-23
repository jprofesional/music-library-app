// One value in an open filter: a checkbox that includes it, its song count, and a button that excludes it (FR-90).
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { ExcludeIcon } from '../icons';

interface Props {
  /** The value's name, for the exclude button's label. */
  name: string;
  /** What is shown, when not just the name. */
  children?: ReactNode;
  title?: string;
  count: ReactNode;
  className?: string;
  included: boolean;
  excluded: boolean;
  onInclude(): void;
  onExclude(): void;
}

export function FilterRow({ name, children, title, count, className = '', included, excluded, onInclude, onExclude }: Props) {
  const { t } = useTranslation();
  const shown = children ?? name;
  const exclude = t('filters.exclude', { name });
  return (
    <div className={`value-row ${excluded ? 'excluded' : ''} ${className}`}>
      <label className="value-item" title={title}>
        <input type="checkbox" checked={included} onChange={onInclude} />
        <span className="ellipsis">
          {/* Said in words and crossed out, not by color alone. */}
          {excluded ? (
            <>
              {t('filters.not')} <s>{shown}</s>
            </>
          ) : (
            shown
          )}
        </span>
        {count}
      </label>
      <button type="button" className="exclude-btn" aria-pressed={excluded} aria-label={exclude} title={exclude} onClick={onExclude}>
        <ExcludeIcon width={16} height={16} />
      </button>
    </div>
  );
}

/** The set with the value added, or removed if it was there. */
export function toggled(values: Set<string>, value: string): Set<string> {
  const next = new Set(values);
  if (!next.delete(value)) next.add(value);
  return next;
}

/** The set without the value. */
export function without(values: Set<string>, value: string): Set<string> {
  return new Set([...values].filter((v) => v !== value));
}
