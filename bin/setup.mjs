#!/usr/bin/env node
/**
 * opencode-workspace-kit — idempotent installer for a verified OpenCode setup.
 *
 * What it does
 *   1. checks Node / OpenCode / git
 *   2. backs up ~/.config/opencode/opencode.jsonc (or opencode.json)
 *   3. installs package plugins through `opencode plugin add`
 *   3b. copies bundled Desktop plugins to plugins-override (Override tier) when the
 *      Desktop app config dir exists; otherwise to ~/.config/opencode/plugins (User tier).
 *      The User tier is auto-loaded by the CLI/server on every workspace, so a
 *      Desktop-only window plugin belongs in the Override tier only.
 *   4. merges MCP servers into config
 *   4b. fills in the DeepSeek limit/temperature tuning, compaction buffer and
 *       compaction model from opencode.template.json (only missing keys; existing
 *       user values are kept except the old 1M DeepSeek override, which is lowered
 *       to the safe 200k window)
 *   4c. installs the agent-browser CLI (pinned) + Chrome for Testing so the agent
 *       can drive pages through shell commands without MCP tool-schema overhead
 *   4d. installs the Defuddle CLI (pinned) for clean article markdown, checks the
 *       Scrapling CLI, and syncs the defuddle + scrapling-official agent skills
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
 *   node bin/setup.mjs --no-models     skip model tuning (DeepSeek limit/temperature)
 *   node bin/setup.mjs --no-browser    skip agent-browser CLI + Chrome download
 *   node bin/setup.mjs --no-scrape     skip Defuddle CLI + scraping skills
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

/**
 * Strip JSONC comments and trailing commas outside strings so a commented
 * `opencode.jsonc` can be read and merged without failing JSON.parse.
 */
function stripJsonc(text) {
  let out = '';
  let inString = false;
  let escape = false;
  let lineComment = false;
  let blockComment = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const next = text[i + 1];
    if (lineComment) {
      if (ch === '\n') { lineComment = false; out += ch; }
      continue;
    }
    if (blockComment) {
      if (ch === '*' && next === '/') { blockComment = false; i++; }
      continue;
    }
    if (inString) {
      out += ch;
      if (escape) escape = false;
      else if (ch === '\\') escape = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') { inString = true; out += ch; continue; }
    if (ch === '/' && next === '/') { lineComment = true; i++; continue; }
    if (ch === '/' && next === '*') { blockComment = true; i++; continue; }
    out += ch;
  }
  return out.replace(/,(\s*[}\]])/g, '$1');
}

/** Prefer an existing opencode.jsonc, then opencode.json; default to .jsonc. */
function resolveConfigPath() {
  for (const name of ['opencode.jsonc', 'opencode.json']) {
    const candidate = path.join(CONFIG_DIR, name);
    if (fs.existsSync(candidate)) return candidate;
  }
  return path.join(CONFIG_DIR, 'opencode.jsonc');
}

const CONFIG = resolveConfigPath();
const SKILLS_DIR = path.join(CONFIG_DIR, 'skills');
const AGENTS_TEMPLATE = path.join(ROOT, 'templates', 'AGENTS.md');
const AGENTS_DEST = path.join(CONFIG_DIR, 'AGENTS.md');
const BUNDLED_PLUGINS_DIR = path.join(ROOT, 'plugins');
const TEMPLATE = path.join(ROOT, 'opencode.template.json');

