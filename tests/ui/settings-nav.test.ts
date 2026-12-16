import { describe, expect, it } from 'vitest';
import { SECTION_OFFSET, sectionInView } from '../../src/ui/settings-nav';

const tops = (...t: number[]) => t.map((top, i) => ({ id: `s${i}`, top }));

describe('settings sections in the sidebar (BL-9)', () => {
  it('has no section in view on an empty page', () => {
    expect(sectionInView([], false)).toBeNull();
  });

  it('picks the first section at the top of the page', () => {
    expect(sectionInView(tops(16, 300, 900), false)).toBe('s0');
  });

  it('picks the last section whose top has reached the top of the page', () => {
    expect(sectionInView(tops(-700, -100, 400), false)).toBe('s1');
    expect(sectionInView(tops(-700, SECTION_OFFSET, 400), false)).toBe('s1');
    expect(sectionInView(tops(-700, SECTION_OFFSET + 1, 400), false)).toBe('s0');
  });

  it('picks the last section once the page is scrolled to the end', () => {
    expect(sectionInView(tops(-900, -200, 300), true)).toBe('s2');
  });

});
