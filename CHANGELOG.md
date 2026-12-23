# Changelog

What changed in each release of Music Library, written for the people using the app. The Release workflow copies the
section of each version into its GitHub release notes.

How to keep it (see also [Installers and releases](README.md#installers-and-releases)):

- Add an entry under **Unreleased** in the same pull request as the change, under **Added**, **Changed**, **Fixed** or
  **Security**. Describe what the user notices, not how it was built.
  A pull request that changes the app's code (`src/`) fails the **Changelog** check until it adds an entry; if users
  notice nothing (a refactor, tests, tooling), add the `no-changelog` label to the pull request instead.
- Before tagging a release, rename **Unreleased** to the new version and date (`## 0.2.0 - 2026-12-20`) and start a new
  empty **Unreleased** section. The Release workflow stops if the version being released has no section here.

## Unreleased

### Added

- **Profiles:** several people can use the app on one computer, each with their own library folders, settings and
  playlists. With one profile and no password, nothing changes: the app opens straight into your library. **Manage
  profiles** (at the bottom of the sidebar) leads to the admin profile, whose password is `admin` until you choose your
  own at its first sign-in. There you add profiles, rename them, pick their avatar, deactivate or delete them, set a
  forgotten password, and choose the language shown before signing in. With several profiles, the app starts by asking
  who's listening, and each profile sees only its own library.
- **Your profile in Settings:** change its name and avatar, and set, change or remove its password; the app then asks
  for it when it starts.
- **Your data, your choice:** Settings → Your data shows where the app keeps its data and what happens to it when the
  app is uninstalled (ask, keep or delete); the Windows uninstaller follows it. **Delete my data now** deletes your
  profile and its data, and the admin's **Delete all data now** starts the app over as if just installed. Both ask
  first, then wait 60 seconds so you can still cancel. Music files are never deleted.
- **Exclude what you don't want to hear:** every value in a filter now has a button that leaves its songs out: every
  genre except Christmas, a folder without one of its subfolders, or everything except the eighties. One filter can
  include some values and exclude others. Excluded values are crossed out, and the filter says, for example,
  "Genre: Rock, not Christmas".
- **In an album filter:** shows only the songs that are in an album, or only the ones that aren't, for example to find
  loose songs to tidy up.
- **Your library is checked for changes when you sign in:** new, changed and removed files in your library folders
  are picked up each time the app starts, without pressing Scan library.

### Changed

- **Faster saves on large libraries:** saving tags, renaming files or undoing an edit no longer recounts every album
  and tag in the library. With a million songs, the app used to stop answering for 20 seconds or more after each save.
- **Faster scans on large libraries:** a scan updates the album and tag counts only for the songs it added, changed or
  removed, and the app keeps answering while it does. A full rescan still recounts everything, now about four times
  faster.
- **Filter counts follow your search:** when you open a filter, the number next to each value (and next to Blank)
  counts only the songs that match your search text and your other filters, and values none of them has are left
  out. The Folder filter does the same: each folder counts only the matching songs, and folders without any are
  hidden. A small grey symbol shows while the numbers are being counted.
- **Results show sooner:** the first songs and albums appear without waiting for their total, which follows a moment
  later.
- **The app keeps answering during long searches:** searches run in the background, so playing, browsing and saving
  don't wait for them, and a search you've already changed is dropped instead of finished. A full rescan of a large
  library no longer stops the app while it recounts albums and tags.
- **Removing a library folder no longer stops the app:** its songs disappear at once, and are taken out of the
  library in the background while you keep using the app, with the progress shown in Settings. With a quarter of a
  million songs in the folder, the app used to stop answering for most of a minute. Searches and filters stay fast
  meanwhile. Your files are never deleted.

### Fixed

- **Custom tags that were missing:** a custom tag whose value matched another tag of the same song (a rating of 1 on
  track 1, for example) was left out of the library, so filters and searches didn't find it. After updating, the
  first scan of each library folder reads all its files again to bring those tags back, so it takes longer than usual.
- **Read-only files:** a file marked as read-only is no longer renamed or moved, and trying to edit it now says it is
  read-only instead of showing a technical error.
- **Filters near the edge of the window:** opening one no longer pushes the page sideways under the sidebar.
- **Years in filters:** a range of years shows as 1990–1999, not 1,990–1,999.
- **Slow searches on large libraries:** some searches, such as text and a filter sorted by a tag column, could take
  minutes with a million songs. The app now keeps the database's statistics up to date, and those searches take
  well under a second, from the first time you open the app after updating, without waiting for a scan.
- **Docker test version stops promptly:** with the app open in a browser, stopping it could wait for a minute, and
  Docker stopped it by force after 10 seconds, without closing the library database properly. It now stops within a
  couple of seconds.
- **Library folders inside other library folders:** removing the inner one no longer takes its songs out of the
  library, and out of your playlists, while the outer one still has them. Each song now belongs to the innermost
  library folder, and the outer one's scan leaves the inner one to its own.

### Security

- **Docker test version:** it's now reachable only from the computer running it. Before, Docker published it on every
  network interface, so anyone on the same network could browse and play the music library. It also refuses requests
  addressed to other host names, as the desktop app already did; `npm run dev` does the same.

## 1.0.0 - 2026-12-16

### Added

- **Tag editor:** edit the tags of one song or many at once (MP3, FLAC, Ogg/Opus, M4A, WAV, AIFF, WMA), including
  custom fields and cover art. The first tab shows the tags you choose in Settings, the second every other tag.
- **Rename files from their tags,** with a pattern such as `{albumartist}/{album}/{track:2} - {title}`.
- **Edit history** in Settings: every tag change and rename can be undone.
- **Table editor:** edit the tags of up to 5,000 songs in a spreadsheet view, with copy and paste, fill down, find and
  replace, track numbering, undo and redo, and columns you can reorder.
- **Online tag lookup** with MusicBrainz and the Cover Art Archive, from the table editor (whole albums) or the tag
  editor (one song). Results show catalog numbers and barcodes to tell editions apart, and suggestions are reviewed
  before anything is saved. Off until you turn it on in Settings; see the [privacy policy](PRIVACY.md).
- **Folder filter:** narrow the search to one or more library folders.
- **Blank option** in every filter, for songs without that tag, and a choice of how filter values are sorted.
- **Color schemes:** Follow the system, Light, Dark, two high-contrast schemes and a Custom scheme, with any accent
  color.
- **Song list columns:** choose any tag or file detail as a column (including Date added), move and resize columns,
  and sort by any column. One layout is used everywhere and remembered.
- **Settings sections in the sidebar:** jump to any part of Settings with one click.
- **Option to turn off automatic updates** in Settings.
- A [privacy policy](PRIVACY.md): the app collects no data, has no telemetry and only goes online for updates and, if
  you turn it on, the tag lookup.
- Instructions for [uninstalling](README.md#uninstalling) the app and its data.

### Changed

- The search page's "Sort by" menu for songs is replaced by sorting on the column headers; the Albums section has its
  own small sort menu.
- Reading tags from files in cloud storage (Google Drive, OneDrive) is much faster in the editors.
- Release files can be checked with `gh attestation verify`, see [Verifying a download](README.md#verifying-a-download).

### Fixed

- Songs whose file couldn't be read during a scan (cloud storage not answering, no permission) lost their tags; they
  now keep them and are tried again on the next scan.
- A full rescan reported every song as updated; it now counts only songs that really changed.

### Security

- Updated the installer builder (electron-builder 26.18.1) after a dependency security review.
- Updated `semver` to 7.8.6, which fixes a slowdown that a specially made version range could cause. The app never
  reads version ranges from outside, so it wasn't exposed.

## 0.1.0 - 2026-12-11

First release.

### Added

- **Search** in one box over file names, folders and every tag value, including custom ID3 `TXXX` frames, comments
  and lyrics (ignores accents and case, matches word beginnings).
- **Filters** for any tag (pick values or a number range), and results as albums, songs or both.
- **Library scan,** incremental or full. Unplugged drives are skipped, not wiped. Cloud folders work through their
  desktop app's local folder (Google Drive for desktop, OneDrive; on Linux, rclone).
- **Playback:** play, pause, stop, previous and next, seek, volume, play queue and playlists.
- **English and Spanish,** switchable in Settings without restarting.
- Installers for Windows, macOS and Linux, with automatic updates on Windows and Linux (AppImage).
