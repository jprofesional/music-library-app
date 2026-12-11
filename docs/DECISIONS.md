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
