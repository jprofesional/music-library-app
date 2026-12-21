// Setting or changing a password (BL-18): the new one twice, and the current one when there is one to check.
import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { ApiError } from '../../api';

interface Props {
  /** Ask for the current password first. */
  askCurrent: boolean;
  submitLabel: string;
  onSubmit(password: string, current?: string): Promise<void>;
  onCancel?(): void;
}

export function PasswordForm({ askCurrent, submitLabel, onSubmit, onCancel }: Props) {
  const { t } = useTranslation();
  const [current, setCurrent] = useState('');
  const [password, setPassword] = useState('');
  const [again, setAgain] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!password) return setError(t('profiles.passwordEmpty'));
    if (password !== again) return setError(t('profiles.passwordsDiffer'));
    setBusy(true);
    setError('');
    try {
      await onSubmit(password, askCurrent ? current : undefined);
    } catch (err) {
      const code = err instanceof ApiError ? err.code : undefined;
      setError(
        code === 'WRONG_PASSWORD' ? t('profiles.wrongCurrent') : code === 'SAME_PASSWORD' ? t('profiles.samePassword') : t('profiles.passwordFailed'),
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="password-form" onSubmit={submit}>
      {askCurrent && (
        <label>
          {t('profiles.currentPassword')}
          <input type="password" value={current} onChange={(e) => setCurrent(e.target.value)} autoComplete="current-password" />
        </label>
      )}
      <label>
        {t('profiles.newPassword')}
        <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" />
      </label>
      <label>
        {t('profiles.repeatPassword')}
        <input type="password" value={again} onChange={(e) => setAgain(e.target.value)} autoComplete="new-password" />
      </label>
      {error && (
        <p className="error-text" role="alert">
          {error}
        </p>
      )}
      <div className="row">
        {onCancel && (
          <button type="button" className="btn" onClick={onCancel}>
            {t('common.cancel')}
          </button>
        )}
        <button type="submit" className="btn primary" disabled={busy}>
          {submitLabel}
        </button>
      </div>
    </form>
  );
}
