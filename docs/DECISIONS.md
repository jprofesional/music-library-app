# Architecture decisions

## ADR-1 (2026-12-10): Desktop app with Electron + TypeScript
- **Core:** Node + TypeScript. It scans folders, reads all tags with `music-metadata`,
  stores them in SQLite with FTS5 full-text search (plus a trigram index for partial-word
  search), and serves search and audio streaming over a local connection.
- **Interface:** React + Vite + TypeScript. Playback uses the HTML5 audio of Electron's
  bundled Chromium, so codec support is the same on every platform.
- **Delivery:** Electron + electron-builder build installers for macOS, Windows and Linux.
- **Testing:** Docker runs the core headless, with the interface in a browser (Playwright).
- **Why not Tauri:** each OS provides a different web engine, so audio codec support
  differs between platforms, and it would add a second language (Rust). Tauri's lower
  memory use and faster scanning were judged less important. The scanner is kept as its
  own module so it could later be replaced by a faster native one.

## ADR-2 (2026-12-10): SQLite as the only database
- Uses Node's built-in `node:sqlite` (Node 24 / Electron 45 ship SQLite 3.51 with FTS5), so the app has
  **no native modules**: no per-platform rebuilds, same code path in tests, Docker and Electron.
- **Why:** it's embedded, so the app needs no separate database server, which suits a
  single-file installer. It's adequate up to ~10M tracks with these design choices:
  - write-ahead (WAL) mode, so searches never wait on a scan;
  - batched writes during scans;
  - pre-computed counts for the filter value lists.

## ADR-3 (2026-12-10): Internationalization with i18next
- **Libraries:** i18next + react-i18next, the de-facto standard for React, with CLDR plurals and Intl-based
  number and date formatting.
- **One JSON file per language** in `src/ui/public/locales/`. The UI fetches only the active language, and the
  Electron main process reads the same file for its native dialogs (`desktop` section).
- **Typed keys:** `t()` keys are type-checked against `en.json`.
- **Tests:** every language must have the same keys and placeholders as English, and all the plural forms it needs.
- **The server sends codes, not English text,** for user-visible errors and scan states; the UI translates them.
- **The language preference is stored in the app database** (`/api/settings/ui`), not in browser storage. The
  desktop app's local web origin (random port) changes on every launch, so browser storage would be lost. The
  player volume is stored there for the same reason.

## ADR-4 (2026-12-11): Windows installers stay NSIS and are signed through SignPath
- **Not MSI:** the download and SmartScreen warnings come from the missing signature, not from the `.exe` format,
  and electron-updater only auto-updates NSIS installers.
- **SignPath Foundation:** free code signing for open-source projects, run from the GitHub release workflow with
  manual approval of each release.
- **Two signing rounds** (app executable, then installer), because SignPath cannot sign inside an NSIS installer.
  The update metadata is recomputed after signing. Details in [CODE_SIGNING.md](CODE_SIGNING.md).
- **Status (2026-12-16): not active yet.** The project has not been accepted by SignPath Foundation, so releases are
  published unsigned; the signing steps stay in the workflow, switched off until it is set up.

## ADR-5 (2026-12-13): Metadata editing with taglib-wasm
- **Library:** [taglib-wasm](https://github.com/CharlesWiltgen/TagLib-Wasm), the TagLib C++ library compiled to
  WebAssembly. It writes every format the app plays (MP3, FLAC, Ogg, M4A, WAV, AIFF, WMA), including cover art and
  custom fields, with no native modules. Its JavaScript is MIT. The WebAssembly file is LGPL-2.1-or-later, which is
  allowed by NFR-1: it ships unmodified as a separate, replaceable file with its license (see
  [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)). It needs Node 24.23 or newer, which Electron 45 includes.
  Reading during scans stays with music-metadata, which is fast and already tested.
- **One field vocabulary for all formats:** TagLib's property names (`TITLE`, `ALBUMARTIST`, `TRACKNUMBER`, any custom
  name). TagLib maps them to ID3 frames, Vorbis comments or MP4 atoms, so the editor does not need per-format code.
