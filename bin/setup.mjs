#!/usr/bin/env node
/**
 * opencode-workspace-kit — idempotent installer for a verified OpenCode setup.
 *
 * What it does
 *   1. checks Node / OpenCode / git
 *   2. backs up ~/.config/opencode/opencode.json
 *   3. installs package plugins through `opencode plugin add`
 *   3b. copies bundled Desktop plugins to ~/.config/opencode/plugins (User tier)
 *      and, when the Desktop app config dir exists, plugins-override (Override tier)
 *   4. merges MCP servers into config (never touching your providers/models)
 *   5. installs bundled skills into ~/.config/opencode/skills
 *   6. installs bundled AGENTS.md when none exists (never overwrites)
 *   7. prints verification commands and runs them
 *
 * It never reads, prints or rewrites your API keys.
 *
 * Usage
 *   node bin/setup.mjs                 full setup
 *   node bin/setup.mjs --dry-run       show the plan, change nothing
 *   node bin/setup.mjs --no-plugins    skip plugins (packages + bundled Desktop)
 *   node bin/setup.mjs --no-mcp        skip MCP servers
 *   node bin/setup.mjs --no-skills     skip skills
 *   node bin/setup.mjs --no-agents     skip AGENTS.md
 *   node bin/setup.mjs --force         overwrite existing MCP entries
 */

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const HOME = os.homedir();
const CONFIG_DIR = process.env.OPENCODE_CONFIG_DIR || path.join(HOME, '.config', 'opencode');
const CONFIG = path.join(CONFIG_DIR, 'opencode.json');
const SKILLS_DIR = path.join(CONFIG_DIR, 'skills');
const AGENTS_TEMPLATE = path.join(ROOT, 'templates', 'AGENTS.md');
const AGENTS_DEST = path.join(CONFIG_DIR, 'AGENTS.md');
const BUNDLED_PLUGINS_DIR = path.join(ROOT, 'plugins');

const args = new Set(process.argv.slice(2));
const DRY = args.has('--dry-run');
const FORCE = args.has('--force');
const DO_PLUGINS = !args.has('--no-plugins');
const DO_MCP = !args.has('--no-mcp');
const DO_SKILLS = !args.has('--no-skills');
const DO_AGENTS = !args.has('--no-agents');

const C = {
  reset: '\x1b[0m', dim: '\x1b[2m', bold: '\x1b[1m',
  green: '\x1b[32m', yellow: '\x1b[33m', red: '\x1b[31m', cyan: '\x1b[36m',
};
const ok = (m) => console.log(`${C.green}ok${C.reset}   ${m}`);
const warn = (m) => console.log(`${C.yellow}warn${C.reset} ${m}`);
const bad = (m) => console.log(`${C.red}FAIL${C.reset} ${m}`);
const info = (m) => console.log(`${C.cyan}::${C.reset}   ${m}`);
const head = (m) => console.log(`\n${C.bold}${m}${C.reset}`);

/* ------------------------------------------------------------------ *
 * Verified stack. Every entry below was tested; see docs/EVIDENCE.md
 * ------------------------------------------------------------------ */

const PLUGINS = [
  { spec: '@upstash/context7-opencode@0.2.2', label: 'context7' },
  { spec: '@tarquinen/opencode-dcp@3.2.2', label: 'opencode-dcp' },
  { spec: 'opencode-mem@3.1.1', label: 'opencode-mem' },
  { spec: '@mohak34/opencode-notifier@1.4.0', label: 'opencode-notifier' },
  {
    spec: 'superpowers@git+https://github.com/obra/superpowers.git#v7.1.0',
    label: 'superpowers',
    optional: true,
    note: 'injects a large instruction block into every session',
  },
  {
    spec: 'context-mode@2.2.22',
    label: 'context-mode',
    note: 'intercepts large tool output; native ctx_* tools load after restart',
  },
];

