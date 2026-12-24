# Music Library App – Requirements

Status: draft v4 (2026-12-10). Items marked **[proposed]** are assumptions awaiting confirmation.

## 1. Goal

An all-in-one, free and open-source application to manage, search and play a large
music library (mostly MP3).

## 2. Functional requirements

### 2.1 Library & scanning
- **FR-1** The library is made up of one or more folders.
- **FR-2** A **Scan library** button updates the index from those folders (new, changed
  and deleted files).
  - **[proposed]** Scans are incremental by default, based on file size and modification
    time. A "full rescan" option re-reads every file; it reports as updated only the songs whose tags
    actually changed.
  - A song already in the library whose file can't be read during a scan (cloud storage not answering, no
    permission) keeps its tags; the file is listed as an error and tried again on the next scan.
  - **[proposed]** The UI shows scan progress (files processed, errors) and the user can
    keep using the app during a scan.
- **FR-3** The scan reads the file name/path and **every** metadata tag in the file. For
  MP3 that means ID3v1 and ID3v2.3/2.4, including custom `TXXX` frames, comments (`COMM`)
  and lyrics (`USLT`).
- **FR-4** (Bonus) Online folders (Google Drive, OneDrive, …) can be part of the library.
  - **[proposed]** Add the local folder that the provider's own sync client creates
    (Google Drive for desktop, OneDrive) as a library folder. On Linux, use rclone.
  - **[proposed]** Files that only exist online ("on demand") get downloaded when they
    are scanned or played. The docs should recommend keeping music folders available
    offline.
- **[proposed] FR-6** Library folders are added and removed in Settings with the
    operating system's folder picker.
  - Removing a folder (BL-31) hides its songs at once everywhere in the app; they are then taken out of the library in
    the background, with the progress shown in Settings, and the app keeps answering meanwhile. The files themselves
    are never deleted. Adding the folder back before that has finished keeps the songs not taken out yet.
- **[proposed] FR-5** Format support: MP3 first. FLAC, M4A, OGG and Opus come almost
  for free with the same metadata library, so add them if they're cheap.

### 2.2 Search
- **FR-10** Free-text search across the file name/path and all indexed tag values.
- **FR-11** Custom filters:
  - **FR-11a** One filter per configured metadata tag (e.g. Artist, Genre, Year, Mood…).
  - **FR-11b** A result-type filter with one or more of **Album** and **Song**, so results
    show albums, songs or both.
- **FR-12** Free text and filters can be combined.
- **[proposed] FR-13** "Configured metadata tags": every tag is indexed and searchable by
  free text. A settings screen chooses which tags show up as filters, with a sensible
  default set (Artist, Album Artist, Album, Genre, Year, Composer, Label, Mood…).
- **[proposed] FR-14** Filter behaviour by value type:
  - Text tags offer "contains" and pick from known values.
  - Numeric tags (year, BPM, track number) offer ranges.
- **FR-16** The values in a filter can be sorted by count (number of songs) or by name, ascending or descending.
  For numeric tags (year, BPM…) "name" sorts by value. Each filter remembers the order picked in it. Settings
  sets the default: by count, with count descending and name ascending unless changed.
- **FR-17** Every filter has a **Blank** option (translated) for songs that don't have that tag, with its song
  count. It is always first, whatever the sort order, and hides while typing in the filter's search box unless
  it is selected. It can be combined with other values of the same filter.
- **FR-18** A **Folder** filter (from backlog BL-6) narrows the results to songs inside one or more chosen folders.
  - Its list is a folder tree: the library folders at the top (e.g. a local disk and a Google Drive folder), each
    one expandable. A search box finds folders by name at any depth.
  - Several folders can be picked; a song matches if it is in any of them.
  - An **Include subfolders** option, on by default, decides whether songs in subfolders count too.
  - Each folder shows its number of songs (with or without subfolders, following that option).
  - It combines with the search text and the other filters, and can be hidden or moved in Settings like the tag
    filters. It is shown first by default.
  - It stays fast with millions of songs (NFR-4): see ADR-6.