- **Safe saves:** each file is copied to a hidden temporary file next to it, the copy is edited, then it replaces the
  original in one step (rename). A crash mid-save leaves the original untouched.
- **Undo instead of backups:** before a save the previous values (and the previous cover, when it changes) are stored
  in the database. Undo writes them back, but skips files that changed again since. The last 100 edits are kept.
- **Jobs:** saves, renames and undos run in the background with progress, like scans, and never at the same time as a
  scan. The changed files are re-read right away so the library is up to date without a scan.
- **Rename:** patterns are resolved from the library's tag values. Names are made safe on every system (no
  `\ / : * ? " < > |`), stay inside the song's library folder, and conflicts block only the affected files. Tracks
  keep their ID, so playlists are unaffected.
- **Online lookup:** sources implement a `TagSource` interface in the core; see ADR-8.

## ADR-6 (2026-12-15): Folder filter with a folder table kept up to date by the database
- **Matching songs:** a folder is matched by its path. "Inside this folder, subfolders included" is a range on the
  song's full path (`path >= folder + separator AND path < folder + next character`), which uses the existing unique
  index on paths, so it stays fast with millions of songs. Without subfolders, the song's folder must be the folder
  itself.
- **Folder list and counts:** a `dirs` table holds every folder that directly contains songs, with its song count.
  Database triggers on the tracks table keep it up to date on every insert, delete and rename, so scans, edits and
  renames need no extra code. Each song's folder is a generated column computed from its path and file name.
- **Tree:** the children of a folder, and the counts including subfolders, are computed from the `dirs` rows below it
  (far fewer rows than songs). Folders that only hold other folders (e.g. an artist folder with album folders)
  appear in the tree as well.
- **In the filter list:** the folder filter uses the reserved key `@folder` among the tag filters, so it can be
  ordered and hidden in Settings and is saved with the other filters. Real tags almost never use that name; one that did would not be offered as a filter.

## ADR-7 (2026-12-15): Color schemes with CSS variables
- **Schemes are sets of CSS variables** (background, panels, lines, text, secondary text, error colors, shadows) chosen
  by a `data-scheme` attribute on the page. With no attribute ("Follow the system") the CSS picks Light or Dark with the
  `prefers-color-scheme` media query, so the right colors show before any script runs.
- **Accent colors are computed, not hand-written per scheme:** the chosen color (preset or picker) is adjusted in
  lightness until it reaches 4.5:1 contrast as text on the scheme's background, and the text on accent-filled buttons
  is black or white, whichever contrasts more. Any color the user picks stays readable.
- **Custom scheme:** the user picks three colors (background, sections, borders); the rest is derived: text is
  near-white or near-black, whichever reads better on both background and sections; secondary text is the text color
  mixed toward the background only as far as 4.5:1 contrast allows; input and hover shades are the section color
  mixed slightly toward the text. Picking text colors directly was left out so the scheme can't become unreadable.
- **Desktop app:** before opening the window, the main process reads the setting from the core and sets Electron's
  `nativeTheme.themeSource` (system, light or dark) and the window's background color, so the title bar, menus,
  system dialogs and the first frame match. The UI tells the main process when the setting changes.
- **High contrast with "Follow the system":** the system's "increase contrast" setting (`prefers-contrast: more`)
  picks the high-contrast variant. Windows' forced colors mode is left to the browser engine, which replaces the
  colors itself.

## ADR-8 (2026-12-15): Online tag lookup through the core, MusicBrainz first
- **The core talks to the sources, not the UI.** The UI asks the core (`/api/lookup/*`), and the core checks the
  `onlineLookup` setting before every request. So the switch is enforced in one place, the page's content security
  policy stays `'self'` only, and the desktop app, the browser and Docker behave the same.
