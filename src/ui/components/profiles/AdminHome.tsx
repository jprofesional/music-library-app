// The admin profile (BL-18, FR-81). Signed in with the default password, it first asks for a new one. Creating and
// managing profiles from here comes with step 3 of BL-18; for now it lists them.
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api, type AdminProfile } from '../../api';
import { Avatar } from './Avatar';
import { PasswordForm } from './PasswordForm';
import { signOut } from './profile-session';

export function AdminHome({ mustChangePassword }: { mustChangePassword: boolean }) {
  const { t } = useTranslation();
  const [mustChange, setMustChange] = useState(mustChangePassword);
  const [profiles, setProfiles] = useState<AdminProfile[]>([]);
  const [done, setDone] = useState(false);

  useEffect(() => {
    if (!mustChange) void api.adminProfiles().then(setProfiles);
  }, [mustChange]);

  return (
    <main className="picker admin-home">
      <h1>{t('profiles.admin')}</h1>
      {mustChange ? (
        <section className="card">
          <h2>{t('profiles.chooseAdminPassword')}</h2>
          <p className="muted">{t('profiles.chooseAdminPasswordHint')}</p>
          <PasswordForm
            askCurrent={false}
            submitLabel={t('profiles.savePassword')}
            onSubmit={async (password) => {
              await api.changePassword(password);
              setMustChange(false);
              setDone(true);
            }}
          />
        </section>
      ) : (
        <section className="card">
          {done && <p role="status">{t('profiles.passwordSaved')}</p>}
          <h2>{t('profiles.title')}</h2>
          <ul className="admin-profiles">
            {profiles
              .filter((p) => p.kind === 'working')
              .map((p) => (
                <li key={p.id}>
                  <Avatar profile={p} name={p.name ?? t('profiles.unnamed')} size={28} />
                  <span>{p.name ?? t('profiles.unnamed')}</span>
                  {!p.active && <span className="muted small">{t('profiles.deactivated')}</span>}
                </li>
              ))}
          </ul>
        </section>
      )}
      <button className="btn" onClick={() => void signOut()}>
        {t('profiles.signOut')}
      </button>
    </main>
  );
}