- **FR-19** Filter value counts follow the search: when a filter is opened, its values and its Blank count are counted
  among the songs that match the search text and the other filters (not the filter's own selection, so more values
  can still be added). Values no matching song has are left out, except selected ones. Until the new numbers arrive,
  the last ones shown stay, with a greyed-out loading symbol in place of each count. The numbers of songs and albums
  found also arrive after the first results, with the same symbol meanwhile (NFR-12). The Folder filter works the same
  way: its folders count only the matching songs, and folders without any are left out, except chosen folders and the
  folders that lead to them; the folders shown last time stay, with the loading symbol, until the new counts arrive.
- **FR-89** An **In an album** filter (from backlog BL-32), after the Folder filter by default, keeps either the songs in
  an album or the songs not in one, with the number of each within the search. A song is in an album when it has an
  Album tag (FR-15). It can be hidden or shown in Settings like the others. Profiles that had already picked their
  filters get it once, when the library is upgraded.
- **FR-90** **Excluding values** (from backlog BL-32): each value of a filter, its Blank option and each folder has a
  button that leaves its songs out. Numeric filters can leave out a range.
  - One filter can include some values and exclude others: a folder without one of its subfolders, a range of years
    without one year. An exclusion always wins: a song tagged both Rock and Christmas is left out when Christmas is
    excluded, even if Rock is included. Songs without the tag stay, unless Blank is excluded.
  - "Include subfolders" (FR-18) also decides whether an excluded folder's subfolders are left out (on by default).
  - The other filters count only the songs left (FR-19); an excluded value still shows how many songs it has.
  - Excluded values are crossed out with "not" before them, in words and not by color alone, and the filter's button
    says so: "Genre: Rock, not Christmas".
- **[proposed] FR-15** An album is identified by its Album and Album Artist tags. If Album
  Artist is missing, the Artist tag is used instead.

### 2.3 Playback
- **FR-20** Play, pause and stop.
- **FR-21** Enqueue songs or whole albums, and view and reorder the play queue.
- **FR-22** Create playlists and add songs or albums to them.
  - **[proposed]** Playlists are stored in the app's database. Exporting to M3U can come
    later.

### 2.4 Languages
- **FR-30** The UI is available in several languages: English and Spanish at first, more later.
- **FR-31** A setting chooses the UI language, or "System default", which follows the operating system and falls
  back to English. Changing it applies immediately, without restarting the app.
- **FR-32** Each language lives in its own file. Numbers, dates and plurals follow the selected language.
- **FR-33** Settings → Updates has a "Check for updates automatically" option (on by default). When off, the app
  makes no update check and does not install an update it already downloaded. It applies immediately: turning it on
  checks right away. The setting is shown only in the desktop app.

### 2.5 Metadata editing (from backlog BL-2)
- **FR-40** Edit the tags of one song or of many songs at once (a selection, or a whole album). Fields that differ
  between the selected songs show as "several values" and are left as they are unless the user changes them.
- **FR-41** Formats: MP3 (ID3v2), FLAC, Ogg Vorbis/Opus, M4A/MP4, WAV, AIFF and WMA.
- **FR-42** Every field can be edited, not only the common ones: custom fields (ID3 `TXXX`, any Vorbis comment, MP4
  freeform items) can be changed, removed or added. Fields with several values (e.g. two artists) are supported.
