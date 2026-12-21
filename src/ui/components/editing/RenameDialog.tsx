// Rename and move files from their tags (FR-44), with a live preview of every new name.
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api, type EditStatus, type RenamePreviewItem } from '../../api';
import { useApp } from '../../app-context';
import { runEditJob } from '../../edit-job';
import { errorMessage } from '../../i18n/errors';
import { useNumberFormat } from '../../i18n/format';
import { EditErrors, ProgressBar, useEditDoneToast } from './edit-common';
import { CloseIcon } from '../icons';

const PRESETS = [
  '{albumartist}/{album}/{track:2} - {title}',
  '{albumartist}/{album}/{disc}-{track:2} - {title}',
  '{artist} - {title}',
  '{track:2} - {title}',
];
const TOKENS = ['artist', 'albumartist', 'album', 'title', 'track', 'disc', 'year', 'genre', 'composer', 'filename'];
const PREVIEW_ROWS = 300;

export function RenameDialog({ trackIds }: { trackIds: number[] }) {
  const { t } = useTranslation();
  const nf = useNumberFormat();
  const { openRename, bumpLibrary, editing } = useApp();
  const doneToast = useEditDoneToast();
  // The last pattern is kept with the UI settings (browser storage does not survive desktop app restarts).
  const [pattern, setPattern] = useState<string | null>(null);
  const [items, setItems] = useState<RenamePreviewItem[] | null>(null);
  const [previewError, setPreviewError] = useState<unknown>(null);
  const [status, setStatus] = useState<EditStatus | null>(null);
  const [finished, setFinished] = useState<EditStatus | null>(null);
  const [saveError, setSaveError] = useState<unknown>(null);
  const running = status?.state === 'running';
  const close = () => !running && openRename(null);

  useEffect(() => {
    api.uiSettings().then((s) => setPattern(s.renamePattern || PRESETS[0]), () => setPattern(PRESETS[0]));
  }, []);

  useEffect(() => {
    if (pattern === null) return;
    const timer = setTimeout(() => {
      api.renamePreview(trackIds, pattern).then(
        (r) => {
          setItems(r.items);
          setPreviewError(null);
        },
        (e) => {
          setItems(null);
          setPreviewError(e);
        },
      );
    }, 250);
    return () => clearTimeout(timer);
  }, [trackIds, pattern]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  });

  const ok = items?.filter((i) => i.status === 'ok').length ?? 0;
  const problems = items?.filter((i) => i.status !== 'ok' && i.status !== 'unchanged').length ?? 0;

  const apply = async () => {
    if (!ok || !confirm(t('rename.confirm', { count: ok }))) return;
    void api.saveUiSettings({ renamePattern: pattern! }).catch(() => undefined);
    setSaveError(null);
    try {
      const final = await runEditJob(() => api.rename(trackIds, pattern!), setStatus);
      bumpLibrary();
      if (final.failed) setFinished(final);
      else openRename(null);
      const moved = final.done - final.failed;
      if (moved) doneToast(final, t('rename.done', { count: moved }));
    } catch (e) {
      setSaveError(e);
      setStatus(null);
    }
  };

  const statusText = (i: RenamePreviewItem) =>
    i.status === 'missing'
      ? t('rename.status.missing', { fields: (i.missing ?? []).map((m) => `{${m}}`).join(', ') })
      : t(`rename.status.${i.status}`);

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div className="modal rename-dialog" role="dialog" aria-modal="true" aria-label={t('rename.title')}>
        <div className="modal-head">
          <div>
            <div className="muted small upper">{t('rename.title')}</div>
            <h2>{t('common.songCount', { count: trackIds.length })}</h2>
          </div>
          <button className="icon-btn" onClick={close} aria-label={t('common.close')} disabled={running}>
            <CloseIcon />
          </button>
        </div>
        <div className="modal-body">
          <p className="muted">{t('rename.description')}</p>
          <div className="inline-form">
            <input
              className="mono-input"
              value={pattern ?? ''}
              onChange={(e) => setPattern(e.target.value)}
              aria-label={t('rename.pattern')}
              disabled={running}
              spellCheck={false}
            />
            <select aria-label={t('rename.presets')} value="" onChange={(e) => e.target.value && setPattern(e.target.value)} disabled={running}>
              <option value="">{t('rename.presets')}</option>
              {PRESETS.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
          </div>
          <div className="token-list small">
            {t('rename.tokens')}{' '}
            {TOKENS.map((tok) => (
              <button key={tok} className="token" onClick={() => setPattern((p) => `${p}{${tok}}`)} disabled={running}>
                {`{${tok}}`}
              </button>
            ))}
            <div className="muted">{t('rename.tokensHint')}</div>
          </div>

          {previewError != null && <div className="error-box">{errorMessage(previewError)}</div>}
          {items && (
            <>
              <div className="rename-summary small">
                {t('rename.summary', { ok: nf(ok), problems: nf(problems), unchanged: nf(items.filter((i) => i.status === 'unchanged').length) })}
              </div>
              <div className="rename-preview">
                <table>
                  <thead>
                    <tr>
                      <th>{t('rename.from')}</th>
                      <th>{t('rename.to')}</th>
                      <th>{t('rename.state')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {items.slice(0, PREVIEW_ROWS).map((i) => (
                      <tr key={i.trackId} className={`rename-${i.status}`}>
                        <td className="mono">{i.from}</td>
                        <td className="mono">{i.to ?? '—'}</td>
                        <td>{statusText(i)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {items.length > PREVIEW_ROWS && <div className="muted small pad-x">{t('rename.more', { count: items.length - PREVIEW_ROWS })}</div>}
              </div>
            </>
          )}
          {saveError != null && <div className="error-box">{errorMessage(saveError)}</div>}
          {finished && <EditErrors status={finished} />}
        </div>
        <div className="modal-foot">
          <ProgressBar status={status} />
          <div className="row">
            {finished ? (
              <button className="btn primary" onClick={() => openRename(null)}>
                {t('common.close')}
              </button>
            ) : (
              <>
                <button className="btn" onClick={close} disabled={running}>
                  {t('common.cancel')}
                </button>
                <button className="btn primary" onClick={apply} disabled={!ok || running || !editing?.editing}>
                  {t('rename.apply', { count: ok })}
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
