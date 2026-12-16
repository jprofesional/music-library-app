// Writes the GitHub release notes for a version: its section of CHANGELOG.md, followed by install notes (whether
// the installers are signed) and how to verify a download. Fails if CHANGELOG.md has no section for the version, so
// a release can't go out without notes.
//
//   node scripts/release-notes.mjs <version> [--windows-signed] [--out notes.md]
//
// <version> may start with "v" (a tag name). Used by the Release workflow; also handy to preview the notes locally.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const REPO = 'jprofesional/music-library-app';
const README = `https://github.com/${REPO}#`;

/** The body of the "## <version>" section (without its heading), or null when there is none. */
export function changelogSection(changelog, version) {
  const wanted = version.replace(/^v/, '');
  const lines = changelog.split(/\r?\n/);
  const isHeading = (line) => /^## /.test(line);
  // "## 0.2.0", "## [0.2.0]", "## v0.2.0", each optionally followed by " - date".
  const headingVersion = (line) => /^## \[?v?([^\]\s]+)\]?/.exec(line)?.[1];
  const start = lines.findIndex((l) => isHeading(l) && headingVersion(l) === wanted);
  if (start < 0) return null;
  let end = lines.findIndex((l, i) => i > start && isHeading(l));
  if (end < 0) end = lines.length;
  const body = lines.slice(start + 1, end).join('\n').trim();
  return body || null;
}

/**
 * Turns the changelog's links to files in the repository (relative, e.g. `PRIVACY.md` or `README.md#installing`) into
 * full links to those files at the release's tag, because relative links don't work in a GitHub release description.
 */
export function absoluteLinks(markdown, version) {
  const wanted = version.replace(/^v/, '');
  const ref = /^\d/.test(wanted) ? `v${wanted}` : 'main';
  return markdown.replace(/\]\((?![a-z][a-z0-9+.-]*:|#|\/)([^)\s]+)\)/gi, (_, path) => {
    return `](https://github.com/${REPO}/blob/${ref}/${path.replace(/^\.\//, '')})`;
  });
}

/** The install notes appended to every release: what is signed, how to get past the warnings, how to verify. */
export function installNotes({ windowsSigned = false } = {}) {
  const unsigned = windowsSigned
    ? '> [!WARNING]\n' +
      '> **The macOS app is not code-signed yet.** The first time you open it, macOS says it can\'t be opened: open\n' +
      '> **System Settings → Privacy & Security** and click **Open Anyway**. It also can\'t update itself until it is\n' +
      '> signed, so download new versions from this page. The Windows installer is signed.'
    : '> [!WARNING]\n' +
      '> **The installers are not code-signed yet,** so Windows and macOS warn you before opening the app. The\n' +
      '> warnings mean "unknown publisher", not that a problem was found. Windows: **More info → Run anyway**. macOS:\n' +
      '> **System Settings → Privacy & Security → Open Anyway**. The macOS app can\'t update itself until it is signed.';
  return [
    '## Installing',
    '',
    'Download the file for your system below: `Music-Library-Setup-….exe` for Windows, `.dmg` for macOS (`arm64` for',
    'Apple silicon), `.AppImage` or `.deb` for Linux. Step by step: [Installing](' + README + 'installing).',
    '',
    unsigned,
    '',
    'To check that a file was built by this project\'s Release workflow and not changed since, use the',
    `[GitHub CLI](https://cli.github.com): \`gh attestation verify <file> --repo ${REPO}\``,
    `([Verifying a download](${README}verifying-a-download)).`,
  ].join('\n');
}

/** The full release notes for a version; throws when CHANGELOG.md has no section for it. */
export function releaseNotes(changelog, version, options = {}) {
  const section = changelogSection(changelog, version);
  if (!section) {
    throw new Error(
      `CHANGELOG.md has no section for ${version.replace(/^v/, '')}. Rename "Unreleased" to the version ` +
        '(e.g. "## 0.2.0 - 2026-12-20") before tagging the release.',
    );
  }
  return `${absoluteLinks(section, version)}\n\n${installNotes(options)}\n`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const version = args.find((a) => !a.startsWith('--') && args[args.indexOf(a) - 1] !== '--out');
  const outIndex = args.indexOf('--out');
  const out = outIndex >= 0 ? args[outIndex + 1] : null;
  if (!version) {
    console.error('Usage: node scripts/release-notes.mjs <version> [--windows-signed] [--out notes.md]');
    process.exit(2);
  }
  const changelog = readFileSync(new URL('../CHANGELOG.md', import.meta.url), 'utf8');
  try {
    const notes = releaseNotes(changelog, version, { windowsSigned: args.includes('--windows-signed') });
    if (out) writeFileSync(out, notes);
    else process.stdout.write(notes);
  } catch (err) {
    console.error(err.message);
    process.exit(1);
  }
}
