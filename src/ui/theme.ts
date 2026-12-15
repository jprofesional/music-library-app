// Color schemes and accent colors (FR-60 to FR-62, ADR-7). The schemes themselves are CSS variables in styles.css;
// this file picks the scheme and computes accent colors that stay readable in it.

export type ColorScheme = 'system' | 'light' | 'dark' | 'hc-dark' | 'hc-light' | 'custom';
export type ResolvedScheme = Exclude<ColorScheme, 'system'>;
/** A scheme with fixed colors in styles.css. */
export type BuiltInScheme = Exclude<ResolvedScheme, 'custom'>;

export const COLOR_SCHEMES: ColorScheme[] = ['system', 'light', 'dark', 'hc-dark', 'hc-light', 'custom'];

/** The three colors of the Custom scheme (FR-63); everything else is derived from them. */
export interface CustomColors {
  background: string;
  sections: string;
  borders: string;
}

/** Defaults (FR-64): follow the system, blue accent. */
export const DEFAULT_APPEARANCE = { colorScheme: 'system' as ColorScheme, accent: 'blue' };

/** Accent presets. The saved accent is a preset id or a "#rrggbb" color from the picker. */
export const ACCENT_PRESETS = {
  blue: '#4f9dff',
  green: '#2fb36b',
  purple: '#9b6dff',
  orange: '#f08a24',
  pink: '#e8559a',
  teal: '#14b3b3',
} as const;
export type AccentPreset = keyof typeof ACCENT_PRESETS;
export const DEFAULT_ACCENT: AccentPreset = 'blue';

/** Main colors of each built-in scheme; must match styles.css (used for the accent and to start a Custom scheme). */
export const SCHEME_COLORS: Record<BuiltInScheme, { bg: string; sections: string; line: string; text: string; dark: boolean }> = {
  dark: { bg: '#121417', sections: '#181b20', line: '#2c313a', text: '#e8eaed', dark: true },
  light: { bg: '#f6f7f9', sections: '#ffffff', line: '#d5d9e0', text: '#1b1f24', dark: false },
  'hc-dark': { bg: '#000000', sections: '#000000', line: '#a6a6a6', text: '#ffffff', dark: true },
  'hc-light': { bg: '#ffffff', sections: '#ffffff', line: '#4d4d4d', text: '#000000', dark: false },
};

export function accentHex(accent: string): string {
  if (accent in ACCENT_PRESETS) return ACCENT_PRESETS[accent as AccentPreset];
  return /^#[0-9a-f]{6}$/i.test(accent) ? accent.toLowerCase() : ACCENT_PRESETS[DEFAULT_ACCENT];
}

// --- Color math (sRGB, WCAG 2 contrast) --------------------------------------------------------------------------

type RGB = [number, number, number];

