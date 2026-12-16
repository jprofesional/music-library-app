import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
// @ts-expect-error plain JavaScript script without type declarations
import { absoluteLinks, changelogSection, releaseNotes } from '../../scripts/release-notes.mjs';

const CHANGELOG = `# Changelog

Intro text.

## Unreleased

### Added

- Something new.

## [0.2.0] - 2026-12-20

### Fixed

- A bug.

## 0.1.0 - 2026-12-11

First release.
`;

describe('release notes from the changelog', () => {
  it('takes the section of the version, with or without "v", brackets or a date', () => {
    expect(changelogSection(CHANGELOG, '0.2.0')).toBe('### Fixed\n\n- A bug.');
    expect(changelogSection(CHANGELOG, 'v0.2.0')).toBe('### Fixed\n\n- A bug.');
    expect(changelogSection(CHANGELOG, '0.1.0')).toBe('First release.');
    expect(changelogSection(CHANGELOG, 'Unreleased')).toBe('### Added\n\n- Something new.');
  });

  it('has no section for an unknown version or a version prefix', () => {
    expect(changelogSection(CHANGELOG, '0.3.0')).toBeNull();
    expect(changelogSection(CHANGELOG, '0.2')).toBeNull();
    expect(changelogSection('## 0.4.0\n\n## 0.3.0\n', '0.4.0')).toBeNull();
  });

  it('refuses to make notes without a section, saying what to do', () => {
    expect(() => releaseNotes(CHANGELOG, 'v0.3.0')).toThrow(/no section for 0\.3\.0.*Rename "Unreleased"/);
  });

  it('adds the install notes: everything unsigned, or only macOS once Windows is signed', () => {
    const unsigned = releaseNotes(CHANGELOG, 'v0.2.0');
    expect(unsigned.startsWith('### Fixed\n\n- A bug.\n\n## Installing')).toBe(true);
    expect(unsigned).toContain('The installers are not code-signed yet');
    expect(unsigned).toContain('gh attestation verify <file> --repo jprofesional/music-library-app');

    const signed = releaseNotes(CHANGELOG, 'v0.2.0', { windowsSigned: true });
    expect(signed).toContain('The macOS app is not code-signed yet');
    expect(signed).not.toContain('The installers are not code-signed yet');
  });

  it('makes links to repository files absolute, at the release tag', () => {
    const md = 'See [policy](PRIVACY.md), [install](README.md#installing), [x](./docs/A.md), [web](https://a.b/c), [top](#x).';
    expect(absoluteLinks(md, '0.2.0')).toBe(
      'See [policy](https://github.com/jprofesional/music-library-app/blob/v0.2.0/PRIVACY.md), ' +
        '[install](https://github.com/jprofesional/music-library-app/blob/v0.2.0/README.md#installing), ' +
        '[x](https://github.com/jprofesional/music-library-app/blob/v0.2.0/docs/A.md), [web](https://a.b/c), [top](#x).',
    );
    expect(absoluteLinks('[p](PRIVACY.md)', 'Unreleased')).toBe('[p](https://github.com/jprofesional/music-library-app/blob/main/PRIVACY.md)');
    expect(releaseNotes('## 0.2.0\n\n- See [p](PRIVACY.md).\n', 'v0.2.0')).toContain('/blob/v0.2.0/PRIVACY.md)');
  });

  it('the real changelog has a section for the version in package.json, and for 0.1.0', () => {
    const real = readFileSync(new URL('../../CHANGELOG.md', import.meta.url), 'utf8');
    const { version } = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));
    expect(changelogSection(real, version), `CHANGELOG.md needs a "## ${version}" section`).toBeTruthy();
    expect(changelogSection(real, 'v0.1.0')).toMatch(/^First release\./);
  });
});