- **Sources are pluggable.** A `TagSource` has `searchReleases`, `getRelease` and optionally `getCover`, and returns tags
  with TagLib names. MusicBrainz (`src/core/musicbrainz.ts`) is the only one today. A source that needs a key (Discogs)
  would add a setting for it; the table and the review do not change. Release ids are limited to MusicBrainz ids in the
  API schema until a source with other ids is added.
- **MusicBrainz rules:** at most one request per second (a queue in the source), up to three retries after a
  503 (MusicBrainz sheds search load at busy times) waiting as long as its `Retry-After` asks, and a
  User-Agent with the app name, version and GitHub page, never anything about the user. The version comes from
  `package.json` at build time.
- **Matching runs on the user's computer:** the core pairs songs with tracks (disc and track number, then title
  similarity and length), so only the searched names and the release id are sent. The UI lets the user change pairs.
- **Suggestions are separate from edits.** The table keeps suggested values apart from unsaved edits, so they can be
  accepted or rejected per cell, selection or all at once; accepting turns them into ordinary edits with undo, and the
  save path is unchanged.
- **Covers:** the core downloads the 500 px front cover from the Cover Art Archive once, keeps the last 20 in memory,
  serves them to the UI for preview, and uses the same bytes when the table is saved. The table's save request names
  the release instead of carrying the image.
- **Tag names:** MusicBrainz ids use TagLib's names (`MUSICBRAINZ_TRACKID` for the recording id, `MUSICBRAINZ_ALBUMID`,
  `MUSICBRAINZ_RELEASETRACKID`...), which TagLib writes the way Picard does (UFID and TXXX frames in MP3). The year is
  written as the year only; the disc number only for multi-disc releases.

## ADR-9 (2026-12-15): Song list columns: one layout, sorted on the server, tags through indexes
- **One layout everywhere**, stored with the UI settings (`songColumns`, `songSort`, `albumSort`). Columns are
  built-in ids or `tag:<key>` for any tag; widths are pixels or automatic.
- **Where sorting happens:** the search page pages through results, so the core sorts (`songSort` in the search
  request, also used by Play all and Edit all in table). Album pages and playlists hold all their songs, so they sort
  in the page with the same rules (blanks last, numbers as numbers, first value of a tag).
- **Sorting by a tag:** a song's value is its first value of that tag: the number for numeric tags (`tag_keys.numeric`),
  else the text ignoring case. For the whole library the core reads an index in order (`tags_key_num`, and the new
  `tags_key_text` on short text values) instead of working out every song's value: about 10 ms instead of 1.2 s on a
  million songs. Filtered or searched lists use a per-song value, which is fast on smaller sets. Both give the same
  order, which a test checks. Text values over 120 characters (lyrics, long comments) are left out of the index to
  keep it small, and sort with the blanks.
- **Tag values to show** come from `POST /api/tracks/tag-values` for the songs on screen, so the search request and
  the album and playlist calls stay unchanged.
- **Date added:** schema version 4 adds `tracks.added_at` (set when a song is first scanned); songs already in the
  library take their folder's date. "Recently added" still exists, as the Date added column and in the albums menu.
- **Moving columns** uses mouse events (as in the table editor) rather than HTML drag and drop, so a click without
  movement still sorts and the drag works the same in every browser engine.

## ADR-10 (2026-12-16): Settings sections read from the page itself
- **The page is the source of truth:** each Settings card has an id (`settings-<name>`), and the sidebar list is read
  from the cards the page actually renders (a `MutationObserver` keeps it current). Conditions such as "desktop app
  only" or "editing on" live in one place, and titles follow the language switch with no extra code.
- **A small store** (`src/ui/settings-nav.ts`, `useSyncExternalStore`) connects the page and the sidebar, so neither
  the app context nor the Settings components change shape.
- **Section in view:** the last card whose top is within 80 px of the top of the scrolling area, or the last card once
  the page is scrolled to the end. A clicked section stays highlighted until the page moves, so a short section near
  the end, which can't reach the top, is still shown as the one chosen.

