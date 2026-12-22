// Deleting data (BL-18, FR-87): asks for confirmation, then counts down 60 seconds before deleting, so it can still be
// cancelled; "Delete now" skips the wait. Nothing is deleted if the window closes during the countdown.
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

const SECONDS = 60;

interface Props {
  /** The button that starts it. */
  label: string;
  /** What will be deleted, shown when asking for confirmation. */
  confirmText: string;
  onDelete(): Promise<void>;
}

export function DeleteCountdown({ label, confirmText, onDelete }: Props) {
  const { t } = useTranslation();
  const [stage, setStage] = useState<'idle' | 'confirm' | 'counting' | 'deleting'>('idle');
  const [left, setLeft] = useState(SECONDS);
  // When the countdown ends: the seconds left are worked out from the clock, so a slow or hidden window doesn't stretch it.
  const endsAt = useRef(0);
  const [error, setError] = useState('');
  const deleting = useRef(false);

  const run = async () => {
    if (deleting.current) return;
    deleting.current = true;
    setStage('deleting');
    try {
      await onDelete();
    } catch {
      deleting.current = false;
      setError(t('profiles.deleteFailed'));
      setStage('idle');
    }
  };

  useEffect(() => {
    if (stage !== 'counting') return;
    const timer = setInterval(() => setLeft(Math.max(0, Math.ceil((endsAt.current - Date.now()) / 1000))), 250);
    return () => clearInterval(timer);
  }, [stage]);

  useEffect(() => {
    if (stage === 'counting' && left <= 0) void run();
  }, [stage, left]);

  if (stage === 'idle') {
    return (
      <div>
        <button className="btn danger" onClick={() => setStage('confirm')}>
          {label}
        </button>
        {error && (
          <p className="error-text" role="alert">
            {error}
          </p>
        )}
      </div>
    );
  }
  if (stage === 'confirm') {
    return (
      <div className="delete-confirm" role="alertdialog" aria-label={label}>
        <p>{confirmText}</p>
        <div className="row">
          <button className="btn" autoFocus onClick={() => setStage('idle')}>
            {t('common.cancel')}
          </button>
          <button
            className="btn danger"
            onClick={() => {
              endsAt.current = Date.now() + SECONDS * 1000;
              setLeft(SECONDS);
              setStage('counting');
            }}
          >
            {t('profiles.yesDelete')}
          </button>
        </div>
      </div>
    );
  }
  return (
    <div className="delete-confirm">
      {/* Read out at the start and every 10 seconds, not every second. */}
      <p aria-live="polite" className="visually-hidden">
        {stage === 'deleting' ? t('profiles.deletingNow') : t('profiles.deletingIn', { count: Math.ceil(left / 10) * 10 })}
      </p>
      <p aria-hidden="true">
        <strong>{stage === 'deleting' ? t('profiles.deletingNow') : t('profiles.deletingIn', { count: left })}</strong>
      </p>
      <div className="row">
        <button className="btn" autoFocus disabled={stage === 'deleting'} onClick={() => setStage('idle')}>
          {t('common.cancel')}
        </button>
        <button className="btn danger" disabled={stage === 'deleting'} onClick={() => void run()}>
          {t('profiles.deleteNow')}
        </button>
      </div>
    </div>
  );
}
