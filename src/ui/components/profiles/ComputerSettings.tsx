// The admin profile's settings for the whole computer (BL-18, FR-81): automatic updates (which each profile can also
// change in its Settings) and the language of the picker and sign-in screens.
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api, desktop, type ComputerSettings as Settings, type UpdatesInfo } from '../../api';
import { LANGUAGES } from '../../i18n/languages';

export function ComputerSettings() {
  const { t } = useTranslation();
  const [settings, setSettings] = useState<Settings | null>(null);
  const [updates, setUpdates] = useState<UpdatesInfo | null>(null);

  useEffect(() => {
    void api.adminSettings().then(setSettings);
    if (desktop) void desktop.updatesInfo().then(setUpdates);
  }, []);
  if (!settings) return null;
  const save = async (patch: Partial<Settings>) => {
    setSettings(await api.saveAdminSettings(patch));
    if (patch.autoUpdate !== undefined) desktop?.setAutoUpdate(patch.autoUpdate);
  };

  return (
    <section className="card" id="admin-computer">
      <h2>{t('profiles.computer')}</h2>
      <label className="field">
        <span>{t('profiles.pickerLanguage')}</span>
        <select value={settings.pickerLanguage} onChange={(e) => void save({ pickerLanguage: e.target.value })}>
          <option value="last">{t('profiles.pickerLanguageLast')}</option>
          {LANGUAGES.map((l) => (
            <option key={l.code} value={l.code} lang={l.code}>
              {l.nativeName}
            </option>
          ))}
        </select>
      </label>
      {updates && (
        <label className="check-row">
          <input
            type="checkbox"
            checked={updates.supported && settings.autoUpdate}
            disabled={!updates.supported}
            onChange={(e) => void save({ autoUpdate: e.target.checked })}
          />
          {t('settings.updates.auto')}
        </label>
      )}
    </section>
  );
}
