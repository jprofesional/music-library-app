// Fails when a change touches the app's code (src/) without adding a line to CHANGELOG.md.
// Used by the Changelog workflow on pull requests; the "no-changelog" label skips it (see that workflow).
//
//   node scripts/check-changelog.mjs <base-ref> <head-ref>
import { execFileSync } from 'node:child_process';

const [base, head] = process.argv.slice(2);
if (!base || !head) {
  console.error('Usage: node scripts/check-changelog.mjs <base-ref> <head-ref>');
  process.exit(2);
}
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' });

const changed = git('diff', '--name-only', `${base}...${head}`).split('\n').filter(Boolean);
const code = changed.filter((f) => f.startsWith('src/'));
if (!code.length) {
  console.log('No app code (src/) changed: no changelog entry needed.');
  process.exit(0);
}
// An entry means an added line in CHANGELOG.md that has text in it (not only a blank line or a heading).
const added = git('diff', '--unified=0', `${base}...${head}`, '--', 'CHANGELOG.md')
  .split('\n')
  .filter((l) => l.startsWith('+') && !l.startsWith('+++'))
  .map((l) => l.slice(1).trim())
  .filter((l) => l && !l.startsWith('#'));
if (added.length) {
  console.log(`App code changed (${code.length} files) and CHANGELOG.md has ${added.length} new lines.`);
  process.exit(0);
}
console.error(
  `App code changed (${code.length} files under src/), but CHANGELOG.md has no new entry.\n` +
    'Add a line under "## Unreleased" (Added / Changed / Fixed / Security) describing what users notice.\n' +
    'If users notice nothing (refactor, tests, internal tooling), add the "no-changelog" label to the pull request.',
);
process.exit(1);