const MCP = {
  context7: { type: 'remote', url: 'https://mcp.context7.com/mcp' },
  exa: { type: 'remote', url: 'https://mcp.exa.ai/mcp' },
  parallel: { type: 'remote', url: 'https://mcp.parallel.ai/mcp' },
  'microsoft-learn': { type: 'remote', url: 'https://learn.microsoft.com/api/mcp' },
  'grep-app': { type: 'remote', url: 'https://mcp.grep.app' },
  playwright: {
    type: 'local',
    command: ['npx', '-y', '@playwright/mcp@0.0.88', '--headless'],
    timeout: { startup: 120000, catalog: 60000 },
  },
  donsetch: {
    type: 'local',
    command: ['npx', '-y', 'donsetch@5.7.15', 'mcp', '--stdio'],
    timeout: { startup: 180000, catalog: 60000 },
  },
  'open-websearch': {
    type: 'local',
    command: ['npx', '-y', 'open-websearch@2.2.0'],
    environment: {
      DEFAULT_SEARCH_ENGINE: 'duckduckgo',
      ALLOWED_SEARCH_ENGINES: 'duckduckgo',
    },
    timeout: { startup: 120000, catalog: 60000 },
  },
  'zhafron-search': {
    type: 'local',
    command: ['npx', '-y', '@zhafron/mcp-web-search@1.3.0'],
    timeout: { startup: 120000, catalog: 60000 },
  },
  // Anti-bot tier. Both need `uv`; setup skips them when uvx is absent.
  'stealth-browser': {
    type: 'local',
    command: ['uvx', '--from', 'browserstealthmcp', 'stealth-browser-mcp'],
    protocol: 'legacy', // OpenCode 2.6.x auto probe (server/discover, 2026-07-28) crashes Python MCP servers pinned to mcp<2
    needs: 'uvx',
    harness: 'nodriver/CDP — passes Google, Bing, DDG, Brave; 101 tools',
    timeout: { startup: 180000, catalog: 60000 },
  },
  'invisible-playwright': {
    type: 'local',
    command: ['uvx', 'invisible-playwright-mcp'],
    protocol: 'legacy',
    needs: 'uvx',
    harness: 'stealth Firefox — first run downloads a browser',
    timeout: { startup: 180000, catalog: 60000 },
  },
  // Thin MCP wrapper; works once a Byparr server listens on 127.0.0.1:8192.
  byparr: {
    type: 'local',
    command: ['npx', '-y', 'mcp-flaresolverr'],
    environment: { FLARESOLVERR_URL: 'http://127.0.0.1:8192' },
    harness: 'FlareSolverr-compatible API on 8192',
    timeout: { startup: 120000, catalog: 60000 },
  },
};

/* ------------------------------------------------------------------ */