- **FR-40a** The editor has two tabs. The first shows the cover and the tags chosen in Settings → Tag editor, in
  that order (default: Title, Album, Artist, Genre, Year, Track #, Mood, BPM). The second shows every other known
  tag (filled or empty), custom tags found in the files, and a box to add a new custom tag.
- **FR-43** Cover art: add, replace or remove the embedded front cover.
- **FR-44** Rename and move files from their tags with a pattern such as
  `{albumartist}/{album}/{track:2} - {title}`, inside the song's library folder. A preview shows every new name and
  any problem (name already taken, missing tag) before anything is renamed. Songs keep their place in playlists.
- **FR-45** Undo: every save or rename is recorded with the previous values, so it can be undone from the edit history
  (Settings). A song changed again afterwards is not overwritten by an undo; it is reported instead. Saving changes to
  several songs asks for confirmation first.
- **FR-46** The library updates right after a save: search, filters and albums show the new values without a scan.
- **FR-47** Edits never run at the same time as a scan. A file is saved through a temporary copy, so an interrupted
  save never leaves a half-written file. A file the user can't write to, or marked as read-only, is neither edited nor
  renamed, even when its folder can be written; it is reported and the rest are saved.
- **FR-48** Editing can be turned off for a whole installation (`MLA_READ_ONLY=1`), e.g. for read-only shared
  folders. The Docker test setup is read-only by default.
- **FR-49** Suggestions from online databases come from "tag sources" that fill in the table editor (FR-50) for the
  user to review. MusicBrainz is the first (FR-55 to FR-59); others (e.g. Discogs) can be added without changing the
  table.

### 2.5.1 Locked songs (from backlog BL-10, ADR-17; FR-92 built, the rest in progress)

- **FR-91** Songs, albums and folders (with their subfolders) can be locked to prevent accidental changes. The lock is
  kept in the music file, so everyone who uses the same files sees it. Locking an album or a folder locks the songs in
  it at that moment. Locking and unlocking need write access to the files.
- **FR-92** While a song is locked, the app doesn't edit, rename or move it, undo included. The app checks the file
  itself right before changing it, not only what the library knows. Other programs are not affected.
- **FR-93** When a change includes locked songs, the app asks: leave them out, unlock them and change them too, or
  cancel. When unlocking, a checkbox, ticked by default, locks them again in the same save.
- **FR-94** Unlocking takes a click on the padlock and a confirmation, without a password.
- **FR-95** Before a large lock, the app shows the number of songs and their total size, and explains in simple terms
  that a cloud drive may upload them again. **Save and lock** does an edit and its lock in one save. Locking replaces
  each file under the same name and never leaves a second copy.
- **FR-96** Locks show as a padlock in song lists, song details, albums (or "8 of 12 locked") and the Folder filter, and
  a **Locked** filter keeps the locked or the unlocked songs.

### 2.6 Table editor (from backlog BL-4)
- **FR-50** "Edit in table" opens songs as rows and tags as columns: from a selection, an album, or all search
  results (up to 5,000 songs). The columns start as the tag editor's first-tab tags (FR-40a) and can be changed;
  long texts (comments, lyrics) and the cover stay in the tag editor, which opens from any row.
- **FR-51** Cells are edited like a spreadsheet: click or use the arrow keys to move, type or double-click to edit,
  Enter/Tab to confirm, Shift to select ranges, Delete to empty cells. Changed cells are highlighted and show the
  previous value on hover.
- **FR-52** Nothing is written until **Save**. One save is one entry in the edit history and can be undone in one
  step (FR-45). Unsaved changes have their own undo/redo, and closing with unsaved changes asks first. Because every
  change is visible in the table and can be undone, saving does not ask for confirmation.
- **FR-53** Bulk helpers: copy and paste blocks of cells as tab-separated text (works with spreadsheet apps), fill
  down, find and replace (in the selected cells or the whole table; match case; whole cell), and track numbering in
  table order, optionally starting again for each album.
- **FR-54** Values are read from the files, not from the library index, so the table shows exactly what will be
  saved. Only the visible rows are drawn, so thousands of songs stay responsive. When the files change outside the
  table (an undo, the tag editor, a scan), the rows are read again and unsaved edits are kept.
- **FR-55** **Look up online** in the table editor finds the album of the selected rows (or all rows) in MusicBrainz.
  Songs are grouped by album and album artist (by folder when they have no album), and each album is looked up in
  turn. The search starts from the album and artist in the table and can be changed. Results show title, artist,
  year, country, format, track count, label, catalog numbers, barcode and disambiguation; releases with the same
  number of tracks as the songs come first and are highlighted. The single-song tag editor has the same **Look up
  online** button: the chosen values fill its fields as unsaved changes (each can be undone), and a song without an
  album can be searched by its title, which lists the releases it appears on.
- **FR-56** Online lookup is off by default. The first use explains what is sent (the searched album and artist
  names, or a single song's title, and the chosen release id, nothing else) and offers to turn it on; Settings has the same switch. While it is
  off, the core refuses every lookup. MusicBrainz is asked at most once per second, and the app identifies itself by
  name, version and project page only.
- **FR-57** After a release is picked, each song is paired with a track: by disc and track number, then by title and
  length. The user can change any pair or leave a song without a track before filling in. Filling in shows the
  values as **suggestions** in the table (dashed outline, the current value on hover): Title, Artist, Album, Album
  Artist, Year (the year only), Track #, Disc # (only for multi-disc releases), Label, Genre, and the MusicBrainz ids
  (recording, track, artist, release, album artist, release group). Missing columns are added. Values equal to the
  cell are not suggested.
- **FR-58** Suggestions are accepted or rejected for the selected cells (a cell, rows, a column), or all at once.
  Accepted values become ordinary unsaved edits (undoable, saved with Save); typing into a cell replaces its
  suggestion. The release's front cover (Cover Art Archive, 500 px) is offered too, pre-selected when none of the
  songs has a cover; a chosen cover is shown next to the file name and saved with the other changes, in the same
  undoable batch.
- **FR-59** Network problems and busy servers show a clear message; a busy MusicBrainz is retried a few times, waiting as long as it asks. The lookup
  writes nothing by itself: only the table's Save changes files.

### 2.7 Appearance (from backlog BL-8)
- **FR-60** Settings has an **Appearance** section with the color scheme: **Follow the system** (the default),
  **Light**, **Dark**, **High contrast dark** and **High contrast light**. With "Follow the system", the app switches
  with the operating system's light/dark setting, and uses a high-contrast scheme when the system asks for more
  contrast.
- **FR-61** The **accent color** (buttons, active filters, selections, the current song) can be one of a few presets
  or any color from a color picker. The app adjusts the chosen color in each scheme so text in it, and text on it,
  stays readable (WCAG AA contrast).
- **FR-62** Changes apply at once, without restarting. In the desktop app the window's title bar, menus and system
  dialogs follow the scheme where the system allows it, from the moment the window opens.
- **FR-63** A **Custom** scheme lets the user pick the background, section (sidebar, cards, panels, menus) and border
  colors. It starts from the scheme in use when it is first chosen. Text and secondary text colors are worked out from
  those colors so they stay readable; if the chosen colors don't allow that (e.g. a white background with black
  sections), Settings shows a warning.
- **FR-64** A **Restore default** button sets the scheme back to Follow the system and the accent to Blue. The Custom
  colors are kept for later.

### 2.8 Song list (from backlog BL-5)
- **FR-65** The song list's columns can be chosen: Title, Artist, Album, Album Artist, Track #, Disc #, Year, Genre,
  Time, File name, Folder, Format, Bitrate and Date added, plus **any tag** found in the library (Mood, BPM, Label,
  custom tags...). The default is Title, Artist, Album, Year, Time.
- **FR-66** Columns are arranged in the list itself: drag a header to move its column, drag a header's edge to resize
  it (double-click the edge for automatic width), and right-click a header (or use the ⋯ button) for the column
  menu: show or hide columns, move them with buttons (keyboard-friendly), add any tag as a column, and **Reset to
  default**.
- **FR-67** Clicking a header sorts by that column, clicking again reverses it. Blanks always go last. Numbers and
  dates sort as numbers (Date added starts newest first); text ignores case; a tag with several values sorts by its
  first. On the search page this replaces the "Sort by" menu for songs; the Albums section keeps a small sort menu
  of its own (Artist, Album, Year, Recently added).
- **FR-68** One layout is used everywhere (search page, album pages, playlists), and the layout and both sorts are
  remembered. Album pages leave out the Album column. Album pages and playlists sort in the page, and a third click
  goes back to their own order; a playlist can only be reordered in its own order.
- **FR-69** Each song records when it was added to the library ("Date added"). Songs already in the library when this
  was introduced get the date their library folder was added. Sorting stays fast with a million songs (NFR-4): built-in
  columns well under 300 ms, any tag in a few milliseconds through indexes (text values longer than 120 characters,
  such as lyrics, sort with the blanks).

### 2.9 Settings navigation (from backlog BL-9)
- **FR-70** While Settings is open, the left menu lists its sections below **Settings**, with the same titles and in
  the same order as on the page. Sections the page doesn't show (Updates outside the desktop app, the tag editor
  sections when editing is off) are left out. In the other views the menu is unchanged.
