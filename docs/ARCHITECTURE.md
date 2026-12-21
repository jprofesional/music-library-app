# Architecture

How Music Library is built, the rules the code follows, and the findings of the architecture review (backlog BL-23).
Design choices and their reasons are recorded as ADRs in [DECISIONS.md](DECISIONS.md); requirements are in
[REQUIREMENTS.md](REQUIREMENTS.md).

## 1. Overview

```
┌──────────────────────── Electron app ─────────────────────────┐
│ main process (src/electron)                                    │
│   window, menus, native dialogs, auto-update                   │
│      │ starts                       │ opens                    │
│      ▼                              ▼                          │
│ utility process: core (src/core)   window: UI (src/ui, React)  │
│   Fastify API on 127.0.0.1  ◄─HTTP─  fetch + <audio>           │
│   SQLite (node:sqlite, FTS5)                                   │
│   scanner · tag editing · online lookup                        │
└────────────────────────────────────────────────────────────────┘
```

- **Core** (`src/core/`): a Node program that owns the database and the music files. It scans folders, indexes tags,
  answers searches, streams audio, edits tags and renames files, and looks up tags online when that is turned on. It
  runs in an Electron utility process, so heavy work never blocks the window.
- **UI** (`src/ui/`): React. It talks to the core only through the HTTP API, and to the main process only through
  the small `window.mla` bridge in `src/electron/preload.ts` (folder picker, language, colors, updates).
- **Main process** (`src/electron/`): starts the core, opens the window, and handles what needs Electron itself.
- **The same core runs without Electron:** in Docker for testing (NFR-3) and in development (`npm run dev`). This is
  why the UI talks HTTP and not Electron IPC; it also keeps a later mobile or remote client possible (BL-16).

## 2. Code layout

```
src/core/       core: database (db.ts), scanner, indexer, search, edits, lookup
src/core/routes/  the HTTP API by area (library, search, settings, tracks, playlists, edits, lookup);
                server.ts sets up the app and its security checks and registers them
src/ui/         React UI: state and logic (api.ts, app-context, *-model.ts...) at the top, screens in components/:
  components/search/    search page, filters, album grid
  components/library/   album and playlist pages, song details, scan button
  components/player/    player bar and queue
  components/settings/  Settings page and its sections, edit history
  components/editing/   tag editor, table editor (each in its own folder), online lookup, renaming
  components/song-table/  the song list shared by search, album and playlist pages
  components/common.tsx, icons.tsx  small parts used everywhere
src/ui/public/locales/  one translation file per language
src/electron/   main process and preload bridge
tests/          vitest: core, ui (logic only), i18n, scripts
e2e/            Playwright: UI acceptance tests in a browser and in the Electron app (ADR-14)
scripts/        build, release notes, fixtures, benchmark
```