function quoteWin(s) {
  return /[\s"&|<>^]/.test(s) ? `"${s.replace(/"/g, '\\"')}"` : s;
}

function run(cmd, cmdArgs = [], opts = {}) {
  const stdio = opts.quiet ? 'pipe' : 'inherit';
  const { quiet, ...rest } = opts;
  if (process.platform === 'win32') {
    // `opencode` is a .ps1/.cmd shim on Windows, so a shell is required.
    // Build one quoted command line instead of passing args with shell:true
    // (avoids Node's DEP0190 warning and quoting surprises).
    const line = [cmd, ...cmdArgs].map(quoteWin).join(' ');
    return spawnSync(line, { shell: true, stdio, encoding: 'utf8', ...rest });
  }
  return spawnSync(cmd, cmdArgs, { stdio, encoding: 'utf8', ...rest });
}

/** True when `name` resolves on PATH. Used to skip MCP servers whose runner is missing. */
function hasCommand(name) {
  const probe = process.platform === 'win32' ? 'where' : 'which';
  const res = spawnSync(probe, [name], { stdio: 'pipe', encoding: 'utf8' });
  return res.status === 0;
}

/**
 * OpenCode Desktop app config dir (parent of `plugins-override/`).
 * Measured on Windows as %APPDATA%\rune-opencode.stable. On macOS/Linux only an
 * existing directory is used, never a speculative new one.
 */
function desktopAppConfigDir() {
  const candidates = [];
  if (process.platform === 'win32') {
    const appData = process.env.APPDATA || path.join(HOME, 'AppData', 'Roaming');
    candidates.push(path.join(appData, 'rune-opencode.stable'));
  } else if (process.platform === 'darwin') {
    candidates.push(path.join(HOME, 'Library', 'Application Support', 'rune-opencode.stable'));
  } else {
    const xdg = process.env.XDG_CONFIG_HOME || path.join(HOME, '.config');
    candidates.push(path.join(xdg, 'rune-opencode.stable'));
  }
  return candidates.find((p) => fs.existsSync(p)) || null;
}

function readConfig() {
  if (!fs.existsSync(CONFIG)) return { cfg: {}, existed: false };
  const raw = fs.readFileSync(CONFIG, 'utf8').replace(/^\uFEFF/, '');
  try {
    return { cfg: JSON.parse(raw), existed: true };
  } catch (e) {
    bad(`existing config is not valid JSON: ${CONFIG}`);
    console.error(e.message);
    process.exit(1);
  }
}

function writeConfig(cfg) {
  fs.mkdirSync(path.dirname(CONFIG), { recursive: true });
  fs.writeFileSync(CONFIG, JSON.stringify(cfg, null, 2) + '\n', 'utf8');
}

function checkPrereqs() {
  head('1. Prerequisites');
  const major = Number(process.versions.node.split('.')[0]);
  if (major >= 22) ok(`node ${process.versions.node}`);
  else {
    bad(`node ${process.versions.node} — package plugins need Node >= 22`);
    process.exit(1);
  }

  const git = run('git', ['--version'], { quiet: true });
  if (git.status === 0) ok(git.stdout.trim());
  else warn('git not found — skill sync from upstream repos will be unavailable');

  const oc = run('opencode', ['--version'], { quiet: true });
  if (oc.status === 0) ok(`opencode ${oc.stdout.trim()}`);
  else {
    bad('opencode CLI not on PATH');
    info('install: npm i -g @opencode-ai/cli');
    process.exit(1);
  }
}

function backupConfig() {
  if (!fs.existsSync(CONFIG)) {
    info(`no config yet, a fresh one will be created at ${CONFIG}`);
    return null;
  }
  const stamp = new Date().toISOString().replace(/[:.]/g, '').slice(0, 15);
  const bak = `${CONFIG}.bak-${stamp}`;
  if (!DRY) fs.copyFileSync(CONFIG, bak);
  ok(`backup -> ${path.basename(bak)}`);
  return bak;
}

function installPlugins() {
  head('3. Plugins');
  for (const p of PLUGINS) {
    if (DRY) {
      info(`would run: opencode plugin add ${p.spec}`);
      continue;
    }
    const res = run('opencode', ['plugin', 'add', p.spec], { quiet: true });
    if (res.status === 0) {
      ok(`${p.label} installed`);
    } else if (p.optional) {
      warn(`${p.label} skipped (optional)`);
    } else {
      warn(`${p.label} failed to install — continuing`);
      if (res.stderr) console.log(C.dim + res.stderr.trim().split('\n')[0] + C.reset);
    }
  }
}

function installBundledPlugins() {
  head('3b. Desktop plugins');
  if (!fs.existsSync(BUNDLED_PLUGINS_DIR)) {
    info('no bundled Desktop plugins');
    return;
  }
  const ids = fs.readdirSync(BUNDLED_PLUGINS_DIR).filter((name) => {
    const dir = path.join(BUNDLED_PLUGINS_DIR, name);
    return fs.statSync(dir).isDirectory() && fs.existsSync(path.join(dir, 'plugin.toml'));
  });
  if (!ids.length) {
    info('no bundled Desktop plugins');
    return;
  }
  const userRoot = path.join(CONFIG_DIR, 'plugins');
  const appDir = desktopAppConfigDir();
  const overrideRoot = appDir ? path.join(appDir, 'plugins-override') : null;
  for (const id of ids) {
    const from = path.join(BUNDLED_PLUGINS_DIR, id);
    const userDest = path.join(userRoot, id);
    if (DRY) {
      info(`would copy ${id} -> ${userDest}`);
    } else {
      fs.mkdirSync(userRoot, { recursive: true });
      fs.cpSync(from, userDest, { recursive: true, force: true });
      ok(`${id} -> ${userDest} (User tier; fallback opens Settings > Providers)`);
    }
    if (!overrideRoot) {
      info(`OpenCode Desktop config dir not found — Override copy skipped (${id} runs at User tier only)`);
      continue;
    }
    const overrideDest = path.join(overrideRoot, id);
    if (DRY) {
      info(`would copy ${id} -> ${overrideDest}`);
    } else {
      fs.mkdirSync(overrideRoot, { recursive: true });
      fs.cpSync(from, overrideDest, { recursive: true, force: true });
      ok(`${id} -> ${overrideDest} (Override tier, privileged: opens the Integrations dialog)`);
    }
  }
  if (!DRY && overrideRoot) {
    info('OpenCode Desktop asks once to enable an Override plugin (full host access) — approve it, then restart Desktop');
  }
}

function mergeMcp() {
  head('4. MCP servers');
  const { cfg } = readConfig();

  cfg.mcp = cfg.mcp || {};
  cfg.mcp.servers = cfg.mcp.servers || {};

  // Migrate v1-style servers that were placed directly under `mcp`.
  const RESERVED = new Set(['servers', 'timeout']);
  for (const [name, value] of Object.entries(cfg.mcp)) {
    if (RESERVED.has(name)) continue;
    if (value && typeof value === 'object' && (value.type === 'local' || value.type === 'remote')) {
      if (!cfg.mcp.servers[name]) cfg.mcp.servers[name] = value;
      delete cfg.mcp[name];
      warn(`migrated legacy mcp.${name} -> mcp.servers.${name}`);
    }
  }

  for (const [name, entry] of Object.entries(MCP)) {
    if (entry.needs && !hasCommand(entry.needs)) {
      warn(`${name} skipped (needs ${entry.needs} on PATH)`);
      continue;
    }
    if (cfg.mcp.servers[name] && !FORCE) {
      info(`${name} already present, kept as-is`);
      continue;
    }
    // `enabled` is not a valid field; `disabled` is. Strip anything invalid,
    // including installer-only hints such as `needs` and `harness`.
    const clean = JSON.parse(JSON.stringify(entry));
    for (const key of ['enabled', 'needs', 'harness', 'optional', 'note']) delete clean[key];
    cfg.mcp.servers[name] = clean;
    ok(`${name} added${entry.harness ? ` (${entry.harness})` : ''}`);
  }

  if (!cfg.websearch) {
    cfg.websearch = { provider: 'random' };
    ok('websearch.provider = random');
  }

  if (DRY) {
    info('would write config');
    return;
  }
  // Validate by round-trip before persisting.
  const text = JSON.stringify(cfg, null, 2);
  JSON.parse(text);
  writeConfig(cfg);
  ok(`${CONFIG} written (${Buffer.byteLength(text)} bytes)`);
}

function installSkills() {
  head('5. Skills');
  const src = path.join(ROOT, 'skills');
  if (!fs.existsSync(src)) {
    warn('no bundled skills directory');
    return;
  }
  fs.mkdirSync(SKILLS_DIR, { recursive: true });
  for (const name of fs.readdirSync(src)) {
    const from = path.join(src, name);
    if (!fs.statSync(from).isDirectory()) continue;
    const to = path.join(SKILLS_DIR, name);
    if (DRY) {
      info(`would copy skill ${name}`);
      continue;
    }
    fs.cpSync(from, to, { recursive: true });
    ok(`skill ${name}`);
  }
  info('more skills: node bin/sync-skills.mjs');
}

function installAgents() {
  head('6. Instructions');
  if (!fs.existsSync(AGENTS_TEMPLATE)) {
    warn('no bundled templates/AGENTS.md');
    return;
  }
  if (fs.existsSync(AGENTS_DEST)) {
    info(`${AGENTS_DEST} already exists, kept as-is`);
    return;
  }
  if (DRY) {
    info(`would copy templates/AGENTS.md -> ${AGENTS_DEST}`);
    return;
  }
  fs.mkdirSync(CONFIG_DIR, { recursive: true });
  fs.copyFileSync(AGENTS_TEMPLATE, AGENTS_DEST);
  ok(`AGENTS.md -> ${AGENTS_DEST}`);
}

function verify() {
  head('7. Verify');
  if (DRY) {
    info('skipped in dry-run');
    return;
  }
  const mcp = run('opencode', ['mcp', 'list'], { quiet: true });
  console.log(mcp.stdout?.trim() || '(no output)');
  const pl = run('opencode', ['plugin', 'list'], { quiet: true });
  console.log(pl.stdout?.trim() || '(no output)');
  console.log(`\n${C.dim}First MCP start can take 10-30s (npx cold start). A "pending" entry usually means "wait".${C.reset}`);
}

/* ------------------------------------------------------------------ */

console.log(`${C.bold}opencode-workspace-kit${C.reset} ${C.dim}${DRY ? '(dry run)' : ''}${C.reset}`);
console.log(`${C.dim}config: ${CONFIG}${C.reset}`);

checkPrereqs();
head('2. Backup');
backupConfig();

if (DO_PLUGINS) installPlugins();
if (DO_PLUGINS) installBundledPlugins();
if (DO_MCP) mergeMcp();
if (DO_SKILLS) installSkills();
if (DO_AGENTS) installAgents();

verify();

head('Done');
console.log(`Restart OpenCode to load new MCP servers, plugins and skills.
Web search sanity check: ask "search for opencode plugins and open a reddit thread".
DeepSeek tuning + free 1M-context notes: docs/DEEPSEEK.md
Docs: docs/EVIDENCE.md · Prompt for another AI: AI-PROMPT.md`);
