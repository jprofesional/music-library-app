// PreToolUse hook for Bash: blocks risky pushes. Exit 2 = blocked (stderr goes back to Claude).
//  - pushing to main (main is protected; changes arrive through pull requests)
//  - force pushes
//  - pushing a version tag vX.Y.Z whose commit has no "## X.Y.Z" section in CHANGELOG.md
import { execFileSync } from 'node:child_process';

let input = '';
for await (const chunk of process.stdin) input += chunk;
const command = JSON.parse(input || '{}').tool_input?.command ?? '';
const block = (why) => {
  process.stderr.write(`Blocked by .claude/hooks/guard-push.mjs: ${why}\n`);
  process.exit(2);
};

for (const part of command.split(/&&|\|\||;|\n/)) {
  const words = part.trim().split(/\s+/);
  const i = words.indexOf('push');
  if (words[0] !== 'git' || i < 0) continue;
  const args = words.slice(i + 1);
  if (args.some((a) => /^(-f|--force|--force-with-lease)(=.*)?$/.test(a) || /^\+/.test(a))) {
    block('force pushes are not allowed. Ask the user to do it themselves if it is really needed.');
  }
  const refs = args.filter((a) => !a.startsWith('-')).slice(1); // skip the remote name
  if (refs.some((r) => /(^|:)(refs\/heads\/)?main$/.test(r)) || args.includes('--all') || args.includes('--mirror')) {
    block('main is protected. Push a branch and let the user open a pull request.');
  }
  for (const tag of refs.map((r) => r.replace(/^refs\/tags\//, '')).filter((r) => /^v\d+\.\d+\.\d+/.test(r))) {
    const version = tag.slice(1);
    let changelog = '';
    try {
      changelog = execFileSync('git', ['show', `${tag}:CHANGELOG.md`], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    } catch {
      block(`tag ${tag} does not exist locally or has no CHANGELOG.md.`);
    }
    const heading = new RegExp(`^## \\[?v?${version.replace(/\./g, '\\.')}\\]?(\\s|$)`, 'm');
    if (!heading.test(changelog)) block(`CHANGELOG.md at ${tag} has no "## ${version}" section.`);
  }
}
