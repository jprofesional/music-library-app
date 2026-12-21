// Ways to find things on the app's pages, shared by the UI acceptance tests.
import type { Page } from '@playwright/test';

/** The "Songs <count>" heading of the search results. */
export const songsHeading = (page: Page, count: number) => page.getByRole('heading', { name: new RegExp(`^Songs\\s*${count}$`) });

/** A song's row in the song table, found by its title. */
export const song = (page: Page, title: string) => page.getByRole('checkbox', { name: `Select ${title}` });

/** The search field. */
export const searchBox = (page: Page) => page.getByRole('searchbox', { name: 'Search' });

/** A filter's button in the filter bar (the song table has column buttons with the same names). */
export const filterButton = (page: Page, name: string) =>
  page.locator('.filter-chips').getByRole('button', { name, exact: true });

/** A value in the open filter, with its count. */
export const filterValue = (page: Page, value: string) => page.locator('.filter-editor label', { hasText: value });