## ADR-11 (2026-12-20): Architecture review: keep the shape, fix the slow paths
From the review in backlog BL-23; details and measurements in [ARCHITECTURE.md](ARCHITECTURE.md).
- **Kept:** Electron with a separate core, the local HTTP API (it serves the Docker test version and keeps other
  clients possible), one SQLite database with `node:sqlite`.
- **Local connection:** listening only on `127.0.0.1`, plus a Host check by host name (any port), in every setup:
  desktop app, development and Docker. The Docker test version publishes its port on `127.0.0.1` only.
- **Database:** `node:sqlite` is synchronous, so a long query holds up every other request. A benchmark on a synthetic
  1M-song library found the album and tag totals recalculated for the whole library after every saved edit (19–35 s)
  and an exact count on every search (1–2 s). Changes, each measured with `scripts/bench.ts` and kept only if it helps:
  totals only for what changed; counts in a separate request (the full number is kept); searches in worker threads
  (WAL lets several readers work beside the writer); long jobs in chunks; SQLite cache settings.
- **Code:** readable code and files split by responsibility, not by length (guidelines in ARCHITECTURE.md);
  `server.ts` split into route files by area.
- **Why not more:** IPC instead of HTTP would lose the Docker test version and a later remote client for little gain;
  another database or runtime (BL-24) is not needed for the measured problems.

## ADR-12 (2026-12-21): Removing a library folder: mark it, then delete its songs in the background
From backlog BL-31. Deleting a 250,000-song folder in one transaction stopped the app for 44 s at 1M songs.
- **Soft delete at folder level:** `folders.removed_at` marks the folder. Every query that lists songs leaves out
  songs whose folder is marked (`visibleSongsClause` in `library.ts`), only while a removal is pending, so other
  queries keep their usual plans. Marking songs one by one was measured at 1.5 s for 250,000 songs and gives the same
  condition.
- **Hard delete in the background** (`folder-removal.ts`): 250 songs per transaction with the totals they leave,
  other requests in between, waiting while a scan runs; the folder's row last. Picks up again when the app starts.
- **Totals** (album song counts, tag-name counts) count every song in the database, so they include the hidden songs
  until each chunk is deleted; filter values and result counts come from the songs themselves and are right at once.
- **With profiles (BL-18):** a folder removed by one profile is not shown to it, and its songs are deleted only when
  no profile has the folder.
- **Not chosen:** chunks without a soft delete (songs would disappear a few at a time); the delete in a worker thread
  (SQLite has one writer, so saves would wait for the whole delete).

## ADR-13 (2026-12-21): Estimated query statistics until the next scan
From backlog BL-23. SQLite needs statistics (ANALYZE) to choose good plans: without them some searches took minutes at
1M songs. Libraries from earlier versions have none, and a full ANALYZE takes 30–80 s at 1M songs, holding the write
lock all along: a scan, an edit or a folder removal started meanwhile fails after waiting 5 s. Running it in the
background, in pieces (the largest takes 22 s) or through an automatic scan all have this problem or take longer.
- **Estimated statistics:** only the tags table's statistics changed any plan measured (2 of 28 queries; the others
  plan the same without statistics). They are written into `sqlite_stat1` from the tag-name totals the app keeps
  (`tag_keys`), which SQLite allows. Measured at 1M songs: under 0.4 s, and all 28 plans the same as with a full
  ANALYZE, whatever the one guessed number (songs per tag value, 1 to 10,000).
- **When:** when a library over 50,000 songs without statistics is opened (smaller ones still get a full ANALYZE, about
  1 s), and after a folder removal that took out a tenth of the songs or more. The next scan replaces estimates with a
  full ANALYZE.
- **Search workers:** a connection loads statistics only when it opens, and read-only ones can't reload them, so the
  read workers reopen their connection when a statistics version number in the settings changes. Before this, they
  kept planning without the statistics a scan had gathered until the app restarted.
- **Risk:** the measurements come from a uniform synthetic library; the estimate is the same average a full ANALYZE
  stores, and the next scan replaces it anyway.

