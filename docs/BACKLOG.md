# Backlog

Features to discuss and possibly add. An item here is an idea, not a commitment. Once an item is agreed, it moves into
[REQUIREMENTS.md](REQUIREMENTS.md) (with an FR/NFR number), and its design choices go into
[DECISIONS.md](DECISIONS.md).

**Status values:** `idea` (not discussed yet) · `discussing` · `accepted` (moved to the requirements) · `rejected`
(kept here with the reason).

| ID | Feature | Status | Depends on |
|---|---|---|---|
| [BL-1](#bl-1-user-management-login-and-logout) | User management (login / logout) | idea | – |
| [BL-2](#bl-2-metadata-editor-for-mp3-and-other-music-files) | Metadata editor for MP3 and other music files | accepted (FR-40 to FR-49) | – |
| [BL-3](#bl-3-playlist-sharing-with-other-users) | Playlist sharing with other users | idea | BL-1 |
| [BL-4](#bl-4-bulk-tag-editing-in-a-table-with-online-lookup) | Bulk tag editing in a table, with online lookup | accepted (FR-50 to FR-59) | BL-2 |
| [BL-5](#bl-5-customizable-song-list) | Customizable song list | accepted (FR-65 to FR-69) | – |
| [BL-6](#bl-6-filter-by-folder-or-location) | Filter by folder or location | accepted (FR-18) | – |
| [BL-7](#bl-7-keep-moved-or-renamed-files-in-playlists) | Keep moved or renamed files in playlists | idea (low priority) | – |
| [BL-8](#bl-8-color-scheme-setting) | Color scheme setting | accepted (FR-60 to FR-64) | – |
| [BL-9](#bl-9-settings-sections-in-the-sidebar) | Settings sections in the sidebar | accepted (FR-70 to FR-72) | – |
| [BL-10](#bl-10-lock-music-against-accidental-edits) | Lock music against accidental edits | discussing | – |

---

## BL-1: User management (login and logout)

**Status:** idea · **Added:** 2026-12-11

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

**Status:** idea · **Added:** 2026-12-11 · **Depends on:** BL-1

Users can share a playlist with other users, either read-only or so the others can also edit it.

**Affects:** "Multi-user / sharing" is out of scope in the requirements (section 4).

**Questions to discuss:**
- **Who are "other users"?** Other accounts in the same library (needs BL-1), or people outside the app? Sharing
  outside the app needs a sharing service or file exchange, so it would affect the privacy policy.
- **Permissions:** view only, or edit as well? Can the people it is shared with re-share it?
- **Export / import as a simpler start:** save a playlist as an M3U/M3U8 file and open one in the app. This works
  between any two installs without accounts. Paths are matched by tags or relative paths when the libraries differ.
- **Missing songs:** what does the other user see for songs that are not in their library?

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

**Status:** discussing · **Added:** 2026-12-16

Protect music that is already tidied up from **your own mistakes**: a bulk edit in the table editor, a find and
replace, lookup suggestions or a rename pattern that reaches songs it shouldn't. Protection against other people
or other programs is not the goal (decided 2026-12-16), so nothing needs to be written to the files themselves.

**What exists today:** editing can be turned off for a whole installation with `MLA_READ_ONLY=1` (FR-48), but not
from the desktop app's Settings; files the operating system marks as read-only are refused one by one when saving;
and the edit history undoes any save or rename. An accident found weeks later is hard to spot in the history, though,
and undoing it can also undo later changes that were wanted.

**Proposal:**
- **Locks kept by the app**, in its database (never written to the files): lock an album or a library folder (single
  songs possibly too) from the album page, the folder filter or a song's ⋯ menu. A padlock shows on locked albums,
  folders and songs.
- **Every way of changing a file respects the lock:** tag editor, table editor, find and replace, lookup suggestions,
  cover art, renaming, and undo in the edit history. Locked songs are read-only in the editors; a save leaves them
  out and says so ("12 songs are locked and were left unchanged") instead of failing as a whole.
- **Unlocking:** one click on the padlock, with a confirmation. No password: the aim is to catch mistakes, not to
  stop a determined person.
- **"Allow editing" switch in Settings**, on by default: turns all editing off in one go when the app is only used to
  browse and play (the desktop version of `MLA_READ_ONLY`).
- **Separate small fix:** a file the operating system marks as read-only is never renamed, on Windows too (there the
  read-only attribute is believed to protect a file's contents but not its name; to be checked).

**Rejected options:** setting the operating system's lock on the files (Finder Locked, Windows read-only, Linux
permissions): it would protect against other programs, which is not needed, but behaves differently on each system,
is handled inconsistently by sync apps such as Google Drive and OneDrive, and changes files the app otherwise only
changes when you edit them. Writing a "locked" tag into the files: other programs ignore it and it changes the files.

**Questions to discuss:**
- **What can be locked:** albums and library folders only, or single songs too? Does a locked folder also lock its
  subfolders?
- **Mixed selections:** when a bulk edit includes locked songs, skip them and say so, or stop and ask first?
- **Undo:** refuse undoing a history entry that touches locked songs, or undo only the unlocked ones?
- **Files changed outside the app:** scans still re-read a locked song if another program changes it; the lock only
  stops this app from writing to it. Should the app point out that a locked song changed?
- **Moved files:** a file moved or renamed outside the app would lose its lock (same open problem as BL-7).
- **Where locks show:** padlock on album cards, in the song list, in the folder filter; a "Locked" filter to find them?
