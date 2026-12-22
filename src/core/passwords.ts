// Passwords of the profiles (BL-18): stored only as slow hashes (scrypt, built into Node), never as they were typed.
// The admin profile's password is kept in a file of its own, so deleting that file resets it (FR-81).
import { randomBytes, scrypt as scryptCallback, timingSafeEqual, type ScryptOptions } from 'node:crypto';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';

const scrypt = (password: string, salt: Buffer, length: number, options: ScryptOptions) =>
  new Promise<Buffer>((resolve, reject) =>
    scryptCallback(password, salt, length, options, (err, key) => (err ? reject(err) : resolve(key))),
  );

/** About 0.1 s per hash: slow enough to make guessing a stolen hash expensive, quick enough to sign in. */
const COST = { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
const KEY_LENGTH = 32;

/** A hash to store: "scrypt$N$r$p$salt$key" (salt and key in base64). */
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await scrypt(password, salt, KEY_LENGTH, COST);
  return ['scrypt', COST.N, COST.r, COST.p, salt.toString('base64'), key.toString('base64')].join('$');
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [kind, n, r, p, salt, key] = stored.split('$');
  if (kind !== 'scrypt' || !salt || !key) return false;
  const expected = Buffer.from(key, 'base64');
  const actual = await scrypt(password, Buffer.from(salt, 'base64'), expected.length, {
    N: Number(n), r: Number(r), p: Number(p), maxmem: COST.maxmem,
  });
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

/** The file next to the library database that keeps the admin password; deleting it resets the password (FR-81). */
export const ADMIN_PASSWORD_FILE = 'admin-password.json';

/** The admin profile's password before it is first changed (FR-81). */
export const DEFAULT_ADMIN_PASSWORD = 'admin';

/**
 * Where the admin profile's password hash is kept: a small file next to the library database (deleting it resets the
 * password to the default, which has to be changed at the next admin sign-in), or only in memory (tests, an in-memory
 * database).
 */
export class AdminPassword {
  private memory: string | null = null;

  constructor(private readonly file?: string) {}

  private stored(): string | null {
    if (!this.file) return this.memory;
    try {
      const { hash } = JSON.parse(readFileSync(this.file, 'utf8')) as { hash?: unknown };
      return typeof hash === 'string' ? hash : null;
    } catch {
      return null;
    }
  }

  /** Whether the password is still the default one, which the admin has to change at sign-in. */
  isDefault(): boolean {
    return this.stored() === null;
  }

  async verify(password: string): Promise<boolean> {
    const hash = this.stored();
    return hash === null ? password === DEFAULT_ADMIN_PASSWORD : verifyPassword(password, hash);
  }

  async set(password: string): Promise<void> {
    const hash = await hashPassword(password);
    if (!this.file) {
      this.memory = hash;
      return;
    }
    writeFileSync(this.file, `${JSON.stringify({ hash })}\n`, { mode: 0o600 });
  }

  /** Back to the default password (what deleting the file does). */
  reset(): void {
    this.memory = null;
    if (this.file) rmSync(this.file, { force: true });
  }
}
