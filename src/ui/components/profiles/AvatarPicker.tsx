// Choosing an avatar (BL-18): one of the built-in icons and one of the colors.
import { useTranslation } from 'react-i18next';
import { AVATAR_COLORS, AVATAR_ICONS, parseAvatar } from './Avatar';

export function AvatarPicker({ value, onChange }: { value: string; onChange(avatar: string): void }) {
  const { t } = useTranslation();
  const current = parseAvatar(value) ?? { icon: '', color: 'blue' };
  return (
    <div className="avatar-picker">
      <div role="radiogroup" aria-label={t('profiles.avatarIcon')} className="avatar-icons">
        {Object.entries(AVATAR_ICONS).map(([icon, drawing]) => (
          <button
            key={icon}
            type="button"
            role="radio"
            aria-checked={current.icon === icon}
            aria-label={t(`profiles.icons.${icon}` as 'profiles.icons.note')}
            title={t(`profiles.icons.${icon}` as 'profiles.icons.note')}
            className={`avatar-choice ${current.icon === icon ? 'on' : ''}`}
            style={{ background: AVATAR_COLORS[current.color] }}
            onClick={() => onChange(`${icon}:${current.color}`)}
          >
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="#fff" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              {drawing}
            </svg>
          </button>
        ))}
      </div>
      <div role="radiogroup" aria-label={t('profiles.avatarColor')} className="avatar-colors">
        {Object.entries(AVATAR_COLORS).map(([color, hex]) => (
          <button
            key={color}
            type="button"
            role="radio"
            aria-checked={current.color === color}
            aria-label={t(`profiles.colors.${color}` as 'profiles.colors.blue')}
            title={t(`profiles.colors.${color}` as 'profiles.colors.blue')}
            className={`avatar-swatch ${current.color === color ? 'on' : ''}`}
            style={{ background: hex }}
            onClick={() => onChange(`${current.icon || 'note'}:${color}`)}
          />
        ))}
      </div>
    </div>
  );
}
