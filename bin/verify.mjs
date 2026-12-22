#!/usr/bin/env node
/**
 * verify.mjs — read-only health report for an OpenCode workspace.
 * Exits non-zero if a hard requirement is missing.
 */

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const HOME = os.homedir();
const CONFIG_DIR = process.env.OPENCODE_CONFIG_DIR || path.join(HOME, '.config', 'opencode');
/** Strip JSONC comments and trailing commas outside strings. */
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
const CONFIG = ['opencode.jsonc', 'opencode.json']
  .map((n) => path.join(CONFIG_DIR, n))
  .find((p) => fs.existsSync(p)) || path.join(CONFIG_DIR, 'opencode.jsonc');
function readJsonc(file) {
  return JSON.parse(stripJsonc(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')));
}
const SKILL_DIRS = [
  path.join(HOME, '.config', 'opencode', 'skills'),
  path.join(HOME, '.agents', 'skills'),
  path.join(HOME, '.opencode', 'skills'),
];

const C = { reset: '\x1b[0m', dim: '\x1b[2m', bold: '\x1b[1m', green: '\x1b[32m', red: '\x1b[31m', yellow: '\x1b[33m' };
let hardFail = 0;

const ok = (m) => console.log(`  ${C.green}ok${C.reset}   ${m}`);
const bad = (m) => { console.log(`  ${C.red}FAIL${C.reset} ${m}`); hardFail++; };
const warn = (m) => console.log(`  ${C.yellow}warn${C.reset} ${m}`);
const head = (m) => console.log(`\n${C.bold}${m}${C.reset}`);

function quoteWin(s) {
  return /[\s"&|<>^]/.test(s) ? `"${s.replace(/"/g, '\\"')}"` : s;
}

function sh(cmd, args = []) {
  if (process.platform === 'win32') {
    // `opencode` is a .ps1 shim: a shell is required, and args must be
    // joined into one quoted command line or they get dropped.
    const line = [cmd, ...args].map(quoteWin).join(' ');
    return spawnSync(line, { shell: true, encoding: 'utf8' });
  }
  return spawnSync(cmd, args, { encoding: 'utf8' });
}

head('Runtime');
const nodeMajor = Number(process.versions.node.split('.')[0]);
if (nodeMajor >= 22) ok(`node ${process.versions.node}`);
else warn(`node ${process.versions.node} — plugins need >= 22`);

const oc = sh('opencode', ['--version']);
if (oc.status === 0) ok(`opencode ${oc.stdout.trim()}`);
else bad('opencode not on PATH');

const ab = sh('agent-browser', ['--version']);
if (ab.status === 0) {
  ok(ab.stdout.trim());
  if (fs.existsSync(path.join(HOME, '.agent-browser', 'browsers'))) ok('agent-browser Chrome for Testing present');
  else warn('agent-browser Chrome missing — run: agent-browser install');
} else {
  warn('agent-browser CLI not installed — node bin/setup.mjs installs it (CLI-only, no MCP)');
}

const df = sh('defuddle', ['--version']);
if (df.status === 0) ok(`defuddle ${df.stdout.trim()}`);
else warn('defuddle CLI not installed — node bin/setup.mjs installs it (clean article markdown)');

const scCli = sh('scrapling', ['--version']);
if (scCli.status === 0) ok(scCli.stdout.trim());
else warn('scrapling CLI not installed — uv tool install "scrapling[all]" && scrapling install');

head('Config');
if (!fs.existsSync(CONFIG)) {
  bad(`missing ${CONFIG}`);
} else {
  try {
    const cfgRaw = fs.readFileSync(CONFIG, 'utf8').replace(/^\uFEFF/, '');
    const cfg = readJsonc(CONFIG);
    ok(`${CONFIG} (${Buffer.byteLength(cfgRaw)} bytes)`);

    const providers = Object.keys(cfg.provider || cfg.providers || {}).length;
    const commands = Object.keys(cfg.commands || {}).length;
    const plugins = Array.isArray(cfg.plugins) ? cfg.plugins.length : 0;
    const servers = cfg.mcp?.servers ? Object.keys(cfg.mcp.servers) : [];
    console.log(`       providers=${providers} commands=${commands} plugins=${plugins} mcp=${servers.length}`);

    if (cfg.plugin) warn('deprecated top-level "plugin" key present (use "plugins")');
    if (cfg.mcp) {
      const legacy = Object.keys(cfg.mcp).filter((k) => !['servers', 'timeout'].includes(k));
      if (legacy.length) warn(`legacy mcp entries outside mcp.servers: ${legacy.join(', ')}`);
    }
    for (const [name, entry] of Object.entries(cfg.mcp?.servers || {})) {
      if ('enabled' in entry) bad(`mcp.servers.${name} uses invalid field "enabled" (use "disabled")`);
      if (entry.type === 'local' && !Array.isArray(entry.command)) bad(`mcp.servers.${name} missing string[] command`);
      if (entry.type === 'remote' && !entry.url) bad(`mcp.servers.${name} missing url`);
      if (name === 'stealth-browser' && entry.protocol !== 'legacy') {
        warn('mcp.servers.stealth-browser needs "protocol": "legacy" on OpenCode 2.6.x (server/discover breaks pydantic MCP servers)');
      }
    }
    if (!cfg.websearch) warn('no websearch provider configured (built-in search may 402)');

    const ds = cfg.providers?.opencode?.models?.['deepseek-v4.1-flash-free'];
    if (ds) {
      const lim = ds.limit || {};
      if ((lim.context || 0) > 200000 || (lim.input || 0) > 200000) {
        warn(`deepseek-v4.1-flash-free limit ${lim.context}/${lim.input} exceeds the safe 200k window — auto-compaction fires too late`);
      } else {
        ok(`deepseek-v4.1-flash-free limit context=${lim.context ?? '-'} input=${lim.input ?? '-'} output=${lim.output ?? '-'}`);
      }
    } else {
      warn('deepseek-v4.1-flash-free tuning missing (run bin/setup.mjs --no-plugins --no-mcp --no-skills --no-agents)');
    }
    const compModel = cfg.agents?.compaction?.model;
    if (typeof compModel === 'string') ok(`compaction model ${compModel}`);
    else if (compModel && typeof compModel === 'object' && compModel.model) ok(`compaction model ${compModel.providerID || 'opencode'}/${compModel.model}`);
    else warn('agents.compaction.model not set — DeepSeek content filter may block compaction summaries');
    if (cfg.compaction?.buffer === '25%') warn('compaction.buffer is 25% — 10% makes a 200k window compact at ~180k');
  } catch (e) {
    bad(`invalid JSON: ${e.message}`);
  }
}

function tidy(text) {
  return (text || '').replace(/\r?\n\s*\r?\n/g, '\n').replace(/\s+$/gm, '').trimEnd();
}

head('Instructions');
const agentsPath = path.join(path.dirname(CONFIG), 'AGENTS.md');
if (fs.existsSync(agentsPath)) ok(`AGENTS.md present (${agentsPath})`);
else warn('no AGENTS.md — node bin/setup.mjs installs the bundled rules template');

head('MCP servers');
const mcp = sh('opencode', ['mcp', 'list']);
console.log(tidy(mcp.stdout).replace(/^/gm, '       ') || '       (no output)');
if (/✗|failed|error/i.test(mcp.stdout || '')) warn('at least one MCP server is not connected');

head('Plugins');
const pl = sh('opencode', ['plugin', 'list']);
console.log(tidy(pl.stdout).replace(/^/gm, '       ') || '       (no output)');

head('Desktop plugins');
const bundledPlugins = path.join(ROOT, 'plugins');
const desktopAppCandidates = process.platform === 'win32'
  ? [path.join(process.env.APPDATA || path.join(HOME, 'AppData', 'Roaming'), 'rune-opencode.stable')]
  : process.platform === 'darwin'
    ? [path.join(HOME, 'Library', 'Application Support', 'rune-opencode.stable')]
    : [path.join(process.env.XDG_CONFIG_HOME || path.join(HOME, '.config'), 'rune-opencode.stable')];
const desktopAppDir = desktopAppCandidates.find((p) => fs.existsSync(p));
const bundledIds = fs.existsSync(bundledPlugins)
  ? fs.readdirSync(bundledPlugins).filter((n) => fs.existsSync(path.join(bundledPlugins, n, 'plugin.toml')))
  : [];
if (!bundledIds.length) warn('no bundled desktop plugins found in repo');
for (const id of bundledIds) {
  const userCopy = path.join(CONFIG_DIR, 'plugins', id, 'init.js');
  if (desktopAppDir) {
    const overrideRoot = path.join(desktopAppDir, 'plugins-override');
    if (fs.existsSync(path.join(overrideRoot, id, 'init.js'))) ok(`${id} installed (Override tier, privileged: ${overrideRoot})`);
    else warn(`${id} has no Override copy in ${overrideRoot} — composer + falls back to Settings > Providers instead of the Integrations dialog`);
    if (fs.existsSync(userCopy)) warn(`${id} also present in User tier (${userCopy}) — redundant and loaded by the CLI/server on every workspace`);
  } else {
    if (fs.existsSync(userCopy)) ok(`${id} installed (User tier fallback: ${userCopy})`);
    else warn(`${id} not installed — node bin/setup.mjs copies it (User tier fallback, opens Settings > Providers)`);
    warn('OpenCode Desktop config dir not found — Override tier unavailable');
  }
}

head('Skills');
for (const dir of SKILL_DIRS) {
  if (!fs.existsSync(dir)) continue;
  const skills = fs.readdirSync(dir).filter((n) => fs.existsSync(path.join(dir, n, 'SKILL.md')));
  const broken = fs.readdirSync(dir).filter((n) => {
    const p = path.join(dir, n);
    return fs.statSync(p).isDirectory() && !fs.existsSync(path.join(p, 'SKILL.md'));
  });
  ok(`${dir} — ${skills.length} valid`);
  if (broken.length) warn(`  missing SKILL.md (never load): ${broken.join(', ')}`);
}
for (const id of ['defuddle', 'scrapling-official']) {
  if (SKILL_DIRS.some((dir) => fs.existsSync(path.join(dir, id, 'SKILL.md')))) ok(`scraping skill ${id} installed`);
  else warn(`scraping skill ${id} not installed — run: node bin/sync-skills.mjs --only ${id}`);
}

head('Search readiness');
const cfg = fs.existsSync(CONFIG) ? readJsonc(CONFIG) : {};
const servers = Object.keys(cfg.mcp?.servers || {});
for (const need of ['parallel', 'donsetch', 'exa', 'context7']) {
  if (servers.includes(need)) ok(`${need} configured`);
  else warn(`${need} not configured — web research will be weaker`);
}
const keyVars = ['EXA_API_KEY', 'TAVILY_API_KEY', 'FIRECRAWL_API_KEY', 'PARALLEL_API_KEY'];
const set = keyVars.filter((k) => process.env[k]);
if (set.length) ok(`search keys present: ${set.join(', ')}`);
else warn('no search provider API key set — built-in websearch relies on failover');

console.log(hardFail ? `\n${C.red}${hardFail} hard failure(s).${C.reset}` : `\n${C.green}All hard checks passed.${C.reset}`);
process.exit(hardFail ? 1 : 0);
