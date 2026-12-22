// The signed-in profile at the bottom of the sidebar (BL-18): its name and "Sign out", or, for the profile signed in
// automatically (the only one, without a password), "Manage profiles", which leads to the admin sign-in.
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api, type ProfileEntry } from '../../api';
import { Avatar } from './Avatar';
import { manageProfiles, PROFILE_CHANGED, signOut } from './profile-session';

export function ProfileMenu() {
  const { t } = useTranslation();
  const [profile, setProfile] = useState<ProfileEntry | null>(null);
  const [automatic, setAutomatic] = useState(false);

  useEffect(() => {
    const load = () =>
      void Promise.all([api.session(), api.profiles()]).then(([session, list]) => {
        if (session.kind !== 'working') return;
        setProfile(session.profile);
        setAutomatic(list.automatic === session.profile.id);
      });
    load();
    window.addEventListener(PROFILE_CHANGED, load);
    return () => window.removeEventListener(PROFILE_CHANGED, load);
  }, []);

  if (!profile) return null;
  const name = profile.name ?? t('profiles.unnamed');
  return (
    <div className="profile-menu">
      {automatic ? (
        <button className="nav-item small" onClick={manageProfiles}>
          {t('profiles.manage')}
        </button>
      ) : (
        <>
          <span className="profile-menu-name" title={name}>
            <Avatar profile={profile} name={name} size={24} />
            <span className="ellipsis">{name}</span>
          </span>
          <button className="link-btn" onClick={() => void signOut()}>
            {t('profiles.signOut')}
          </button>
        </>
      )}
    </div>
  );
}
