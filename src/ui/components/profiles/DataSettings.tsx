// Where the data is and what happens to it (BL-18, FR-87): for the signed-in working profile in Settings, or for the
// whole app in the admin profile. The choice for uninstalling is followed by the Windows uninstaller; on macOS and
// Linux, "Delete … now" and the README cover it.
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api, desktop, type DataInfo, type UninstallChoice } from '../../api';
import { DeleteCountdown } from './DeleteCountdown';
import { signOut } from './profile-session';

export function DataSettings({ admin = false }: { admin?: boolean }) {
  const { t } = useTranslation();
  const [info, setInfo] = useState<DataInfo | null>(null);

  useEffect(() => {
    void (admin ? api.adminData() : api.myData()).then(setInfo);
  }, [admin]);
  if (!info) return null;
  const save = async (onUninstall: UninstallChoice) => setInfo(await (admin ? api.saveAdminData(onUninstall) : api.saveMyData(onUninstall)));

  return (
    <section className="card" id={admin ? 'admin-data' : 'settings-data'}>
      <h2>{admin ? t('profiles.data.allTitle') : t('settings.data.title')}</h2>
      {info.folder && (
        <div className="field">
          <span>{t('profiles.data.where')}</span>
          <code className="data-folder">{info.folder}</code>
          <span className="muted small">{admin ? t('profiles.data.whereAll') : t('profiles.data.whereMine')}</span>
        </div>
      )}
      <label className="field">
        <span>{t('profiles.data.onUninstall')}</span>
        <select value={info.onUninstall} onChange={(e) => void save(e.target.value as UninstallChoice)}>
          <option value="ask">{t('profiles.data.ask')}</option>
          <option value="keep">{t('profiles.data.keep')}</option>
          <option value="delete">{t('profiles.data.delete')}</option>
        </select>
        <span className="muted small">
          {admin ? t('profiles.data.onUninstallAll') : t('profiles.data.onUninstallMine')}{' '}
          {desktop?.platform !== 'win32' && t('profiles.data.windowsOnly')}
        </span>
      </label>
      <DeleteCountdown
        label={admin ? t('profiles.data.deleteAll') : t('profiles.data.deleteMine')}
        confirmText={admin ? t('profiles.data.confirmAll') : t('profiles.data.confirmMine')}
        onDelete={async () => {
          if (admin) await api.adminDeleteAll();
          else await api.deleteMyProfile();
          await signOut();
        }}
      />
    </section>
  );
}
