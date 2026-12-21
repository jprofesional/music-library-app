// Playing the sample albums (FR-20 to FR-24): the silent sample songs really play in the browser.
import { expect, test } from '../library';
import { songsHeading } from '../ui';

test('plays the songs in order, with pause, next and stop', async ({ page, library }) => {
  await page.goto(library.url);
  await expect(songsHeading(page, 6)).toBeVisible();
  const player = page.locator('.player-bar, footer').filter({ has: page.getByRole('button', { name: 'Queue' }) });
  const title = player.locator('.np-title');
  const seek = page.getByRole('slider', { name: 'Seek' });

  await page.getByRole('button', { name: 'Play all' }).click();
  await expect(title).toHaveText('Midnight Harbor');
  await expect(player.getByRole('button', { name: 'Pause' })).toBeVisible();
  // The position moves: the song is really playing.
  await expect.poll(async () => Number(await seek.inputValue())).toBeGreaterThan(0);

  await player.getByRole('button', { name: 'Next' }).click();
  await expect(title).toHaveText('Lantern Song');

  await player.getByRole('button', { name: 'Pause' }).click();
  await expect(player.getByRole('button', { name: 'Play', exact: true })).toBeVisible();
  const paused = await seek.inputValue();
  await page.waitForTimeout(500);
  expect(await seek.inputValue()).toBe(paused);

  // Stop goes back to the start of the song.
  await player.getByRole('button', { name: 'Play', exact: true }).click();
  await expect.poll(async () => Number(await seek.inputValue())).toBeGreaterThan(Number(paused));
  await player.getByRole('button', { name: 'Stop' }).click();
  await expect(player.getByRole('button', { name: 'Play', exact: true })).toBeVisible();
  await expect(seek).toHaveValue('0');
  await expect(title).toHaveText('Lantern Song');
});

test('plays one song from the table, then the next song when it ends', async ({ page, library }) => {
  await page.goto(library.url);
  await expect(songsHeading(page, 6)).toBeVisible();
  await page.getByRole('row').filter({ hasText: 'Velvet Circuit' }).hover();
  await page.getByRole('button', { name: 'Play Velvet Circuit' }).click();
  const title = page.locator('.np-title');
  await expect(title).toHaveText('Velvet Circuit');
  // The sample songs last about 3 seconds; then the next song in the list starts.
  await expect(title).not.toHaveText('Velvet Circuit', { timeout: 10_000 });
});
