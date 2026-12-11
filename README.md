# Music Library

A desktop app (macOS, Windows, Linux) to search and play large music libraries — by file name and by **any**
metadata tag the files contain, including custom ID3 `TXXX` frames, comments and lyrics.

- **Search**: one search box over file names, folders and every tag value (accent- and case-insensitive, word prefixes).
- **Filters**: one per configured tag (pick values or a numeric range) + show **Albums**, **Songs** or both.
- **Scan library**: incremental (only new/changed files are re-read) or full rescan. Unplugged drives are skipped, not
  wiped.
- **Playback**: play, pause, stop, previous/next, seek, volume, play queue, playlists.
- **Cloud folders**: add the local folder of Google Drive for desktop / OneDrive (Linux: rclone).
- **Languages**: English and Spanish, switchable live in Settings (defaults to the system language). Adding a language
  is one JSON file, see [docs/TRANSLATING.md](docs/TRANSLATING.md).

See [docs/REQUIREMENTS.md](docs/REQUIREMENTS.md) and [docs/DECISIONS.md](docs/DECISIONS.md).

## Architecture

```
src/core/      Node + TypeScript: scanner (music-metadata), SQLite (node:sqlite, FTS5), HTTP API (Fastify)
src/ui/        React + Vite: search, filters, player, queue, playlists, settings
src/ui/public/locales/  one translation file per language (en.json, es.json)
src/electron/  Electron shell: runs the core in a utility process, opens the UI, auto-updates
tests/         Vitest tests for scanner and API (generate tagged MP3 fixtures on the fly)
```

The core listens on `127.0.0.1` on a random port, protected by a per-session token and a Host-header check.
No native modules: SQLite comes with Node/Electron.

## Development

Requires Node 24+.

```bash
npm install
npm run fixtures        # creates ./sample-music with tagged test MP3s
npm run dev             # core server + Vite UI at http://localhost:5173
npm test                # unit/API tests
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

The music folder is mounted read-only. The database lives in a named volume (`app-data`).

## Installers and releases

```bash
npm run dist            # installers for the current OS in ./release (unsigned)
```

| Platform | Output | Auto-update |
|---|---|---|
| macOS | `.dmg` (+ `.zip` for updates), arm64 and x64 | Only when the app is signed and notarized |
| Windows | NSIS `.exe` installer (x64 and arm64 in one file) | Yes |
| Linux | AppImage, `.deb` | AppImage yes; `.deb` by reinstalling |

Releasing (after the repository is on GitHub):

1. The repository is `github.com/jprofesional/music-library-app` (`publish` in [electron-builder.yml](electron-builder.yml)).
2. `npm version minor && git push --follow-tags` → the **Release** workflow builds all installers and publishes a GitHub
   Release; installed apps pick it up automatically.

Keeping Electron/Chromium current: Dependabot opens weekly update PRs; CI tests them on Linux and Windows; patch/minor
updates auto-merge (enable "Allow auto-merge" and require the CI checks on `main`). Major Electron updates wait for review.

macOS runners are scarce, so CI skips macOS. macOS is tested and built by the Release workflow, locally on a Mac
(`npm test`, `npm run dist`), or on demand: **Actions → CI → Run workflow** with "Also test on macOS" ticked.

Windows releases are signed through SignPath once it is set up, see [docs/CODE_SIGNING.md](docs/CODE_SIGNING.md).
macOS signing (later): add the certificate secrets listed in [.github/workflows/release.yml](.github/workflows/release.yml).

## Code signing policy

Free code signing for Windows provided by [SignPath.io](https://about.signpath.io), certificate by
[SignPath Foundation](https://signpath.org).

Only the files built from this repository by its [Release workflow](.github/workflows/release.yml) on GitHub-hosted
runners are signed: the application executable and the installer. Each signing request is approved by hand.

Team roles:

- Committers and reviewers: [jprofesional](https://github.com/jprofesional)
- Approvers: [jprofesional](https://github.com/jprofesional)

Changes from people outside the team are merged only through reviewed pull requests.

### Privacy

The app reads your music files and stores its library database on your computer only. It sends no information to other
networked systems, with one exception: on start it asks GitHub Releases
(`github.com/jprofesional/music-library-app/releases`) whether a newer version exists and downloads it if so. That request
carries the usual HTTP data (your IP address and the app version) and nothing about your music. Set the environment
variable `MLA_DISABLE_UPDATES=1` to turn the update check off.

## Configuration (core server environment variables)

| Variable | Default | Purpose |
|---|---|---|
| `MLA_DB` | `data/library.db` | SQLite database file |
| `MLA_HOST` / `MLA_PORT` | `127.0.0.1` / `4610` | Listen address (`0` = random port) |
| `MLA_MUSIC_DIRS` | – | Comma-separated folders added at startup |
| `MLA_SCAN_ON_START` | – | `1` = incremental scan at startup |
| `MLA_TOKEN` | – | Require this token on `/api` requests |
| `MLA_LOCAL_ONLY` | – | `1` = only accept `127.0.0.1`/`localhost` Host headers |
| `MLA_UI_DIR` | `dist/ui` | Built UI directory |
| `MLA_LOG` | – | `1` = request logging |

## License

[MIT](LICENSE)
