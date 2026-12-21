// Searches in worker threads (read-pool.ts): same answers as on the main connection, and reads that are no longer
// wanted are dropped, whether they are waiting or already running.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { analyze, openDatabase, statisticsVersion, type DB } from '../../src/core/db.js';
import { addFolder } from '../../src/core/library.js';
import { ReadAbortedError, ReadPool } from '../../src/core/read-pool.js';
import { Scanner } from '../../src/core/scanner.js';
import { search } from '../../src/core/search.js';
import { writeSampleLibrary } from '../helpers/fixtures.js';

let dir: string;
let dbPath: string;
let db: DB;

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'mla-reads-'));
  writeSampleLibrary(join(dir, 'music'));
  dbPath = join(dir, 'library.db');
  db = openDatabase(dbPath);
  addFolder(db, join(dir, 'music'));
  await new Scanner(db).start();
});

afterAll(() => {
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

describe('ReadPool', () => {
  it('answers like the main connection, from worker threads', async () => {
    const pool = new ReadPool(db, dbPath, 2);
    try {
      expect(pool.threaded).toBe(true);
      const req = { q: 'harbor', types: ['song' as const] };
      expect(await pool.run('search', [req])).toEqual(search(db, req));
      expect(await pool.run('searchCounts', [{}])).toEqual({ songs: 6, albums: 3 });
      expect(await pool.run('tagValues', ['genre', '', 10, 'name', 'asc', { q: 'synthwave' }])).toEqual([{ value: 'Synthwave', count: 2 }]);
    } finally {
      await pool.close();
    }
  });

  it('sees changes the main connection commits', async () => {
    const pool = new ReadPool(db, dbPath, 1);
    try {
      expect(await pool.run('tagValues', ['genre', 'fla', 10, 'name', 'asc'])).toEqual([{ value: 'Flamenco', count: 1 }]);
      db.prepare("UPDATE tags SET value = 'Flamenco Nuevo' WHERE key = 'genre' AND value = 'Flamenco'").run();
      expect(await pool.run('tagValues', ['genre', 'fla', 10, 'name', 'asc'])).toEqual([{ value: 'Flamenco Nuevo', count: 1 }]);
    } finally {
      db.prepare("UPDATE tags SET value = 'Flamenco' WHERE key = 'genre' AND value = 'Flamenco Nuevo'").run();
      await pool.close();
    }
  });

  it('reopens its connection when the query statistics change, and keeps answering', async () => {
    const pool = new ReadPool(db, dbPath, 1);
    try {
      expect(await pool.run('searchCounts', [{}])).toEqual({ songs: 6, albums: 3 });
      const version = statisticsVersion(db);
      analyze(db);
      expect(statisticsVersion(db)).toBe(version + 1);
      expect(await pool.run('searchCounts', [{}])).toEqual({ songs: 6, albums: 3 });
    } finally {
      await pool.close();
    }
  });

  it('drops a read that is no longer wanted, waiting or running, and keeps working', async () => {
    const pool = new ReadPool(db, dbPath, 1);
    try {
      const running = new AbortController();
      const waiting = new AbortController();
      const first = pool.run('searchCounts', [{}], running.signal); // sent to the only worker at once
      const second = pool.run('searchCounts', [{}], waiting.signal); // waits for it
      const third = pool.run('searchCounts', [{ q: 'synthwave' }]);
      waiting.abort();
      running.abort(); // the worker is stopped and replaced
      await expect(first).rejects.toBeInstanceOf(ReadAbortedError);
      await expect(second).rejects.toBeInstanceOf(ReadAbortedError);
      expect(await third).toEqual({ songs: 2, albums: 1 });
      expect(await pool.run('searchCounts', [{}])).toEqual({ songs: 6, albums: 3 });
    } finally {
      await pool.close();
    }
  });

  it('reports database errors and runs on the main connection when there is no file', async () => {
    const pool = new ReadPool(db, dbPath, 1);
    try {
      await expect(pool.run('tagValues', ['genre', '', 10, 'name', 'asc', { filters: [{ key: 'year', min: 1, max: 2 }] }])).resolves.toEqual([]);
      await expect(pool.run('blankCount', [undefined as unknown as string])).rejects.toThrow(/bound/);
      expect(await pool.run('searchCounts', [{}])).toEqual({ songs: 6, albums: 3 }); // still working
    } finally {
      await pool.close();
    }
    // Workers that can't start (here: no such database file) give way to the main connection.
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const broken = new ReadPool(db, join(dir, 'missing', 'library.db'), 2);
    expect(await broken.run('searchCounts', [{}])).toEqual({ songs: 6, albums: 3 });
    expect(broken.threaded).toBe(false);
    expect(warn).toHaveBeenCalledOnce();
    warn.mockRestore();
    await broken.close();
    const inline = new ReadPool(db, ':memory:');
    expect(inline.threaded).toBe(false);
    expect(await inline.run('searchCounts', [{}])).toEqual({ songs: 6, albums: 3 });
  });
});
