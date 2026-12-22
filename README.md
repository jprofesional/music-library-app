# Music Library

A desktop app (macOS, Windows, Linux) to search and play large music libraries — by file name and by **any**
metadata tag the files contain, including custom ID3 `TXXX` frames, comments and lyrics.

- **Search**: one search box over file names, folders and every tag value (accent- and case-insensitive, word prefixes).
- **Filters**: one per configured tag (pick values or a numeric range) + show **Albums**, **Songs** or both.
- **Scan library**: incremental (only new/changed files are re-read) or full rescan. Unplugged drives are skipped, not
  wiped.
- **Playback**: play, pause, stop, previous/next, seek, volume, play queue, playlists.
- **Tag editing**: edit one song or many at once (MP3, FLAC, Ogg/Opus, M4A, WAV, AIFF, WMA), including custom fields
  and cover art; rename files from their tags (e.g. `{albumartist}/{album}/{track:2} - {title}`). Every change can be
  undone from Settings → Edit history.
- **Cloud folders**: add the local folder of Google Drive for desktop / OneDrive (Linux: rclone).
- **Languages**: English and Spanish, switchable live in Settings (defaults to the system language). Adding a language
  is one JSON file, see [docs/TRANSLATING.md](docs/TRANSLATING.md).

See [docs/REQUIREMENTS.md](docs/REQUIREMENTS.md) and [docs/DECISIONS.md](docs/DECISIONS.md). Ideas for new features are
collected in [docs/BACKLOG.md](docs/BACKLOG.md), and what changed in each version in [CHANGELOG.md](CHANGELOG.md).

## Installing

