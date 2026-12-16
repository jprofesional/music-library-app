import { useSyncExternalStore } from 'react';

/**
 * Settings sections listed in the sidebar (BL-9, FR-70 to FR-72).
 *
 * The Settings page reports which sections it shows (read from the page itself, so a section that is hidden, such as
 * Updates outside the desktop app, is never listed) and which one is in view; the sidebar reads both from here.
 */
export interface SettingsSection {
  id: string;
  title: string;
}

interface NavState {
  sections: SettingsSection[];
  current: string | null;
}

/** How far below the top of the page a section's top may be and still count as "in view" (in pixels). */
export const SECTION_OFFSET = 80;

let state: NavState = { sections: [], current: null };
const listeners = new Set<() => void>();

function set(next: Partial<NavState>) {
  state = { ...state, ...next };
  for (const l of listeners) l();
}

export function setSettingsSections(sections: SettingsSection[]) {
  const same =
    sections.length === state.sections.length &&
    sections.every((s, i) => s.id === state.sections[i].id && s.title === state.sections[i].title);
  if (!same) set({ sections });
}

export function setCurrentSection(id: string | null) {
  if (id !== state.current) set({ current: id });
}

export function useSettingsNav(): NavState {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => state,
  );
}

/**
 * The section in view: the last one whose top has reached the top of the page (within `SECTION_OFFSET`). When the page
 * is scrolled to the end, short sections at the bottom can never reach the top, so the last one counts as in view.
 *
 * `tops` are the sections' tops relative to the top of the scrolling area, in page order.
 */
export function sectionInView(tops: { id: string; top: number }[], atEnd: boolean): string | null {
  if (!tops.length) return null;
  if (atEnd) return tops[tops.length - 1].id;
  let current = tops[0].id;
  for (const s of tops) {
    if (s.top <= SECTION_OFFSET) current = s.id;
    else break;
  }
  return current;
}

/** The section last clicked in the sidebar, and the scroll position it left; kept highlighted until the page moves. */
let clicked: { id: string; scrollTop: number } | null = null;

/** Scrolls the Settings page to a section and moves the keyboard focus there (FR-71). */
export function goToSettingsSection(id: string) {
  const el = document.getElementById(id);
  if (!el) return;
  const scroller = el.closest('.main');
  // The first section goes back to the very top, so the page title shows again.
  const first = !el.previousElementSibling?.matches('section[id^="settings-"]');
  if (first && scroller) scroller.scrollTop = 0;
  else el.scrollIntoView({ block: 'start' });
  clicked = scroller ? { id, scrollTop: scroller.scrollTop } : null;
  setCurrentSection(id);
  if (!el.hasAttribute('tabindex')) el.setAttribute('tabindex', '-1');
  el.focus({ preventScroll: true });
}

/**
 * Keeps the sidebar list in step with the Settings page rendered in `root` (inside the scrolling `.main` area):
 * which sections it shows, their titles (which follow the language), and which one is in view. Returns a cleanup.
 */
export function trackSettingsPage(root: HTMLElement): () => void {
  const scroller = root.closest('.main') as HTMLElement | null;
  const cards = () => [...root.querySelectorAll<HTMLElement>(':scope > section[id^="settings-"]')];

  const collect = () =>
    setSettingsSections(cards().map((el) => ({ id: el.id, title: el.querySelector('h2')?.textContent?.trim() ?? el.id })));

  const update = () => {
    if (!scroller) return;
    if (clicked && Math.abs(scroller.scrollTop - clicked.scrollTop) < 2) return setCurrentSection(clicked.id);
    clicked = null;
    const base = scroller.getBoundingClientRect().top;
    const tops = cards().map((el) => ({ id: el.id, top: el.getBoundingClientRect().top - base }));
    const atEnd = scroller.scrollTop > 0 && scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 2;
    setCurrentSection(sectionInView(tops, atEnd));
  };

  let frame = 0;
  const schedule = () => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(update);
  };
  const observer = new MutationObserver(() => {
    collect();
    schedule();
  });
  observer.observe(root, { childList: true, subtree: true, characterData: true });
  scroller?.addEventListener('scroll', schedule, { passive: true });
  window.addEventListener('resize', schedule);
  collect();
  update();

  return () => {
    observer.disconnect();
    cancelAnimationFrame(frame);
    scroller?.removeEventListener('scroll', schedule);
    window.removeEventListener('resize', schedule);
    clicked = null;
    setSettingsSections([]);
    setCurrentSection(null);
  };
}