Logic that can be tested without a browser lives in plain modules next to the components (`table-model.ts`,
`lookup-model.ts`, `theme.ts`...) and has unit tests. See [section 7](#7-code-guidelines) for how code is organized.

## 3. Core

### 3.1 Database

- One SQLite file (`library.db` in the app's data folder), opened with `node:sqlite` (no native modules, ADR-2).
- **Schema and migrations:** `db.ts` holds `SCHEMA` and one `SCHEMA_Vn` per change; `PRAGMA user_version` records the
  version reached. A migration must also work on existing databases (see `tests/core/folders.test.ts`).
- **Main tables:** `tracks` (one row per file, with the common tags as columns), `tags` (every tag as key/value, with
  `num` for numeric values), `track_fts` (full-text index), `albums`, `tag_keys` (tag names with song counts),
  `folders` and `dirs` (the folder filter, ADR-6), `playlists`, `settings`, and the edit history.
- **Settings:** WAL mode (readers don't wait for the writer), `synchronous = NORMAL`, foreign keys on.
- **Synchronous API:** `node:sqlite` runs each query on the calling thread. While a query runs, the core answers
  nothing else. This was the main cause of the "frozen" moments measured in [section 5](#5-performance).
- **Read workers** (`read-pool.ts`, `read-worker.ts`, `reads.ts`): the slow reads (search, counts, filter values,
  Blank, folder tree, the tag-name count of a full recount) run in 2 worker threads (`MLA_READ_WORKERS`), each with
  its own read-only connection; WAL lets them read while the main thread writes. A read the UI no longer waits for
  (its request was cancelled) is dropped: taken out of the queue, or its worker is stopped and replaced. With an
  in-memory database (tests), or if the workers keep failing to start, the reads run on the main connection. In the
  packaged app the worker file is unpacked next to the asar archive.

### 3.2 Scanning and indexing

`scanner.ts` walks the library folders, reads changed files (`metadata.ts`, music-metadata) a few at a time, and writes
them in batched transactions through `indexer.ts`. Songs not seen in a scan are removed afterwards, and the album and
tag totals are brought up to date.

Removing a library folder (`folder-removal.ts`, ADR-12) marks it in `folders.removed_at`; every query that lists songs
then leaves its songs out. Its songs are deleted in the background a chunk at a time, pausing while a scan runs, and
the job carries on after a restart.

### 3.3 Editing

`edits.ts` runs one edit job at a time (tags, rename or undo), never during a scan. Files are written through
taglib-wasm (`tag-editor.ts`, ADR-5) via a temporary copy, recorded in the edit history, and re-read right away
(`reindexTracks`) so search shows the new values.

### 3.4 Online lookup

`lookup.ts` and `musicbrainz.ts` (ADR-8): off by default, called only when the user searches.

## 4. Local connection and security

The core is a web server on the user's computer, so it must not be reachable by other computers, other web pages or
other users' programs, and must not clash with other local web applications.

| Setup | Address and port | Protection |
|---|---|---|
| Desktop app | `127.0.0.1`, random port | Random token on every API call; Host check; no CORS; JSON-only requests; Content Security Policy |
| `npm run dev` | `127.0.0.1:4610` (core) and `localhost:5173` (Vite) | Host check; no token |
| Docker (testing) | published on `127.0.0.1:4610` only | Host check; no token; read-only by default |

- **No clashes with other local apps:** the desktop app picks a free port each time. It sets no cookies (cookies on
  `127.0.0.1` are shared between ports) and keeps the token in the window's session storage. Electron's storage is
  separate from the user's browsers. Development uses fixed ports, and Vite's 5173 is also the default of other Vite
  projects: Vite then moves to the next free port, while the core needs 4610 free.
- **Host check** (`MLA_LOCAL_ONLY`): requests addressed to any host name other than `127.0.0.1`, `localhost` or `[::1]`
  are refused. This blocks DNS rebinding, where a web page points its own domain at `127.0.0.1` to read local servers.
- **Token in URLs:** audio and covers pass the token as `?token=` because `<audio>` and `<img>` can't send headers.
  It stays on the local machine and request logging is off by default.

## 5. Performance

Target (NFR-4): several million songs, searches under ~300 ms, and no frozen moments (NFR-12).

### 5.1 Benchmark

`scripts/bench.ts` builds a synthetic library with the app's own indexer (no audio files) and times the main
operations. Use it before accepting a new sort, filter, join or database change:

```bash
npx tsx scripts/bench.ts --tracks 1000000 --db /path/to/scratch/bench-1m.db
```

The database is kept between runs (building 1M songs takes a few minutes); pass a new path to rebuild it. Timings
depend on how much of the database file the operating system keeps in its cache: on a busy computer the same search
can take ten times longer than on the run before. Compare runs made one after the other, and look for large
differences.

### 5.2 Baseline (2026-12-20, before the BL-23 changes)

Apple Silicon Mac, warm cache, 13 tags per song, 12 songs per album:

| Operation | 100k songs | 1M songs |
|---|---|---|
| Album and tag totals, recalculated after every scan **and every saved edit** | 0.95 s | 19–35 s |
| Search page with no text or filter | 30 ms | 1.3–2.2 s |
| Text search | 38 ms | 0.5–1 s |
| Text search, page 500 | 50 ms | 0.5 s |
| "Blank" count of a filter | 43 ms | 0.8 s |
| Values of the Artist filter | 6 ms | 250 ms |
| Genre filter; sorting by a tag column | 2–20 ms | 30–270 ms |

### 5.3 Plan (decided 2026-12-20, ADR-11)

Each step is measured with the benchmark and kept only if it helps:

1. **Totals only for what changed:** after an edit, recalculate only the albums and tag names of the edited songs.
2. **Counts in a separate request:** the first page of results comes back without waiting for the total, which
   follows in its own request. The full number is kept (no "10,000+"). Done: `search(..., counts: false)` returns
   the page with a `more` flag (one extra row is read to know), and `/api/search/counts` gives the totals.
   **Filter counts (FR-19):** when a filter is opened, `POST /api/tags/:key/values` counts its values among the songs
   of the current search, and `POST /api/tags/:key/blank` its Blank count, in a second request because it is slower.
   The filter's own selection is left out of the scope. The Folder filter's counts follow the search too
   (`POST /api/folder-tree`): the folder tree stays the same (from `dirs`) and the matching songs are counted per folder
   by reading the `tracks_dir` index in order, 0.1-0.2 s at 1M songs for any search, where SQLite's own plan took 4.7 s
   for a text found in 77,000 folders. Without search text or other filters, the counts still come from `dirs`.
3. **Database reads off the core's main thread:** a small pool of worker threads for searches, so they never wait for
   a scan or an edit, and outdated searches can be dropped. Done (see 3.1). On the 1M library, with nine slow requests
   running at once (Blank counts, counts, filter values), a tiny request waited up to 3–5 s with the reads on the main
   thread, and at most 4 ms with 2 workers; the nine took about as long in total. The slow part of a full recount (the
   tag-name count) runs in a worker too, and its albums are recounted in chunks, so a full rescan no longer stops the
   app for 17 s at the end.
4. **Long jobs in chunks:** full recalculations and folder removals split into smaller transactions.
   Done: normal scans now update the totals only for the songs they added, changed or removed, as edits do, and
   recount albums 2,000 at a time with a pause in between (every album of a 1M library: 5 s, no pause longer than
   137 ms). A full rescan still recalculates everything, which also corrects any drift; that recalculation itself went
   from 63 s to 17 s by reading the tags table in order (`NOT INDEXED`) instead of through an index. Removing a library
   folder ran in one transaction (44 s for 250,000 songs at 1M); since BL-31 (ADR-12) the folder is marked as removed,
   which hides its songs at once, and its songs are deleted in the background, 250 at a time (pauses of about 80 ms,
   80–100 s in all).
5. **SQLite settings:** `cache_size`, `mmap_size`, `PRAGMA optimize`.

**Query statistics (found while measuring step 5):** the app never ran `ANALYZE`, so SQLite had no statistics about
the data and guessed its query plans. On the 1M-song library, "text + filter, sorted by a tag" took 147 s per search
without statistics and 0.3 s with them. Sampled statistics (`analysis_limit`, used by `PRAGMA optimize`) are not
enough here: they make every tag name look rare, and text search took 11 s. So the full `ANALYZE` runs (about 2 s at
100,000 songs, 16–33 s at 1M):
- at the end of a scan, when there are no statistics yet or a tenth of the songs or more changed;
- when a database without statistics is opened, if it has up to 50,000 songs. Larger ones get estimated statistics
  instead (ADR-13): only the tags table's statistics changed any plan measured, and they are written from the
  tag-name totals in under 0.4 s at 1M songs, with the same plans as a full ANALYZE. The next scan replaces them. A
  full ANALYZE in the background was measured and not kept: it holds the write lock for 30–80 s at 1M songs (22 s for
  the largest index alone), and a write waiting more than 5 s fails;
- after a folder removal that took out a tenth of the songs or more: in full up to 50,000 songs, estimated above.

The read workers' connections load statistics when they open and, being read-only, can't reload them: they reopen
when the statistics version number in the settings changes (`read-worker.ts`).

Bigger cache and memory-map sizes made no measurable difference and were not kept.

## 6. Profiles (BL-18): where data is stored

**Decided (ADR-15): one shared database, songs seen by library folder.** Built in `profiles.ts`: each song belongs to
the deepest library folder that contains it; a profile sees its own library folders and the library folders inside
them, and searches leave out the other folders' songs with the condition described at the end of this section. The
comparison that led there follows. Profiles hold no personal or sensitive data (names, avatars, settings, playlists),
so strong isolation between them matters less than speed and simplicity.

| | One shared database | One database per profile |
|---|---|---|
| Shared folders | Scanned and stored once | Scanned and stored once per profile |
| Search speed | Every query limited to the profile's folders | Unchanged from today |
| Isolation | A query missing the profile condition shows another profile's data | Separate files |
| Deleting or moving a profile | Delete its rows | Delete or move its folder |
| Playlist sharing (BL-3), edit history (BL-20), keeping folders current (BL-19) | Everything in one place | Needs links between databases |
| An edit to a file other profiles also have | Seen by everyone at once | Other databases must be refreshed |
| Damage or corruption | Affects everyone | Limited to one profile |
| Schema updates | Once | Once per database |

**Avoiding duplicate scans** (options to discuss): the songs are scanned and stored once, in a library shared by all
profiles, and each profile only sees the songs in its own folders:

- **a) Song–profile links:** a table links each song (and album) to every profile whose folders contain it, updated
  when folders are added or removed and after scans. Fast to query (an indexed join), but it grows with songs ×
  profiles and must be kept in step.
- **b) A hidden folder filter:** every search applies the profile's folders as a filter that can't be removed, the way
  the folder filter already works (ADR-6, `dirs`). Nothing extra to keep in step, but each query pays for the filter.
  Album and filter-value counts must also be computed per profile instead of once.

Either way, profile data (settings, playlists, history) can live in the shared database with a profile column or in a
small database per profile.

**Chosen for now: option b**, measured on 2026-12-20 with `npx tsx scripts/bench.ts --tracks 1000000 --roots 4`: the
same searches, as the whole library and as a profile that sees 2 of the 4 library folders (500,000 songs), warm cache:

| Operation | Whole library | Profile (hidden folder filter) |
|---|---|---|
| Search page: first page / counts | 252 / 60 ms | 339 / 224 ms |
| Text search: first page / counts | 217 / 199 ms | 246 / 205 ms |
| Text search, page 500 | 335 ms | 289 ms |
| Genre = Jazz: first page / counts | 60 / 51 ms | 63 / 59 ms |
| Genre and year range; text + filter sorted by Mood | 131; 155 ms | 131; 134 ms |
| Mood values within Genre = Jazz | 148 ms | 193 ms |
| Blank count of Composer (alone / within Jazz) | 670 / 561 ms | 633 / 521 ms |
| **Songs sorted by a tag column (Composer)** | **1 ms** | **2,873 ms** |
| **Values of the Artist filter** | **62 ms** | **1,212 ms** |

Most searches cost about the same. Two are much slower, because they have a fast path for the whole library that any
limit on the songs turns off: sorting by a tag column (read in index order) and the values of a filter with nothing
else selected (one index range). Song–profile links (option a) limit the songs too, so they would not fix these two;
the fix is in those two queries (e.g. reading the tag index in order and skipping songs outside the profile's folders,
and keeping per-profile counts of filter values). To be done in BL-18; option a stays the fallback if more cases show
up.

**Fast paths when songs are left out by library folder (2026-12-21).** Removing a library folder (BL-31) already
leaves songs out the way a profile would: by library folder (`folders.id`), through `visibleSongsClause` in
`library.ts`. Measured at 1M songs with one of the 4 library folders left out:
- **Sorting by a tag column** keeps its fast path (the tag index read in order, skipping the songs left out): 3–27 ms.
  The 2.9 s above came from limiting the songs with the Folder filter's path ranges, which turns that path off.
- **The condition is a set of song ids** (`t.id NOT IN (SELECT id FROM tracks WHERE folder_id IN (…))`, built from the
  folder index) instead of a test of each song's folder, so queries can still be answered from indexes alone. The
  search page's counts: 5.1 s → 0.4 s; the Folder filter within a genre: 0.7 s → 0.3 s.
- **Filter values with nothing else selected** read the tag's values in index order and check each song against that
  set (`+g.track_id IN …`, so SQLite doesn't start from the songs and look up each one's tags): 5.2 s → 0.5 s.

So profiles (BL-18) should leave songs out by library folder, with the same condition (the set of the profile's songs,
or of the songs left out when that is smaller), not with the Folder filter's path ranges. The timings above were taken
with part of the database out of the disk cache (any query reading every song took about 4 s), so they are higher
than with a warm cache, before and after alike.

**Measured with profiles (2026-12-21, `b1m4.db`, 1M songs):** a profile seeing 2 of the 4 library folders against one
seeing all of them, the same reads in the same conditions (part of the database out of the disk cache again):

| Read | Whole library | Profile (2 of 4 folders) |
|---|---|---|
| Search page: first page / counts | 5,496 / 62 ms | 5,969 / 500 ms |
| Text "love7": first page / counts | 9,796 / 9,366 ms | 10,085 / 9,566 ms |
| Genre = Jazz: first page / counts | 69 / 51 ms | 290 / 189 ms |
| Songs sorted by Composer | 2 ms | 63 ms |
| Text + Jazz sorted by Mood | 4,939 ms | 5,238 ms |
| Values of the Artist filter / of Mood within Jazz | 66 / 220 ms | 432 / 158 ms |
| Blank count of Composer | 672 ms | 836 ms |
| Folder filter: library folders / within Jazz | 6 / 170 ms | 2 / 328 ms |

## 7. Code guidelines

- **Readable first:** code should be, within reason, easy for another developer to read and change. Prefer clear
  names, small functions with one job, and comments that explain *why*, over clever or very short code.
- **Split files by responsibility, not by length.** A file over about 400 lines gets a second look, not an automatic
  split. Split when:
  - it mixes separate jobs (e.g. a component that holds several panels, or general helpers inside a feature file);
  - a change to one part means reading or re-testing unrelated parts;
  - a piece is reused, or could be tested on its own.

  Keep a file whole when it covers one topic made of small, related functions: splitting it would scatter one thing
  across several files.
- **Logic out of components:** state and rules that can be tested without a browser go in plain modules with unit
  tests; components render and wire events.
- **Folders:** group files by feature once a folder holds more than a handful of related files. A component split
  into several files gets a folder of its own named after it (`table-editor/`, `song-table/`); screens are grouped by
  the part of the app they belong to (`components/search/`, `components/editing/`...). `src/core/` keeps the HTTP
  routes in `routes/`; its other modules stay at the top while they are few enough to scan at a glance.
- **Tests:** logic gets unit tests in `tests/` (vitest); what a person does on the screens gets an acceptance test in
  `e2e/` (Playwright). Acceptance tests find things the way a person or a screen reader does (role and name, see
  `e2e/ui.ts`), start from a fresh copy of the sample albums, and check the result where it lands (the file on disk,
  the saved setting after a reload).

## 8. Review (BL-23)

Decided 2026-12-20 (ADR-11). One commit per step:

| Step | Status |
|---|---|
| Docker test version reachable only from the same computer (security fix, separate PR) | done |
| This document | done |
| Benchmark script | done |
| Database: totals only for what changed | done: saving one song 19–35 s → 2 ms at 1M songs |
| Database: counts in a separate request; filter counts within the search | done |
| Database: reads in worker threads | done: a tiny request waited up to 3–5 s behind slow searches, now ≤ 4 ms |
| Database: long jobs in chunks | done: full totals 63 s → 17 s; scans update only what changed, in chunks (longest pause 137 ms at 1M); folder removal followed in BL-31 (44 s stop → pauses of about 80 ms) |
| Database: SQLite settings | done: cache and memory-map sizes gave nothing measurable (not kept); query statistics (ANALYZE) added: one search 147 s → 0.3 s at 1M |
| Split `server.ts` into route files by area | done: `server.ts` 760 → 105 lines, routes in `src/core/routes/` (35–146 lines each) |
| Split `TableEditor.tsx`; partly split `SongTable.tsx` and `edits.ts`; maybe `TagEditor.tsx` | done: `table-editor/` (851 → 483 + 286 + 188 + 58 lines); `song-table/` (508 → 332 + column menu + drag hook); `edits.ts` 500 → 443 (file helpers in `files.ts`); `TagEditor` 417 → 380 (`CoverEditor`) |
| Subfolders for code organization | done for the UI components (feature folders); `src/core/` has `routes/` and keeps the rest at the top |

**Files reviewed and kept whole:** `musicbrainz.ts` (one topic, small tested functions), `search.ts` (cohesive;
revisit after the database changes), `LookupDialog.tsx` (one flow; its logic is already in `lookup-model.ts`).

**Moved out of BL-23:** test coverage and UI acceptance tests (BL-30).