Download the installer for your system from the [Releases](https://github.com/jprofesional/music-library-app/releases)
page: `.exe` for Windows, `.dmg` for macOS, `.AppImage` or `.deb` for Linux.

> [!WARNING]
> **The installers are not code-signed yet.** The project has not been accepted by a code signing service so far (see
> [Code signing policy](#code-signing-policy)), so Windows and macOS can't confirm who published the app and will warn
> you before opening it. The warnings mean "unknown publisher", not that a problem was found. To check that a download
> really comes from this project's own build, see [Verifying a download](#verifying-a-download).

**Windows:** your browser may say the file "isn't commonly downloaded"; choose to keep it. When you open it, Windows
shows "Windows protected your PC": click **More info**, then **Run anyway**.

**macOS:** the first time you open the app, macOS says it can't be opened. Close that message, open **System Settings
→ Privacy & Security**, scroll down to the message about **Music Library** and click **Open Anyway**, then confirm.
Until the app is signed, it can't update itself on macOS: download new versions from the Releases page.

**Linux:** no warnings. Make the AppImage executable (file properties, or `chmod +x`) and open it, or install the
`.deb` package.

## Uninstalling

Uninstalling removes the app. Your music files are never touched. What happens to the app's data (profiles, settings,
playlists and the library database) depends on what was chosen in **Settings → Your data** (each profile) and in the
admin profile's **All data** (the whole app, which comes first):

- **Windows:** the uninstaller follows those choices. It deletes the data of profiles set to "Delete", keeps those set
  to "Keep", and asks about those set to "Ask" (the default). When no profile's data is left, the whole data folder
  goes. A silent uninstall asks nothing and keeps the data of profiles set to "Ask". Updates never delete anything.
- **macOS and Linux:** nothing runs when the app is removed, so the data stays. Before removing the app, use **Delete
  my data now** (each profile) or **Delete all data now** (the admin profile), or follow step 2.

Kept data is picked up again by a reinstall.

**1. Remove the app**

| System | How |
|---|---|
| Windows | **Settings → Apps → Installed apps**, find **Music Library**, then **⋯ → Uninstall** (Windows 10: **Settings → Apps**, select it, **Uninstall**). Or **Control Panel → Programs and Features**. No administrator rights needed. |
| macOS | Quit the app, then drag **Music Library** from **Applications** to the **Trash**. |
| Linux, AppImage | Delete the `.AppImage` file. If you added it to your menu (e.g. with AppImageLauncher), remove it from there too. |
| Linux, `.deb` | `sudo apt remove music-library-app` |

**2. Optional: remove all the data by hand**

Quit the app first, then delete these folders:

| System | Library and settings | Downloaded updates |
|---|---|---|
| Windows | `%APPDATA%\Music Library` | `%LOCALAPPDATA%\music-library-app-updater` |
| macOS | `~/Library/Application Support/Music Library` | `~/Library/Caches/music-library-app-updater` |
| Linux | `~/.config/Music Library` | `~/.cache/music-library-app-updater` |

On Windows, paste the path into the File Explorer address bar. On macOS, use **Finder → Go → Go to Folder…**. The updates
folder only exists if the app has downloaded an update.

**Forgot the admin password?** Quit the app and delete `admin-password.json` in the "Library and settings" folder
above. The admin password is then `admin` again, and the app asks for a new one at the next admin sign-in. Profiles and
their data aren't affected.

## Architecture

```
src/core/      Node + TypeScript: scanner (music-metadata), SQLite (node:sqlite, FTS5), HTTP API (Fastify)
src/ui/        React + Vite: search, filters, player, queue, playlists, settings
src/ui/public/locales/  one translation file per language (en.json, es.json)
src/electron/  Electron shell: runs the core in a utility process, opens the UI, auto-updates
tests/         Vitest unit tests: core, UI logic, translations (generate tagged MP3 fixtures on the fly)
e2e/           Playwright UI acceptance tests, in a browser and in the desktop app
```

The core listens on `127.0.0.1` on a random port, protected by a per-session token and a Host-header check.
No native modules: SQLite comes with Node/Electron. More in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Development

Requires Node 24.23 or newer (the tag editor's TagLib engine needs it; Electron 45 includes it).

```bash
npm install
npm run fixtures        # creates ./sample-music with tagged test MP3s
npm run dev             # core server + Vite UI at http://localhost:5173
npm test                # unit/API tests
npm run test:coverage   # the same, with a coverage report in coverage/
npx playwright install chromium   # once, for the UI acceptance tests
npm run test:e2e        # build, then the UI acceptance tests (browser and desktop app)
npm run typecheck
npm run electron        # build and run the desktop app
```

`npm run dev` scans the folders in `MLA_MUSIC_DIRS` (default `sample-music`), e.g.
`MLA_MUSIC_DIRS=/path/to/music npm run dev`.

## Testing in Docker

Docker is for testing only: it runs the core + web UI headless, reachable from a browser.

```bash
npm run fixtures                                     # or use your own folder:
MUSIC_DIR=/path/to/music docker compose up --build   # http://localhost:4610
```

The music folder is mounted read-only, so tag editing is turned off (`MLA_READ_ONLY=1`); to test editing on a copy of
your music, see [docker-compose.yml](docker-compose.yml). The database lives in a named volume (`app-data`).
The test version is reachable only from the same computer: the port is published on `127.0.0.1` and has no password,
so don't publish it on other network interfaces.

## Installers and releases

```bash
npm run dist            # installers for the current OS in ./release (unsigned)
```

| Platform | Output | Auto-update |
|---|---|---|
| macOS | `.dmg` (+ `.zip` for updates), arm64 and x64 | Only when the app is signed and notarized |
| Windows | NSIS `.exe` installer (x64 and arm64 in one file) | Yes |
| Linux | AppImage, `.deb` | AppImage yes; `.deb` by reinstalling |

Releasing (the repository is `github.com/jprofesional/music-library-app`, `publish` in
[electron-builder.yml](electron-builder.yml)):

1. On a branch (`main` is protected), rename **Unreleased** in [CHANGELOG.md](CHANGELOG.md) to the new version and
   date (`## 1.1.0 - 2027-01-20`), add a new empty **Unreleased** section above it, and set the version with
   `npm version 1.1.0 --no-git-tag-version`. To preview the notes: `node scripts/release-notes.mjs 1.1.0`.
   Open a pull request and merge it.
2. Tag the merge commit on `main` and push the tag:
   `git checkout main && git pull && git tag v1.1.0 && git push origin v1.1.0`. The **Release** workflow checks that
   the tag matches `package.json` and that CHANGELOG.md has a section for the version (it stops before building
   otherwise), builds all installers, uploads them to a **draft** GitHub release and puts the release notes on it: the
   version's changelog section, followed by install notes (signed or not) and how to verify a download.
3. Review the draft on GitHub and click **Publish release**. Installed apps pick it up automatically.

If a build waits too long for a GitHub runner (this happens with macOS runners when GitHub is short of capacity: the
job is cancelled after about 15 minutes with "The job was not acquired by Runner"), the
[Release retry](.github/workflows/release-retry.yml) workflow re-runs just the failed jobs, up to twice. Jobs that ran
and failed are not retried. If it still fails, re-run the failed jobs by hand later (**Actions → Release → the run →
Re-run failed jobs**); the jobs that succeeded keep their results.

Every pull request that changes something users notice adds a line under **Unreleased** in the changelog. GitHub's
**Generate release notes** button still lists the merged pull requests, grouped by label
([.github/release.yml](.github/release.yml)), with Dependabot updates in their own group.

Keeping Electron/Chromium current: Dependabot opens weekly update PRs; CI tests them on Linux and Windows; patch/minor
updates auto-merge (enable "Allow auto-merge" and require the CI checks on `main`). Major Electron updates wait for review.

macOS runners are scarce, so CI skips macOS. macOS is tested and built by the Release workflow, locally on a Mac
(`npm test`, `npm run dist`), or on demand: **Actions → CI → Run workflow** with "Also test on macOS" ticked.

**Code signing is not active yet:** every release is currently published unsigned. Windows signing through SignPath
is prepared in the Release workflow and switches on once the project is accepted and set up, see
[docs/CODE_SIGNING.md](docs/CODE_SIGNING.md). macOS signing needs an Apple Developer account (later): add the certificate
secrets listed in [.github/workflows/release.yml](.github/workflows/release.yml).

### Verifying a download

Every file in a release (installers, update packages and update metadata) has a
[GitHub artifact attestation](https://docs.github.com/en/actions/security-guides/using-artifact-attestations-to-establish-provenance-for-builds):
a record, signed through [Sigstore](https://www.sigstore.dev), of the commit and workflow run that built it. To check
that a download was built by this repository's Release workflow and was not changed afterwards, use the
[GitHub CLI](https://cli.github.com):

```bash
gh attestation verify Music-Library-Setup-0.2.0.exe --repo jprofesional/music-library-app
```

An attestation is not a code signature: Windows and macOS don't read it, so it doesn't remove their warnings about
unsigned apps. It is made after signing, so it covers the signed files once signing is set up.

## Configuration (core server environment variables)

| Variable | Default | Purpose |
|---|---|---|
| `MLA_DB` | `data/library.db` | SQLite database file |
| `MLA_HOST` / `MLA_PORT` | `127.0.0.1` / `4610` | Listen address (`0` = random port) |
| `MLA_MUSIC_DIRS` | – | Comma-separated folders added at startup |
| `MLA_SCAN_ON_START` | – | `1` = incremental scan at startup |
| `MLA_TOKEN` | – | Require this token on `/api` requests |
| `MLA_LOCAL_ONLY` | – | `1` = only accept requests addressed to `127.0.0.1`, `localhost` or `[::1]` (any port). On in the desktop app, Docker and `npm run dev` |
| `MLA_UI_DIR` | `dist/ui` | Built UI directory |
| `MLA_LOG` | – | `1` = request logging |
| `MLA_READ_ONLY` | – | `1` = tag editing and renaming are off (music files are never changed) |

## Code signing policy

> [!NOTE]
> **Status: not active yet.** The project has not been accepted for free signing by SignPath Foundation so far, so the
> current releases are **unsigned**. This policy describes how releases will be signed once it is, and this note will be
> removed when the first signed release is published.

Free code signing for Windows provided by [SignPath.io](https://about.signpath.io), certificate by
[SignPath Foundation](https://signpath.org).

Only the files built from this repository by its [Release workflow](.github/workflows/release.yml) on GitHub-hosted
runners are signed: the application executable and the installer. Each signing request is approved by hand.

Team roles:

- Committers and reviewers: [jprofesional](https://github.com/jprofesional)
- Approvers: [jprofesional](https://github.com/jprofesional)

Changes from people outside the team are merged only through reviewed pull requests.

### Privacy

No telemetry, no analytics, no data collection. Your library stays on your computer. The only automatic network request
is the update check with GitHub Releases, which you can turn off in Settings → Updates. See the
[Privacy Policy](PRIVACY.md).

## License

[MIT](LICENSE). Third-party components keep their own licenses; the tag editor's TagLib engine is LGPL, see
[docs/THIRD_PARTY_NOTICES.md](docs/THIRD_PARTY_NOTICES.md).
