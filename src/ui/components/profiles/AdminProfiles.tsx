// The admin profile's list of working profiles (BL-18, FR-81, FR-86): add one, change its name and avatar, set or
// remove a forgotten password, deactivate or reactivate it, or delete it with its data.
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api, type AdminProfile } from '../../api';
import { Avatar } from './Avatar';
import { PasswordForm } from './PasswordForm';
import { ProfileForm } from './ProfileForm';

type Editing = { kind: 'new' } | { kind: 'edit' | 'password'; id: number } | null;

export function AdminProfiles() {
  const { t } = useTranslation();
  const [profiles, setProfiles] = useState<AdminProfile[] | null>(null);
  const [editing, setEditing] = useState<Editing>(null);
  const [message, setMessage] = useState('');

  const load = () => api.adminProfiles().then((all) => setProfiles(all.filter((p) => p.kind === 'working')));
  useEffect(() => {
    void load();
  }, []);
  const done = async (text: string) => {
    setEditing(null);
    setMessage(text);
    await load();
  };
  if (!profiles) return null;
  const nameOf = (p: AdminProfile) => p.name ?? t('profiles.unnamed');

  return (
    <section className="card" id="admin-profiles">
      <h2>{t('profiles.title')}</h2>
      {message && (
        <p role="status" className="muted">
          {message}
        </p>
      )}
      {!profiles.length && <p>{t('profiles.noneYet')}</p>}
      <ul className="admin-profiles">
        {profiles.map((p) => (
          <li key={p.id}>
            <div className="admin-profile-row">
              <Avatar profile={p} name={nameOf(p)} size={32} />
              <span className="admin-profile-name">
                {nameOf(p)}
                <span className="muted small">
                  {[!p.active && t('profiles.deactivated'), p.hasPassword ? t('profiles.withPassword') : t('profiles.withoutPassword')]
                    .filter(Boolean)
                    .join(' · ')}
                </span>
              </span>
              <span className="row">
                <button className="btn small" onClick={() => setEditing({ kind: 'edit', id: p.id })} aria-label={t('profiles.editOf', { name: nameOf(p) })}>
                  {t('profiles.edit')}
                </button>
                <button className="btn small" onClick={() => setEditing({ kind: 'password', id: p.id })} aria-label={t('profiles.passwordOf', { name: nameOf(p) })}>
                  {t('profiles.password')}
                </button>
                <button
                  className="btn small"
                  aria-label={t(p.active ? 'profiles.deactivateOf' : 'profiles.reactivateOf', { name: nameOf(p) })}
                  onClick={async () => {
                    await api.adminUpdateProfile(p.id, { active: !p.active });
                    await done(t(p.active ? 'profiles.wasDeactivated' : 'profiles.wasReactivated', { name: nameOf(p) }));
                  }}
                >
                  {p.active ? t('profiles.deactivate') : t('profiles.reactivate')}
                </button>
                <button
                  className="btn small danger"
                  aria-label={t('profiles.deleteOf', { name: nameOf(p) })}
                  onClick={async () => {
                    if (!confirm(t('profiles.confirmDelete', { name: nameOf(p) }))) return;
                    await api.adminDeleteProfile(p.id);
                    await done(t('profiles.wasDeleted', { name: nameOf(p) }));
                  }}
                >
                  {t('profiles.delete')}
                </button>
              </span>
            </div>
            {editing?.kind === 'edit' && editing.id === p.id && (
              <ProfileForm
                name={p.name ?? ''}
                avatar={p.avatar}
                submitLabel={t('common.save')}
                onCancel={() => setEditing(null)}
                onSubmit={async ({ name, avatar }) => {
                  await api.adminUpdateProfile(p.id, { name, avatar });
                  await done(t('profiles.saved'));
                }}
              />
            )}
            {editing?.kind === 'password' && editing.id === p.id && (
              <div className="admin-password">
                <p className="muted small">{t('profiles.resetHint', { name: nameOf(p) })}</p>
                <PasswordForm
                  askCurrent={false}
                  submitLabel={t('profiles.savePassword')}
                  onCancel={() => setEditing(null)}
                  onSubmit={async (password) => {
                    await api.adminResetPassword(p.id, password);
                    await done(t('profiles.passwordSaved'));
                  }}
                />
                {p.hasPassword && (
                  <button
                    className="link-btn"
                    onClick={async () => {
                      await api.adminResetPassword(p.id, null);
                      await done(t('settings.profile.removed'));
                    }}
                  >
                    {t('settings.profile.remove')}
                  </button>
                )}
              </div>
            )}
          </li>
        ))}
      </ul>
      {editing?.kind === 'new' ? (
        <ProfileForm
          withPassword
          submitLabel={t('profiles.add')}
          onCancel={() => setEditing(null)}
          onSubmit={async (values) => {
            await api.adminCreateProfile(values);
            await done(t('profiles.wasAdded', { name: values.name }));
          }}
        />
      ) : (
        <button className="btn primary" onClick={() => setEditing({ kind: 'new' })}>
          {t('profiles.add')}
        </button>
      )}
    </section>
  );
}