## ADR-14 (2026-12-21): Coverage report and UI acceptance tests
From backlog BL-30. ADR-1 planned browser tests with Playwright; they are added now.
- **Coverage:** `@vitest/coverage-v8` (MIT), `npm run test:coverage`, summary by area on the CI run's page. A report,
  not a rule: a minimum or a "must not drop" check can come later, once the numbers have been followed for a while.
- **Acceptance tests:** `@playwright/test` (Apache-2.0), in `e2e/`. Browser tests start the built core on a fresh copy
  of the synthetic sample albums for each test (so they can edit files), in Playwright's Chromium; Electron tests start
  the desktop app with `--user-data-dir` pointing at a scratch folder. Never the user's library or app data.
- **Where:** every pull request on Linux; all three systems in the Release workflow, before publishing.
- **Not covered:** the system folder picker (a native dialog; folders are added by path instead), auto-update (off in
  development builds), online lookup (a network service; its unit tests use a stand-in for it).
- **Development only:** Playwright and its browser download are used in development and CI; nothing changes in the app,
  so PRIVACY.md is unchanged.

## ADR-15 (2026-12-21): Local user profiles in one database, songs seen by library folder
From backlog BL-18 (decided 2026-12-21; requirements FR-80 to FR-88).
- **One database:** the scanned songs, the profiles, their library folders (`profile_folders`), settings
  (`profile_settings`) and playlists (`playlists.profile_id`) are in the one SQLite file. Settings for the whole
  computer (automatic updates) stay in `settings`. Sharing playlists (BL-3), edit history (BL-20) and keeping other
  profiles' folders up to date (BL-19) then work in one place. The Windows uninstaller, which can't open the database,
  will run the app in a cleanup mode to delete only the profiles set to "delete".
- **Which songs a profile sees:** each song belongs to the deepest library folder that contains it, whichever profile
  added it; a profile sees its own library folders and every library folder inside them. Searches leave out the other
  folders' songs by folder id, the condition measured in ARCHITECTURE.md section 6, so the fast paths stay. A scan of
  an outer folder skips the library folders inside it; songs found under a newer, deeper folder move to it without
  being read again. A folder no profile has any more is removed in the background (ADR-12): its songs move to the
  library folder around it, keeping their playlist entries, or are deleted.
- **Measured** at 1M songs (`b1m4.db`), a profile seeing 2 of the 4 library folders against one seeing all of
  them: the search page's counts 62 → 500 ms, the Artist filter's values 66 → 432 ms, sorting by Composer 2 → 63 ms,
  a genre filter 69 → 290 ms; text searches and the rest within a few hundred milliseconds (part of the database was
  out of the disk cache, so the slowest reads took 5–10 s in both).
- **Requests:** each request acts for the profile of its session, set by the server (never taken from the request
  body). Each sign-in is a session of its own. Until signing in is built, the only working profile without a password
  is used, and a request without a profile is refused (`NO_PROFILE`).
- **Admin password:** in `admin-password.json` next to the library database, so deleting that file resets it; the
  default `admin` must be changed at the first admin sign-in. Passwords are hashed with scrypt (built into Node, about
  0.1 s per try); wrong passwords aren't slowed down for now.
- **Sessions** (step 2): a random token per sign-in, kept by the UI for its window or tab (`sessionStorage`) and sent
  in a header, or in the query of media URLs; kept in memory by the core, so they end when it stops. Changing profile
  reloads the page, which empties the play queue. The desktop window opens with the last signed-in profile's colors.
- **Built in four steps:** the core and database; signing in, the profile picker and passwords; the admin profile's
  screens (including changing and resetting passwords); profile data, "Delete my data" and the Windows uninstaller.
- **Admin screens** (step 3): add, rename, change the avatar, deactivate (its sessions end), reactivate, delete
  (settings and playlists go; library folders no other profile has are removed in the background) and set or remove a
  working profile's password. A fresh install starts with one unnamed working profile, like an upgrade, rather than
  with the admin sign-in (confirmed 2026-12-21): a single person never has to deal with the admin profile.
