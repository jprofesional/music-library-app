// Settings → Edit history: the latest tag edits and renames, each of which can be undone (FR-45).
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api, type EditBatch } from '../../api';
import { useApp } from '../../app-context';
import { fieldLabel } from '../../i18n/fieldLabel';
import { useUndo } from '../editing/edit-common';
import { UndoIcon } from '../icons';

const SHOWN = 20;

export function EditHistory() {
  const { t } = useTranslation();
  const { libraryVersion } = useApp();
  const undo = useUndo();
  const [batches, setBatches] = useState<EditBatch[] | null>(null);
  const [all, setAll] = useState(false);
  const [busy, setBusy] = useState<number | null>(null);

  useEffect(() => {
    void api.editHistory().then(setBatches, () => setBatches([]));
  }, [libraryVersion]);

  const describe = (b: EditBatch) => {
    if (b.kind === 'rename') return t('history.renamed', { pattern: b.summary.pattern });
    const parts = (b.summary.fields ?? []).map((f) => fieldLabel(f));
    if (b.summary.cover) parts.push(t(b.summary.cover === 'replace' ? 'history.coverReplaced' : 'history.coverRemoved'));
    return t('history.changed', { fields: parts.join(', ') });
  };

  return (
    <section className="card" id="settings-history">
      <h2>{t('history.title')}</h2>
      <p className="muted">{t('history.description')}</p>
      {batches && !batches.length && <div className="muted">{t('history.empty')}</div>}
      <ul className="history-list">
        {(all ? batches : batches?.slice(0, SHOWN))?.map((b) => (
          <li key={b.id} className={b.undone_at ? 'undone' : ''}>
            <div className="ellipsis">
              <div className="ellipsis">{describe(b)}</div>
              <div className="muted small ellipsis">
                {t('history.when', { date: new Date(b.created_at), formatParams: { date: { dateStyle: 'medium', timeStyle: 'short' } } })}
                {' · '}
                {t('common.songCount', { count: b.file_count })}
                {b.summary.titles.length > 0 && ` · ${b.summary.titles.join(', ')}${b.file_count > b.summary.titles.length ? '…' : ''}`}
              </div>
            </div>
            {b.undone_at ? (
              <span className="muted small">{t('history.wasUndone')}</span>
            ) : (
              <button
                className="btn small"
                disabled={busy !== null}
                onClick={async () => {
                  if (!confirm(t('history.confirmUndo', { count: b.file_count }))) return;
                  setBusy(b.id);
                  await undo(b.id);
                  setBusy(null);
                }}
              >
                <UndoIcon /> {busy === b.id ? t('history.undoing') : t('history.undo')}
              </button>
            )}
          </li>
        ))}
      </ul>
      {!all && (batches?.length ?? 0) > SHOWN && (
        <button className="link-btn" onClick={() => setAll(true)}>
          {t('history.showAll', { count: batches!.length })}
        </button>
      )}
    </section>
  );
}
