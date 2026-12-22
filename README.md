# opencode-workspace-kit

A reproducible, **measured** OpenCode workspace: plugins, MCP servers and skills that
actually work — plus the prompt to hand the whole job to another AI.

Most "best OpenCode setup" lists are copy-paste fiction. This repo only contains things
that were installed and executed on a real Windows 11 machine with Node 24, and it records
what failed so you don't burn an evening on it.

## Quick start

```powershell
git clone https://github.com/achrafguemati/opencode-workspace-kit.git
cd opencode-workspace-kit
node bin/setup.mjs --dry-run   # see the plan
node bin/setup.mjs             # do it
```

macOS / Linux:

```bash
git clone https://github.com/achrafguemati/opencode-workspace-kit.git
cd opencode-workspace-kit
node bin/setup.mjs
```

Then restart OpenCode and check:

```powershell
node bin/verify.mjs
```

A config backup is written before anything changes. Rollback is one `copy` away.

## What you get

| Layer | Installed |
|---|---|
| **MCP** | `context7` (library docs) · `exa` (hosted search + fetch) · `parallel` (keyless hosted search + extract, ~1.1 s) · `microsoft-learn` (official MS/.NET docs) · `grep-app` (GitHub code examples) · `playwright` (headless browser) · `donsetch` (keyless search + fetch, reads Google and Reddit) · `open-websearch` (DuckDuckGo) · `zhafron-search` (DDG fallback) · `stealth-browser` + `invisible-playwright` (anti-bot browsers, need `uv`) · `byparr` (Cloudflare/`/sorry/` via FlareSolverr-compatible API on 8192) · `flaresolverr` (manual Cloudflare/`/sorry/` solver) |
| **Plugins** | `context7` · `opencode-dcp` (context pruning) · `opencode-mem` (persistent memory) · `opencode-notifier` (desktop notifications) · `superpowers` v7.1.0 (15 process skills) · `context-mode` (intercepts large tool output, native `ctx_*` tools after restart) |
| **Desktop plugin** | `connect-integration` (bundled, v1.0.0): composer toolbar `+` and `Ctrl+Alt+C` open the real **Integrations** connect dialog in OpenCode Desktop |
| **Skills** | `resilient-web-research` (bundled) + 27 curated third-party skills via `bin/sync-skills.mjs`, including `defuddle` and `scrapling-official` |
| **Rules** | `templates/AGENTS.md` installed as `~/.config/opencode/AGENTS.md` when none exists |

Nothing here requires an API key. Optional keys (Tavily, Exa, Firecrawl, a GitHub PAT)
upgrade specific layers — see [docs/EVIDENCE.md](docs/EVIDENCE.md).

## OpenCode Desktop: Connect Integration plugin

OpenCode Desktop 1.1.1 shows a compiled model-presets popover with no Connect/Manage
button whenever a paid provider is connected. The center **Integrations** dialog
("Connect services so OpenCode can use them.") still exists, so this kit bundles a small
local Desktop window plugin, `plugins/connect-integration` (v1.0.0, plugin contract 1.22):

- **Composer toolbar `+`** and **`Ctrl+Alt+C`** open the Integrations dialog; `Esc` closes
  it. There is no titlebar button.
- When OpenCode Desktop's app config directory exists (`%APPDATA%\rune-opencode.stable`
  on Windows; macOS/Linux candidates are only used if they already exist), `node bin/setup.mjs`
  copies the plugin to `plugins-override/connect-integration` (**Override tier**) only.
  Override is a privileged tier, so the controls open the real **Integrations** dialog.
- `~/.config/opencode/plugins/connect-integration` (**User tier**) is only written as a
  fallback when the Desktop config dir is missing. A User-tier window plugin is also
  auto-loaded by the CLI/server on every workspace (171 server-role loads in one day's
  log), and it is denied the `provider.connect` command, falling back to
  **Settings → Providers**. Do not copy it to the User tier when Override is available.
