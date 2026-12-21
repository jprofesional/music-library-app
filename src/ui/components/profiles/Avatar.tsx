// A profile's avatar (BL-18): a built-in icon on a color ("icon:color"), or, until one is chosen, the name's initial on
// a color of its own. Pictures are left for a later item (BL-33).
import type { ReactNode } from 'react';
import type { ProfileEntry } from '../../api';

export const AVATAR_COLORS: Record<string, string> = {
  blue: '#2563eb', green: '#15803d', purple: '#7e22ce', orange: '#c2410c', pink: '#be185d', teal: '#0f766e',
};
const DEFAULT_COLORS = Object.values(AVATAR_COLORS);

/** The icons, drawn on a 24×24 grid with white lines. */
export const AVATAR_ICONS: Record<string, ReactNode> = {
  note: (
    <>
      <path d="M9 18V5l11-2v13" />
      <circle cx="6" cy="18" r="3" />
      <circle cx="17" cy="16" r="3" />
    </>
  ),
  headphones: (
    <>
      <path d="M4 16v-4a8 8 0 0 1 16 0v4" />
      <rect x="3" y="14" width="4" height="6" rx="1.5" />
      <rect x="17" y="14" width="4" height="6" rx="1.5" />
    </>
  ),
  vinyl: (
    <>
      <circle cx="12" cy="12" r="9" />
      <circle cx="12" cy="12" r="3" />
      <path d="M12 6.5a5.5 5.5 0 0 1 5.5 5.5" />
    </>
  ),
  guitar: (
    <>
      <path d="M13.5 10.5 20 4" />
      <path d="M18 3l3 3" />
      <path d="M11 9.5c-1.5-1.5-4.5-1-6 .5s-2.5 5 0 7.5 6 1.5 7.5 0 2-4.5.5-6z" />
      <circle cx="9.5" cy="14.5" r="1.5" />
    </>
  ),
  piano: (
    <>
      <rect x="3" y="5" width="18" height="14" rx="1.5" />
      <path d="M8 19v-5M12 19v-5M16 19v-5" />
      <path d="M8 5v9M12 5v9M16 5v9" strokeWidth="3" />
    </>
  ),
  microphone: (
    <>
      <rect x="9" y="3" width="6" height="11" rx="3" />
      <path d="M5.5 11a6.5 6.5 0 0 0 13 0" />
      <path d="M12 17.5V21M9 21h6" />
    </>
  ),
  drum: (
    <>
      <ellipse cx="12" cy="10" rx="8" ry="3" />
      <path d="M4 10v7c0 1.7 3.6 3 8 3s8-1.3 8-3v-7" />
      <path d="M8 3l3 5M16 3l-3 5" />
    </>
  ),
  star: <path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z" />,
  heart: <path d="M12 20s-7.5-4.6-7.5-10A4.3 4.3 0 0 1 12 7.5 4.3 4.3 0 0 1 19.5 10c0 5.4-7.5 10-7.5 10z" />,
  moon: <path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z" />,
  sun: (
    <>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4" />
    </>
  ),
  leaf: (
    <>
      <path d="M5 19c0-8.5 6-14 15-14 0 9-6 15-15 14z" />
      <path d="M5 19l8-8" />
    </>
  ),
};

/** The icon and color of an avatar value, or null for the default one. */
export function parseAvatar(avatar: string): { icon: string; color: string } | null {
  const [icon, color] = avatar.split(':');
  return icon in AVATAR_ICONS && color in AVATAR_COLORS ? { icon, color } : null;
}

export function Avatar({ profile, name, size = 40 }: { profile: Pick<ProfileEntry, 'id' | 'avatar'>; name: string; size?: number }) {
  const chosen = parseAvatar(profile.avatar);
  const background = chosen ? AVATAR_COLORS[chosen.color] : DEFAULT_COLORS[profile.id % DEFAULT_COLORS.length];
  return (
    <span className="avatar" aria-hidden="true" style={{ width: size, height: size, fontSize: size * 0.45, background }}>
      {chosen ? (
        <svg viewBox="0 0 24 24" width={size * 0.6} height={size * 0.6} fill="none" stroke="#fff" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          {AVATAR_ICONS[chosen.icon]}
        </svg>
      ) : (
        name.trim().charAt(0).toUpperCase() || '?'
      )}
    </span>
  );
}