function toRgb(hex: string): RGB {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function toHex([r, g, b]: RGB): string {
  return `#${[r, g, b].map((c) => Math.round(Math.min(255, Math.max(0, c))).toString(16).padStart(2, '0')).join('')}`;
}

function luminance(hex: string): number {
  const [r, g, b] = toRgb(hex).map((c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

function toHsl([r, g, b]: RGB): [number, number, number] {
  const [rr, gg, bb] = [r / 255, g / 255, b / 255];
  const max = Math.max(rr, gg, bb);
  const min = Math.min(rr, gg, bb);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h = max === rr ? (gg - bb) / d + (gg < bb ? 6 : 0) : max === gg ? (bb - rr) / d + 2 : (rr - gg) / d + 4;
  return [h / 6, s, l];
}

function fromHsl(h: number, s: number, l: number): RGB {
  if (s === 0) return [l * 255, l * 255, l * 255];
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const f = (t: number) => {
    const x = t < 0 ? t + 1 : t > 1 ? t - 1 : t;
    if (x < 1 / 6) return p + (q - p) * 6 * x;
    if (x < 1 / 2) return q;
    if (x < 2 / 3) return p + (q - p) * (2 / 3 - x) * 6;
    return p;
  };
  return [f(h + 1 / 3) * 255, f(h) * 255, f(h - 1 / 3) * 255];
}

/**
 * The color, made lighter (on a dark background) or darker (on a light one) in small steps until it has at least
 * `min` contrast with the background. Keeps the hue, so the accent still looks like the chosen color.
 */
export function readableOn(color: string, background: string, min = 4.5): string {
  if (contrast(color, background) >= min) return color;
  const [h, s, l] = toHsl(toRgb(color));
  // Lighter on a dark background, darker on a light one; on mid-tones the other way may be the only one that works.
  const preferLighter = luminance(background) < 0.5;
  for (const lighter of [preferLighter, !preferLighter]) {
    for (let step = 1; step <= 100; step++) {
      const next = toHex(fromHsl(h, s, Math.min(1, Math.max(0, lighter ? l + step / 100 : l - step / 100))));
      if (contrast(next, background) >= min) return next;
    }
  }
  return textOn(background);
}

/** Black or white, whichever is easier to read on the color. */
export function textOn(color: string): string {
  return contrast(color, '#000000') >= contrast(color, '#ffffff') ? '#000000' : '#ffffff';
}

function rgba(hex: string, alpha: number): string {
  const [r, g, b] = toRgb(hex);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/** CSS variables for the accent, given the scheme's background and text colors. */
export function accentVariables(accent: string, colors: { bg: string; text: string; hc?: boolean }): Record<string, string> {
  const { bg, text, hc = false } = colors;
  const base = accentHex(accent);
  // As text, borders and focus rings: readable on the background (7:1 in high contrast).
  const fg = readableOn(base, bg, hc ? 7 : 4.5);
  // As a fill (primary buttons, badges): the chosen color itself, or the readable one in high contrast.
  const fill = hc ? fg : base;
  return {
    '--accent': fg,
    '--accent-2': fill,
    '--on-accent': textOn(fill),
    // On the inverted toast (background = scheme text color).
    '--accent-inv': readableOn(base, text, 4.5),
    '--accent-soft': rgba(fg, hc ? 0.22 : 0.12),
    '--accent-faint': rgba(fg, hc ? 0.16 : 0.08),
  };
}

function mix(a: string, b: string, t: number): string {
  const [x, y] = [toRgb(a), toRgb(b)];
  return toHex([0, 1, 2].map((i) => x[i] + (y[i] - x[i]) * t) as RGB);
}

export function validHex(color: unknown): color is string {
  return typeof color === 'string' && /^#[0-9a-f]{6}$/i.test(color);
}

/**
 * Every scheme variable of the Custom scheme (ADR-7), derived from its three colors. `readable` is false when no text
 * color reaches 4.5:1 on both the background and the sections, so Settings can warn.
 */
export function customVariables(custom: CustomColors): { vars: Record<string, string>; text: string; dark: boolean; readable: boolean } {
  const bg = custom.background.toLowerCase();
  const sections = custom.sections.toLowerCase();
  const line = custom.borders.toLowerCase();
  const worst = (color: string, on: string[]) => Math.min(...on.map((c) => contrast(color, c)));
  // Near-white or near-black text, whichever reads better on both surfaces; pure white or black if the softer one
  // doesn't reach 7:1.
  const best = (list: string[]) => list.reduce((a, b) => (worst(b, [bg, sections]) > worst(a, [bg, sections]) ? b : a));
  const soft = best(['#f2f4f7', '#14171b']);
  const text = worst(soft, [bg, sections]) >= 7 ? soft : best([soft, '#ffffff', '#000000']);
  const dark = luminance(bg) < 0.5;
  const bg3 = mix(sections, text, 0.06);
  const surfaces = [bg, sections, bg3];
  // Secondary text: as close to the background as 4.5:1 allows (at most 45% of the way).
  let muted = text;
  for (let t = 0.45; t > 0; t -= 0.03) {
    const candidate = mix(text, bg, t);
    if (worst(candidate, surfaces) >= 4.5) {
      muted = candidate;
      break;
    }
  }
  const danger = readableOn('#ef5350', bg, 4.5);
  const vars = {
    '--bg': bg,
    '--bg-2': sections,
    '--bg-3': bg3,
    '--bg-hover': mix(sections, text, 0.12),
    '--line': line,
    '--line-soft': rgba(line, 0.5),
    '--text': text,
    '--muted': muted,
    '--danger': danger,
    '--danger-text': danger,
    '--danger-soft': rgba(danger, 0.12),
    '--shadow': dark ? 'rgba(0, 0, 0, 0.5)' : 'rgba(15, 23, 42, 0.16)',
    '--shadow-strong': dark ? 'rgba(0, 0, 0, 0.6)' : 'rgba(15, 23, 42, 0.22)',
    '--backdrop': dark ? 'rgba(0, 0, 0, 0.5)' : 'rgba(15, 23, 42, 0.35)',
  };
  return { vars, text, dark, readable: worst(text, surfaces) >= 4.5 };
}

/** Background, text and darkness of a resolved scheme (for the accent and the desktop window). */
export function schemeColors(scheme: ResolvedScheme, custom: CustomColors | null): { bg: string; text: string; dark: boolean } {
  if (scheme === 'custom' && custom) {
    const c = customVariables(custom);
    return { bg: custom.background.toLowerCase(), text: c.text, dark: c.dark };
  }
  return SCHEME_COLORS[scheme === 'custom' ? 'dark' : scheme];
}

// --- Applying it to the page ---------------------------------------------------------------------------------------

const media = (q: string) => (typeof matchMedia === 'function' ? matchMedia(q) : null);

export function resolveScheme(pref: ColorScheme): ResolvedScheme {
  if (pref !== 'system') return pref;
  const dark = media('(prefers-color-scheme: dark)')?.matches ?? true;
  const more = media('(prefers-contrast: more)')?.matches ?? false;
  return more ? (dark ? 'hc-dark' : 'hc-light') : dark ? 'dark' : 'light';
}

let stopWatching: (() => void) | null = null;
let customKeys: string[] = [];

/**
 * Applies the scheme and accent to the page, and follows system changes while the scheme is "system". `onResolved`
 * gets the scheme in use and its colors (to keep the desktop window in step).
 */
export function applyAppearance(
  pref: ColorScheme,
  accent: string,
  custom: CustomColors | null = null,
  onResolved?: (scheme: ResolvedScheme, colors: { bg: string; dark: boolean }) => void,
): void {
  const apply = () => {
    // Custom without colors yet falls back to Dark.
    const scheme: ResolvedScheme = pref === 'custom' && !custom ? 'dark' : resolveScheme(pref);
    const root = document.documentElement;
    root.dataset.scheme = scheme;
    for (const k of customKeys) root.style.removeProperty(k);
    customKeys = [];
    if (scheme === 'custom' && custom) {
      const { vars, dark } = customVariables(custom);
      for (const [k, v] of Object.entries(vars)) root.style.setProperty(k, v);
      root.style.setProperty('color-scheme', dark ? 'dark' : 'light');
      customKeys = [...Object.keys(vars), 'color-scheme'];
    }
    const colors = schemeColors(scheme, custom);
    for (const [k, v] of Object.entries(accentVariables(accent, { ...colors, hc: scheme.startsWith('hc-') }))) root.style.setProperty(k, v);
    onResolved?.(scheme, colors);
  };
  stopWatching?.();
  stopWatching = null;
  apply();
  if (pref === 'system') {
    const queries = ['(prefers-color-scheme: dark)', '(prefers-contrast: more)'].map(media).filter((m) => m !== null);
    queries.forEach((m) => m.addEventListener('change', apply));
    stopWatching = () => queries.forEach((m) => m.removeEventListener('change', apply));
  }
}
