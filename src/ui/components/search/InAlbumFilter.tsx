// "In an album" filter (FR-89): songs with an Album tag, or songs without one, each with its song count.
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ALBUM_FILTER_KEY, api, type SearchScope, type TagFilter } from '../../api';
import { useNumberFormat } from '../../i18n/format';
import { Spinner } from '../common';

const CHOICES = ['in', 'out'] as const;

interface Props {
  label: string;
  value?: TagFilter;
  /** The search text and filters the counts are taken within; this filter's own choice is left out by the server. */
  scope: SearchScope;
  onChange(f: TagFilter | null): void;
  close(): void;
}

export function InAlbumFilterEditor({ label, value, scope, onChange, close }: Props) {
  const { t } = useTranslation();
  const nf = useNumberFormat();
  const [counts, setCounts] = useState<Record<string, number> | null>(null);
  // Its own choice doesn't change the counts, and the rest of the search can't change while it is open.
  useEffect(() => {
    const outdated = new AbortController();
    api
      .tagValuesIn(ALBUM_FILTER_KEY, scope, '', 'count', 'desc', outdated.signal)
      .then((r) => setCounts(Object.fromEntries(r.values.map((v) => [v.value, v.count]))))
      .catch(() => undefined); // closed meanwhile
    return () => outdated.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="filter-editor">
      <div className="value-list" role="radiogroup" aria-label={label}>
        {CHOICES.map((choice) => (
          <label key={choice} className="value-item">
            <input
              type="radio"
              name="in-album"
              checked={value?.values?.[0] === choice}
              onChange={() => onChange({ key: ALBUM_FILTER_KEY, values: [choice] })}
            />
            <span className="ellipsis">{t(`filters.inAlbum.${choice}`)}</span>
            <span className="muted small">{counts ? nf(counts[choice] ?? 0) : <Spinner />}</span>
          </label>
        ))}
      </div>
      <div className="editor-foot">
        <button className="link-btn" onClick={() => onChange(null)}>
          {t('common.clear')}
        </button>
        <button className="btn small" onClick={close}>
          {t('common.done')}
        </button>
      </div>
    </div>
  );
}
