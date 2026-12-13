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
