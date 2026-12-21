// Pieces shared by the tag editor, the rename dialog and the edit history.
import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { api, type EditStatus } from '../../api';
import { useApp } from '../../app-context';
import { runEditJob } from '../../edit-job';
import { errorMessage } from '../../i18n/errors';

export function ProgressBar({ status }: { status: EditStatus | null }) {
  const { t } = useTranslation();
  if (!status || status.state !== 'running') return null;
  const pct = status.total ? Math.round((status.done / status.total) * 100) : 0;
  return (
    <div className="edit-progress" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
      <div className="edit-progress-bar" style={{ width: `${pct}%` }} />
      <span className="small muted">{t('editor.progress', { done: status.done, total: status.total })}</span>
    </div>
  );
}

/** Files a job could not change, with the reason. */
export function EditErrors({ status }: { status: EditStatus }) {
  const { t } = useTranslation();
  if (!status.failed) return null;
  return (
    <div className="error-box">
      <div>{t('editor.failed', { count: status.failed })}</div>
      <ul className="edit-errors">
        {status.errors.map((e, i) => (
          <li key={i}>
            <code>{e.path}</code> — {t(`editor.errors.${e.code}` as 'editor.errors.EDIT_FAILED', { message: e.message, defaultValue: e.message })}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Undoes a history entry, refreshes the library and reports the result. */
export function useUndo() {
  const { t } = useTranslation();
  const { notify, bumpLibrary } = useApp();
  return useCallback(
    async (batchId: number): Promise<EditStatus | null> => {
      try {
        const status = await runEditJob(() => api.undoEdit(batchId));
        bumpLibrary();
        notify(status.failed ? t('history.undonePartly', { count: status.failed }) : t('history.undone'));
        return status;
      } catch (e) {
        notify(errorMessage(e));
        return null;
      }
    },
    [t, notify, bumpLibrary],
  );
}

/** Message after a save or rename, with an Undo button when something changed. */
export function useEditDoneToast() {
  const { notify } = useApp();
  const { t } = useTranslation();
  const undo = useUndo();
  return useCallback(
    (status: EditStatus, message: string) => {
      const batchId = status.batchId;
      notify(message, batchId != null && status.kind !== 'undo' ? { label: t('history.undo'), run: () => void undo(batchId) } : undefined);
    },
    [notify, t, undo],
  );
}
