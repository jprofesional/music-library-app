# Backlog

Features to discuss and possibly add. An item here is an idea, not a commitment. Once an item is agreed, it moves into
[REQUIREMENTS.md](REQUIREMENTS.md) (with an FR/NFR number), and its design choices go into
[DECISIONS.md](DECISIONS.md).

**Status values:** `idea` (not discussed yet) · `discussing` · `accepted` (moved to the requirements) · `rejected`
(kept here with the reason) · `merged` (combined into another item, kept here for reference).

| ID | Feature | Status | Depends on |
|---|---|---|---|
| [BL-0](#bl-0-proof-of-concept-poc) | Proof of concept (PoC): what the app has outside the other items | accepted (built in 0.1.0 and 1.0.0) | – |
| [BL-1](#bl-1-user-management-login-and-logout) | User management (login / logout) | merged into BL-18 | – |
| [BL-2](#bl-2-metadata-editor-for-mp3-and-other-music-files) | Metadata editor for MP3 and other music files | accepted (FR-40 to FR-49) | – |
| [BL-3](#bl-3-playlist-sharing-with-other-users) | Playlist sharing with other users | idea | BL-18 |
| [BL-4](#bl-4-bulk-tag-editing-in-a-table-with-online-lookup) | Bulk tag editing in a table, with online lookup | accepted (FR-50 to FR-59) | BL-2 |
| [BL-5](#bl-5-customizable-song-list) | Customizable song list | accepted (FR-65 to FR-69) | – |
| [BL-6](#bl-6-filter-by-folder-or-location) | Filter by folder or location | accepted (FR-18) | – |
| [BL-7](#bl-7-keep-moved-or-renamed-files-in-playlists) | Keep moved or renamed files in playlists | idea (low priority) | – |
| [BL-8](#bl-8-color-scheme-setting) | Color scheme setting | accepted (FR-60 to FR-64) | – |
| [BL-9](#bl-9-settings-sections-in-the-sidebar) | Settings sections in the sidebar | accepted (FR-70 to FR-72) | – |
| [BL-10](#bl-10-lock-music-against-accidental-edits) | Lock music against accidental edits | accepted, being built (FR-91 to FR-96, ADR-17) | – |
| [BL-11](#bl-11-show-whether-music-is-local-or-in-an-online-drive) | Show whether music is local or in an online drive | idea | – |
| [BL-12](#bl-12-download-files) | Download files | idea | BL-11 (maybe) |
| [BL-13](#bl-13-show-new-songs) | Show new songs (banner or recommendations) | idea | – |
| [BL-14](#bl-14-special-filters-christmas-language) | Special filters (Christmas, language…) | idea | – |
| [BL-15](#bl-15-user-profiles-with-their-own-settings) | User profiles with their own settings | merged into BL-18 | – |
| [BL-16](#bl-16-mobile) | Mobile | idea (low priority) | – |
| [BL-17](#bl-17-review-licenses) | Review licenses | idea | – |
| [BL-18](#bl-18-local-user-profiles) | Local user profiles | accepted, done (FR-80 to FR-88, NFR-7, ADR-15); the Windows uninstaller to be tried on Windows | – |
| [BL-19](#bl-19-keep-other-profiles-folders-up-to-date) | Keep other profiles' folders up to date | idea | BL-18 |
| [BL-20](#bl-20-edit-history-with-several-profiles) | Edit history with several profiles | idea | BL-18 |
| [BL-21](#bl-21-about-section) | About section | idea | – |
| [BL-22](#bl-22-languages-of-the-app) | Languages of the app | English and Spanish: accepted (FR-30 to FR-32) · new languages: idea | – |
| [BL-23](#bl-23-review-the-apps-architecture) | Review the app's architecture | accepted, done (NFR-4, NFR-12, NFR-13, FR-19, ADR-11, ADR-13) | – |
| [BL-24](#bl-24-evaluate-bun) | Evaluate Bun | rejected for now | – |
| [BL-25](#bl-25-instructions-for-using-the-app) | Instructions for using the app | idea | – |
| [BL-26](#bl-26-accessibility-options) | Accessibility options | idea | – |
| [BL-27](#bl-27-advanced-player-mode) | Advanced player mode | idea | – |
| [BL-28](#bl-28-connections-with-radio-station-software) | Connections with radio station software (investigate) | idea | – |
| [BL-29](#bl-29-manage-custom-tags-create-rename-delete) | Manage custom tags (create, rename, delete) | idea | BL-10 |
| [BL-30](#bl-30-test-coverage-and-ui-acceptance-tests) | Test coverage and UI acceptance tests | accepted, done (NFR-14, ADR-14) | – |
| [BL-31](#bl-31-remove-library-folders-without-stopping-the-app) | Remove library folders without stopping the app | accepted (FR-6, ADR-12) | – |
| [BL-32](#bl-32-more-ways-to-filter-songs-in-an-album-or-not-and-excluding-values) | More ways to filter: songs in an album or not, and excluding values | accepted, done (FR-89, FR-90, ADR-16) | – |
| [BL-33](#bl-33-pictures-as-profile-avatars) | Pictures as profile avatars | idea | BL-18 |
| [BL-34](#bl-34-switch-to-turn-off-all-editing) | Switch to turn off all editing | idea | – |

---

## BL-0: Proof of concept (PoC)

**Status:** accepted, built in 0.1.0 and 1.0.0 · **Added:** 2026-12-18

Everything the app has that isn't part of another item of this backlog: the first version that proved the idea (0.1.0,
11 December 2026) and the pieces added since without their own item. Details are in the requirements; this list only
points to them.

**Library and scanning** (FR-1 to FR-6):
- A library made of one or more folders, added and removed in Settings.
- **Scan library,** incremental or full. It reads the file name, the folder and every tag, including custom ID3 `TXXX`
  frames, comments and lyrics. Unplugged drives are skipped, not wiped; files that can't be read keep their tags and
  are tried again on the next scan.
- Online folders through the provider's own sync folder (Google Drive for desktop, OneDrive; rclone on Linux).
- MP3 first, plus the other formats of FR-5.

**Search and filters** (FR-10 to FR-17):
- One search box over file names, folders and every tag value (ignores accents and case, matches word beginnings).
- Filters for any tag, chosen in Settings: pick values, or a range for numbers. Results as albums, songs or both.
- Albums grouped by Album and Album Artist (FR-15).
- Filter values sorted by count or name (FR-16), and a **Blank** option for songs without the tag (FR-17).

**Playback** (FR-20 to FR-22): play, pause, stop, previous and next, seek, volume; a play queue that can be reordered;
playlists kept in the app's database.

**Updates** (FR-33, NFR-10): automatic updates on Windows and Linux (AppImage), with a switch in Settings to turn them
off.

**Design:** one window with the menu on the left (search, settings, playlists), the player bar at the bottom, the play
queue panel, the song details panel, and album grids and album pages. Color schemes came later (BL-8).

**Platform and principles** (non-functional requirements):
- Desktop app for macOS, Windows and Linux, with installers that need nothing else (NFR-2): `.dmg`, `.exe`, AppImage
  and `.deb`. Built with Electron, TypeScript and SQLite (ADR-1, ADR-2).
- Free and open-source under the MIT license (NFR-1); the TagLib notice in
  [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
- Privacy: no telemetry or data collection (NFR-11, [PRIVACY.md](../PRIVACY.md)).
- Built for large libraries, up to millions of songs (NFR-4).
- Music files change only when the user edits them (NFR-5).
- Single user, no login (NFR-7), to be replaced by BL-18.
- Code signing planned but not active yet (NFR-9, ADR-4, [CODE_SIGNING.md](CODE_SIGNING.md)).
- Docker only for testing (NFR-3, NFR-8).

**Project and releases:**
- Source on GitHub, with a protected `main` branch: every change goes through a pull request, checked by CI.
- Releases built by GitHub Actions when a version tag is pushed: installers for the three systems in a draft
  release, release notes taken from [CHANGELOG.md](../CHANGELOG.md), artifact attestations to verify downloads, and
  an automatic retry when no macOS build machine is available.
- Dependency updates by Dependabot.
- Documentation: the README (installing, uninstalling, verifying a download, releasing),
  [PRIVACY.md](../PRIVACY.md), [TRANSLATING.md](TRANSLATING.md), [CODE_SIGNING.md](CODE_SIGNING.md),
  [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md), the requirements and the design decisions.
- Automated tests, and sample music (`sample-music/`) for trying the app.

**Languages:** English and Spanish, see BL-22.

---

## BL-1: User management (login and logout)

**Status:** merged into [BL-18](#bl-18-local-user-profiles) on 2026-12-18 · **Added:** 2026-12-11

> **Merged:** BL-1 and BL-15 were combined into BL-18, local user profiles. The text below is kept as it was, for
> reference; the answers to its questions are in BL-18.

Several people use the same library, each with their own account, playlists and settings, and they can log in and
log out.

**Affects:** "Multi-user / sharing" is out of scope in the requirements (section 4). NFR-7 (single user, no login, but
designed so authentication can be added later) would be replaced.

**Questions to discuss:**
- **Where do the users come from?** Several people on one computer, or several devices using one shared library? The
  second needs the app to run as a network server (a NAS or home server, which NFR-4 says is not the main target yet),
  and that changes the security model. Today the core only accepts connections from the same computer.
- **Accounts:** local accounts stored in the app's database, or sign-in through an existing service? A local-only
  design keeps the privacy promise (no data leaves the computer). An outside service would need a privacy policy
  update.
- **Roles:** is an administrator needed (manages folders, scans, users) separate from regular listeners?
- **What is per user:** playlists, settings (language, volume, filters), play queue? And what is shared: the library
  and the scans?
- **Password handling:** passwords stored only as slow hashes (e.g. scrypt/Argon2), sessions that expire, rate limits
  on login, and a way to reset a forgotten password with no email server.
- **Single-user installs:** can the login be skipped when there is only one user, so today's experience stays the
  same?

---

## BL-2: Metadata editor for MP3 and other music files

**Status:** accepted, see FR-40 to FR-49 in the requirements and ADR-5 · **Added:** 2026-12-11 · **Decided:** 2026-12-13

Decisions: all formats (via taglib-wasm), single and batch editing, undo history instead of file backups, cover art,
custom fields and renaming files from tags in the first version. Online lookup (e.g. MusicBrainz) comes later; the
editor is prepared for it (FR-49).

Edit the tags of one or many files from the app (artist, album, genre, year, cover art, custom fields), and write the
changes into the files.

**Affects:** "Tag editing" is out of scope in the requirements (section 4: handled by other tools). NFR-5 (the app never
modifies music files) would need to change, at least for files the user chooses to edit.

**Questions to discuss:**
- **Formats:** MP3 (ID3v2.3 / v2.4) first? Then FLAC/Ogg (Vorbis comments), M4A/AAC (MP4 atoms), others? Each format
  needs a tag writer. The current library only reads tags.
- **Scope:** one file at a time, or batch editing across many files (e.g. fix an album's artist in one step)? Batch
  editing is the main reason to edit tags inside a library app.
- **Safety:**
  - Back up the files or keep an undo history?
  - What happens with read-only files, cloud folders that are not fully downloaded, or files on a disconnected
    drive?
  - What if a file changes while it is being edited?
- **Extra features:** cover art (add, replace, remove), renaming files from their tags, looking up tags from online
  databases (e.g. MusicBrainz). An online lookup is a network connection, so it would need to be optional and
  described in the privacy policy.
- **Re-scan:** after a save, the edited files are re-read so search and filters show the new values right away.

---

## BL-3: Playlist sharing with other users

**Status:** idea · **Added:** 2026-12-11 · **Depends on:** BL-18 (was BL-1) · **Raised again:** 2026-12-18

Users can share a playlist with other users, either read-only or so the others can also edit it.

**Affects:** "Multi-user / sharing" is out of scope in the requirements (section 4).

**Questions to discuss:**
- **Who are "other users"?** Other profiles in the same install (BL-18), or people outside the app? Sharing
  outside the app needs a sharing service or file exchange, so it would affect the privacy policy.
- **Permissions:** view only, or edit as well? Can the people it is shared with re-share it?
- **Export / import as a simpler start:** save a playlist as an M3U/M3U8 file and open one in the app. This works
  between any two installs without accounts. Paths are matched by tags or relative paths when the libraries differ.
- **Missing songs:** what does the other user see for songs that are not in their library?
- **Different folder structures (2026-12-18):** a shared playlist can't rely on absolute paths. Even with an exact copy
  of the same library, a song at `D:\Music\Artist\Album\01 Song.mp3` on a Windows computer is at
  `/Users/name/Music/Artist/Album/01 Song.mp3` on a Mac: a different start of the path and different separators. A shared
  playlist needs to describe each song in a way that works on any install: for example its path relative to a library
  folder, together with tags (artist, title, album, track, length) and, when present, MusicBrainz IDs, to find the song
  when the relative path doesn't match. How songs are matched, and what happens when several match, is part of
  this item.

**First ideas (2026-12-18), to discuss when this item starts:**
- Playlists shared between the profiles of one install (BL-18) are kept in a common local folder that the admin
  profile sets up. Sharing with people on other computers may need a shared online folder (each install stays
  unaware of the others; only the files are shared).
- Songs in folders the other profile doesn't have still appear in the playlist, marked as unavailable. How
  "unavailable" looks is part of this item.

---

## BL-4: Bulk tag editing in a table, with online lookup

**Status:** accepted, see FR-50 to FR-59 (all three steps built and merged; the lookup extras below added
2026-12-15) · **Added:** 2026-12-14 · **Depends on:** BL-2

The tag editor (BL-2) works well for one song, or for giving many songs the same value. It doesn't help when every song
needs its own value: fixing an album's track numbers, cleaning up dozens of titles, tidying a messy import. A
spreadsheet-style view shows the songs as rows and tags as columns, and values are edited in the cells.

**Agreed shape:**
- **Opening it:** from a selection, an album or the current search results ("Edit in table"), so it always works on a
  known set of songs. Same limit as the editor (5,000 files per edit).
- **Columns:** file name (read-only) plus the tag editor's default tags from Settings. Columns can be added or removed,
  and any tag can be a column.
- **Editing:** type in the cells. Changed cells are highlighted and nothing is written until **Save**. One save is
  one entry in the edit history, so it can be undone in one step.
- **Bulk helpers:** fill down / apply a value to the selected cells, copy and paste blocks of cells from and to a
  spreadsheet, find and replace in a column, auto-number tracks.
- **Speed:** values are read from the files (tested at well under 1 ms per file), so the table shows exactly what will
  be saved, and only the visible rows are drawn. A save only writes the cells that were changed.
- **Not in the table:** cover art and long texts (lyrics, comments). They stay in the tag editor, which can be opened
  from any row.
- **Online lookup (FR-49) goes here:** pick the rows (usually one album), look up the release and pick the right match.
  The suggested values then appear as unsaved edits next to the current ones, to accept or reject per cell, per column
  or all at once. Saving works as for any other edit. The lookup comes after the table.

**Order:** (1) table with cell editing, save and undo; (2) fill down, paste, find and replace, auto-number; (3) online
lookup.

**Online lookup, agreed 2026-12-15:**
- **Sources:** MusicBrainz for tags and the Cover Art Archive for covers. Both are free and need no account or key.
  MusicBrainz allows one request per second. The app identifies itself by name, version and GitHub page, never by
  any personal detail. Sources plug in through the `TagSource` interface, so others (Discogs with a personal token,
  fingerprinting with AcoustID) can be added later without changing the table.
- **Off by default:** a switch in Settings turns it on. The first lookup shows a one-time notice of what is sent:
  the artist, album and titles of the selected songs. `PRIVACY.md` is updated before release.
- **Choosing the release:** results show title, artist, year, country, format and track count, so editions can be
  told apart. Songs are matched to tracks by disc and track number, then by title and length. A wrong match can be
  fixed before the values are filled in.
- **Tags filled:** Title, Artist, Album, Album Artist, Year (the year only, not the full date), Track #, Disc #, and
  Label and Genre when known. MusicBrainz IDs (release, recording, artist) are also suggested, so they can be
  rejected per column like any other value.
- **Covers:** the release's front cover is offered as a suggestion. The table learns to save covers for this.
- **Several albums:** each album in the selection is looked up in turn, and all results go into the same review.
- **Single songs:** a "Find tags online" button in the single-song tag editor (added 2026-12-15). A song with no
  album can be found by its title, which lists the releases it appears on.
- **Telling editions apart:** results also show catalog numbers and the barcode (added 2026-12-15).

**Questions still open:** keyboard shortcuts beyond the usual spreadsheet ones; whether to show the file's folder as a
column; how values with several entries look in a cell (today they are joined with ";").

---

## BL-5: Customizable song list

**Status:** accepted, see FR-65 to FR-69 in the requirements and ADR-9 · **Added:** 2026-12-14 · **Decided:** 2026-12-15

Let the user customize the song list on the search page (the main view): which columns appear, in what order and how
wide, and possibly sorting by clicking a column header. Separate from BL-4: this is about browsing, not editing.

**Questions to discuss:**
- **Columns:** any tag as a column (like BL-4), or a fixed set to pick from? Should file name, folder, format,
  bitrate, duration and date added be offered too?
- **Order and width:** drag to reorder and resize? A "reset to default" option.
- **Sorting:** click a header to sort by that column, replacing or adding to the current "Sort by" menu? Sorting by
  any tag must stay fast with millions of songs (NFR-4), which may need extra indexes.
- **Where it applies:** only the search page, or also album pages and playlists, each with its own layout?
- **Where it's set:** directly in the list (a column menu), in Settings, or both.

**Decided (2026-12-15):**
- **Columns:** any tag can be a column, like in the table editor, plus file information (file name, folder, format,
  bitrate) and Date added.
- **Order and width:** drag headers to move columns, drag their edges to resize, and a column menu (right-click or ⋯)
  to show, hide and reorder them, with Reset to default.
- **Sorting:** clicking a header sorts and replaces the "Sort by" menu for songs; the Albums section keeps a small sort
  menu of its own. Sorting by any tag stays fast with a million songs (indexes).
- **Where it applies:** one layout for the search page, album pages and playlists (album pages leave out Album).

## BL-6: Filter by folder or location

**Status:** accepted, see FR-18 in the requirements and ADR-6 · **Added:** 2026-12-14 · **Decided:** 2026-12-15

Decisions: a folder tree with the library folders at the top, plus a search box that finds folders at any depth;
several folders can be picked (OR-ed); an "Include subfolders" option, on by default; song counts per folder; the
filter can be hidden or moved in Settings like the tag filters, and is shown first by default.

A new filter next to the tag filters that narrows the results to songs inside a chosen folder (and its subfolders), or
to one location: a library folder, for example a local disk versus a Google Drive folder. Like the tag filters, it
combines with the search text and the other filters.

**Questions to discuss:**
- **Shape:** a flat list of library folders, a folder tree to drill into, or both?
- **Subfolders:** does choosing a folder always include its subfolders, or is that an option?
- **Several values:** can more than one folder be selected at once (OR-ed, like tag values)?
- **Counts and sorting:** show the number of songs per folder and reuse the filter sorting (FR-16)?
- **Speed:** filtering by path prefix must stay fast with millions of songs (NFR-4), which may need an index or a
  folder table filled during the scan.

## BL-7: Keep moved or renamed files in playlists

**Status:** idea · **Priority:** low · **Added:** 2026-12-14

> **Note:** low priority. It only affects files moved or renamed outside the app (renames done with the app's own
> rename feature already keep the song).

When a file is moved or renamed outside the app (in Finder, Explorer, or another tagger), the next scan sees a new song
at the new place and removes the old one. The song gets a new identity, so it disappears from every playlist that had
it, and its edit history no longer points to it. Found while checking the scans on 2026-12-14: after moving one file,
its playlist was left empty.

**Possible approach:** during a scan, match each removed file with an added file that looks like the same song (same
size and tags, or same audio fingerprint) and keep the old song's identity, updating only its path.

**Questions to discuss:**
- **Matching:** is size plus tags reliable enough, or should it use a hash of the audio data (ignoring tags), which
  costs a full read of the file?
- **Moves between library folders:** should a file moved from one library folder to another also keep its identity?
- **Ambiguity:** what to do when several removed files match one added file (e.g. duplicates)?

## BL-8: Color scheme setting

**Status:** accepted, see FR-60 to FR-64 in the requirements and ADR-7 · **Added:** 2026-12-15 · **Decided:** 2026-12-15

A section in Settings to choose the app's color scheme. Today the app has a single dark theme.

**Built so far (2026-12-15, to test):** Follow the system (default), Light, Dark, High contrast dark and High contrast
light; accent color presets plus a color picker for any accent, adjusted per scheme so text stays readable; the
desktop window's title bar and menus follow the choice. After a first test: a Custom scheme with chosen background,
section and border colors (text colors worked out to stay readable), and a Restore default button (Follow the system +
Blue).

**Decided (2026-12-15):** closed as built. Text colors in the Custom scheme stay automatic (worked out to stay
readable); letting the user pick them can be reopened later if needed.

**Questions to discuss:**
- **Choices:** Dark, Light and "Follow the system" (the default), or also extra themes or an accent color?
- **Switching:** applied at once, without restarting, like the language switch.
- **Scope:** the whole window, including the native title bar and menus where the system allows it.
- **Accessibility:** a high-contrast option, and text contrast checked in every scheme.

## BL-9: Settings sections in the sidebar

**Status:** accepted, see FR-70 to FR-72 in the requirements and ADR-10 · **Added:** 2026-12-15 · **Decided:** 2026-12-16

The Settings page keeps growing (Language, Appearance, Library folders, Scanning, Updates, Search filters, Tag editor),
and reaching a section means scrolling through the others. In the left menu, below **Settings**, list the Settings
sections so any of them can be reached with one click. The list is shown only while the Settings view is open; in the
other views the menu stays as it is today.

**Questions to discuss:**
- **Behaviour:** clicking a section scrolls to it on the same page, or shows only that section (one page per section)?
- **Current section:** should the list highlight the section in view while scrolling?
- **Order and names:** the same order and titles as on the page? Sections that don't apply (e.g. Updates outside the
  desktop app, Tag editor when editing is off) would be left out of the list too.
- **Keyboard and screen readers:** the list as a sub-navigation of Settings, reachable with Tab and announced as such.
- **Small windows:** what happens when the sidebar is collapsed or the window is narrow?

**Decided (2026-12-16):** clicking scrolls to the section on the same page; the section in view is highlighted and
follows the scroll; same order and titles as the page, leaving out sections that aren't shown; the list is always
shown while Settings is open (the playlists below keep their own scrolling).

## BL-10: Lock music against accidental edits

**Status:** accepted, being built (FR-91 to FR-96, ADR-17) · **Added:** 2026-12-16

**Steps:**
1. **The lock itself** (built 2026-12-24): written to and read from the files, respected by every change, and picked up
   by scans. Nothing in the app shows it yet.
2. **Locking in the app:** lock and unlock songs, albums and folders, the warning before a large lock, the padlocks, and
   the question when a change includes locked songs. Released together with step 1.
3. **Finding and saving:** the "Locked" filter, padlocks in the Folder filter, and "Save and lock".

**Decided** (2026-12-23):
- **Where the lock is kept:** in a tag inside the music file, and nowhere else. It moves with the file, and everyone
  who uses the same files (a shared or online drive) sees the same lock, whatever their profile or computer. It
  doesn't say who locked the song.
- **What it protects against:** mistakes made in this app. Other programs ignore it, and so do versions of the app
  released before it. Other computers see a lock after the drive syncs and their app scans; the app also checks the
  file itself right before changing it.
- **Write access:** locking and unlocking need write access to the file, like any edit.
- **What can be locked:** songs, albums and folders (with their subfolders). Locking an album or a folder locks the
  songs in it at that moment; songs added later start unlocked.
- **Upload cost:** locking changes the files, so a cloud drive may upload them again. Before a large lock the app shows
  the number of songs and their total size, and explains this in simple terms. **Save and lock** saves an edit and its
  lock together, in one upload. Locking must never leave duplicates of the songs.
- **Changes that include locked songs** (edit, rename or undo): the app asks first: leave the locked songs out, unlock
  them and change them too, or cancel. When unlocking, a "Lock them again afterwards" checkbox, ticked by default,
  keeps them locked, still in one save.
- **Unlocking:** click the padlock and confirm. No password.
- **Where locks show:** a padlock in song lists and song details; on albums, a padlock when every song is locked and
  "8 of 12 locked" when only some are; a padlock on folders whose songs are all locked, in the Folder filter; and a
  "Locked" filter.
- **Locked songs changed by another program:** the library shows the new tags as usual, without a warning.
- **"Allow editing" switch in Settings:** an item of its own, BL-34.

Protect music that is already tidied up from **your own mistakes**: a bulk edit in the table editor, a find and
replace, lookup suggestions or a rename pattern that reaches songs it shouldn't. A lock marks a song as finished.

**What exists today:** editing can be turned off for a whole installation with `MLA_READ_ONLY=1` (FR-48); files the
operating system marks as read-only are neither edited nor renamed (FR-47, since 2026-12-23); and the edit history
undoes any save or rename. An accident found weeks later is hard to spot in the history, though, and undoing it can
also undo later changes that were wanted.

**Checked** (2026-12-24): the lock is kept and read back in MP3, FLAC, WAV, AIFF, M4A, Ogg Vorbis, Opus and WMA, and
the other tags and the cover stay the same.

**To settle while building:**
- An edit takes at most 5,000 songs today; locking a large folder needs more than that, with progress and a way to stop.
- What counts as a large lock (number of songs or total size).
- Counting locked songs per folder and album must stay fast with a million songs (NFR-4): measure it first.

**Rejected options:**
- **The operating system's lock on the files** (Finder Locked, Windows read-only, Linux permissions): it would protect
  against other programs, which is not needed, but behaves differently on each system and is handled inconsistently by
  sync apps such as Google Drive and OneDrive.
- **Locks kept only in the app's database** (the first proposal, 2026-12-16): other computers using the same files
  wouldn't see them, and a file moved outside the app would lose its lock (as in BL-7).
- **Both kinds of lock,** with the database one for files that can't be written: the app can't change those anyway.

## BL-11: Show whether music is local or in an online drive

**Status:** idea · **Added:** 2026-12-18

Show, for each song, album and library folder, whether its files are on this computer or in an online drive (Google
Drive, OneDrive, iCloud, Dropbox, rclone), and whether they are downloaded right now or only kept online until opened.
Online files can be slow to play or edit, and fail when there is no connection (FR-4).

**Questions to discuss:**
- **What to show:** only "local" versus "online drive", or also "downloaded" versus "online only"? The second can
  change at any time without the app knowing, so it may need checking when a song is shown or played.
- **How to tell:** by where the library folder is (e.g. `~/Library/CloudStorage` on macOS, the Google Drive drive on
  Windows), and by the marks the systems put on files kept online (to be checked on each system). rclone mounts may
  not be recognisable at all.
- **Where it shows:** an icon in the song list (a column, like BL-5), on album cards, in the folder filter (BL-6). A
  filter "Downloaded only" to build a list that plays without a connection?
- **Speed:** checking millions of files must not slow down scans or the song list (NFR-4).

## BL-12: Download files

**Status:** idea · **Added:** 2026-12-18 · **Depends on:** BL-11 (maybe)

An option to download files. What "download" means is the first thing to agree.

**Questions to discuss:**
- **Which meaning:**
  1. make songs in an online drive available offline (ask the drive to keep a copy on this computer), which goes with
     BL-11;
  2. copy songs, an album or a playlist to another folder, a USB stick or a phone ("export");
  3. download music from the internet, which is out of scope (the app only works with the user's own files).
- **For 1:** each drive does this in its own way (e.g. "Available offline" in Google Drive, "Always keep on this
  device" in OneDrive). Can the app ask for it, or only open the file once so it gets downloaded?
- **For 2:** keep the folder structure or flatten it; rename files from their tags (reusing the rename patterns);
  write an M3U playlist next to the copies (see BL-3).

## BL-13: Show new songs

**Status:** idea · **Added:** 2026-12-18

Make songs added to the library easy to notice: a banner after a scan ("48 new songs"), a "Recently added" section, or
recommendations.

**Questions to discuss:**
- **What is "new":** added since the last scan, since the app was last opened, or in the last N days? The library
  already keeps a Date added for every song (FR-65 to FR-69 use it as a column).
- **Shape:** a banner that can be closed, a "Recently added" entry in the left menu (like a playlist that fills
  itself), or both.
- **Recommendations:** computed only from the library and the play history on this computer, never with an online
  service (NFR-11). For example "albums you haven't played", "more from this artist". Is that wanted, or only new
  songs?
- **First scan:** after the first scan every song is new, so the banner should stay quiet then.

## BL-14: Special filters (Christmas, language…)

**Status:** idea · **Added:** 2026-12-18

Filters for groups of songs that no single tag describes well: Christmas music, songs in a given language, and
others the user defines.

**Questions to discuss:**
- **Saved filters:** a search plus filters saved under a name ("Christmas" = genre Christmas, or "christmas" / "navidad"
  in the title or album), shown in the left menu like smart playlists. Is that enough, or are built-in ones wanted?
- **Language:** files can carry a language tag (ID3 `TLAN`, `LANGUAGE` in other formats) but it is often empty. Fill it
  with the table editor, the online lookup (MusicBrainz knows the language of many releases), or guess it from the
  titles? A guess could be wrong and would need to be shown as one.
- **Seasonal:** should a Christmas filter be suggested in December, or hidden from shuffle the rest of the year?
- **Manual groups:** if no tag fits, add the user's own labels to songs (kept in the app's database or written as a tag
  in the files)?

## BL-15: User profiles with their own settings

**Status:** merged into [BL-18](#bl-18-local-user-profiles) on 2026-12-18 · **Added:** 2026-12-18

> **Merged:** BL-1 and BL-15 were combined into BL-18, local user profiles. The text below is kept as it was, for
> reference; the answers to its questions are in BL-18.

Several people on the same computer each have a profile with their own settings (language, color scheme, song list
columns, filters, volume) and possibly their own playlists and play history. A lighter version of BL-1: profiles to
switch between, without accounts or passwords.

**Questions to discuss:**
- **Relation to BL-1:** is this a first step towards BL-1, or does it replace it? BL-1 is on hold, so this choice may
  wait for the same clarification.
- **What is per profile:** only settings, or playlists, play history and play queue too? The library folders and scans
  are shared.
- **Switching:** a profile picker at start-up, or a menu in the sidebar? The last used profile opens by default, so a
  single person sees no change.
- **Privacy between profiles:** with no passwords, anyone can open any profile; enough for a family, not for
  separating people who need privacy (that is BL-1).

## BL-16: Mobile

**Status:** idea · **Priority:** low · **Added:** 2026-12-18

Use the library from a phone or tablet.

**Questions to discuss:**
- **Which way:**
  1. the desktop app (or a home server) serves the web interface to phones on the same network, with a layout for
     small screens; this needs the core to accept connections from other devices, which changes the security model
     (see NFR-4);
  2. a phone app that controls playback on the computer (a remote control);
  3. a full phone app with its own copy of the music, which is a different product.
- **Where the music plays:** on the phone, or on the computer?
- **Profiles (2026-12-18):** every install of the app has its own profiles (BL-18), unrelated to those of any other
  install: a phone app would have its own.
- **Store fees and signing:** app stores charge for developer accounts (Apple yearly), which conflicts with keeping
  the project free (NFR-1); a web interface avoids that.

## BL-17: Review licenses

**Status:** idea · **Added:** 2026-12-18

Check that the app and everything it ships comply with their licenses, and that NFR-1 (free and open-source, all
dependencies included) still holds.

**Questions to discuss:**
- **Scope:** every package that ships inside the installers (not only direct dependencies), plus Electron and
  Chromium's own notices, fonts and icons, and the sample music in `sample-music/`.
- **How:** a license report from the installed packages, checked against a list of allowed licenses, possibly run in
  CI so a new dependency with an unexpected license is caught.
- **Notices:** is [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) (today it covers TagLib) enough, or should the app
  show the licenses (e.g. in an About window) and the installers include a full notices file?
- **The app's own license:** MIT today. Keep it?

## BL-18: Local user profiles

**Status:** accepted and done, see FR-80 to FR-88 in the requirements and ADR-15 (the Windows uninstaller still to be
tried on a Windows PC) · **Added:** 2026-12-18 · **Design agreed:** 2026-12-18 · **Decided:** 2026-12-21 ·
**Done:** 2026-12-21 · **Merges:** BL-1 and BL-15

**Decided (2026-12-21):**
- **Storage:** one database for the songs, the profiles and their folders, settings and playlists. The Windows
  uninstaller runs the app in a cleanup mode to delete only the profiles set to "delete".
- **Nested folders:** each song belongs to the deepest library folder that contains it; a profile sees its folders and
  the library folders inside them, by folder id (keeps the fast paths). Removing a folder inside another profile's
  moves its songs to that folder, with their playlist entries.
- **Default admin password:** the first admin sign-in asks for a new password. Changing it, and resetting a lost one,
  are part of the admin screens.
- **The rest:** each sign-in is a session of its own; the play queue belongs to the window (emptied when the profile
  changes) and play history is left for a later item; a Sign out button and no automatic sign-out; avatars from a
  built-in set; the same profiles in the Docker test version; deactivated profiles keep their data for now; the admin
  password in a file of its own, deleted to reset it.
- **Steps:** (1) core and database, done 2026-12-21; (2) signing in, profile picker and passwords, done 2026-12-21;
  (3) the admin profile's screens, done 2026-12-21; (4) profile data, "Delete my data" and the Windows uninstaller,
  done 2026-12-21.

**Decided for step 2 (2026-12-21):**
- **Scope:** step 2 also has the admin side of the core (its sign-in, the password file, the first password change,
  and creating profiles through the API), so the picker can be tested; step 3 builds the admin screens on it.
- **Window colors at start-up:** those of the last working profile that signed in; the picker uses them too.
- **Restarting the app:** sessions end; each start signs in again, except the only profile without a password,
  signed in automatically.
- **Wrong passwords:** no delay or lock for now; to be added later if needed.
- **Reset file:** `admin-password.json`, next to the library database in the app's data folder (README).

**Decided for step 3 (2026-12-21):**
- **Avatars:** 12 built-in music icons, each on one of 6 colors; pictures are BL-33.
- **Name and avatar:** changed by the profile itself (Settings → Profile) and by the admin.
- **Automatic updates:** in every profile's Settings, as before, and in the admin's "This computer" section too.
- **Start-up settings of the admin:** only the language before signing in (the last profile's, or a fixed one).
- **Fresh install:** it starts with one working profile without a name or password, signed in automatically, as an
  upgrade does, instead of with the admin sign-in; the admin is asked to add a profile only when none is left.
  Confirmed 2026-12-21 (FR-83).

**Decided for step 4 (2026-12-21):**
- **"Delete my data now"** deletes the profile itself (as the admin's Delete does) and goes back to the picker.
- **"Delete all data now"** (admin) goes back to a fresh install: every profile, playlist and setting, the scanned
  songs and the admin password.
- **Both ask for confirmation**, then count down 60 seconds, which can be cancelled; "Delete now" skips the wait.
- **At uninstall the admin's choice comes first:** "delete" deletes everything, "keep" keeps everything; with "ask"
  (the default) each profile's own choice applies, asking only about those set to "ask", and the whole data folder goes
  when every profile's data is deleted.
- **Windows uninstaller:** built and tested here as far as a Mac allows (the clean-up mode, with `--silent`); to be
  tried on a Windows PC before the next release, including its dialogs.

Several people use the app on the same computer, each in their own profile with their own settings, library folders
and playlists. An admin profile manages the profiles and the settings that belong to the whole computer.

**Ground rules:**
- **Local:** profiles belong to one install of the app on one computer. There is no online server and no account
  anywhere else. Each install is unaware of any other: an install on another computer, a phone or a tablet has its
  own profiles, unrelated to these.
- **Only inside the app:** profiles and passwords control what can be done in the app. They don't restrict what anyone
  does with the files outside it.
- **No encryption:** profiles hold no personal or sensitive data, so a password protects access to a profile, not
  the data on the disk.
- **When accepted,** this replaces NFR-7 (single user, no login) and the "Multi-user" line of the out-of-scope section.

**Admin profile:**
- Created automatically on install. It can't be deleted; its password and avatar can be changed.
- Its password is mandatory. On a fresh install it is `admin`, and it can be changed at any time while signed in as
  admin.
- It only manages profiles and the computer's settings: create, deactivate, reactivate and delete working profiles;
  reset a working profile's password; updates, start-up behaviour, and the profile picker's language until one is
  chosen. It has no access to the library, playback, playlists or editing.

**Working profiles:**
- Everything in the app except managing profiles.
- Password optional but recommended when the profile is created. Passwords are stored only as slow hashes, and
  repeated wrong passwords add a growing delay. A forgotten password is reset by the admin.
- Each has its own settings, all of them except the computer's: language, color scheme, song list columns, filters,
  tag editor fields, online lookup, and its **library folders**. Also its own playlists, play queue and play history.

**Starting the app:**
- **Fresh install:** ~~sign in to the admin profile (password `admin`). If there are no working profiles yet, the
  admin is asked to create one.~~ Changed on 2026-12-21 (step 3): a fresh install starts with one working profile
  without a name or password, signed in automatically, like an upgrade; the admin is asked to add one only when none
  is left.
- **Upgrading** from a version without profiles: the current settings, folders and playlists become a first working
  profile with no password, and the admin profile is created with the default password.
- **Profile picker:** lists the working profiles; deactivated ones appear but can't be selected. A link signs in to
  the admin profile. The picker is skipped when there is exactly one active working profile and it has no password;
  "Manage profiles" in the sidebar then leads to the admin sign-in.
- Switching profiles doesn't need a restart.

**Deactivating and deleting** (admin only, whether or not the profile has a password):
- A deactivated profile keeps everything (settings, playlists, history, folders) until it is reactivated or deleted.
  Once profiles are built, the disk space a profile uses will be measured, and that decides whether deactivated
  profiles keep their data (see the open questions).
- Deleting a profile removes its data. Scanned songs that no remaining profile's folders cover are removed too.

**Scanned songs:**
- Stored once, whichever profiles use them. A profile sees every song under its library folders, so nested folders
  (one profile has `Music`, another `Music/Rock`) share the same songs. A song under no profile's folders is removed.
- Only the signed-in working profile's folders are scanned, including a scan when it signs in. Other profiles' folders
  wait until those profiles sign in (keeping them up to date in the background is BL-19).
- Changes to files are shared: a tag edit by one profile is seen by every profile that has that folder.
- **Edit history** is not changed by this item; how it should work with several profiles is BL-20.
- **Locks** (BL-10) are the same for every profile.

**Profile data and uninstalling:**
- Each working profile's Settings shows where its data is stored (read only), a choice for its data when the app is
  uninstalled (ask, keep or delete), and a "Delete my data now" button that works on every system. The admin profile
  has the same for the whole app (every profile and the scanned songs).
- The Windows uninstaller follows each profile's choice and asks only about profiles set to "ask". A profile set to
  "delete" loses its data while one set to "keep" keeps it. It never asks or deletes during an auto-update.
- On macOS (the app is moved to the Trash, so nothing runs) and Linux, the "delete now" buttons and the docs cover it.
  To be revised if needed.

**Lost admin password:** deleting a specific file in the app's data folder resets it (which file, and where, is
decided when building it). The next launch requires
signing in to the admin profile and setting a new password. Working profiles aren't affected. Only someone who can
reach the computer account's files can do it.

**Out of scope:** keeping other profiles' folders up to date (BL-19); edit history with several profiles (BL-20);
sharing playlists between profiles and how unavailable songs look (BL-3).

**From BL-31:** removing a folder marks it as removed and its songs are deleted in the background. With profiles, a
folder removed from one profile's settings is only hidden for that profile; its songs are deleted only when no profile
has the folder any more. The songs a profile doesn't see should be left out by library folder, the way a folder being
removed is, which keeps the fast paths of ARCHITECTURE.md section 6 (not with the Folder filter's path ranges).

**Questions still open:**
- **Deactivated profiles' data:** keep it, or remove it after some time? Decided once the disk space a profile uses is
  known.

## BL-19: Keep other profiles' folders up to date

**Status:** idea · **Added:** 2026-12-18 · **Depends on:** BL-18

With profiles (BL-18), only the signed-in profile's folders are scanned. A light background process could also keep
the other profiles' folders up to date, so their libraries are current when they sign in.

**Questions to discuss:**
- **Not getting in the way:** low priority, paused while the signed-in profile scans, plays or edits.
- **When:** while the app is open only, or also when it's idle or in the tray?
- **Deactivated profiles:** are their folders kept up to date too?

## BL-20: Edit history with several profiles

**Status:** idea · **Added:** 2026-12-18 · **Depends on:** BL-18

Today there is one edit history for the whole library. With profiles (BL-18), files are shared, so one profile's edit
is seen by every profile that has the file. How the history and undo should work then is not decided.

**Questions to discuss:**
- **Whose history:** one per profile, one shared by all, or no history across profiles at all?
- **Undo after someone else's edit:** if another profile changed a file after this edit, undoing would overwrite that
  change. Warn, skip the file or ask?
- **Deleted profiles:** what happens to their history entries?

## BL-21: About section

**Status:** idea · **Added:** 2026-12-18

A place in the app that says what it is: name, version, license, where the source code is, and where to get help.
Today the version only appears in Settings → Updates, and only in the desktop app. The app has no menu of its own, so
the desktop app shows Electron's default menu (on macOS it includes an "About" item; to be checked what else it shows
on each system).

**Questions to discuss:**
- **Where:** a section in Settings (and in the Settings list of the left menu, BL-9), an item in the left menu, the
  "About" item of the macOS app menu, a Help menu on Windows and Linux, or several of these?
- **What it shows:**
  - name, version, and a link to what's new in it ([CHANGELOG.md](../CHANGELOG.md));
  - license (MIT), the [third-party notices](THIRD_PARTY_NOTICES.md) and the open-source components (see BL-17);
  - links to the source code, the privacy policy, and where to report a problem (GitHub issues);
  - credits, including translators (BL-22).
- **Extras:** a "Check for updates" button, and where the app keeps its data (which BL-18 also shows per profile).
- **Profiles (BL-18):** available from the profile picker and the admin profile too, or only in working profiles?
- **Test version in Docker:** the same section in the browser version?

## BL-22: Languages of the app

**Status:** English and Spanish accepted and built (FR-30 to FR-32, ADR-3) · new languages: idea · **Added:**
2026-12-18

The interface is translated with one file per language, and the language can be changed in Settings without
restarting (see [TRANSLATING.md](TRANSLATING.md)).

**Done:** English and Spanish, since the first version (0.1.0). "System default" follows the operating system and falls
back to English.

**Languages to add** (more can be added to this list later):
- Valencian
- Catalan
- Galician
- Basque
- French
- Portuguese
- Italian
- German

**Questions to discuss:**
- **Valencian and Catalan:** standards treat them as one language (code `ca`), with Valencian as a variant
  (`ca-valencia`). Two full translations, or Valencian kept as a small file with only the words that differ? Either
  way needs a small change: today the app only looks at the first part of a system language code (`ca-ES-valencia`
  becomes `ca`), and the guide expects two-letter file names.
- **Portuguese:** European, Brazilian or both?
- **Who translates:** volunteers who speak the language, a machine translation checked by a native speaker, or both?
  The app has several hundred texts, and every new feature adds more. How are new texts kept translated in every
  language?
- **What gets translated:** only the app, or also the installers, the README, the privacy policy, the changelog and the
  release notes?
- **System default:** many Galician, Basque, Catalan and Valencian speakers use a Spanish system. Fall back to Spanish
  rather than English when the system language isn't available, or only use the language chosen in Settings?
- **Order:** finish one language at a time, or start all of them together?

## BL-23: Review the app's architecture

**Status:** accepted and done, see NFR-4, NFR-12, NFR-13 and FR-19 in the requirements, ADR-11, ADR-13 and
[ARCHITECTURE.md](ARCHITECTURE.md) · **Added:** 2026-12-19 · **Decided:** 2026-12-20 · **Done:** 2026-12-21

**Left for later** (noted in ARCHITECTURE.md), all done since: removing a library folder still runs in one transaction
(BL-31); databases over 50,000 songs without statistics get them only at their next scan (estimated statistics,
ADR-13); the Folder filter's counts are not scoped to the search yet (FR-19); for profiles (BL-18), sorting by a tag
column and unscoped filter values need their own fast path (for songs left out by library folder, ARCHITECTURE.md
section 6).

**Decided (2026-12-21), statistics for large libraries without them:** of a full ANALYZE in the background, in
pieces, an automatic scan or a note asking for a scan, none was quick enough without blocking writes (a full ANALYZE
holds the write lock for 30–80 s at 1M songs, and a write waiting more than 5 s fails). Instead the app writes
estimated statistics from its tag totals when it opens such a library (under 0.4 s at 1M songs) and replaces them
with a full ANALYZE at the next scan; see NFR-4 and ADR-13.


**Decided (2026-12-20):** the review found the details in [ARCHITECTURE.md](ARCHITECTURE.md) (section 8 tracks the
steps). One commit per step; each change is measured and kept only if it helps.
- **Architecture document:** `docs/ARCHITECTURE.md`, with the code guidelines (readable code; split files by
  responsibility, not length).
- **Local connection:** kept. Desktop app found safe; the Docker test version was published on every network
  interface and is now reachable only from the same computer (a separate security fix); the Host check is on in
  development too.
- **Database:** a benchmark script; totals updated only for what changed; result counts in a separate request (the full
  number is kept); searches in worker threads; long jobs in chunks; SQLite settings. Filter counts (FR-19): counted
  within the current search each time a filter is opened, Blank included, with a greyed loading symbol until the new
  numbers arrive.
- **Files:** split `server.ts` by area and `TableEditor.tsx`; partly split `SongTable.tsx` and `edits.ts`; maybe
  `TagEditor.tsx`; keep `musicbrainz.ts`, `search.ts` and `LookupDialog.tsx` whole. Consider subfolders.
- **Profiles (BL-18):** compared in the document. Profiles hold no sensitive data. Shared folders are scanned once:
  one shared library, each profile seeing its own folders through a hidden folder filter (option b), measured with
  the benchmark; song–profile links (option a) only if the measurements call for it. Final decision in BL-18.
- **Tests:** coverage and UI acceptance tests moved to BL-30.
- **Bun:** not now (BL-24).

The app grew quickly from the proof of concept (BL-0) to many features. Before larger items such as profiles (BL-18)
or mobile (BL-16), review how it is built and decide whether parts of it should change. The outcome may well be
"keep it as it is"; any change that is agreed gets an ADR in [DECISIONS.md](DECISIONS.md).

Today: an Electron app whose main process starts a Node core in a utility process. The core is a Fastify API over
SQLite (`node:sqlite`, FTS5) with the scanner, tag editing (taglib-wasm) and online lookup; the React UI talks to it
over HTTP on `127.0.0.1`. The same core runs headless in Docker for testing (NFR-3).

**Questions to discuss:**
- **Goals of the review:** what prompts it? Speed with millions of songs (NFR-4), start-up time, memory use, ease of
  adding features, testability, or getting ready for profiles and mobile?
- **Core and UI split:** keep the local HTTP API, or talk over Electron IPC? The HTTP API is what makes the Docker
  test version and a possible mobile or remote client work; is it locked down enough (only `127.0.0.1`, no other
  local program able to use it)?
- **Core layout:** are the modules in `src/core/` split along clear lines (database, scanning, tags, lookup, API), or
  are there large files and tangled dependencies to sort out?
- **Database:** one SQLite file with migrations (`SCHEMA_Vn`) is enough so far. Does it still fit profiles (BL-18
  asks: one database or a folder per profile) and very large libraries?
- **Background work:** scanning and bulk edits run in the core process. Should heavy work move to worker threads so
  the API stays responsive?
- **UI state:** how state is kept and refreshed in the React UI, and whether it holds up as screens are added.
- **How deep:** a written review with findings and proposals first, then separate items for each change?

## BL-24: Evaluate Bun

**Status:** rejected for now · **Added:** 2026-12-19 · **Decided:** 2026-12-20

> **Decided (2026-12-20): not now.** The desktop app always runs its core on the Node that ships inside Electron, so
> Bun can't replace it there. Using Bun only for the Docker test version would mean supporting two runtimes, and as
> package manager, test runner or bundler the gains would be small next to npm, vitest, esbuild and Vite. Raise it
> again if Electron officially ships with Bun, or when an alternative to Electron is evaluated (e.g. in BL-23). The
> text below is kept as it was, for reference.

[Bun](https://bun.sh) is a JavaScript runtime, package manager, bundler and test runner in one tool. Check whether
using it, for all or part of the project, would help, and what it would cost.

**Questions to discuss:**
- **Where it could be used:**
  - as the **package manager** instead of npm (faster installs; a different lockfile);
  - as the **test runner** instead of vitest, or to run vitest faster;
  - as the **bundler** instead of esbuild and Vite;
  - as the **runtime for the core**. The desktop app always runs the core on the Node that ships inside Electron, so
    Bun could only run the core in the Docker test version, or in a design without Electron. That means two runtimes
    to support, or a bigger change (BL-23).
- **Compatibility:** the core uses `node:sqlite` (Bun has its own `bun:sqlite`), Electron's utility process, Fastify,
  taglib-wasm and music-metadata. Does each work under Bun, and do Windows, macOS and Linux all behave the same?
- **What is gained:** measure, don't assume: install time in CI, test time, build time, and for the core start-up,
  scan speed and query speed on a large synthetic library (NFR-4).
- **What it costs:** another tool for contributors to install, CI and release workflow changes, Dependabot support,
  and how mature and well maintained Bun is compared with Node and npm.
- **Licenses (BL-17):** Bun's license and those of anything it would bring in.

## BL-25: Instructions for using the app

**Status:** idea · **Added:** 2026-12-19

The [README](../README.md) explains how to install, build and test the app, but there are no instructions for people
who use it: adding music folders, searching and filtering, playing, playlists, editing tags (single songs, the table
editor, online lookup), undoing edits and the settings.

**Questions to discuss:**
- **Where:** a user guide in the repository (e.g. `docs/USER_GUIDE.md`), a page on a project website, help inside the
  app (a Help section or page, linked from the About section, BL-21), or several of these?
- **Inside the app:** short hints where they are needed (tooltips, empty states such as "no music folders yet",
  a first-run tour), or only a link to the guide? Help inside the app must work offline and send nothing (the app
  makes no network connections that are not turned on, see [PRIVACY.md](../PRIVACY.md)).
- **What it covers:** a quick start, then a section per feature? Also troubleshooting (a scan that misses files,
  read-only files, the warnings shown for unsigned installers) and where the app keeps its data.
- **Pictures:** screenshots or short recordings? They go out of date as the app changes, and need one set per
  language and maybe per color scheme (BL-8).
- **Languages:** English and Spanish like the app, and later the languages of BL-22?
- **Keeping it current:** every change users notice already gets a CHANGELOG line; should it also update the guide in
  the same change?

## BL-26: Accessibility options

**Status:** idea · **Added:** 2026-12-20

Make sure everyone can use the app, including people who use a screen reader, only a keyboard, large text or high
contrast, and add settings where the system's own options are not enough. Some pieces are already in other items:
high contrast in the color schemes (BL-8) and keyboard access to the Settings sections (BL-9).

**Questions to discuss:**
- **Target:** follow a standard such as WCAG 2.2 level AA, and check it with automated tests (e.g. axe) plus manual
  checks with VoiceOver (macOS), NVDA or Narrator (Windows) and Orca (Linux)?
- **Settings to add:** text size or zoom, reduced motion, a high-contrast scheme, larger click targets, always-visible
  keyboard focus? Which ones should simply follow the operating system's settings?
- **Keyboard:** every action reachable without a mouse (song list, filters, table editor, player, drag-and-drop
  alternatives for reordering the queue and columns), and keyboard shortcuts that can be listed and maybe changed.
- **Screen readers:** announcements for the current song, scan progress, saved edits and errors; labels for icon
  buttons; the song list and table editor read as tables.
- **Colour:** nothing shown by colour alone (changed cells, lookup suggestions, locks in BL-10), and colour-blind-safe
  presets for the accent colour.
- **Review first:** an audit of today's app to list the problems, before new options are chosen?

## BL-27: Advanced player mode

**Status:** idea · **Added:** 2026-12-20

Today the player plays, pauses and stops, with a play queue (FR-20 to FR-22). An advanced mode would add features for
people who want more control over playback, while the simple player stays the default.

**Questions to discuss:**
- **Who it is for:** careful listening at home, DJs, radio presenters (see BL-28)? The answer decides the features.
- **Features to consider:**
  - gapless playback and crossfade between songs;
  - volume levelling with ReplayGain tags (by song or by album), and an equalizer;
  - a waveform or seek bar with cue points, A-B loop, playback speed;
  - a second audio output to pre-listen ("cue") on headphones while the main output plays;
  - shuffle and repeat modes, "stop after this song", play history;
  - choosing the audio output device, and exclusive or bit-perfect output.
- **What is possible:** the UI plays songs with a plain HTML audio element. Crossfade, levelling and an equalizer
  can be built with Web Audio; some features (bit-perfect output, some devices, certain formats) may need native code,
  which affects ADR-1 and BL-23.
- **How it is switched on:** a setting, a separate "advanced" view of the player, or features turned on one by one?
- **Tags it may write:** ReplayGain values or cue points saved in the files, or kept only in the app's database
  (files change only when the user saves, NFR-5)?

## BL-28: Connections with radio station software

**Status:** idea (to investigate) · **Added:** 2026-12-20

Find out whether the app could work alongside radio station software (playout and automation systems such as RadioDJ,
Rivendell, mAirList, ZaraRadio, or streaming servers such as AzuraCast and Icecast), and what would be useful. This item
is a study first; anything to build gets its own item.

**Questions to discuss:**
- **Which programs:** which ones are used by the people this is for, and on which systems? Free and open-source ones
  first (NFR-1)?
- **What kind of connection:**
  - preparing music: tagging and cleaning files that the playout software then reads (does it need special tags, such
    as intro/outro times, cue points, categories, energy or tempo?);
  - exchanging playlists and logs (M3U, XML or the program's own format), both ways;
  - reading the playout program's database or library, to search and tag what it plays;
  - "now playing" information, or controlling the playout software from the app.
- **Privacy and security:** any network connection is off by default, explained in [PRIVACY.md](../PRIVACY.md) and
  approved first. Writing into another program's database or files needs strong safeguards (BL-10).
- **Formats and licenses:** are the programs' file formats and databases documented and free to use (BL-17)?
- **Related:** advanced player features for presenters (BL-27), shared playlists (BL-3).

## BL-29: Manage custom tags (create, rename, delete)

**Status:** idea · **Added:** 2026-12-20 · **Depends on:** BL-10

> **How it fits with BL-10** (2026-12-23): the two stay separate items, with BL-10 built first. The lock is a tag in the
> file that only the lock feature changes: it isn't listed as a custom tag here, and can't be renamed, deleted or edited
> as one. Renaming or deleting a tag treats locked songs like any other edit. BL-10's way of changing many files at
> once can be reused.
>
> **Found while testing:** the scanner lists the same custom tag under a different name in each format: `TXXX:NAME` in
> MP3, WAV and AIFF, `NAME` in FLAC, `----:com.apple.iTunes:NAME` in M4A. A filter on one finds only some of the songs,
> so this item has to treat them as one tag first.

Today every tag in the files is read and searchable (FR-3, FR-13), and any field of a song can be edited, custom ones
included (FR-42). What is missing is a place to manage custom tags as a whole: see which ones exist in the library and
create, rename or delete them across many songs at once.

**Questions to discuss:**
- **What a custom tag is:** a field written in the files (ID3 `TXXX`, a Vorbis comment, an MP4 freeform atom), a value
  kept only in the app's database (e.g. personal ratings or categories that never touch the files), or both?
- **The operations:**
  - **list:** every custom tag in the library, with the number of songs that have it;
  - **create:** define a new tag, maybe with a type (text, number, date, yes/no, a fixed list of values) and a
    translated display name, so it can be a filter, a column (FR-65) and a field in the editors;
  - **rename:** change a tag's name in every file that has it (e.g. `MOOD` to `Mood`, or merging two spellings);
  - **delete:** remove the tag from every file, or only hide it in the app.
- **Safety:** renaming or deleting can change thousands of files. A preview with the number of files, the edit history
  and undo (FR-45), respecting locks (BL-10) and read-only files.
- **Formats:** how a custom name is written in each format, and what happens with names a format can't store.
- **Speed:** listing tags and changing them across millions of songs (NFR-4).
- **Where:** a section in Settings, or a tag manager page of its own?

## BL-30: Test coverage and UI acceptance tests

**Status:** accepted and done, see NFR-14 in the requirements and ADR-14 · **Added:** 2026-12-20 (moved out of
BL-23) · **Decided:** 2026-12-21 · **Done:** 2026-12-21

**Decided (2026-12-21):**
- **Coverage:** `@vitest/coverage-v8` and `npm run test:coverage`; the summary by area goes on the CI run's summary
  page. A report only, no minimum for now.
- **UI acceptance tests:** Playwright (`npm run test:e2e`, folder `e2e/`). Most run in Chromium against the core on a
  fresh copy of the synthetic sample albums for each test; a few start the real Electron app with a scratch data
  folder (start-up, its core, single instance). The system folder picker can't be driven, so folders are added by path.
- **Where:** on Linux for every pull request (Electron under a virtual display); on Linux, macOS and Windows in the
  Release workflow before publishing.
- **First scenarios:** search and filters (with the scoped counts and the Folder filter), playback, editing tags and
  undoing the edit (checked in the files), adding and removing a library folder, language and color scheme.

At the start, the unit tests covered about 94 % of the core's lines, 13 % of the UI's (its logic modules; the screens
are what the acceptance tests drive) and none of the Electron main process.

The app has unit tests for the core and for the UI's logic (vitest), but no coverage figures and no tests that use the
screens the way a person does. ADR-1 planned Playwright tests in a browser; they were never added.

**Questions to discuss:**
- **Coverage:** `@vitest/coverage-v8` and an `npm run test:coverage` script, with the report shown in CI. Start with no
  minimum, then a rule that coverage must not drop?
- **UI acceptance tests:** Playwright, mostly in a browser against the core with the synthetic sample albums (search,
  filters, playing, editing a copy, undo), plus a few that start the real Electron app (start-up, folder picker,
  single instance)?
- **Where they run:** every pull request on Linux, and macOS and Windows only before releases? How long may they take?
- **Never the user's library:** only the synthetic sample albums, like the other tests that touch files.
- **Licenses:** Playwright is Apache-2.0 and downloads its own browsers in CI (BL-17).

## BL-31: Remove library folders without stopping the app

**Status:** accepted, see FR-6 in the requirements and ADR-12 · **Added:** 2026-12-21 (left over from BL-23) ·
**Decided:** 2026-12-21

Removing a library folder deleted all its songs in one database transaction. With a folder of 250,000 songs in a
1M-song library, the app stopped answering for 44 s: 23 s of it deleting the songs' tags (four indexes to update per
tag), 7 s reading the songs to correct the album and tag totals, 5.5 s writing to disk at the end.

**Decided (2026-12-21):** a soft delete at folder level, then the real delete in the background.
- **Removing a folder marks it** (`folders.removed_at`). Its songs disappear at once from searches, counts, filter
  values, the folder filter, album pages and playlists. Marking the folder instead of each song costs nothing whatever
  its size (marking 250,000 songs took 1.5 s) and uses the same kind of condition as profiles (BL-18, option b).
- **Its songs are then deleted in the background,** 250 per transaction with other requests served in between,
  correcting the totals as it goes, and the folder's row last. Settings shows the progress. It waits while a scan runs,
  and carries on after a restart.
- **Adding the folder back** before the delete has finished keeps the songs not deleted yet; the scan that follows
  reads the others again.
- **Profiles (BL-18):** a folder removed by one profile stays for the others; its songs are deleted only when no
  profile has it.

**Measured** at 1M songs (250,000 in the removed folder): marking the folder takes under 1 ms; the delete then takes
80–100 s in all, with pauses of about 80 ms (rarely over 300 ms) instead of one 44 s stop. While the delete runs, two
kinds of reads are slower, as with any limit on the songs (ARCHITECTURE.md, section 6): album counts and filter values
with nothing selected took 3–5 s instead of under 0.1 s; after the fast paths that followed, about 0.5 s. They run in
the read workers, so the app keeps answering.

## BL-32: More ways to filter: songs in an album or not, and excluding values

**Status:** accepted, done (FR-89, FR-90, ADR-16) · **Added:** 2026-12-21

**Decided** (2026-12-23): a song is in an album when it has an Album tag; "In an album" is a filter of its own, next to
Folder; values are excluded one by one, so a filter can include some and exclude others; tag values, Blank, folders and
number ranges can be excluded; a song with an included and an excluded value is left out; other filters count the songs
left, and an excluded value shows how many songs it has; excluded values are crossed out and labelled "not".

Two additions to the search filters (FR-11, FR-16 to FR-19).

**1. Songs that are part of an album, and songs that aren't.** A filter with two choices, "In an album" and "Not in an
album", for example to find loose songs to tidy up.

**2. Negative filters (excluding values).** Today a filter keeps the songs that have any of the chosen values. A
negative filter leaves them out instead: every genre except Christmas, every song not in a given folder.

**Questions discussed:**
- **What "part of an album" means:** the app groups songs into albums by their Album and Album Artist tags (FR-15), so
  today a song is in an album when its Album tag isn't empty. The Album filter's **Blank** option (FR-17) already finds
  the others. Is that enough with a clearer name, or should it mean more: e.g. an album with a single song (a single)
  doesn't count, or a song with no track number doesn't count?
- **Where it shows:** a filter of its own like the Folder filter (a reserved key that is not a tag), or a choice next to
  the Songs / Albums switch?
- **How to choose "exclude":** per value (each value can be included or excluded, e.g. a second click or a minus
  sign), or per filter (a switch "is" / "is not" that applies to all its chosen values)? Can one filter include some
  values and exclude others?
- **Which filters:** every tag filter, Blank (exclude songs without the tag), number ranges (outside a range), and the
  Folder filter (exclude a folder and its subfolders)?
- **Songs with several values:** a song tagged both "Rock" and "Christmas": excluding Christmas leaves it out
  (recommended, it is what most people expect), or keeps it because it also has Rock?
- **Counts (FR-19):** the numbers next to the values of other filters count only the songs left after the exclusions;
  an excluded value shows its count struck through, or the number of songs it removes?
- **How it looks:** excluded values stand out (a different color or a crossed-out label, not by color alone for
  accessibility, BL-26) in the filter list and in the chips above the results.
- **Speed (NFR-4):** "not in" conditions can turn off the indexes searches rely on; measure with the benchmark script on
  1M songs before accepting each one.
- **Saved filters:** if saved searches come (BL-14), they keep the exclusions too.

## BL-33: Pictures as profile avatars

**Status:** idea · **Added:** 2026-12-21 (from BL-18)

Profiles pick their avatar from a built-in set of icons and colors (BL-18). Let them use a picture of their own instead.

**Questions to discuss:**
- **Where it comes from:** a file chosen on the computer only, or also a camera?
- **How it is kept:** copied into the app's data folder (resized and cropped to a circle, so the original can move or
  be deleted), or in the database?
- **Size and formats:** which formats (PNG, JPEG, WebP), and the largest file accepted.
- **Privacy:** pictures of people are personal data; profiles were meant to hold none (BL-18 ground rules). It stays on
  the computer, isn't encrypted, and is deleted with the profile and by "Delete my data".

## BL-34: Switch to turn off all editing

**Status:** idea · **Added:** 2026-12-23 (from BL-10)

An **Allow editing** switch in Settings, on by default, that turns off everything that changes music files, for an app
that is only used to browse and play: the desktop version of `MLA_READ_ONLY` (FR-48). It doesn't depend on locks.

**Questions to discuss:**
- **Whose setting it is:** each profile's own, or one for the whole installation, set by the admin profile?
- **What it covers:** also locking and unlocking (BL-10), which change the files too?
- **How it looks:** edit buttons hidden, or shown but turned off with the reason?
