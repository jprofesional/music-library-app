// Settings → Profile (BL-18): the signed-in working profile's own password, which it can set, change or remove.
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api } from '../../api';
import { useApp } from '../../app-context';
import { PasswordForm } from './PasswordForm';
import { profileChanged } from './profile-session';

export function ProfileSettings() {
  const { t } = useTranslation();
  const { notify } = useApp();
  const [hasPassword, setHasPassword] = useState<boolean | null>(null);
  const [editing, setEditing] = useState(false);
  const [current, setCurrent] = useState('');
  const [removing, setRemoving] = useState(false);
  const [error, setError] = useState('');

  const load = () => api.session().then((s) => s.kind === 'working' && setHasPassword(s.profile.hasPassword));
  const changed = async () => {
    await load();
    profileChanged();
  };
  useEffect(() => {
    void load();
  }, []);
  if (hasPassword === null) return null;

  return (
    <section className="card" id="settings-profile">
      <h2>{t('settings.profile.title')}</h2>
      <p className="muted">{hasPassword ? t('settings.profile.hasPassword') : t('settings.profile.noPassword')}</p>
      {editing ? (
        <PasswordForm
          askCurrent={hasPassword}
          submitLabel={t('profiles.savePassword')}
          onCancel={() => setEditing(false)}
          onSubmit={async (password, currentPassword) => {
            await api.changePassword(password, currentPassword);
            setEditing(false);
            notify(t('profiles.passwordSaved'));
            await changed();
          }}
        />
      ) : removing ? (
        <form
          className="password-form"
          onSubmit={async (e) => {
            e.preventDefault();
            try {
              await api.changePassword(null, current);
              setRemoving(false);
              notify(t('settings.profile.removed'));
              await changed();
            } catch {
              setError(t('profiles.wrongCurrent'));
            }
          }}
        >
          <label>
            {t('profiles.currentPassword')}
            <input type="password" value={current} onChange={(e) => setCurrent(e.target.value)} autoComplete="current-password" />
          </label>
          {error && (
            <p className="error-text" role="alert">
              {error}
            </p>
          )}
          <div className="row">
            <button type="button" className="btn" onClick={() => setRemoving(false)}>
              {t('common.cancel')}
            </button>
            <button type="submit" className="btn">
              {t('settings.profile.remove')}
            </button>
          </div>
        </form>
      ) : (
        <div className="row">
          <button className="btn" onClick={() => setEditing(true)}>
            {hasPassword ? t('settings.profile.change') : t('settings.profile.set')}
          </button>
          {hasPassword && (
            <button
              className="btn"
              onClick={() => {
                setCurrent('');
                setError('');
                setRemoving(true);
              }}
            >
              {t('settings.profile.remove')}
            </button>
          )}
        </div>
      )}
    </section>
  );
}
