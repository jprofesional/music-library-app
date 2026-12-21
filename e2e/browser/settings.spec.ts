// Settings: library folders (FR-6), language (FR-30 to FR-32) and color scheme (FR-60 to FR-64).
import { join } from 'node:path';
import { expect, test } from '../library';
import { searchBox, song, songsHeading } from '../ui';
import { writeSong } from '../../tests/helpers/fixtures';

test('adds a library folder by its path, then removes it', async ({ page, library }) => {
  // The folder picker is a system dialog that tests can't use; the path field does the same.
  const extra = join(library.dir, 'extra');
  writeSong(extra, { file: 'Paper Boats.mp3', tags: { title: 'Paper Boats', artist: 'Tide Pool', genre: 'Indie Folk' } });
  await page.goto(library.url);
  await expect(songsHeading(page, 6)).toBeVisible();

  await page.getByRole('button', { name: 'Settings' }).click();
  const folders = page.locator('#settings-folders');
  await folders.getByPlaceholder('Folder path on the server').fill(extra);
  await folders.getByRole('button', { name: 'Add folder', exact: true }).click();
  await expect(folders.getByText(extra)).toBeVisible();
  await expect(folders.getByText('1 song', { exact: true })).toBeVisible();

  await page.getByRole('button', { name: 'Search', exact: true }).click();
  await expect(songsHeading(page, 7)).toBeVisible();
  await expect(song(page, 'Paper Boats')).toBeVisible();

  // Removing asks first; the files stay.
  await page.getByRole('button', { name: 'Settings' }).click();
  page.once('dialog', (dialog) => void dialog.accept());
  await folders.getByRole('button', { name: `Remove ${extra}` }).click();
  await expect(folders.getByText(extra)).toHaveCount(0);
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  await expect(songsHeading(page, 6)).toBeVisible();
  await searchBox(page).fill('paper boats');
  await expect(songsHeading(page, 0)).toBeVisible();
});

test('switches the language, and keeps it after a reload', async ({ page, library }) => {
  await page.goto(library.url);
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.locator('#settings-language').getByRole('combobox').selectOption('es');
  await expect(page.getByRole('heading', { name: 'Ajustes', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Buscar', exact: true })).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('lang', 'es');

  await page.reload();
  await expect(page.getByRole('button', { name: 'Buscar', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Buscar', exact: true }).click();
  await expect(page.getByRole('heading', { name: /^Canciones\s*6$/ })).toBeVisible();
});

test('switches the color scheme, and follows the system when asked', async ({ page, library }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto(library.url);
  const html = page.locator('html');
  await expect(html).toHaveAttribute('data-scheme', 'light');
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect(html).toHaveAttribute('data-scheme', 'dark');

  await page.getByRole('button', { name: 'Settings' }).click();
  const schemes = page.getByRole('radiogroup', { name: 'Color scheme' });
  await schemes.getByText('High contrast light').click();
  await expect(html).toHaveAttribute('data-scheme', 'hc-light');
  await schemes.getByText('Light', { exact: true }).click();
  await expect(html).toHaveAttribute('data-scheme', 'light');

  await page.reload();
  await expect(html).toHaveAttribute('data-scheme', 'light');
});
