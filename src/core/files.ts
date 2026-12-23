// File helpers for editing and renaming music files: moving safely (also across disks and for case-only renames),
// cleaning up emptied folders, and running a few file operations at a time.
import { access, constants, copyFile, mkdir, rename, rmdir, stat, unlink } from 'node:fs/promises';
import { dirname, relative } from 'node:path';

export const exists = (path: string) => stat(path).then(() => true, () => false);

/** Same file (e.g. a rename that only changes upper/lower case on a case-insensitive disk)? */
export async function sameFile(a: string, b: string): Promise<boolean> {
  const [x, y] = await Promise.all([stat(a).catch(() => null), stat(b).catch(() => null)]);
  return !!x && !!y && x.ino === y.ino && x.dev === y.dev;
}

/**
 * Fails (EACCES or EPERM) if the file is marked as read-only or this user can't write to it. Replacing or renaming a
 * file only needs write access to its folder, so the system alone would not stop either.
 */
export const checkWritable = (path: string) => access(path, constants.W_OK);

/** Moves a file, creating folders; across disks it copies then deletes. Refuses to overwrite, and read-only files. */
export async function moveFile(from: string, to: string): Promise<void> {
  await checkWritable(from);
  await mkdir(dirname(to), { recursive: true });
  if (from.toLowerCase() === to.toLowerCase() && (await sameFile(from, to))) {
    // Case-only change: go through a temporary name so case-insensitive disks apply it.
    const tmp = `${from}.mla-rename`;
    await rename(from, tmp);
    await rename(tmp, to);
    return;
  }
  if (await exists(to)) throw Object.assign(new Error('A file with that name already exists'), { code: 'EEXIST' });
  try {
    await rename(from, to);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'EXDEV') throw err;
    await copyFile(from, to);
    await unlink(from);
  }
}

/** Removes folders left empty by a move, up to (not including) the library folder. */
export async function removeEmptyFolders(dir: string, root: string): Promise<void> {
  let current = dir;
  while (relative(root, current) && !relative(root, current).startsWith('..')) {
    try {
      await rmdir(current); // fails if not empty
    } catch {
      return;
    }
    current = dirname(current);
  }
}

/** Runs at most `max` of the given tasks at once, in the order they were asked for. */
export function limiter(max: number) {
  let active = 0;
  const waiting: (() => void)[] = [];
  return async <T>(task: () => Promise<T>): Promise<T> => {
    if (active >= max) await new Promise<void>((go) => waiting.push(go));
    active++;
    try {
      return await task();
    } finally {
      active--;
      waiting.shift()?.();
    }
  };
}
