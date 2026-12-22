// A profile's name and avatar (BL-18): for a new profile (with an optional password) or to change them.
import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { AvatarPicker } from './AvatarPicker';

interface Props {
  name?: string;
  avatar?: string;
  /** Ask for an optional password (new profiles). */
  withPassword?: boolean;
  submitLabel: string;
  onSubmit(values: { name: string; avatar: string; password: string | null }): Promise<void>;
  onCancel(): void;
}

export function ProfileForm({ name: initialName = '', avatar: initialAvatar = '', withPassword, submitLabel, onSubmit, onCancel }: Props) {
  const { t } = useTranslation();
  const [name, setName] = useState(initialName);
  const [avatar, setAvatar] = useState(initialAvatar);
  const [password, setPassword] = useState('');
  const [again, setAgain] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return setError(t('profiles.nameEmpty'));
    if (withPassword && password !== again) return setError(t('profiles.passwordsDiffer'));
    setBusy(true);
    setError('');
    try {
      await onSubmit({ name: name.trim(), avatar, password: withPassword && password ? password : null });
    } catch {
      setError(t('profiles.saveFailed'));
      setBusy(false);
    }
  };

  return (
    <form className="profile-form" onSubmit={submit}>
      <label>
        {t('profiles.name')}
        <input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} autoFocus />
      </label>
      <div className="field">
        <span>{t('profiles.avatar')}</span>
        <AvatarPicker value={avatar} onChange={setAvatar} />
      </div>
      {withPassword && (
        <>
          <label>
            {t('profiles.passwordOptional')}
            <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" />
          </label>
          <label>
            {t('profiles.repeatPassword')}
            <input type="password" value={again} onChange={(e) => setAgain(e.target.value)} autoComplete="new-password" />
          </label>
          <p className="muted small">{t('profiles.passwordRecommended')}</p>
        </>
      )}
      {error && (
        <p className="error-text" role="alert">
          {error}
        </p>
      )}
      <div className="row">
        <button type="button" className="btn" onClick={onCancel}>
          {t('common.cancel')}
        </button>
        <button type="submit" className="btn primary" disabled={busy}>
          {submitLabel}
        </button>
      </div>
    </form>
  );
}
