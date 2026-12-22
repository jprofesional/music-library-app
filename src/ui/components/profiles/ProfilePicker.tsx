// The profile picker (BL-18, FR-83): who is using the app. Profiles with a password ask for it; deactivated ones are
// shown but can't be picked. A link leads to the admin profile's sign-in.
import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { ApiError, type ProfileEntry } from '../../api';
import { Avatar } from './Avatar';
import { leaveAdminSignIn, signIn, wantsAdminSignIn } from './profile-session';

export function ProfilePicker({ profiles }: { profiles: ProfileEntry[] }) {
  const { t } = useTranslation();
  // The profile asking for its password, or 'admin'.
  const [asking, setAsking] = useState<ProfileEntry | 'admin' | null>(wantsAdminSignIn() ? 'admin' : null);
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const nameOf = (p: ProfileEntry) => p.name ?? t('profiles.unnamed');

  const go = async (body: Parameters<typeof signIn>[0]) => {
    setBusy(true);
    setError('');
    try {
      await signIn(body);
    } catch (err) {
      setError(err instanceof ApiError && err.code === 'WRONG_PASSWORD' ? t('profiles.wrongPassword') : t('profiles.signInFailed'));
      setBusy(false);
    }
  };
  const pick = (p: ProfileEntry) => {
    setPassword('');
    setError('');
    if (p.hasPassword) setAsking(p);
    else void go({ profileId: p.id });
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (asking === 'admin') void go({ admin: true, password });
    else if (asking) void go({ profileId: asking.id, password });
  };

  return (
    <main className="picker">
      <h1>{asking === 'admin' ? t('profiles.adminSignIn') : t('profiles.whoIsListening')}</h1>
      {asking === null && !profiles.length && <p className="muted">{t('profiles.noneLeft')}</p>}
      {asking === null && (
        <ul className="picker-list">
          {profiles.map((p) => (
            <li key={p.id}>
              <button className="picker-profile" disabled={!p.active || busy} onClick={() => pick(p)}>
                <Avatar profile={p} name={nameOf(p)} size={72} />
                <span className="picker-name">{nameOf(p)}</span>
                {!p.active && <span className="muted small">{t('profiles.deactivated')}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
      {asking !== null && (
        <form className="picker-password" onSubmit={submit}>
          {asking !== 'admin' && <Avatar profile={asking} name={nameOf(asking)} size={72} />}
          <label>
            {asking === 'admin' ? t('profiles.adminPassword') : t('profiles.passwordFor', { name: nameOf(asking) })}
            <input type="password" autoFocus value={password} onChange={(e) => setPassword(e.target.value)} disabled={busy} />
          </label>
          {error && (
            <p className="error-text" role="alert">
              {error}
            </p>
          )}
          <div className="row">
            <button type="button" className="btn" onClick={() => (asking === 'admin' && wantsAdminSignIn() ? leaveAdminSignIn() : setAsking(null))}>
              {t('common.back')}
            </button>
            <button type="submit" className="btn primary" disabled={busy}>
              {t('profiles.signIn')}
            </button>
          </div>
        </form>
      )}
      {asking === null && (
        <button className="link-btn" onClick={() => setAsking('admin')}>
          {t('profiles.manage')}
        </button>
      )}
    </main>
  );
}