- **Profile data** (step 4): "Delete my data now" deletes the profile; "Delete all data now" empties the database back
  to a fresh install (then `VACUUM`, so the old data doesn't linger in the file) and resets the admin password. The UI
  asks first and counts down 60 seconds from a deadline, so a slow or hidden window doesn't stretch it. The Windows
  uninstaller (`build/uninstaller.nsh`) runs the app with `--uninstall-cleanup` before removing its files, unless it is
  an update; the app reads the choices from the database (`profile-data.ts`), asks in native dialogs, deletes, and
  removes the whole data folder when nothing is left. Its own Chromium files go to a temporary folder meanwhile, so they
  don't put the data folder back. Its code is a separate file, loaded only then.
- **Kept small:** avatars from a built-in set (12 icons × 6 colors, pictures are BL-33); no automatic sign-out; the play queue belongs to the window, and play
  history is left for a later item; deactivated profiles keep their data until it is measured.

## ADR-16 (2026-12-23): Excluding filter values, and an "In an album" filter
From backlog BL-32 (decided 2026-12-23; requirements FR-89 and FR-90).
- **In the request:** a filter can carry `exclude` (values or folders), `excludeBlank` and `excludeRange` next to what it
  includes. The included part is OR-ed as before; every exclusion is AND-ed as "not in" a set of song ids.
- **"In an album"** uses the reserved key `@inalbum` among the filters, like `@folder` (ADR-6), with one value, `in` or
  `out`. A song is in an album when it has an album in the database, which is when its Album tag isn't empty. Database
  version 7 adds the filter to the ones profiles had already picked; it changes no table.
- **Speed:** exclusions usually leave most of the library, so the plans that suit a few songs are slow: SQLite started
  from the songs left and looked up each one's tags. Searches with only such filters (no text, nothing included) now
  read the tag index in order and check each song against the set, as for a profile's hidden folders (ADR-15). At 1M
  songs: the Artist filter's values with one genre excluded 7.1 s → 0.5 s, songs with a composer sorted by it 7.8 s →
  0.5 s, songs not in an album sorted by a tag 7.0 s → 0.02 s. With nearly every song excluded, sorting by a tag takes
  1.1 s. First pages take 0.2–1.4 s and counts 0.2–1.3 s; the slowest is excluding Blank for a tag every song has.

## ADR-17 (2026-12-23): Locks kept in the music files
From backlog BL-10 (decided 2026-12-23, being built; requirements FR-91 to FR-96).
- **A tag in the file, the only place a lock is kept.** The lock moves with the file and is the same for every profile
  and computer using it. The library database only holds a copy, read by the scan like any other tag, for the padlocks
  and the filter. It names no person, since files can be shared.
- **The file decides:** right before each change the app reads the lock from the file, because the library can be out of
  date (another computer locked the song and this one hasn't scanned yet). Tag edits already read the file first;
  renames need one extra read. A file that can't be read at that moment is not renamed, since it might be locked.
- **Its own tag, not a normal custom tag:** the editors and custom tag management (BL-29) don't show or change it. The
  scan recognises it under the name each format gives it (`TXXX:...`, `----:com.apple.iTunes:...`). The tag is
  `MUSICLIBRARY_LOCKED` with the value `1`; any value counts as locked. After locking or unlocking, the file is read
  again to be sure it was kept. Database version 9 adds `tracks.locked` for the library's copy.
- **Not in the edit history:** unlocking is how a lock is undone, and an undo never changes a locked song.
- **Files are replaced as in any edit** (ADR-5): a temporary copy takes the original's name, so no second copy stays.
  Two computers changing the same song before their drive syncs can still make the drive's own program keep a
  "conflicted copy", as with any edit today.
- **Cost:** each lock or unlock rewrites the file, and many cloud drives upload it whole. Hence the size shown before a
  large lock, and locking in the same save as an edit.
- **Rejected:** locks only in the database, the operating system's read-only mark, and both kinds together (see BL-10).
