import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  ACCENT_PRESETS,
  accentHex,
  accentVariables,
  contrast,
  customVariables,
  readableOn,
  SCHEME_COLORS,
  textOn,
  type BuiltInScheme,
} from '../../src/ui/theme';

const schemes = Object.keys(SCHEME_COLORS) as BuiltInScheme[];
// Presets plus awkward picker colors: very light, very dark, grey, pure yellow, mid-tones.
const accents = [...Object.keys(ACCENT_PRESETS), '#ffffff', '#000000', '#808080', '#ffff00', '#00ff00', '#1a0dab', '#777700'];

describe('color schemes and accents', () => {
  it('computes WCAG contrast', () => {
    expect(contrast('#000000', '#ffffff')).toBeCloseTo(21, 5);
    expect(contrast('#777777', '#777777')).toBeCloseTo(1, 5);
  });

  it('keeps every accent readable as text in every scheme (7:1 in high contrast)', () => {
    for (const scheme of schemes) {
      const { bg, text } = SCHEME_COLORS[scheme];
      const min = scheme.startsWith('hc-') ? 7 : 4.5;
      for (const accent of accents) {
        const v = accentVariables(accent, { bg, text, hc: scheme.startsWith('hc-') });
        expect(contrast(v['--accent'], bg), `${accent} in ${scheme}`).toBeGreaterThanOrEqual(min);
        expect(contrast(v['--on-accent'], v['--accent-2']), `text on ${accent} in ${scheme}`).toBeGreaterThanOrEqual(4.5);
        expect(contrast(v['--accent-inv'], text), `${accent} on the toast in ${scheme}`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it('leaves a color that is already readable unchanged, and keeps its hue when adjusting', () => {
    expect(readableOn('#4f9dff', '#121417')).toBe('#4f9dff');
    const adjusted = readableOn('#4f9dff', '#f6f7f9');
    expect(adjusted).not.toBe('#4f9dff');
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(adjusted.slice(i, i + 2), 16));
    expect(b).toBeGreaterThan(r);
    expect(b).toBeGreaterThan(g);
  });

  it('picks black or white text on a fill', () => {
    expect(textOn('#ffff00')).toBe('#000000');
    expect(textOn('#1a0dab')).toBe('#ffffff');
  });

  it('falls back to blue for an unknown preset or a malformed color', () => {
    expect(accentHex('green')).toBe(ACCENT_PRESETS.green);
    expect(accentHex('#ABCDEF')).toBe('#abcdef');
    expect(accentHex('nope')).toBe(ACCENT_PRESETS.blue);
    expect(accentHex('#abc')).toBe(ACCENT_PRESETS.blue);
  });

  it('matches the background and text colors in styles.css', () => {
    const css = readFileSync(new URL('../../src/ui/styles.css', import.meta.url), 'utf8');
    const block = (selector: string) => css.slice(css.indexOf(selector), css.indexOf('}', css.indexOf(selector)));
    const blocks: Record<BuiltInScheme, string> = {
      dark: block(':root {'),
      light: block(":root[data-scheme='light']"),
      'hc-dark': block(":root[data-scheme='hc-dark']"),
      'hc-light': block(":root[data-scheme='hc-light']"),
    };
    for (const scheme of schemes) {
      expect(blocks[scheme]).toContain(`--bg: ${SCHEME_COLORS[scheme].bg};`);
      expect(blocks[scheme]).toContain(`--text: ${SCHEME_COLORS[scheme].text};`);
      expect(blocks[scheme]).toContain(`--bg-2: ${SCHEME_COLORS[scheme].sections};`);
      expect(blocks[scheme]).toContain(`--line: ${SCHEME_COLORS[scheme].line};`);
    }
  });

  it('has readable secondary text in every scheme', () => {
    const css = readFileSync(new URL('../../src/ui/styles.css', import.meta.url), 'utf8');
    const value = (selector: string, name: string) => {
      const start = css.indexOf(selector);
      return css.slice(start, css.indexOf('}', start)).match(new RegExp(`${name}: (#[0-9a-f]{6});`))![1];
    };
    for (const [selector, min] of [[':root {', 4.5], [":root[data-scheme='light']", 4.5], [":root[data-scheme='hc-dark']", 7], [":root[data-scheme='hc-light']", 7]] as const) {
      const bg = value(selector, '--bg');
      const bg3 = value(selector, '--bg-3');
      expect(contrast(value(selector, '--muted'), bg), selector).toBeGreaterThanOrEqual(min);
      expect(contrast(value(selector, '--muted'), bg3), selector).toBeGreaterThanOrEqual(min);
      expect(contrast(value(selector, '--danger-text'), bg), selector).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('derives readable text and secondary text for a custom scheme', () => {
    const cases = [
      { background: '#0b1d2a', sections: '#12324a', borders: '#2a5578' }, // dark blue
      { background: '#fdf6e3', sections: '#eee8d5', borders: '#d3c9a8' }, // light sand
      { background: '#7a7a7a', sections: '#808080', borders: '#999999' }, // mid grey
      { background: '#2b0a3d', sections: '#3d1456', borders: '#ff00ff' },
    ];
    for (const custom of cases) {
      const { vars, readable } = customVariables(custom);
      expect(readable, JSON.stringify(custom)).toBe(true);
      for (const surface of [vars['--bg'], vars['--bg-2'], vars['--bg-3']]) {
        expect(contrast(vars['--text'], surface)).toBeGreaterThanOrEqual(4.5);
        expect(contrast(vars['--muted'], surface)).toBeGreaterThanOrEqual(4.5);
      }
      expect(contrast(vars['--danger-text'], vars['--bg'])).toBeGreaterThanOrEqual(4.5);
      expect(vars['--bg-2']).toBe(custom.sections);
      expect(vars['--line']).toBe(custom.borders);
      // The accent stays readable on the custom background too.
      for (const accent of accents) {
        expect(contrast(accentVariables(accent, { bg: vars['--bg'], text: vars['--text'] })['--accent'], vars['--bg'])).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it('warns when no text color reads well on both the background and the sections', () => {
    expect(customVariables({ background: '#ffffff', sections: '#000000', borders: '#888888' }).readable).toBe(false);
  });
});
