// Settings → Appearance (FR-60 to FR-64): color scheme, custom colors, accent color and restoring the default.
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useApp } from '../../app-context';
import type { UiSettings } from '../../api';
import {
  ACCENT_PRESETS,
  accentHex,
  applyAppearance,
  COLOR_SCHEMES,
  customVariables,
  DEFAULT_APPEARANCE,
  resolveScheme,
  SCHEME_COLORS,
  type AccentPreset,
  type BuiltInScheme,
  type CustomColors,
} from '../../theme';

const CUSTOM_FIELDS: (keyof CustomColors)[] = ['background', 'sections', 'borders'];

/** Custom colors taken from a built-in scheme. */
const fromScheme = (scheme: BuiltInScheme): CustomColors => {
  const c = SCHEME_COLORS[scheme];
  return { background: c.bg, sections: c.sections, borders: c.line };
};

export function AppearanceSettings() {
  const { t } = useTranslation();
  const { ui, saveUi: save } = useApp();
  const isPreset = ui.accent in ACCENT_PRESETS;
  // Color pickers report every move while dragging: the page follows at once, the setting is saved when it settles.
  const [customAccent, setCustomAccent] = useState(isPreset ? '#ff5a36' : accentHex(ui.accent));
  const [draft, setDraft] = useState<CustomColors | null>(ui.customColors);
  const saveTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(saveTimer.current), []);
  // A choice made now wins over a picker change still waiting to be saved.
  const saveUi = (patch: Partial<UiSettings>) => {
    clearTimeout(saveTimer.current);
    save(patch);
  };
  useEffect(() => setDraft(ui.customColors), [ui.customColors]);

  const preview = (patch: Partial<UiSettings>) => {
    const next = { ...ui, ...patch };
    applyAppearance(next.colorScheme, next.accent, next.customColors);
    clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => save(patch), 300);
  };
  const pickAccent = (color: string) => {
    setCustomAccent(color);
    preview({ accent: color });
  };
  const pickCustom = (field: keyof CustomColors, color: string) => {
    const next = { ...(draft ?? fromScheme('dark')), [field]: color };
    setDraft(next);
    preview({ colorScheme: 'custom', customColors: next });
  };
  const chooseScheme = (scheme: (typeof COLOR_SCHEMES)[number]) => {
    if (scheme !== 'custom' || ui.customColors) return saveUi({ colorScheme: scheme });
    // First time: start from the scheme in use, so the change is gentle.
    const current = resolveScheme(ui.colorScheme);
    saveUi({ colorScheme: 'custom', customColors: fromScheme(current === 'custom' ? 'dark' : current) });
  };
  const readable = !draft || customVariables(draft).readable;
  const isDefault = ui.colorScheme === DEFAULT_APPEARANCE.colorScheme && ui.accent === DEFAULT_APPEARANCE.accent;

  return (
    <section className="card appearance" id="settings-appearance">
      <h2>{t('settings.appearance.title')}</h2>
      <p className="muted">{t('settings.appearance.description')}</p>

      <h3>{t('settings.appearance.scheme')}</h3>
      <div className="scheme-list" role="radiogroup" aria-label={t('settings.appearance.scheme')}>
        {COLOR_SCHEMES.map((scheme) => (
          <label key={scheme} className={`scheme-option ${ui.colorScheme === scheme ? 'on' : ''}`}>
            <input type="radio" name="color-scheme" checked={ui.colorScheme === scheme} onChange={() => chooseScheme(scheme)} />
            <span
              className={`scheme-swatch scheme-${scheme}`}
              aria-hidden="true"
              style={
                scheme === 'custom' && draft
                  ? { background: `linear-gradient(135deg, ${draft.background} 50%, ${draft.sections} 50%)`, borderColor: draft.borders }
                  : undefined
              }
            />
            {t(`settings.appearance.schemes.${scheme}` as 'settings.appearance.schemes.system')}
          </label>
        ))}
      </div>

      {ui.colorScheme === 'custom' && draft && (
        <div className="custom-colors">
          {CUSTOM_FIELDS.map((field) => (
            <label key={field} className="custom-color">
              <input
                type="color"
                aria-label={t(`settings.appearance.custom.${field}` as 'settings.appearance.custom.background')}
                value={draft[field]}
                onChange={(e) => pickCustom(field, e.target.value)}
              />
              <span>
                {t(`settings.appearance.custom.${field}` as 'settings.appearance.custom.background')}
                <span className="muted small"> {draft[field]}</span>
              </span>
            </label>
          ))}
          <div className="custom-start">
            <span className="muted small">{t('settings.appearance.custom.startFrom')}</span>
            {(['light', 'dark'] as BuiltInScheme[]).map((scheme) => (
              <button key={scheme} className="btn small" onClick={() => saveUi({ customColors: fromScheme(scheme) })}>
                {t(`settings.appearance.schemes.${scheme}` as 'settings.appearance.schemes.light')}
              </button>
            ))}
          </div>
          <p className={`small ${readable ? 'muted' : 'error-text'}`} role={readable ? undefined : 'alert'}>
            {t(readable ? 'settings.appearance.custom.textAuto' : 'settings.appearance.custom.unreadable')}
          </p>
        </div>
      )}

      <h3>{t('settings.appearance.accent')}</h3>
      <div className="accent-list" role="radiogroup" aria-label={t('settings.appearance.accent')}>
        {(Object.keys(ACCENT_PRESETS) as AccentPreset[]).map((preset) => (
          <button
            key={preset}
            role="radio"
            aria-checked={ui.accent === preset}
            className={`accent-swatch ${ui.accent === preset ? 'on' : ''}`}
            style={{ background: ACCENT_PRESETS[preset] }}
            title={t(`settings.appearance.accents.${preset}`)}
            aria-label={t(`settings.appearance.accents.${preset}`)}
            onClick={() => saveUi({ accent: preset })}
          />
        ))}
        <label
          className={`accent-swatch accent-custom ${isPreset ? '' : 'on'}`}
          style={{ background: customAccent }}
          title={t('settings.appearance.accents.custom')}
        >
          <input
            type="color"
            aria-label={t('settings.appearance.accents.custom')}
            value={customAccent}
            onChange={(e) => pickAccent(e.target.value)}
            onClick={() => isPreset && pickAccent(customAccent)}
          />
        </label>
      </div>
      <p className="muted small">{t('settings.appearance.readable')}</p>

      <div className="appearance-preview" aria-label={t('settings.appearance.preview')}>
        <span className="muted small upper">{t('settings.appearance.preview')}</span>
        <button className="btn primary" tabIndex={-1}>
          {t('settings.appearance.sampleButton')}
        </button>
        <span className="chip active">
          {t('tags.genre')}: <b>Jazz</b>
        </span>
        <button className="link-btn" tabIndex={-1}>
          {t('settings.appearance.sampleLink')}
        </button>
        <span className="muted">{t('settings.appearance.sampleMuted')}</span>
      </div>

      <div className="appearance-foot">
        <button className="btn" disabled={isDefault} onClick={() => saveUi({ ...DEFAULT_APPEARANCE })}>
          {t('settings.appearance.restore')}
        </button>
        <span className="muted small">{t('settings.appearance.restoreHint')}</span>
      </div>
    </section>
  );
}
