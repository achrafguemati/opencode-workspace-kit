#!/usr/bin/env node
/**
 * sync-skills.mjs — installs curated third-party skills by shallow-cloning their
 * upstream repos and copying the skill folders into ~/.config/opencode/skills.
 *
 * Why not `npx skills update`? Verified bug (2026-12-08): it reports every skill
 * in ~/.agents/skills as "untracked" and `skills update -g` crashes the OpenCode
 * server. A plain git clone + copy is boring and works everywhere.
 *
 * Usage
 *   node bin/sync-skills.mjs                sync everything in the manifest
 *   node bin/sync-skills.mjs --only ui-design,code-review
 *   node bin/sync-skills.mjs --list
 *   node bin/sync-skills.mjs --dry-run
 */

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawnSync } from 'node:child_process';

const HOME = os.homedir();
const DEST = process.env.OPENCODE_SKILLS_DIR || path.join(HOME, '.config', 'opencode', 'skills');

const args = process.argv.slice(2);
const DRY = args.includes('--dry-run');
const LIST = args.includes('--list');
const onlyIdx = args.indexOf('--only');
const ONLY = onlyIdx >= 0 ? new Set((args[onlyIdx + 1] || '').split(',').filter(Boolean)) : null;

/**
 * entries: [pathInsideRepo, installedSkillId]
 */
const SOURCES = [
  {
    repo: 'vercel-labs/agent-skills',
    entries: [
      ['skills/web-design-guidelines', 'web-design-guidelines'],
      ['skills/react-best-practices', 'vercel-react-best-practices'],
      ['skills/vercel-optimize', 'vercel-optimize'],
      ['skills/composition-patterns', 'composition-patterns'],
      ['skills/deploy-to-vercel', 'deploy-to-vercel'],
      ['skills/vercel-cli-with-tokens', 'vercel-cli-with-tokens'],
      ['skills/react-view-transitions', 'react-view-transitions'],
      ['skills/writing-guidelines', 'writing-guidelines'],
    ],
  },
  {
    repo: 'mblode/agent-skills',
    entries: [
      ['skills/typography-audit', 'typography-audit'],
      ['skills/ui-design', 'ui-design'],
      ['skills/ui-verification', 'ui-verification'],
    ],
  },
  {
    repo: 'addyosmani/web-quality-skills',
    entries: [
      ['skills/accessibility', 'accessibility'],
      ['skills/best-practices', 'best-practices'],
      ['skills/core-web-vitals', 'core-web-vitals'],
      ['skills/performance', 'performance'],
      ['skills/seo', 'seo'],
      ['skills/web-quality-audit', 'web-quality-audit'],
    ],
  },
  {
    repo: 'mattpocock/skills',
    entries: [
      ['skills/engineering/code-review', 'code-review'],
      ['skills/engineering/diagnosing-bugs', 'diagnosing-bugs'],
      ['skills/engineering/improve-codebase-architecture', 'improve-codebase-architecture'],
      ['skills/engineering/tdd', 'tdd'],
    ],
  },
  {
    repo: 'getsentry/skills',
    entries: [['skills/security-review', 'security-review']],
  },
  {
    repo: 'anthropics/skills',
    entries: [['skills/frontend-design', 'frontend-design']],
  },
  {
    repo: 'vercel-labs/skills',
    entries: [['skills/find-skills', 'find-skills']],
  },
  {
    repo: 'mvanhorn/last30days-skill',
    entries: [['skills/last30days', 'last30days']],
  },
  {
    repo: 'D4Vinci/Scrapling',
    entries: [['agent-skill/Scrapling-Skill', 'scrapling-official']],
  },
  {
    repo: 'obsidianmd/obsidian-skills',
    entries: [['plugins/obsidian/skills/defuddle', 'defuddle']],
  },
];

const C = { reset: '\x1b[0m', dim: '\x1b[2m', bold: '\x1b[1m', green: '\x1b[32m', yellow: '\x1b[33m', cyan: '\x1b[36m' };
const ok = (m) => console.log(`${C.green}ok${C.reset}   ${m}`);
const warn = (m) => console.log(`${C.yellow}warn${C.reset} ${m}`);
const info = (m) => console.log(`${C.cyan}::${C.reset}   ${m}`);

if (LIST) {
  for (const s of SOURCES) for (const [p, id] of s.entries) console.log(`${id.padEnd(32)} ${s.repo}/${p}`);
  process.exit(0);
}

const quoteWin = (s) => (/[\s"&|<>^]/.test(s) ? `"${s.replace(/"/g, '\\"')}"` : s);
const runGit = (args, inherit = false) => {
  const stdio = inherit ? 'inherit' : 'pipe';
  if (process.platform === 'win32') {
    return spawnSync([ 'git', ...args].map(quoteWin).join(' '), { shell: true, stdio, encoding: 'utf8' });
  }
  return spawnSync('git', args, { stdio, encoding: 'utf8' });
};

const git = runGit(['--version']);
if (git.status !== 0) {
  console.error('git is required for skill sync.');
  process.exit(1);
}

const loaded = new Set();
for (const s of SOURCES) {
  const wanted = s.entries.filter(([, id]) => !ONLY || ONLY.has(id));
  if (!wanted.length) continue;

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'owk-'));
  console.log(`\n${C.bold}${s.repo}${C.reset}`);
  const clone = runGit(
    ['clone', '--depth', '1', '--quiet', `https://github.com/${s.repo}.git`, tmp],
    true,
  );
  if (clone.status !== 0) {
    warn(`clone failed: ${s.repo}`);
    fs.rmSync(tmp, { recursive: true, force: true });
    continue;
  }

  for (const [rel, id] of wanted) {
    const from = path.join(tmp, rel);
    if (!fs.existsSync(path.join(from, 'SKILL.md'))) {
      warn(`${id}: no SKILL.md at ${rel} — skipped (upstream layout changed?)`);
      continue;
    }
    const to = path.join(DEST, id);
    if (DRY) {
      info(`would install ${id}`);
      continue;
    }
    fs.mkdirSync(DEST, { recursive: true });
    fs.rmSync(to, { recursive: true, force: true });
    fs.cpSync(from, to, {
      recursive: true,
      filter: (src) => !src.split(path.sep).includes('.git'),
    });
    loaded.add(id);
    ok(id);
  }
  fs.rmSync(tmp, { recursive: true, force: true });
}

console.log(`\n${loaded.size} skill(s) installed to ${DEST}`);
console.log(`${C.dim}Restart OpenCode to pick up new skill descriptions.${C.reset}`);
