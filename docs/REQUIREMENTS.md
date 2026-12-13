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
    time. A "full rescan" option re-reads every file.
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
- **NFR-9** Code signing. Windows installers are signed through SignPath (see
  [CODE_SIGNING.md](CODE_SIGNING.md)); until that is set up they are published unsigned.
  macOS signing (Apple Developer account) can be added later.
- **NFR-11** Privacy: no telemetry, analytics, crash reporting or data collection. All data
  stays on the user's computer. The only automatic network request is the update check
  (NFR-10), which can be turned off (FR-33). See [PRIVACY.md](../PRIVACY.md).
- **NFR-4** Scale: designed to grow to several million tracks (long-term up to ~10M),
  with search responses under ~300 ms. Early versions are tuned for hundreds of thousands
  of tracks.
  - Main target: a library on the user's own computer, including external drives and
    cloud-synced folders.
  - NAS or shared-server deployments are not the main target for now, but the design
    should not rule them out.
- **NFR-5** Read-only towards music files. The app never modifies, moves or deletes them.
- **NFR-6** Source code in git, ready to be pushed to GitHub or similar later.
- **[proposed] NFR-7** Single user, no login required for now. Designed so that
  authentication can be added later.
- **NFR-8** No database files on macOS Docker bind mounts. Use named volumes instead,
  because SQLite gets corrupted on bind mounts (seen with Navidrome during the Option A
  evaluation).

## 4. Out of scope (for now)

Some of these are under discussion in [BACKLOG.md](BACKLOG.md).

- Tag editing (confirmed: handled by other tools)
- Transcoding
- Multi-user / sharing
- Mobile apps
- Advanced playback (gapless playback, equalizer, crossfade)