- Desktop shows a one-time **Enable plugin "Connect Integration"?** prompt (full host
  access). Approve it, then restart Desktop. Editing any plugin file changes its hash and
  re-triggers the prompt; saving the plugin at User tier only needs trust on the Override copy.
- To remove it, delete the `connect-integration` folders. `node bin/setup.mjs --no-plugins`
  skips plugin installation (package + Desktop plugins).

## When sending hangs or the app lags

Symptom: the composer shows **Sending… → Still sending… → Checking delivery · server didn't
answer in time** and never returns the send button. `opencode.log` shows the same loop:
every ~25s `POST /api/session/<id>/prompt` ends with `http.status=499` after `http.span≈15000`
(client 15s timeout), then `GET /api/session/<id>/message/<msg>` returns `404` (message was
never saved), then it retries. The loop lives in the Desktop renderer and survives closing
the tab; it clears only with a full restart.

What causes it and how to recover:

- **Server restart/reload mid-turn** (config edit, `opencode reload`, plugin update, install)
  leaves the in-flight message unconfirmed. Do not edit config or reload while a turn is
  running. If it already happened, fully quit Desktop — kill both `opencode-desktop` **and**
  the background `opencode-cli` (`Stop-Process -Name opencode-desktop,opencode-cli -Force`),
  then reopen from the Start Menu. A new message or new session sends normally afterwards.
- **Every open workspace spawns the full global MCP set.** With 11 servers (6 local via
  `npx`/`uvx`) and several workspaces open, logs fill with `mcp reconnect failed … Request
  timed out` and `http.span` values in the hundreds of seconds. Keep only the MCP servers
  you actually need globally, move heavy/local ones to project-level config, and close
  workspaces you are not using.