const args = new Set(process.argv.slice(2));
const DRY = args.has('--dry-run');
const FORCE = args.has('--force');
const DO_PLUGINS = !args.has('--no-plugins');
const DO_MCP = !args.has('--no-mcp');
const DO_MODELS = !args.has('--no-models');
const DO_SKILLS = !args.has('--no-skills');
const DO_AGENTS = !args.has('--no-agents');
const DO_BROWSER = !args.has('--no-browser');
const AGENT_BROWSER_VERSION = '0.45.1';
const DO_SCRAPE = !args.has('--no-scrape');
const DEFUDDLE_VERSION = '0.19.13';
const SCRAPE_SKILLS = ['defuddle', 'scrapling-official'];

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
  { spec: 'opencode-mem@3.2.0', label: 'opencode-mem' },
  { spec: '@mohak34/opencode-notifier@1.4.0', label: 'opencode-notifier' },
  {
    spec: 'superpowers@git+https://github.com/obra/superpowers.git#v7.1.0',
    label: 'superpowers',
    optional: true,
    note: 'injects a large instruction block into every session',
  },
  {
    spec: 'context-mode@2.2.24',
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
    command: ['npx', '-y', 'donsetch@5.7.17', 'mcp', '--stdio'],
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
    return { cfg: JSON.parse(stripJsonc(raw)), existed: true };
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
    if (overrideRoot) {
      // Bundled plugins are Desktop window plugins. The User tier is also
      // auto-loaded by the CLI/server on every workspace, so when the
      // privileged Override tier exists we install there only.
      const overrideDest = path.join(overrideRoot, id);
      if (DRY) {
        info(`would copy ${id} -> ${overrideDest} (Override tier only)`);
      } else {
        fs.mkdirSync(overrideRoot, { recursive: true });
        fs.cpSync(from, overrideDest, { recursive: true, force: true });
        ok(`${id} -> ${overrideDest} (Override tier, privileged: opens the Integrations dialog)`);
      }
      const staleUserCopy = path.join(userRoot, id);
      if (!DRY && fs.existsSync(staleUserCopy)) {
        warn(`${staleUserCopy} (User tier) is redundant — the CLI/server also loads it on every workspace; remove it if you do not need the Settings > Providers fallback`);
      }
      continue;
    }
    const userDest = path.join(userRoot, id);
    if (DRY) {
      info(`would copy ${id} -> ${userDest} (User tier fallback — Desktop config dir not found)`);
    } else {
      fs.mkdirSync(userRoot, { recursive: true });
      fs.cpSync(from, userDest, { recursive: true, force: true });
      ok(`${id} -> ${userDest} (User tier fallback; opens Settings > Providers)`);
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

function mergeModelTuning() {
  head('4b. Model tuning');
  if (!fs.existsSync(TEMPLATE)) {
    warn(`no template at ${TEMPLATE}`);
    return;
  }
  const tpl = JSON.parse(stripJsonc(fs.readFileSync(TEMPLATE, 'utf8').replace(/^\uFEFF/, '')));
  const models = tpl?.providers?.opencode?.models || {};
  const { cfg } = readConfig();
  cfg.providers = cfg.providers || {};
  cfg.providers.opencode = cfg.providers.opencode || {};
  cfg.providers.opencode.models = cfg.providers.opencode.models || {};

  // Fill only missing keys so user overrides survive re-runs.
  function fill(target, defaults) {
    let added = false;
    for (const [key, value] of Object.entries(defaults)) {
      if (value && typeof value === 'object' && !Array.isArray(value)) {
        if (!target[key] || typeof target[key] !== 'object') { target[key] = {}; added = true; }
        if (fill(target[key], value)) added = true;
      } else if (!(key in target)) {
        target[key] = value;
        added = true;
      }
    }
    return added;
  }

  let changed = false;
  for (const [id, tuning] of Object.entries(models)) {
    const current = cfg.providers.opencode.models[id] || {};
    const before = JSON.stringify(current);
    // Migrate the old 1M DeepSeek client override to the safe 200k window.
    if (id === 'deepseek-v4.1-flash-free'
      && current.limit?.context === 1048576
      && current.limit?.input === 1048576
      && tuning.limit) {
      current.limit.context = tuning.limit.context;
      current.limit.input = tuning.limit.input;
      warn(`${id} limit lowered 1048576 -> ${tuning.limit.context}/${tuning.limit.input} (safe auto-compaction window)`);
    }
    fill(current, tuning);
    cfg.providers.opencode.models[id] = current;
    if (JSON.stringify(current) !== before) {
      changed = true;
      const limit = current.limit || {};
      ok(`${id} -> limit context=${limit.context ?? '-'} input=${limit.input ?? '-'} output=${limit.output ?? '-'}${current.body?.temperature !== undefined ? ` temperature=${current.body.temperature}` : ''}`);
    } else {
      info(`${id} already tuned, kept as-is`);
    }
  }

  // Compaction settings: lower the old 25% buffer to 10% so auto-compaction
  // fires at ~180k on the 200k window, and route summaries through the 1M
  // free model so DeepSeek's content filter cannot block them.
  if (tpl?.compaction) {
    cfg.compaction = cfg.compaction || {};
    const before = JSON.stringify(cfg.compaction);
    if (cfg.compaction.buffer === '25%' && tpl.compaction.buffer) {
      cfg.compaction.buffer = tpl.compaction.buffer;
      warn(`compaction.buffer lowered 25% -> ${tpl.compaction.buffer}`);
    }
    fill(cfg.compaction, tpl.compaction);
    if (JSON.stringify(cfg.compaction) !== before) {
      changed = true;
      ok(`compaction -> auto=${cfg.compaction.auto} keep=${cfg.compaction.keep?.tokens ?? '-'} buffer=${cfg.compaction.buffer ?? '-'}`);
    }
  }
  if (tpl?.agents?.compaction) {
    cfg.agents = cfg.agents || {};
    cfg.agents.compaction = cfg.agents.compaction || {};
    const before = JSON.stringify(cfg.agents.compaction);
    fill(cfg.agents.compaction, tpl.agents.compaction);
    if (JSON.stringify(cfg.agents.compaction) !== before) {
      changed = true;
      ok(`agents.compaction.model = ${cfg.agents.compaction.model}`);
    }
  }

  if (!changed) return;
  if (DRY) {
    info('would write config');
    return;
  }
  writeConfig(cfg);
  ok(`${CONFIG} written (model tuning)`);
}

function installAgentBrowser() {
  head('4c. Agent browser CLI');
  if (!hasCommand('npm')) {
    warn('npm not found — skipping agent-browser');
    return;
  }
  const probe = run('agent-browser', ['--version'], { quiet: true });
  if (DRY) {
    if (probe.status === 0) info(`${probe.stdout.trim()} present`);
    else info(`would install agent-browser@${AGENT_BROWSER_VERSION} + Chrome for Testing`);
    return;
  }
  if (probe.status !== 0) {
    info(`installing agent-browser@${AGENT_BROWSER_VERSION}`);
    const npm = run('npm', ['install', '-g', `agent-browser@${AGENT_BROWSER_VERSION}`], { quiet: true });
    if (npm.status !== 0) {
      warn('agent-browser install failed — skipping CLI browser');
      return;
    }
  }
  const ver = run('agent-browser', ['--version'], { quiet: true });
  if (ver.status === 0) ok(ver.stdout.trim());
  else {
    warn('agent-browser is not on PATH after install');
    return;
  }
  const chrome = run('agent-browser', ['install'], { quiet: true });
  if (chrome.status === 0) {
    const last = (chrome.stdout || '').split(/\r?\n/).map((s) => s.trim()).filter(Boolean).pop();
    ok(last || 'Chrome for Testing ready');
  } else {
    warn('Chrome for Testing download failed — run: agent-browser install');
  }
  info('usage: agent-browser open <url>; agent-browser snapshot -i; agent-browser close');
}

function installWebScraping() {
  head('4d. Web scraping tools');
  const sc = run('scrapling', ['--version'], { quiet: true });
  if (DO_SCRAPE && hasCommand('npm')) {
    const probe = run('defuddle', ['--version'], { quiet: true });
    if (DRY) {
      if (probe.status === 0) info(`defuddle ${probe.stdout.trim()} present`);
      else info(`would install defuddle@${DEFUDDLE_VERSION}`);
    } else {
      if (probe.status !== 0) {
        info(`installing defuddle@${DEFUDDLE_VERSION}`);
        const npm = run('npm', ['install', '-g', `defuddle@${DEFUDDLE_VERSION}`], { quiet: true });
        if (npm.status !== 0) warn('defuddle install failed — clean article extraction unavailable');
      }
      const ver = run('defuddle', ['--version'], { quiet: true });
      if (ver.status === 0) ok(`defuddle ${ver.stdout.trim()}`);
      else warn('defuddle is not on PATH');
    }
  } else if (DO_SCRAPE) {
    warn('npm not found — skipping Defuddle CLI');
  }
  if (sc.status === 0) ok(sc.stdout.trim());
  else warn('scrapling CLI not found — install: uv tool install "scrapling[all]" && scrapling install');
  info('usage: defuddle parse <url> --md; scrapling extract fetch <url> <file> --ai-targeted');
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
  if (DO_SCRAPE) {
    const missing = SCRAPE_SKILLS.filter((id) => !fs.existsSync(path.join(SKILLS_DIR, id, 'SKILL.md')));
    if (!missing.length) ok(`scraping skills present (${SCRAPE_SKILLS.join(', ')})`);
    else if (DRY) info(`would sync scraping skills: ${missing.join(', ')}`);
    else {
      const sync = run(process.execPath, [path.join(ROOT, 'bin', 'sync-skills.mjs'), '--only', missing.join(',')], { quiet: true });
      if (sync.status === 0) ok(`scraping skills synced (${missing.join(', ')})`);
      else warn(`scraping skill sync failed — run: node bin/sync-skills.mjs --only ${missing.join(',')}`);
    }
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
if (DO_MODELS) mergeModelTuning();
if (DO_BROWSER) installAgentBrowser();
if (DO_SCRAPE) installWebScraping();
if (DO_SKILLS) installSkills();
if (DO_AGENTS) installAgents();

verify();

head('Done');
console.log(`Restart OpenCode to load new MCP servers, plugins and skills.
Web search sanity check: ask "search for opencode plugins and open a reddit thread".
DeepSeek tuning + free 1M-context notes: docs/DEEPSEEK.md
Docs: docs/EVIDENCE.md · Prompt for another AI: AI-PROMPT.md`);
