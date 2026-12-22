// The admin profile (BL-18, FR-81). Signed in with the default password, it first asks for a new one. Then it manages
// the working profiles and this computer's settings, and can change its own password.
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api } from '../../api';
import { AdminProfiles } from './AdminProfiles';
import { ComputerSettings } from './ComputerSettings';
import { DataSettings } from './DataSettings';
import { PasswordForm } from './PasswordForm';
import { signOut } from './profile-session';

export function AdminHome({ mustChangePassword }: { mustChangePassword: boolean }) {
  const { t } = useTranslation();
  const [mustChange, setMustChange] = useState(mustChangePassword);
  const [changing, setChanging] = useState(false);
  const [saved, setSaved] = useState(false);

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
              setSaved(true);
            }}
          />
        </section>
      ) : (
        <>
          {saved && <p role="status">{t('profiles.passwordSaved')}</p>}
          <AdminProfiles />
          <ComputerSettings />
          <DataSettings admin />
          <section className="card" id="admin-password">
            <h2>{t('profiles.adminPassword')}</h2>
            {changing ? (
              <PasswordForm
                askCurrent
                submitLabel={t('profiles.savePassword')}
                onCancel={() => setChanging(false)}
                onSubmit={async (password, current) => {
                  await api.changePassword(password, current);
                  setChanging(false);
                  setSaved(true);
                }}
              />
            ) : (
              <button className="btn" onClick={() => setChanging(true)}>
                {t('settings.profile.change')}
              </button>
            )}
          </section>
        </>
      )}
      <button className="btn" onClick={() => void signOut()}>
        {t('profiles.signOut')}
      </button>
    </main>
  );
}