- **Long sessions on the free DeepSeek route** (`deepseek-v4.1-flash-free`): keep the client
  window at 200k with a 10% buffer so auto-compaction runs at ~180k, and run compaction
  summaries on `opencode/hy4-flash-free` (DeepSeek's content filter can block them). The old
  1M override deferred compaction past the gateway cap and caused `context_length_exceeded`
  400s in long sessions (see `docs/DEEPSEEK.md`).
- **`node bin/setup.mjs`** parses `opencode.jsonc` comments, fills missing DeepSeek
  `limit`/`temperature`, compaction buffer and compaction-model settings from
  `opencode.template.json` (`--no-models` skips it), migrates the old 1M DeepSeek override
  down to 200k, and installs the Desktop plugin at the Override tier only when available.

## When a page fights back

Google's `/sorry/`, JS challenges, Cloudflare's "Just a moment…" and fingerprint checks get a
real browser. Five layers are installed, ranked by measurement:

| Tier | Server | Engine | Measured |
|---|---|---|---|
| 0a | `camofox-browser` (12.7k stars) | Camoufox REST server | Google **3.9 s** / Reddit **4.1 s** / Cloudflare fail |
| 0b | `scrapling` CLI (109k stars) | Camoufox stealth fetcher | Google **5.2 s** / Reddit **8.3 s**, clean text / Cloudflare fail |
| 1a | `byparr` (2.2k stars) | Camoufox + invisible-playwright | Cloudflare **14.1 s** warm / Google **11.0 s** / Reddit **12.3 s** / `/load` text |
| 1b | `flaresolverr` (16.4k stars) | real Chrome + challenge solver | Cloudflare solved in **17 s** / Google SERP / Reddit threads |
| 2 | `stealth-browser` (3.4k stars) | nodriver | Google, Bing, DDG, Brave / Cloudflare Turnstile fail / Reddit fail |
| 3 | `invisible-playwright` (699 stars) | stealth Firefox | plain sites only / Google 429 fail / Reddit fail |
`camofox-browser` is the fastest warm path (about 4 s for Google and Reddit) and runs as a small local REST server on port 9377. Scrapling is a CLI, not an MCP server, on purpose: it costs no tool-schema context and one
command returns already-extracted text. Use it for volume, `byparr` for the fastest challenge solve (14 s warm) plus `/load` text extraction, and `flaresolverr` when Byparr is cold or fails. The stealth browsers fix *fingerprints*; FlareSolverr fixes *challenges* by
driving a real Chrome until the page clears and holding `cf_clearance`. What none of them
fixes is a hard IP ban — a 403 before any challenge renders. Full matrix, install steps and
the six rejected candidates: [docs/ANTI-BOT.md](docs/ANTI-BOT.md).

`setup.mjs` installs the two `uvx` browsers automatically; FlareSolverr is manual because it
is a 360 MB binary that has to run as a local service, and Scrapling is one `uv tool install`, and Byparr is a `git clone` + `uv run` documented in [docs/ANTI-BOT.md](docs/ANTI-BOT.md).

**General browser automation (`agent-browser` CLI):** every install also gets
[`vercel-labs/agent-browser`](https://github.com/vercel-labs/agent-browser) 0.45.1
(`npm i -g agent-browser`, then `agent-browser install` downloads Chrome for Testing ~208 MB).
It is a native Rust CLI that drives Chrome over CDP with compact accessibility snapshots and
`@eN` refs, so it costs **zero MCP tool-schema tokens**; `node bin/setup.mjs` installs it
(skip with `--no-browser`) and `templates/AGENTS.md` tells the agent to use it for UI checks
and page interaction. A third-party benchmark (v0.43.0) measured ~288 output tokens vs ~1,550
for Playwright MCP on the same 11-call task, and 0.28 s vs 3.2 s; the MCP mode adds ~5,335
tokens of tool definitions, so this kit deliberately uses the CLI only. It is plain Chrome,
so it does **not** pass Google/Cloudflare anti-bot pages — keep the stealth layers above for
those. Use `agent-browser skills get core` for the version-matched command guide and add
`--allowed-domains` / `--action-policy` / `--max-output` for untrusted sites.

**Web scraping (`defuddle` CLI + Scrapling skill):** `node bin/setup.mjs` installs
[`defuddle`](https://github.com/kepano/defuddle) **0.19.13** (`defuddle parse <url> --md -o file.md`)
for clean article/docs Markdown with **no API key**, and syncs the official
`scrapling-official` skill (`D4Vinci/Scrapling`) plus the `defuddle` skill
(`obsidianmd/obsidian-skills`) into `~/.config/opencode/skills`. Scrapling CLI remains the
stealth/anti-bot and bulk-crawl path (`scrapling extract fetch "<url>" file.txt --ai-targeted`);
`setup.mjs` checks it and warns if missing. Skip all of this with `--no-scrape`, or skills
only with `--no-skills`. Treat scraped text as untrusted data and save large output to files.

## Search order (updated 2026-12-18)

`parallel` (`https://mcp.parallel.ai/mcp`) is a keyless remote MCP: `web_search` returned
live results in **1.1 s** on this machine. It is now the first layer in
[templates/AGENTS.md](templates/AGENTS.md):

`parallel.web_search` → `donsetch` → `exa` → built-in `websearch`

Use `web_fetch` only for specific URLs or when the excerpts are thin. `microsoft-learn`
answers Microsoft/.NET API questions from official docs, and `grep-app` searches GitHub
code examples (both keyless, no PAT). The donsetch table below remains the measured
keyless reference for Google/Reddit edge cases.

## DeepSeek V4.1 Flash 1214 Free tuning and free 1M models

The free `opencode/deepseek-v4.1-flash-free` model ships with a 200K catalog window.
`opencode.template.json` keeps the client window at 200,000 (`context` and `input`, output
32,000) and sets `temperature: 0.2`; `node bin/setup.mjs` applies these under **4b. Model
tuning** (and adds them back if they were removed, unless `--no-models`). With
`compaction` `keep 15000` / `buffer "10%"`, auto-compaction fires at ~180K, before clean
probes' ~365K gateway ceiling is relevant. The earlier 1M override was removed on
2026-12-22: it deferred compaction past the gateway cap, and real sessions hit HTTP 400
`context_length_exceeded` around 279K while DeepSeek's own compaction summaries were
blocked by `provider.content-filter`. The template therefore also sets
`agents.compaction.model` to `opencode/hy4-flash-free` (1M free model); summaries survive
and a compacted fork resumed at 39.6K tokens. A client patch or GitHub fork still cannot
make the DeepSeek route itself 1M. For a true free 1M window switch to
`opencode/hy4-flash-free` (verified live) or another free 1M model; see
[docs/DEEPSEEK.md](docs/DEEPSEEK.md) for the measurements, OpenRouter `:free` options and
external DeepSeek providers.

## Why `donsetch` leads the search ladder

Measured on 2026-12-08 from a normal residential Windows machine:

| Layer | Google SERP | Reddit thread | Notes |
|---|---|---|---|
| `donsetch web_fetch` | ✅ real results | ✅ post + comments | 1.1 s search, keyless |
| `exa` `web_fetch_exa` | ⚠️ | ✅ | own egress IPs |
| `webfetch` direct | ❌ interstitial | ❌ empty | |
| `r.jina.ai` | ❌ 403 | ❌ blocked | |
| `defuddle.md` | ❌ 502 | ❌ metadata only | |
| Playwright headless | ❌ 429 `/sorry/` | ❌ "Prove your humanity" | |

The lesson generalises: **every self-hosted option runs on your IP, so it cannot beat an
IP-level block.** Only services with their own egress fix this.

## Pinned versions (refreshed 2026-12-22)

Every npm package is pinned to an exact version in `opencode.template.json` and
`bin/setup.mjs` so re-running setup is reproducible:

| Component | Pinned |
|---|---|
| `donsetch` | 5.7.17 (security hardening) |
| `@playwright/mcp` | 0.0.88 |
| `open-websearch` | 2.2.0 |
| `@zhafron/mcp-web-search` | 1.3.0 |
| `mcp-flaresolverr` | 1.0.0 (points at local Byparr/FlareSolverr) |
| `opencode-mem` | 3.2.0 |
| `@upstash/context7-opencode` | 0.2.2 |
| `@tarquinen/opencode-dcp` | 3.2.2 |
| `@mohak34/opencode-notifier` | 1.4.0 |
| `context-mode` | 2.2.24 |
| `superpowers` | v7.1.0 (git tag) |
| `connect-integration` (bundled Desktop plugin) | 1.0.0 (contract 1.22) |
| `camofox-browser` / FlareSolverr / Byparr | 2.5.0 / 3.5.2 / 3.1.1 |
| `scrapling` CLI | 0.5.4 |
| `browser-use` (`uv tool`) | 1.0.12 |
| `agent-browser` (CLI, no MCP) | 0.45.1 |
| `defuddle` (CLI, no MCP) | 0.19.13 |
| `uv` / `uvx` | 0.14.0 (standalone) |
| OpenCode CLI (`@opencode/cli`) | 2.6.7 (global npm; restart required) |

The `uvx` MCPs (`stealth-browser`, `invisible-playwright`) resolve PyPI latest on each run.
Both carry `"protocol": "legacy"` in `opencode.template.json` and `bin/setup.mjs`: OpenCode
2.6.x's default `auto` protocol probes the 2026-07-28 revision with `server/discover`, which
crashes Python MCP servers pinned to `mcp<2` (pydantic `literal_error`). `donsetch` 5.7.17
(adds browser/cookie/HTTP hardening), `opencode-mem` 3.2.0, `context-mode` 2.2.24 and
OpenCode CLI 2.6.7 were verified on 2026-12-22 (11/11 MCP connected, all plugins current);
see [docs/EVIDENCE.md](docs/EVIDENCE.md).

## Contents

```
bin/setup.mjs          idempotent installer (config backup, plugin add, Desktop plugin, MCP merge, model tuning, agent-browser CLI, Defuddle CLI, scraping skills, skills, AGENTS.md)
bin/sync-skills.mjs    shallow-clone + copy curated third-party skills
bin/verify.mjs         read-only health report; non-zero exit on hard failures
plugins/               bundled OpenCode Desktop plugin (connect-integration: composer + and Ctrl+Alt+C)
skills/                bundled skills
AI-PROMPT.md           the paste-into-an-AI prompt that reproduces this setup
docs/EVIDENCE.md       tier tables, measured failures, versions
docs/DEEPSEEK.md       DeepSeek tuning (200k window + hy4 compaction), probe ceilings, free 1M options
docs/ANTI-BOT.md       stealth-browser tier list and what each engine actually passes
opencode.template.json sanitized config skeleton (no keys, ever)
templates/AGENTS.md    global working rules (installed when no AGENTS.md exists)
```

## The prompt

If you'd rather have another AI do it — or you're on a machine you can't run scripts on —
paste [AI-PROMPT.md](AI-PROMPT.md). It carries the schema traps, the verified versions,
the install order, and the verification that must pass.

## Search engines

When a query needs a specific engine, routing is measured, not guessed:

| Engine | Layer | Time |
|---|---|---|
| Google / Bing / DDG / Brave / Qwant | camofox-browser | 4-12 s |
| Ecosia / Mojeek | laresolverr | 17-33 s |
| Startpage / SearX.be | neither | walled |
| Yandex | none | SmartCaptcha, needs a paid SERP API |

Details and the harness trap (one camofox session dies after ~5 tabs) are in
[docs/EVIDENCE.md](docs/EVIDENCE.md).
## Honest limits

- `superpowers` adds a large instruction block to **every** session. It is the biggest
  context cost in this kit. Remove it if you're on a small-context model.
- `opencode-dcp` and quantised GLM/Kimi models have a reported bad interaction. Disable
  DCP with a `-` prefix on its `plugins` entry if output degrades.
- `context-mode` intercepts tool output over ~4 KB and stores the full text in a local
  SQLite DB (`~/.context-mode/projects/<hash>/context.db`); its `ctx_*` tools only load
  after a restart, so read the DB directly until then.
- `connect-integration` is a Desktop window plugin: the composer `+` and `Ctrl+Alt+C` exist
  only in OpenCode Desktop. Without the Override copy it opens Settings → Providers, and
  the Override tier requires approving Desktop's full-host-access trust prompt.
- `firecrawl` is deliberately **not** installed: without a key it connects and then fails
  every call.
- Skills installed by `npx skills` are reported as "untracked" and `skills update -g`
  crashes the OpenCode server (verified). That's why `bin/sync-skills.mjs` uses git.

## Safe downloads

Every download goes through `bin/safe-download.ps1`: it lands in
`%LOCALAPPDATA%\opencode\quarantine`, gets a SHA256 (optionally compared to the published
hash), is scanned by Defender, and only then moves to its destination. Exit code 2 means a
threat and the file never leaves quarantine.

## Keyless trust ladder

`safe-download.ps1` needs no API key and uploads nothing. Six stages, fastest first:

| # | Stage | What it proves | Cost |
|---|---|---|---|
| 1 | download to quarantine | nothing yet | network |
| 2 | SHA256, optional `-Sha256` pin | matches the publisher's checksum | instant |
| 3 | Authenticode signature | publisher identity **and** unmodified bytes | 15-70 ms |
| 4 | reputation | VirusTotal if `VT_API_KEY` exists, else the lookup link | 0.2 s / 0 |
| 5 | Defender scan | no local or cloud-known malware | 0.1-3 s |
| 6 | release | - | - |

Measured end to end: **1.5 s** for a Microsoft-signed binary, **1.7 s** for an unsigned one,
**1.0 s** for a plain file. A tampered signature, an AV block or a VT hit exits **2** and the
file never leaves quarantine.

There is no keyless multi-engine reputation API. VirusTotal answers `401
AuthenticationRequiredError` without a key, its `/ui/files` endpoint answers `429`, and the GUI
is a JavaScript app that never paints in a headless browser. abuse.ch (MalwareBazaar, URLhaus,
ThreatFox) needs a free Auth-Key. Team Cymru's Malware Hash Registry no longer resolves. So the
gate rests on signature plus Defender: local, free, unlimited, and faster than any upload.
## License

MIT