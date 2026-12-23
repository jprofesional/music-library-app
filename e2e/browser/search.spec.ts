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

test('excludes values, alone or together with included ones', async ({ page }) => {
  await filterButton(page, 'Genre').click();
  const exclude = (name: string) => page.getByRole('button', { name: `Exclude ${name}`, exact: true });
  await exclude('Synthwave').click();
  await expect(songsHeading(page, 4)).toBeVisible();
  await expect(exclude('Synthwave')).toHaveAttribute('aria-pressed', 'true');
  // Said in words and crossed out, and it still shows how many songs it has.
  await expect(filterValue(page, 'Synthwave')).toHaveText('not Synthwave2');
  await expect(page.locator('.chip', { hasText: 'Genre' })).toContainText('not Synthwave');
  await page.getByRole('button', { name: 'Done' }).click();

  // Other filters count only the songs left.
  await filterButton(page, 'Artist').click();
  await expect(filterValue(page, 'Aurora Lane')).toContainText('2');
  await expect(filterValue(page, 'Neon Fields')).toHaveCount(0);
  await page.keyboard.press('Escape');

  // Including the value takes its exclusion away; both kinds show in the button.
  await page.locator('.chip', { hasText: 'Genre' }).click();
  await filterValue(page, 'Synthwave').click();
  await expect(songsHeading(page, 2)).toBeVisible();
  await exclude('Flamenco').click();
  await expect(page.locator('.chip', { hasText: 'Genre' })).toContainText('Synthwave, not Flamenco');
  await exclude('Blank').click();
  await expect(page.locator('.chip', { hasText: 'Genre' })).toContainText('Synthwave, not Blank +1');
  await page.getByRole('button', { name: 'Clear', exact: true }).click();
  await expect(songsHeading(page, 6)).toBeVisible();
});

test('excludes a folder inside an included one, and a range of years', async ({ page }) => {
  await filterButton(page, 'Folder').click();
  await page.getByRole('checkbox', { name: 'music 6' }).check();
  await page.getByRole('button', { name: 'Exclude Compilations' }).click();
  await expect(songsHeading(page, 4)).toBeVisible();
  await expect(page.locator('.chip', { hasText: 'Folder' })).toContainText('music, not Compilations');
  await page.getByRole('button', { name: 'Done' }).click();

  await filterButton(page, 'Year').click();
  await page.locator('.range-row input').first().fill('2019');
  await page.getByRole('button', { name: 'Exclude range' }).click();
  await expect(songsHeading(page, 2)).toBeVisible();
  await expect(song(page, 'Canción del Río')).toBeVisible();
  await expect(page.locator('.chip', { hasText: 'Year' })).toContainText('not ≥ 2019');
});

test('keeps a filter near the edge of the window in view', async ({ page }) => {
  for (const name of ['Genre', 'Year', 'Musical Key']) {
    await filterButton(page, name).click();
    const box = (await page.locator('.filter-editor').boundingBox())!;
    expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize()!.width);
    expect(await page.locator('.main').evaluate((main) => main.scrollLeft)).toBe(0);
    await page.keyboard.press('Escape');
  }
});

test('finds the songs that are not in an album', async ({ page }) => {
  await filterButton(page, 'In an album').click();
  await expect(filterValue(page, 'Not in an album')).toContainText('1');
  await page.getByRole('radio', { name: 'Not in an album' }).check();
  await expect(songsHeading(page, 1)).toBeVisible();
  await expect(page.locator('.chip.active')).toHaveText('Not in an album');
  await page.getByRole('radio', { name: 'In an album 5' }).check();
  await expect(songsHeading(page, 5)).toBeVisible();
});
