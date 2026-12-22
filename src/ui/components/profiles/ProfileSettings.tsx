// Settings → Profile (BL-18): the signed-in working profile's name and avatar, and its own password, which it can set,
// change or remove.
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api, type ProfileEntry } from '../../api';
import { useApp } from '../../app-context';
import { Avatar } from './Avatar';
import { PasswordForm } from './PasswordForm';
import { ProfileForm } from './ProfileForm';
import { profileChanged } from './profile-session';

export function ProfileSettings() {
  const { t } = useTranslation();
  const { notify } = useApp();
  const [profile, setProfile] = useState<ProfileEntry | null>(null);
  const [renaming, setRenaming] = useState(false);
  const hasPassword = !!profile?.hasPassword;
  const [editing, setEditing] = useState(false);
  const [current, setCurrent] = useState('');
  const [removing, setRemoving] = useState(false);
  const [error, setError] = useState('');

  const load = () => api.session().then((s) => s.kind === 'working' && setProfile(s.profile));
  const changed = async () => {
    await load();
    profileChanged();
  };
  useEffect(() => {
    void load();
  }, []);
  if (!profile) return null;
  const name = profile.name ?? t('profiles.unnamed');

  return (
    <section className="card" id="settings-profile">
      <h2>{t('settings.profile.title')}</h2>
      {renaming ? (
        <ProfileForm
          name={profile.name ?? ''}
          avatar={profile.avatar}
          submitLabel={t('common.save')}
          onCancel={() => setRenaming(false)}
          onSubmit={async (values) => {
            await api.updateMyProfile({ name: values.name, avatar: values.avatar });
            setRenaming(false);
            notify(t('profiles.saved'));
            await changed();
          }}
        />
      ) : (
        <div className="row">
          <Avatar profile={profile} name={name} size={40} />
          <strong>{name}</strong>
          <button className="btn small" onClick={() => setRenaming(true)}>
            {t('settings.profile.editNameAvatar')}
          </button>
        </div>
      )}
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
