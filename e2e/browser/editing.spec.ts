// Editing tags on the scratch copy of the sample albums, then undoing the edit (FR-40 to FR-49).
import { join } from 'node:path';
import { parseFile } from 'music-metadata';
import { expect, test } from '../library';
import { searchBox, song, songsHeading } from '../ui';

const LANTERN = 'Aurora Lane/Live at the Pier/04 Aurora Lane - Lantern Song.mp3';
const moodInFile = async (path: string) => (await parseFile(path)).common.mood;

test('edits a tag in the file, and undoes it from the edit history', async ({ page, library }) => {
  const file = join(library.music, LANTERN);
  expect(await moodInFile(file)).toBe('calm');
  await page.goto(library.url);
  await expect(songsHeading(page, 6)).toBeVisible();

  await page.getByRole('row').filter({ has: song(page, 'Lantern Song') }).hover();
  await page.getByRole('button', { name: 'Edit tags of Lantern Song' }).click();
  const editor = page.getByRole('dialog');
  await expect(editor.getByRole('textbox', { name: 'Mood' })).toHaveValue('calm');
  await editor.getByRole('textbox', { name: 'Mood' }).fill('hopeful');
  await editor.getByRole('button', { name: 'Save' }).click();
  await expect(editor).toBeHidden();

  // Saved in the file and in the library.
  await expect.poll(() => moodInFile(file)).toBe('hopeful');
  await searchBox(page).fill('hopeful');
  await expect(songsHeading(page, 1)).toBeVisible();
  await expect(song(page, 'Lantern Song')).toBeVisible();

  // Undo, from Settings > Edit history (it asks first).
  await page.getByRole('button', { name: 'Settings' }).click();
  const history = page.locator('#settings-history');
  await expect(history.getByRole('listitem')).toContainText('Changed Mood');
  page.once('dialog', (dialog) => void dialog.accept());
  await history.getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByText('Change undone.')).toBeVisible();
  await expect.poll(() => moodInFile(file)).toBe('calm');

  await page.getByRole('button', { name: 'Search', exact: true }).click();
  await searchBox(page).fill('hopeful');
  await expect(songsHeading(page, 0)).toBeVisible();
});

test('cancelling the editor changes nothing', async ({ page, library }) => {
  const file = join(library.music, LANTERN);
  await page.goto(library.url);
  await expect(songsHeading(page, 6)).toBeVisible();
  await page.getByRole('row').filter({ has: song(page, 'Lantern Song') }).hover();
  await page.getByRole('button', { name: 'Edit tags of Lantern Song' }).click();
  const editor = page.getByRole('dialog');
  await editor.getByRole('textbox', { name: 'Mood' }).fill('hopeful');
  await editor.getByRole('button', { name: 'Cancel' }).click();
  await expect(editor).toBeHidden();
  expect(await moodInFile(file)).toBe('calm');
});