- **FR-71** Clicking a section scrolls the Settings page to it (the page stays one long page) and moves the keyboard
  focus there. The first section scrolls back to the top of the page.
- **FR-72** The section in view is highlighted in the list and follows the scroll; at the end of the page the last
  section is highlighted. The list is a labelled list of buttons (reachable with Tab) and the highlighted one is
  announced as the current location. It is always shown; the playlists below it keep their own scrolling.

### 2.10 Local user profiles (from backlog BL-18, ADR-15)
Built in four steps, all done (the Windows uninstaller still to be tried on a Windows PC).
- **FR-80** Several people can use the app on one computer, each in a profile of their own. Profiles belong to one
  install of the app: there is no online account, and other installs know nothing about them. Profiles and passwords
  only control what can be done in the app, and profile data isn't encrypted (it holds nothing personal or sensitive).
- **FR-81** An **admin profile** is created on install and can't be deleted. It manages the profiles (create, rename,
  change the avatar, deactivate, reactivate, delete, set or remove a working profile's password) and the settings of
  the whole computer (automatic updates, which each profile can also change in its Settings, and
  the language before signing in: the last profile's, or a fixed one), and has no access to the library, playback,
  playlists or editing. Its password is mandatory: on a
  fresh install it is `admin`, and the first admin sign-in asks for a new one. The admin can change it at any time. A
  lost admin password is reset by deleting `admin-password.json` in the app's data folder (README), after which the next
  admin sign-in asks for a new one.
- **FR-82** **Working profiles** use everything else, each with its own settings (all but the computer's), library
  folders, filters and playlists. A password is optional but recommended, and each profile can set, change or remove
  its own in Settings. Passwords are stored only as slow hashes; a forgotten one is reset by the admin. Wrong passwords
  aren't slowed down or locked for now. Each has a name and an avatar (one of 12 built-in icons on one of 6 colors),
  which the profile and the admin can change.
- **FR-83** **Starting:** a profile picker lists the working profiles (deactivated ones shown but not selectable) and
  links to the admin sign-in. It is skipped when there is exactly one active working profile without a password. A
  fresh install, like an upgrade from a version without profiles, starts with one working profile without a name or a
  password (after an upgrade it gets the current settings, folders and playlists); when no working profile is left,
  the admin is asked to add one. Switching profiles needs no restart; a **Sign out** button goes back to the picker (no automatic
  sign-out). Each sign-in is a session of its own, so two browser tabs of the Docker test version can use different
  profiles; sessions end when the app stops. A profile's library folders are scanned for changes as it signs in. The
  play queue belongs to the window and is emptied when the profile changes. Before anyone signs in, the window and the
  picker use the language and colors of the last profile that signed in.
- **FR-84** **Shared songs:** scanned songs are stored once. A profile sees the songs under its library folders,
  including library folders of other profiles inside them (one has `Music`, another `Music/Rock`); each song belongs to
  the deepest library folder that contains it. Only the signed-in profile's folders are scanned. Changes to files (tag
  edits, renames) are seen by every profile that has them.
- **FR-85** **Removing a library folder** hides it for that profile only while another profile still has it.
  Otherwise its songs move to the library folder that contains it, if there is one (keeping their playlist entries),
  or are deleted, in the background (FR-6).
- **FR-86** **Deactivating** a profile keeps all its data until it is reactivated or deleted. **Deleting** it removes
  its data, and the scanned songs no remaining profile's folders cover.
- **FR-87** **Profile data:** each profile's Settings shows where its data is stored, a choice for its data when the
  app is uninstalled (ask, keep or delete) and a "Delete my data now" button, which deletes the profile with its data;
  the admin profile has the same for the whole app, where "Delete all data now" goes back to a fresh install. Both
  ask for confirmation, then count down 60 seconds that can be cancelled or skipped. At uninstall the admin's choice
  comes first ("delete" or "keep" everything); with "ask", each profile's own choice applies. The Windows uninstaller
  follows the choices (never during an auto-update; a silent uninstall asks nothing); on macOS and Linux the buttons
  and the README cover it. Music files are never deleted.
- **FR-88** The Docker test version has the same profiles as the desktop app.

## 3. Non-functional requirements

- **NFR-1** Free and open-source, both the app and all of its dependencies.
- **NFR-2** Works on macOS, Windows and Linux.
  - End users get a simple installer or executable per platform: `.dmg` for macOS,
    `.exe` for Windows, and AppImage / `.deb` for Linux.
  - No Docker, Node or other prerequisites for end users.
- **NFR-3** Docker is used **for testing only**. It runs the app headless (backend + UI in
  a browser) for automated and manual tests.
- **NFR-10** Auto-update. The app checks for new versions and updates itself, so users
  don't have to reinstall by hand. Keeping Electron/Chromium current is automated on the
  developer side: dependency-update pull requests, then a CI build and release.
- **NFR-9** Code signing. Windows installers are to be signed through SignPath (see
  [CODE_SIGNING.md](CODE_SIGNING.md)); until that is set up they are published unsigned.
  macOS signing (Apple Developer account) can be added later. **Status: not met yet**, all releases are unsigned.
- **NFR-11** Privacy: no telemetry, analytics, crash reporting or data collection. All data
  stays on the user's computer. The only automatic network request is the update check
  (NFR-10), which can be turned off (FR-33). Online tag lookup (FR-55 to FR-59) connects only when the user has
  turned it on and searches. See [PRIVACY.md](../PRIVACY.md).
- **NFR-4** Scale: designed to grow to several million tracks (long-term up to ~10M),
  with search responses under ~300 ms. Early versions are tuned for hundreds of thousands
  of tracks.
  - Main target: a library on the user's own computer, including external drives and
    cloud-synced folders.
  - NAS or shared-server deployments are not the main target for now, but the design
    should not rule them out.
  - Libraries from earlier versions search fast as soon as the app opens, without waiting for a scan: the query
    statistics are estimated until the next scan gathers them in full (ADR-13).
- **NFR-5** Music files are changed only when the user saves an edit or renames files (FR-40 to FR-48). Scanning
  and playback never modify them, and the app never deletes music files.
- **NFR-6** Source code in git, ready to be pushed to GitHub or similar later.
- **NFR-7** Several local profiles on one computer, each with its own library folders, settings and playlists
  (FR-80 to FR-88). Replaces "single user, no login" (BL-18).
- **NFR-12** Responsive: searching, browsing and playback keep answering while a scan or an edit runs, and saving the
  tags of a few songs does not hold up the rest of the app, also with millions of songs (NFR-4). Measured with
  `scripts/bench.ts` (see [ARCHITECTURE.md](ARCHITECTURE.md)).
- **NFR-13** Maintainable: the code follows the guidelines in [ARCHITECTURE.md](ARCHITECTURE.md) (readable code, files
  split by responsibility).
- **NFR-14** Tested: unit tests (vitest) for the core and the UI's logic, with a coverage report (no minimum), and UI
  acceptance tests (Playwright) that use the screens and the desktop app the way a person does, on the synthetic
  sample albums only. They run for every pull request on Linux, and on Linux, macOS and Windows before each release
  (ADR-14).
- **NFR-8** No database files on macOS Docker bind mounts. Use named volumes instead,
  because SQLite gets corrupted on bind mounts (seen with Navidrome during the Option A
  evaluation).

## 4. Out of scope (for now)

Some of these are under discussion in [BACKLOG.md](BACKLOG.md).

- Transcoding
- Sharing between installs or over a network (profiles are local to one install, FR-80); sharing playlists between
  profiles is BL-3
- Mobile apps
- Advanced playback (gapless playback, equalizer, crossfade)
