// Local user profiles (BL-18, FR-81 to FR-84): signing in automatically, the admin sign-in with its first password
// change, the profile picker with passwords, and each profile's own library.
import type { Page } from '@playwright/test';
import { expect, test } from '../library';
import { song, songsHeading } from '../ui';

/** Signs in to the admin profile through the API (its screens for creating profiles come later) and adds a profile. */
async function addProfile(page: Page, name: string, password?: string) {
  await page.evaluate(
    async ({ name, password }) => {
      const json = (body: unknown) => ({ method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
      const { token } = await (await fetch('/api/session', json({ admin: true, password: 'admin' }))).json();
      const as = (init: RequestInit) => ({ ...init, headers: { ...(init.headers as object), 'x-mla-session': token } });
      await fetch('/api/session/password', as({ ...json({ password: 'harbor-lights' }), method: 'PUT' }));
      await fetch('/api/admin/profiles', as(json({ name, password })));
    },
    { name, password },
  );
}

test('the only profile without a password is signed in automatically', async ({ page, library }) => {
  await page.goto(library.url);
  await expect(songsHeading(page, 6)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Manage profiles' })).toBeVisible();
});

test('the first admin sign-in asks for a new password', async ({ page, library }) => {
  await page.goto(library.url);
  await page.getByRole('button', { name: 'Manage profiles' }).click();
  await page.getByLabel('Admin password').fill('wrong');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('alert')).toHaveText('Wrong password.');
  await page.getByLabel('Admin password').fill('admin');
  await page.getByRole('button', { name: 'Sign in' }).click();

  await expect(page.getByRole('heading', { name: 'Choose a new admin password' })).toBeVisible();
  await page.getByLabel('New password', { exact: true }).fill('harbor-lights');
  await page.getByLabel('Repeat the new password').fill('harbor-light');
  await page.getByRole('button', { name: 'Save password' }).click();
  await expect(page.getByRole('alert')).toHaveText("The two passwords don't match.");
  await page.getByLabel('Repeat the new password').fill('harbor-lights');
  await page.getByRole('button', { name: 'Save password' }).click();
  await expect(page.getByRole('heading', { name: 'Profiles' })).toBeVisible();
  await expect(page.getByText('My profile')).toBeVisible();

  // Signing out goes back to the only profile, signed in automatically.
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(songsHeading(page, 6)).toBeVisible();
});

test('with several profiles, the picker asks for passwords and each profile has its own library', async ({ page, library }) => {
  await page.goto(library.url);
  await expect(songsHeading(page, 6)).toBeVisible();
  await addProfile(page, 'Marisol', 'rio');
  await page.reload();

  // This window is still signed in to the first profile; signing out shows the picker.
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByRole('heading', { name: "Who's listening?" })).toBeVisible();
  await page.getByRole('button', { name: 'Marisol' }).click();
  await page.getByLabel('Password for Marisol').fill('nope');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('alert')).toHaveText('Wrong password.');
  await page.getByLabel('Password for Marisol').fill('rio');
  await page.getByRole('button', { name: 'Sign in' }).click();

  // Marisol has no library folders yet: no songs, and her name in the sidebar.
  await expect(songsHeading(page, 0)).toBeVisible();
  await expect(page.locator('.profile-menu')).toContainText('Marisol');

  // Back to the first profile, without a password: its songs are all there.
  await page.getByRole('button', { name: 'Sign out' }).click();
  await page.getByRole('button', { name: 'My profile' }).click();
  await expect(songsHeading(page, 6)).toBeVisible();
  await expect(song(page, 'Velvet Circuit')).toBeVisible();
});

test('a profile sets its own password in Settings, and is then asked for it', async ({ page, library }) => {
  await page.goto(library.url);
  await expect(songsHeading(page, 6)).toBeVisible();
  await page.getByRole('button', { name: 'Settings' }).click();
  const section = page.locator('#settings-profile');
  await expect(section).toContainText('This profile has no password');
  await section.getByRole('button', { name: 'Set a password' }).click();
  await section.getByLabel('New password', { exact: true }).fill('pier');
  await section.getByLabel('Repeat the new password').fill('pier');
  await section.getByRole('button', { name: 'Save password' }).click();
  await expect(section).toContainText('This profile asks for its password');

  // Now it isn't signed in automatically: the picker asks for the password.
  await page.getByRole('button', { name: 'Sign out' }).click();
  await page.getByRole('button', { name: 'My profile' }).click();
  await page.getByLabel('Password for My profile').fill('pier');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(songsHeading(page, 6)).toBeVisible();
});

/** Signs in to the admin profile in the UI, choosing a new password the first time. */
async function adminSignIn(page: Page) {
  await page.getByRole('button', { name: 'Manage profiles' }).click();
  await page.getByLabel('Admin password').fill('admin');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.getByLabel('New password', { exact: true }).fill('harbor-lights');
  await page.getByLabel('Repeat the new password').fill('harbor-lights');
  await page.getByRole('button', { name: 'Save password' }).click();
  await expect(page.getByRole('heading', { name: 'Profiles' })).toBeVisible();
}

