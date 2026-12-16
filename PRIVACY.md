# Privacy Policy

**Effective date:** 16 December 2026

Music Library is a free, open-source desktop app for searching and playing your own music files. It is built so that
your library stays on your computer.

## Summary

- **No telemetry, analytics or usage statistics.**
- **No crash reports or error reports are sent anywhere.**
- **No accounts, sign-in, advertising or tracking.**
- **We collect no personal data.** The project has no server that could receive it.
- The only network connection the app makes on its own is the **update check** with GitHub, described below.
- **Online tag lookup** connects to MusicBrainz and the Cover Art Archive, but only after you turn it on and only
  when you search. It is off by default.

## What the app stores, and where

Everything the app stores stays on your computer, in your user profile:

| System | Folder |
|---|---|
| Windows | `%APPDATA%\Music Library` |
| macOS | `~/Library/Application Support/Music Library` |
| Linux | `~/.config/Music Library` |

That folder holds:

- **The library database** (`library.db`): the folders you added, the file names, paths, sizes and dates of your music
  files, the tags read from them (artist, album, genre, comments, lyrics and the like), your playlists and your
  settings (language, volume, filters).
- **The edit history** (in the same database): for your last 100 tag edits and renames, the previous tag values, the
  previous cover image when you changed it, and the old file names, so the edits can be undone.
- **Working files of the app's browser engine** (cache, local storage). These contain only the app's own pages and
  your music's cover images.

The app changes your music files only when you ask it to: when you save tag changes or rename files. Scanning and
playback only read them. The app never uploads or deletes your music files.

Uninstalling the app leaves this folder in place, so a reinstall keeps your library. To remove all data, delete the
folder. See [Uninstalling](README.md#uninstalling) for the exact steps.

### The app's internal web server

The app's user interface talks to its own engine through a small web server that listens only on your computer
(`127.0.0.1`). The server rejects requests from other devices and from other programs that lack the per-session key.

## Network connections

### Update check (automatic)

When the installed app starts, it asks GitHub whether a newer version has been published on the project's releases page
(`https://github.com/jprofesional/music-library-app/releases`). If one exists, it downloads and installs it.

- **What is sent:** an ordinary web request for the release files. Like any web request, it reveals your IP address to
  GitHub. Its headers identify only the update tool (`electron-builder`). **No information about you, your computer,
  your music or your use of the app is sent.**
- **Who receives it:** GitHub, Inc., which hosts the releases. GitHub processes this request under the
  [GitHub Privacy Statement](https://docs.github.com/site-policy/privacy-policies/github-general-privacy-statement).
  The Music Library project does not see or keep these requests. GitHub may show the project's maintainers download
  counts, which are totals only.
- **How to turn it off:** in **Settings → Updates**, untick "Check for updates automatically". The app then makes no
  update check, and an update it already downloaded is not installed. You can download new versions yourself
  from the releases page. Administrators can also turn updates off for good by starting the app with the environment
  variable `MLA_DISABLE_UPDATES=1`.

### Online tag lookup (off until you turn it on)

The table editor can look up an album in [MusicBrainz](https://musicbrainz.org), a free, open music database, and
suggest tags and a cover for your songs. It is **off by default**. The first time you use it, the app explains what is
sent and asks you to turn it on; you can also turn it on or off in **Settings → Online tag lookup**. While it is off,
the app refuses every lookup and sends nothing.

- **When:** only when you search or pick a result in the lookup window. Nothing runs in the background.
- **What is sent to MusicBrainz** (`musicbrainz.org`): the names in the search boxes (filled in from your tags, and you
  can change them before searching): the album and artist, or, when you look up a single song that has no album, its
  title and artist. Also the id of the release you pick. The request names the app and its version, with a link to the
  project page
  (`MusicLibraryApp/<version> ( https://github.com/jprofesional/music-library-app )`), as MusicBrainz asks of every
  program. Like any web request, it reveals your IP address.
- **What is sent to the Cover Art Archive** (`coverartarchive.org`, whose images are stored at the Internet Archive,
  `archive.org`): the id of the release you picked, to download its front cover. The same app name is sent.
- **What is not sent:** track numbers, lengths, file names, folders, other song titles or anything else about your
  library.
  Songs are matched to the release's tracks on your computer.
- **Who receives it:** the [MetaBrainz Foundation](https://metabrainz.org), which runs MusicBrainz and, with the
  Internet Archive, the Cover Art Archive. They process the requests under the
  [MetaBrainz privacy policy](https://metabrainz.org/privacy) and the
  [Internet Archive privacy policy](https://archive.org/about/terms.php). The Music Library project does not see or keep
  them.
- **What happens with the answers:** the results are shown in the table as suggestions. Nothing is written to your
  files until you accept the suggestions and save. Covers are kept in memory only, for the next few lookups.

### Nothing else

- The app loads no web fonts, scripts, images or other content from the internet. Its content security policy blocks
  that.
- Built-in spell checking is turned off, because on Linux it would download dictionaries from Google's servers.
- The app does not use Chromium's online services (such as Safe Browsing or sync), and Electron's crash reporter is
  not enabled.
- If the app ever shows a link to a website, it opens only when you click it, in your own web browser, under that
  website's privacy policy.

## Cloud folders (Google Drive, OneDrive and others)

The app can read music from cloud folders that **your own sync app** (Google Drive for desktop, OneDrive, rclone and
the like) makes available on your computer. The app reads these files like any local folder and never connects to the
cloud service itself. Opening a file that is only stored online can make your sync app download it, under that
service's own privacy policy.

## Testing in Docker

The Docker setup is for developers testing the app. It runs the same engine without the desktop window and without
the update check, and it keeps its database in a Docker volume on the machine that runs it. Online tag lookup works the
same way there: off until it is turned on in Settings.

## Code signing

Releases are not code-signed yet. Once Windows releases are signed through SignPath, signing will happen when a
release is built, not when you use the app, and will involve none of your data.

## Children

The app collects no data from anyone, children included.

## Changes to this policy

Changes to this policy are published in this file in the project's repository, and its history shows every change. If
a future version ever needed to send any data, it would be stated here first, together with how to turn it off.

## Contact

For questions about this policy, open an issue at <https://github.com/jprofesional/music-library-app/issues>.
