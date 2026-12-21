// Searching and filtering the sample albums (FR-10 to FR-19).
import { expect, test } from '../library';
import { filterButton, filterValue, searchBox, song, songsHeading } from '../ui';

test.beforeEach(async ({ page, library }) => {
  await page.goto(library.url);
  await expect(songsHeading(page, 6)).toBeVisible();
});

test('finds songs by text in any tag', async ({ page }) => {
  await searchBox(page).fill('velvet');
  await expect(songsHeading(page, 1)).toBeVisible();
  await expect(song(page, 'Velvet Circuit')).toBeVisible();
  // A tag that isn't shown in the table: the composer.
  await searchBox(page).fill('okafor');
  await expect(songsHeading(page, 1)).toBeVisible();
  await expect(song(page, 'Midnight Harbor')).toBeVisible();
});

test('filters by a tag, with counts that follow the search and the other filters', async ({ page }) => {
  await filterButton(page, 'Genre').click();
  await expect(filterValue(page, 'Indie Folk')).toContainText('2');
  await filterValue(page, 'Synthwave').click();
  await expect(songsHeading(page, 2)).toBeVisible();
  await page.getByRole('button', { name: 'Done' }).click();

  // The Artist filter now counts only the Synthwave songs.
  await filterButton(page, 'Artist').click();
  await expect(filterValue(page, 'Neon Fields')).toContainText('1');
  await expect(filterValue(page, 'Pulse Driver')).toContainText('1');
  await expect(filterValue(page, 'Aurora Lane')).toHaveCount(0);
  await page.keyboard.press('Escape');

  // Text and filter together.
  await searchBox(page).fill('chrome');
  await expect(songsHeading(page, 1)).toBeVisible();
  await expect(song(page, 'Chrome Sunset')).toBeVisible();
});

test('filters by folder, counting only the songs that match the search', async ({ page }) => {
  await searchBox(page).fill('aurora');
  await expect(songsHeading(page, 2)).toBeVisible();
  await filterButton(page, 'Folder').click();
  // Only the folders with matching songs, with their counts.
  await expect(page.getByRole('checkbox', { name: 'music 2' })).toBeVisible();
  await expect(page.getByRole('checkbox', { name: 'Aurora Lane 2' })).toBeVisible();
  await expect(page.getByRole('checkbox', { name: /^Compilations/ })).toHaveCount(0);
  await page.keyboard.press('Escape');

  await searchBox(page).fill('');
  await expect(songsHeading(page, 6)).toBeVisible();
  await filterButton(page, 'Folder').click();
  await expect(page.getByRole('checkbox', { name: 'music 6' })).toBeVisible();
  await page.getByRole('checkbox', { name: 'Compilations 2' }).check();
  await expect(songsHeading(page, 2)).toBeVisible();
  await expect(song(page, 'Velvet Circuit')).toBeVisible();
  await expect(song(page, 'Chrome Sunset')).toBeVisible();
});