test('the admin adds, edits, deactivates and deletes profiles, and resets a password', async ({ page, library }) => {
  await page.goto(library.url);
  await adminSignIn(page);

  // Add a profile with an avatar and a password.
  await page.getByRole('button', { name: 'Add profile' }).click();
  await page.getByLabel('Name').fill('Marisol');
  await page.getByRole('radio', { name: 'Guitar' }).click();
  await page.getByRole('radio', { name: 'Orange' }).click();
  await page.getByLabel('Password (optional)').fill('rio');
  await page.getByLabel('Repeat the new password').fill('rio');
  await page.getByRole('button', { name: 'Add profile' }).click();
  await expect(page.locator('#admin-profiles').getByRole('status')).toHaveText('Marisol was added.');

  // Rename the first profile.
  await page.getByRole('button', { name: 'Edit My profile' }).click();
  await page.getByLabel('Name').fill('Aurora');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Edit Aurora' })).toBeVisible();

  // Reset Marisol's forgotten password, and deactivate Aurora.
  await page.getByRole('button', { name: 'Password of Marisol' }).click();
  await page.getByLabel('New password', { exact: true }).fill('raices');
  await page.getByLabel('Repeat the new password').fill('raices');
  await page.getByRole('button', { name: 'Save password' }).click();
  await page.getByRole('button', { name: 'Deactivate Aurora' }).click();
  await expect(page.locator('#admin-profiles').getByRole('status')).toContainText('Aurora is deactivated');

  // The picker shows Aurora but doesn't let her in; Marisol uses her new password.
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByRole('heading', { name: "Who's listening?" })).toBeVisible();
  await expect(page.locator('.picker-list').getByRole('button', { name: /Aurora/ })).toBeDisabled();
  await page.getByRole('button', { name: 'Marisol' }).click();
  await page.getByLabel('Password for Marisol').fill('raices');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(songsHeading(page, 0)).toBeVisible();

  // Back to the admin: reactivate Aurora, then delete Marisol (it asks first).
  await page.getByRole('button', { name: 'Sign out' }).click();
  await page.getByRole('button', { name: 'Manage profiles' }).click();
  await page.getByLabel('Admin password').fill('harbor-lights');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.getByRole('button', { name: 'Reactivate Aurora' }).click();
  page.once('dialog', (dialog) => void dialog.accept());
  await page.getByRole('button', { name: 'Delete Marisol' }).click();
  await expect(page.locator('#admin-profiles').getByRole('status')).toHaveText('Marisol was deleted.');
  await expect(page.getByRole('button', { name: 'Edit Marisol' })).toHaveCount(0);

  // Only Aurora is left, without a password: signed in automatically.
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(songsHeading(page, 6)).toBeVisible();
});

test('a profile changes its own name and avatar', async ({ page, library }) => {
  await page.goto(library.url);
  await expect(songsHeading(page, 6)).toBeVisible();
  await page.getByRole('button', { name: 'Settings' }).click();
  const section = page.locator('#settings-profile');
  await section.getByRole('button', { name: 'Change name and avatar' }).click();
  await section.getByLabel('Name').fill('Aurora');
  await section.getByRole('radio', { name: 'Moon' }).click();
  await section.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(section.getByText('Aurora', { exact: true })).toBeVisible();
});


test('"Delete my data now" asks first and counts down, and can be cancelled or done at once', async ({ page, library }) => {
  await page.goto(library.url);
  await expect(songsHeading(page, 6)).toBeVisible();
  await addProfile(page, 'Marisol');
  await page.reload();
  await page.getByRole('button', { name: 'Settings' }).click();
  const data = page.locator('#settings-data');
  await expect(data).toContainText('Stored in');
  await data.getByLabel('When the app is uninstalled').selectOption('delete');

  // Cancel when asked, then cancel the countdown: nothing is deleted.
  await data.getByRole('button', { name: 'Delete my data now' }).click();
  await expect(data.getByRole('alertdialog')).toContainText('Delete your profile and its data?');
  await data.getByRole('button', { name: 'Cancel' }).click();
  await data.getByRole('button', { name: 'Delete my data now' }).click();
  await data.getByRole('button', { name: 'Yes, delete' }).click();
  await expect(data).toContainText(/Deleting in (60|59) seconds/);
  await data.getByRole('button', { name: 'Cancel' }).click();
  await expect(data.getByRole('button', { name: 'Delete my data now' })).toBeVisible();

  // "Delete now" skips the wait: the profile is gone, and Marisol, the only one left, is signed in automatically.
  await data.getByRole('button', { name: 'Delete my data now' }).click();
  await data.getByRole('button', { name: 'Yes, delete' }).click();
  await data.getByRole('button', { name: 'Delete now' }).click();
  await expect(page.getByRole('heading', { name: 'Your library is empty' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Manage profiles' })).toBeVisible();
});

test('the countdown deletes when it reaches zero', async ({ page, library }) => {
  await page.clock.install();
  await page.goto(library.url);
  await expect(songsHeading(page, 6)).toBeVisible();
  await page.getByRole('button', { name: 'Settings' }).click();
  const data = page.locator('#settings-data');
  await data.getByRole('button', { name: 'Delete my data now' }).click();
  await data.getByRole('button', { name: 'Yes, delete' }).click();
  await page.clock.runFor(30_000);
  await expect(data).toContainText('Deleting in 30 seconds');
  await page.clock.runFor(31_000);
  // The only profile is gone: the picker says how to add one.
  await expect(page.getByText('There are no profiles. Manage profiles to add one.')).toBeVisible();
});

test('the admin deletes all data, and the app starts over as if just installed', async ({ page, library }) => {
  await page.goto(library.url);
  await adminSignIn(page);
  const data = page.locator('#admin-data');
  await data.getByRole('button', { name: 'Delete all data now' }).click();
  await expect(data.getByRole('alertdialog')).toContainText("Delete all the app's data?");
  await data.getByRole('button', { name: 'Yes, delete' }).click();
  await data.getByRole('button', { name: 'Delete now' }).click();
  // One profile without a name or password, signed in automatically, with no library folders yet.
  await expect(page.getByRole('heading', { name: 'Your library is empty' })).toBeVisible();
  // The admin password is "admin" again.
  await page.getByRole('button', { name: 'Manage profiles' }).click();
  await page.getByLabel('Admin password').fill('admin');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Choose a new admin password' })).toBeVisible();
});
