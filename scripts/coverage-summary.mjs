// Prints the unit tests' coverage by area as a Markdown table (BL-30), for the CI run's summary page:
//   node scripts/coverage-summary.mjs >> "$GITHUB_STEP_SUMMARY"
// Reads coverage/coverage-summary.json, written by `npm run test:coverage`.
import { readFileSync } from 'node:fs';
import { relative, resolve } from 'node:path';

const summary = JSON.parse(readFileSync('coverage/coverage-summary.json', 'utf8'));
const KINDS = ['lines', 'statements', 'functions', 'branches'];
const areas = new Map();
for (const [file, data] of Object.entries(summary)) {
  if (file === 'total') continue;
  const parts = relative(resolve('.'), file).split(/[\\/]/);
  const area = parts.slice(0, 2).join('/'); // src/core, src/ui, src/electron
  const sums = areas.get(area) ?? Object.fromEntries(KINDS.map((k) => [k, { covered: 0, total: 0 }]));
  for (const k of KINDS) {
    sums[k].covered += data[k].covered;
    sums[k].total += data[k].total;
  }
  areas.set(area, sums);
}
const pct = ({ covered, total }) => (total ? `${((covered / total) * 100).toFixed(1)} %` : '–');
const rows = [...areas].sort(([a], [b]) => a.localeCompare(b)).map(([area, s]) => [area, ...KINDS.map((k) => pct(s[k]))]);
rows.push(['**All**', ...KINDS.map((k) => `**${pct(summary.total[k])}**`)]);
console.log('### Unit test coverage\n');
console.log(`| Area | ${KINDS.map((k) => k[0].toUpperCase() + k.slice(1)).join(' | ')} |`);
console.log(`|---|${KINDS.map(() => '---:').join('|')}|`);
for (const r of rows) console.log(`| ${r.join(' | ')} |`);
console.log('\nA report, not a rule: no minimum is enforced (ADR-14). The UI acceptance tests are not counted.');
