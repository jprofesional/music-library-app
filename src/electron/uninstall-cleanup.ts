// The Windows uninstaller runs the app with --uninstall-cleanup before removing it (build/uninstaller.nsh; never for
// an auto-update). It follows the data choices of the admin and of each profile (BL-18, FR-87): the admin's comes first;
// with "ask", each profile set to "ask" is asked about in a dialog (with --silent, nobody is asked and their data is
// kept). When no profile's data is left, the whole data folder goes. Music files are never touched.
import { dialog } from 'electron';
import { existsSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { openDatabase } from '../core/db.js';
import { planUninstall, removeProfilesNow } from '../core/profile-data.js';
import type { DesktopMessages } from './messages.js';

export async function runUninstallCleanup(messages: DesktopMessages, dataFolder: string, silent: boolean): Promise<void> {
  const dbPath = join(dataFolder, 'library.db');
  if (!existsSync(dbPath)) return;
  const db = openDatabase(dbPath);
  let everything = false;
  try {
    const plan = planUninstall(db);
    const remove = [...plan.remove];
    if (!silent) {
      for (const profile of plan.ask) {
        const answer = dialog.showMessageBoxSync({
          type: 'question',
          title: messages.t('uninstallTitle'),
          message: messages.t('uninstallAsk', { name: profile.name ?? messages.t('unnamedProfile') }),
          detail: messages.t('uninstallDetail'),
          buttons: [messages.t('uninstallKeep'), messages.t('uninstallDelete')],
          defaultId: 0,
          cancelId: 0,
        });
        if (answer === 1) remove.push(profile.id);
      }
    }
    everything = plan.everything || (remove.length > 0 && removeProfilesNow(db, remove));
  } finally {
    db.close();
  }
  if (everything) rmSync(dataFolder, { recursive: true, force: true, maxRetries: 5 });
}
