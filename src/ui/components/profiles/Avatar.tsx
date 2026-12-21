// A profile's avatar (BL-18): for now its initial on a color of its own; the built-in set comes with the admin screens.
import type { ProfileEntry } from '../../api';

const COLORS = ['#3b82f6', '#16a34a', '#9333ea', '#ea580c', '#db2777', '#0d9488'];

export function Avatar({ profile, name, size = 40 }: { profile: Pick<ProfileEntry, 'id'>; name: string; size?: number }) {
  return (
    <span
      className="avatar"
      aria-hidden="true"
      style={{ width: size, height: size, fontSize: size * 0.45, background: COLORS[profile.id % COLORS.length] }}
    >
      {name.trim().charAt(0).toUpperCase() || '?'}
    </span>
  );
}
