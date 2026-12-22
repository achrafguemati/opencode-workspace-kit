# Evidence

Every claim in this repo was checked on a Windows 11 machine, Node v24.16.0, npm 11.17.0,
Python 3.14.6, OpenCode v2.1.4, on 2026-12-08. No Docker, no WSL, no `go`, no `cargo`,
no `uv`/`uvx` installed.

## Search / fetch tier table

| Tier | Tool | Search | Fetch Google | Fetch Reddit | Verdict |
|---|---|---|---|---|---|
| 1 | **donsetch 5.7.10** | ✅ 4 hits / 1.1 s | ✅ real SERP | ✅ post + threaded comments | **primary** |
| 1 | exa (remote MCP) | ✅ | ⚠️ | ✅ own egress | primary fallback |
| 1 | context7 MCP | ✅ library docs | — | — | best for API questions |
| 1 | built-in `websearch` | ✅ | ⚠️ | ✅ | `provider: "random"` |
| 2 | open-websearch 2.2.0 | ✅ DDG only | ❌ | ❌ returns `"Reddit"` | search only |
| 2 | `@fffangchenghao/dsh-web-search` 0.24.8 | ✅ 8 hits, 3.3 k chars | ❌ | ❌ needs local Playwright | best non-primary search |
| 2 | `@zhafron/mcp-web-search` 1.3.0 | ✅ 3 hits | ? | ? | arg is **`q`**, not `query` |
| 3 | wigolo 0.3.6 | ❌ `DDG returned 202 captcha challenge` | — | — | 5.6 k stars, fails here |
| 3 | duckduckgo-mcp-server (pip) | ❌ bot detection | — | — | |
| 3 | `@dragoscirjan/mcp-searchable` 1.0.4 | ❌ returned `[]` | — | — | |
| 3 | agent-web-search v0.3.0 | ❌ `mojeek … timed out` | — | — | arg is `search_query` |
| 3 | ddgs 9.16.1 | ⚠️ brave/yahoo work, then rate-limit | — | — | never unattended |
| 4 | sweetcornna/free-search-mcp | — | — | — | **no Windows build**, not on npm |
| 4 | Role1776/mcp-retrieval | — | — | — | needs Go 1.25.5 |
| 4 | delta97/local-search | — | — | — | Docker Compose + 4 GB images |
| 4 | bumbaRasch/searxng-mcp-server | — | — | — | needs running SearXNG |
| 4 | tamb/simple-web-search-mcp | — | — | — | not published on npm |
| 4 | micaelmalta/fetch-mcp | — | — | — | `uvx` only |
| inert | firecrawl MCP | ❌ "Anonymous keyless access is unavailable" | ❌ | ❌ | needs bearer key |

"Tier 4" means *not runnable on a machine without Go/Docker/uv* — not a judgement of quality.

### The structural finding

Self-hosted search runs on the user's own egress IP. Google and Reddit block those ranges
at the network layer, so SearXNG, Crawl4AI, a local Playwright render and MCP-fetch all fail
identically. Only hosted services with independent egress (donsetch, Exa, Firecrawl with a
key, Crawl4AI Cloud) can read those sites. This is why the ladder is ordered by *egress*,
not by features or stars.

## Endpoint probes

| Endpoint | Result |
|---|---|
| `https://mcp.exa.ai/mcp` | 200 keyless; `web_search_exa` needs **both** `query` and `objective` |
| `https://mcp.firecrawl.dev/v2/mcp` | 200 keyless, but tools/list needs a bearer key for any call |
| `https://mcp.context7.com/mcp` | 200 |
| `https://api.githubcopilot.com/mcp/` | **401** without `GITHUB_PERSONAL_ACCESS_TOKEN` (note: **https**) |
| `https://r.jina.ai/<url>` | 403 on Google, blocked on Reddit |
| `https://defuddle.md/<host/path>` | 502 on Google, metadata-only on Reddit |

## Versions verified at time of writing

```
node 24.16.0 · npm 11.17.0 · opencode 2.1.4
donsetch 5.7.10 · open-websearch 2.2.0 · exa-mcp-server 3.5.1 · firecrawl-mcp 3.42.0
@playwright/mcp 0.0.86 · @upstash/context7-opencode 0.2.2 · opencode-mem 3.0.5
opencode-notifier 1.3.3 · @tarquinen/opencode-dcp 3.2.2
superpowers v7.0.2 = c62ffea8267a70de07583e153544d355b6748a56 (git only; the npm
package named "superpowers" is an unrelated 2022 package at v0.0.2)
```

## Config schema traps (from the published config schema)

| Trap | Truth |
|---|---|
| servers directly under `mcp` | deprecated; use `mcp.servers.<name>` |
| `"enabled": true` | **not a field**; `additionalProperties: false`; use `disabled` |
| `plugin` (singular) | deprecated; use `plugins` |
| `plugins: ["./file.js"]` | local paths must be **directories**; files are skipped (but `.js` files in the plugins dir are auto-discovered) |
| `provider` | deprecated; `providers` is current and uses `settings.apiKey` |
| unset `${VAR}` | substituted with an **empty string**, not left alone — set vars before referencing them |

## Other measured gotchas

- `donsetch` without `mcp --stdio` exits 0 immediately; OpenCode shows
  `failed: MCP server process exited with code 0`.
- `open-websearch` default engine (bing) → "exceeded the regional redirect limit (1)".
  DuckDuckGo works.
- `npx skills update -g` crashes the OpenCode server (reproduced 3×). `skills list` also
  reports `~/.agents/skills` as "untracked" even with a populated `.skill-lock.json`.
- A skill folder without `SKILL.md` at its root never loads. `vercel-optimize` shipped
  like that from a package-manager install.
- `opencode.json` written by PowerShell `ConvertTo-Json` has non-uniform indentation;
  naive find-and-replace editing corrupts it. Use a JSON round-trip.

## What still needs a human

| Gap | Effect | Fix |
|---|---|---|
| No search API key | built-in `websearch` depends on provider failover | free Tavily key (~1k/mo) |
| No `GITHUB_PERSONAL_ACCESS_TOKEN` | GitHub MCP unusable | mint a PAT with `repo` scope |
| No Firecrawl key | that server is inert | skip it, or add a bearer key |

## Rollback

The installer writes `opencode.json.bak-<timestamp>` next to the config.

```powershell
Copy-Item "$env:USERPROFILE\.config\opencode\opencode.json.bak-<timestamp>" `
          "$env:USERPROFILE\.config\opencode\opencode.json" -Force
```

## Search-engine routing (measured 2026-12-12)

| Engine | Working layer | Wall time | Note |
|---|---|---|---|
| Google | camofox-browser | 4.4 s | 261 KB |
| Bing | camofox-browser | 5.0 s | 124 KB, clean |
| DuckDuckGo Lite | camofox-browser | 5.6 s | 11 KB |
| Brave | camofox-browser | 11.6 s | 139 KB |
| Qwant | camofox-browser | 11.2 s | 103 KB |
| Ecosia | flaresolverr | 17.3 s | 152 KB; camofox returns a 3.5 KB shell |
| Mojeek | flaresolverr | 33.4 s | 188 KB; camofox never opens it |
| Startpage | neither | - | "Verify" wall on both |
| SearX.be | neither | - | captcha |
| Yandex | neither | - | SmartCaptcha, not Cloudflare |

Yandex is unreachable by every installed layer: SmartCaptcha is a different system from
Cloudflare, so FlareSolverr's solver does not apply; donsetch reports yandex: 0/not-asked
and its CLI has no --sources flag. Only a paid SERP API (Serper, SearchApi, Bright Data)
includes it.

Harness trap: a single camofox session dies after roughly five tabs and then silently
returns the previous page. Use a distinct --user bench<N> session per target.

uBlock Origin Lite does not help: it is Chromium-only (MV3) while the bypass stack is
Firefox-based, and ad blocking is unrelated to bot detection.

## Safe downloads (2026-12-12)

Defender posture checked: RealTimeProtection True, signatures 0 days old, PUAProtection 1,
MAPSReporting 2. in/safe-download.ps1 tested end to end on a benign file: download ->
SHA256 -> MpCmdRun -Scan exit 0 -> moved. Host rules live in C:\Users\achra\AGENTS.md
(downloads scanned before execution, services loopback-only, no Defender exclusions).
## VirusTotal gate (2026-12-12)

Hash lookup first, upload only when unknown. Tested without a key: pipeline reports `skipped: no VT key` and prints the GUI link, exit 0; with `-RequireVt` it exits 1 before touching the file. `VT_API_KEY` absent on this machine at build time. Free tier: 4 lookups/minute, 500/day. Cache: `%LOCALAPPDATA%\opencode\quarantine\vt-cache.json`, 7-day TTL.

## Keyless trust ladder (2026-12-12)

A free VT key does not exist on this machine, and no keyless multi-engine reputation API
does either. Probes:

| Service | Result |
|---|---|
| `virustotal.com/api/v3/files/<hash>` | 401 `AuthenticationRequiredError` |
| `virustotal.com/ui/files/<hash>` | 429 |
| VT GUI through camofox (7.1 s) | SPA never renders: 166 KB of CSS, no verdict text |
| VT GUI through FlareSolverr (6.8 s) | same |
| Team Cymru Malware Hash Registry (DNS TXT) | "Unspecified error" - dead |
| ThreatMiner | timeout |
| MalwareBazaar / URLhaus (abuse.ch) | 401, free Auth-Key required |
| CIRCL hashlookup | alive, 66-78 ms, but 404 on every modern Windows file (NSRL is old) |
| AlienVault OTX keyless | 200 but pulse_count 0 |
| urlscan.io keyless | 200, total 0 |

Replaced the VT-only stage with a keyless ladder: SHA256 pin -> Authenticode -> VT (optional)
-> Defender. Authenticode costs 15-70 ms and gives publisher identity plus byte integrity.

Measured end to end:

| File | Outcome | Time |
|---|---|---|
| `pslist.exe` (Microsoft-signed) | valid signature + timestamp, released | 1.5 s |
| `7zr.exe` (unsigned) | reported unsigned, released with hash warning | 1.7 s |
| `example.com` (non-PE) | "signature does not apply", released | 1.0 s |
| EICAR test file | Defender blocked the read, exit 2, never released | - |

`-RequireSigned` was verified: an unsigned download exits 1 and stays in quarantine.
## Byparr: faster FlareSolverr alternative (2026-12-12)

`ThePhaseless/Byparr` 2,184*, GPL-3, Python 3.14. Local clone at
`C:\Users\achra\tools\byparr`, server on `127.0.0.1:8192`, API-compatible with FlareSolverr
(`POST /v1`) with an extra `POST /load` that returns Trafilatura text.

| Target | Byparr | FlareSolverr |
|---|---|---|
| Cloudflare challenge (warm) | 14.1 s | 16.8 s |
| Google SERP | 11.0 s | ~17 s |
| Reddit `/r/opencodeCLI` | 12.3 s | 10-20 s |
| Cloudflare through MCP `byparr.flare_get` | 13.6 s, status 200, 7 cookies | - |

First-ever challenge: 153.7 s while the browser downloaded. Idle RSS 170 MB vs 52 MB.
DDoS-Guard and Turnstile claims are unverified: `challenge.py` has no DDoS-Guard logic and
the Turnstile demos produced no provable token.

## 2026-12-18: Parallel MCP, context-mode, DeepSeek ceiling

Environment on this pass: Node v24.24.0, OpenCode v2.4.5. Upgrades since the 2026-12-12
pass: Node 24.14.0 → 24.24.0, OpenCode 2.1.4 → 2.4.5, superpowers v7.0.2 → v7.1.0
(`c14dfd8a72ba3d699c471ed18d28d8a6ddc66bba`), opencode-notifier 1.3.3 → 1.4.0,
opencode-mem pinned 3.0.5, `context-mode` 2.2.21 added.

### Search / web research

- `parallel` remote MCP (`https://mcp.parallel.ai/mcp`) added **keyless**. Measured
  `web_search`: **1.1 s** for one query, live results (26.5 KB excerpt payload). The
  global `AGENTS.md` order is now `parallel.web_search` → `donsetch` → `exa` → built-in
  `websearch`; `web_fetch` only for specific URLs or when excerpts are thin.
- `microsoft-learn` (`https://learn.microsoft.com/api/mcp`) and `grep-app`
  (`https://mcp.grep.app`) added keyless: official MS/.NET docs and GitHub code examples
  without a PAT.
- `zhafron-search` (`npx -y @zhafron/mcp-web-search@1.3.0`) kept as DuckDuckGo fallback
  (its query arg is `q`).
- `context-mode` 2.2.21 installed: intercepts tool output over ~4 KB into
  `~/.context-mode/projects/<hash>/context.db` (SQLite tables `sources`, `chunks`,
  `line_units`) and advertises `ctx_*` tools after restart. Before the restart only the
  harness-side `Cut, N B` interception is active; stored outputs remain readable from the
  DB. A 4 KB cut is only a display cap — the full output is in SQLite.
- Per-server `timeout: { startup, catalog }` is accepted in `mcp.servers` (120000/60000
  for npx entries, 180000/60000 for donsetch and uvx entries).

### DeepSeek V4.1 Flash 1214 Free

- Catalog: 200,000 context / 32,000 output. Config override:
  `limit.context = 1048576`, `limit.input = 1048576`, `output = 32000`;
  compaction `auto: true, keep 15000, buffer 25%`; body `temperature: 0.2`.
- Measured accepted prompts up to **364,019** total tokens (`tokens.input +
  tokens.cache.read`; cache.read ≈ 15,872–16,000). Gateway rejection sits between ~364K
  and ~368.5K: `j312k` (~368.5K) and `e325k` (~383K) were rejected, then the client
  auto-compacted and retried successfully (exit 0). Log line:
  `WARN provider rejected the request as too long; compacting kind=context-overflow`.
  Lowering output to 4096 did not move the cap. Free models only work through the
  OpenCode client (raw HTTP returns `429 FreeUsageLimitError`).
- Conclusion: the `limit` override only changes the client's compaction threshold.
  The gateway enforces the ~368K ceiling server-side, so a client patch or GitHub fork
  cannot raise the free model to 1M. Full probe data and alternatives in
  [docs/DEEPSEEK.md](DEEPSEEK.md).
- Free 1M alternatives verified in the live `models.dev` catalog: `opencode/hy4-flash-free`
  (1,048,576 context — live reply OK), `opencode/nemotron-3.5-super-vl-free` (1M),
  `opencode/muse-ember-1.1-free` (1M), `opencode/subq-savant-1.4-free` (4M). OpenRouter's
  live catalog has 13 `:free` IDs, 6 of them ≥1M (e.g. `z-ai/glm-5.3:free`), capped at
  20 req/min · 50 req/day unless the account bought ≥$10 of credits.

### Memory plugin on CPU-only Windows

`opencode-mem` timed out after 60 s in its embedding subprocess. Pinning
`embeddingModel: Xenova/all-MiniLM-L6-v2` (384 dimensions), raising the timeout to 300 s
and deleting the stale 5.3 GB model cache fixed it; native memory tools load on restart.

## Dependency refresh (2026-12-19)

Registry latest re-checked on 2026-12-19 and pinned exactly in `opencode.template.json`
and `bin/setup.mjs`:

| Package | Before | After |
|---|---|---|
| donsetch | 5.7.10 | **5.7.15** |
| @playwright/mcp | 0.0.87 | **0.0.88** |
| opencode-mem | 3.0.5 | **3.1.1** |
| @upstash/context7-opencode | unpinned | **0.2.2** |
| @tarquinen/opencode-dcp | unpinned | **3.2.2** |
| @mohak34/opencode-notifier | unpinned | **1.4.0** |
| context-mode | unpinned | **2.2.22** |
| superpowers | v7.1.0 | v7.1.0 (latest) |
| open-websearch | 2.2.0 | 2.2.0 (latest) |
| @zhafron/mcp-web-search | 1.3.0 | 1.3.0 (latest) |
| mcp-flaresolverr | 1.0.0 | 1.0.0 (latest) |
| camofox-browser | 2.5.0 | 2.5.0 (latest) |
| FlareSolverr | 3.5.2 | 3.5.2 (latest) |
| Byparr | 3.1.1 | pulled 711 commits to `8958265` (2026-12-18) |
| scrapling CLI | 0.5.3 | **0.5.4** (`uv tool upgrade scrapling`) |

Smoke tests: `npx -y donsetch@5.7.15 search "opencode plugins" --max-results 3` -> exit 0,
real results (34.66 s cold: first run downloads the checksum-verified win32-x64 binary).
Byparr restarted on 8192 via `start-hidden.vbs` and `/docs` answered 200 within 2 s;
camofox-browser restarted on 9377 and reported version 2.5.0.

### Live workspace sync (2026-12-19)

Applied the v1.10.0/v1.11.0 config to `~/.config/opencode/opencode.json` (backup kept as
`opencode.json.bak-before-v1.11.0`) and installed `templates/AGENTS.md` to
`~/.config/opencode/AGENTS.md` (no previous file existed). Live `node bin/verify.mjs`:
13/13 MCP servers connected, context-mode 2.2.22 loaded, all hard checks passed.
Config: 7 plugins, 13 MCP servers, 11 providers, `compaction` (auto, keep 15,000, buffer 25%)
and the `opencode/deepseek-v4.1-flash-free` override in the existing `provider` key (kept
singular because the local `auto-sync-models.js` plugin reads `cfg.provider`; the v2 schema
now marks `provider`/`plugin` deprecated in favour of `providers`/`plugins`).

Measured MCP tool calls on this machine (2026-12-19):

| Tool | Query | Time | Result |
|---|---|---|---|
| `parallel.web_search` | donsetch latest npm version | 0.86 s | 18,813 bytes, real results |
| `microsoft-learn.microsoft_docs_search` | HttpClient GetFromJsonAsync | 0.72 s | 33,113 bytes |
| `grep-app.searchGitHub` | `opencode plugin add` | 0.71 s | 8,293 bytes |
| `zhafron-search.search_web` | "donsetch npm package" | 1.67 s | 0 items (DDG tried, empty) |
| `zhafron-search.search_web` | "OpenCode AI coding agent" | 1.07 s | results returned (Bing) |
| `zhafron-search.fetch_url` | https://example.com | 0.24 s | markdown text |

### Skill refresh (2026-12-19)

Re-checked every installed skill against upstream on 2026-12-19:

- `npx skills@1.11.0 update -g -y` updated 8 of 19 locked skills in `~/.agents/skills`
  (code-review, improve-codebase-architecture, tdd, find-skills, typography-audit,
  ui-design, ui-verification, vercel-react-best-practices) and the OpenCode server
  restarted during the run, matching the known `skills update -g` bug above.
- The remaining skills were synced with plain git clones (same method as
  `bin/sync-skills.mjs`): composition-patterns, react-view-transitions and
  vercel-optimize had upstream's `AGENTS.md` -> `REFERENCE.md` rename plus SKILL/README
  updates; last30days went **4.9.0 -> 5.0.1** (214 files, +scripts/lib/captions.py et al);
  ui-ux-pro-max went **31 -> 90 files** (upstream 2026-12-18, 18,653 B SKILL.md).
- `bin/sync-skills.mjs --list` coverage check: last30days upstream moved from repo root
  to `skills/last30days/SKILL.md`, so the manifest entry was fixed from `.` to
  `skills/last30days`. A full sync to a temp dir (`OPENCODE_SKILLS_DIR`) installed 24/24
  other skills; all 25 `.agents/skills` matched upstream main after copying upstream's
  vercel-react-best-practices `metadata.json`.
- Defender `Start-MpScan -ScanType CustomScan` on `.agents/skills`, `.opencode/skills`
  and `.config/opencode/skills`: 0 threats, realtime protection on.
- `node bin/verify.mjs`: exit 0, all hard checks passed, 13/13 MCP servers connected
  (open-websearch and zhafron-search showed pending briefly right after the server
  restart, then connected).

### Toolchain refresh (2026-12-19)

Probed npm, PyPI and GitHub; the three remaining out-of-date components were upgraded:

| Component | Before | After | How |
|---|---|---|---|
| OpenCode CLI (`@opencode/cli`) | 2.1.4 | **2.6.4** | `npm install -g @opencode/cli@latest`; npm skipped the postinstall script per allow-scripts policy, binary works: `opencode --version` = `opencode v2.6.4` |
| `uv` / `uvx` | 0.12.18 | **0.14.0** | `uv self update`; first attempt failed with `uvx.exe` locked by OpenCode's uvx MCP children, killed them, then it succeeded. `uvx --version` = 0.14.0 |
| `browser-use` | 0.13.10 | **1.0.12** | `uv tool upgrade browser-use`; `browser-use --version` = `browser-use 1.0.12 (browser-harness 0.1.16)`; executables now `browser-use`, `browser-use-tui`, `browseruse` (old `browser`/`bu` aliases removed) |

`scrapling` stayed 0.5.4, `uv tool list` shows both tools.

**MCP regression and fix:** after the upgrade `opencode mcp list` showed
`invisible-playwright` and `stealth-browser` failing with a pydantic `literal_error` on
`input_value='server/discover'`. Root cause: OpenCode 2.6.x's default `auto` MCP protocol
probes the 2026-07-28 revision via `server/discover`; `invisible-playwright-mcp` 0.74.0
pins `mcp<2` (resolves 1.30.0) and `browserstealthmcp` 0.3.4 pins `mcp==1.30.0` /
`fastmcp==2.11.2`, while PyPI `mcp` latest is 2.4.0. Fix: per-server
`"protocol": "legacy"` (schema enum `legacy | auto | 2026-07-28`) in the live config
(`C:\Users\achra\.config\opencode\opencode.json`), `opencode.template.json`,
`bin/setup.mjs` and `AI-PROMPT.md`; CI now checks the template entry. After the patch:
`opencode mcp list` -> **13 connected, 0 failed, 0 pending**; `node bin/verify.mjs` ->
exit 0, all hard checks passed (`providers=11 commands=13 plugins=7 mcp=13`). Defender
CustomScan of `C:\Users\achra\AppData\Local\hermes\bin`: clean. Note: the running OpenCode
server keeps its loaded bundle (2.6.3) until the next app restart; the global CLI on disk
is 2.6.4.

## OpenCode Desktop Connect Integration plugin (2026-12-19)

OpenCode Desktop 1.1.1 (with `opencode-cli` 2.6.4) shows a compiled model-presets popover
with no Connect/Manage button whenever a paid provider is connected. A local Desktop window
plugin (contract 1.22) restores the center **Integrations** dialog ("Connect services so
OpenCode can use them.") through the Desktop command `provider.connect`.

Bundled plugin `plugins/connect-integration` (v1.0.0): composer toolbar `+` slot at
`composer.toolbar` (`order: 90`) and a `Ctrl+Alt+C` command binding (`mod+alt+c`). An early
titlebar `AddTitlebarItem` button was removed after verification; the titlebar has no
plugin item.

Tier behaviour measured with UI Automation and screenshots:
- **User tier** (`~/.config/opencode/plugins/connect-integration`): unprivileged plugins
  are denied `Commands.Run("provider.connect")`; fallback `Layout.OpenSettings("providers")`
  opens Settings → Providers.
- **Override tier** (`%APPDATA%\rune-opencode.stable\plugins-override\connect-integration`):
  privileged (`Tier::Bundled | Dev | Override`), opens the real **Integrations** dialog.
  Desktop prompts once to enable the Override plugin ("full host access"); a file change
  changes the hash and re-triggers the prompt. `plugins-override/` is scanned at startup;
  per-plugin Reload does not rescan new roots. The live copy required one clean Desktop
  restart (pid changed; `opencode-cli` service and `opencode-pty` kept running).
- Live verification after reload + restart: titlebar connect elements = 0; composer `+`
  click opened Integrations (`Esc` closed it); `Ctrl+Alt+C` opened Integrations (`Esc`
  closed it). Plugin files: `init.js` 1484 B sha256 `55891BF6…`, `plugin.toml` 225 B
  sha256 `8F348B25…`.

## DeepSeek free compaction fix (2026-12-22, v1.12.2)

Symptom: a long session on `opencode/deepseek-v4.1-flash-free#max` failed with HTTP 400
`context_length_exceeded` and `provider.content-filter` ("Compaction summary was blocked
by the provider").

Diagnosis on this machine (Windows 11, OpenCode v2.4.5, service `127.0.0.1:28894`):

- Stuck session `ses_d64e7673affddAfjvJW81U7C6K` ("Avengers Doomsday SRT sync"):
  measured prompt 276,591 / estimatedTotal 279,212 tokens, `compactionTrigger: 786432`,
  `compactionCount: 0` — the template's old 1M DeepSeek `limit` override deferred
  compaction to ~786k, far past the gateway cap.
- Both prior auto-compaction rows (`2188`, `2231`) failed with `provider.content-filter`,
  input 156,900 tokens, zero summary output.
- Fresh probes on 2026-12-22 accepted 287,215 tokens on default and `#max`, and 364,007 on
  default; `#max` itself is not the cause. A fork of the stuck session passed at 273,265
  tokens with `#max` (reply `FORKTEST`). Why the original session hit 400 at ~279k while
  probes and the fork pass at ~273–364k is unresolved (likely gateway-side accounting or
  routing), so the fix deliberately uses a conservative client window.

Local fix applied to `~/.config/opencode/opencode.jsonc` (backup
`opencode.jsonc.bak-20261222-pre-compaction-fix`):

- `providers.opencode.models["deepseek-v4.1-flash-free"].limit` → `{context: 200000,
  input: 200000, output: 32000}`.
- `compaction.buffer` → `"10%"` (keep 15000, auto true); `agents.compaction.model` →
  `"opencode/hy4-flash-free"`.
- `opencode debug config` / `opencode debug agents` confirmed the compaction agent resolves
  to `hy4-flash-free`; the running service hot-loaded the config.

Verification on fork `ses_d64962973ffeNrH9FfNDgBT7GC`:

- `GET /api/experimental/session/<id>/context/usage` now reports `limit: 200000`,
  `compactionTrigger: 180000`, `reserve: 20000` (estimatedTotal 277,793, compacted false).
- `POST /api/session/<id>/compact` created compaction row `2255`: status `completed`,
  tokens `{input: 267945, output: 2185, reasoning: 2228}`, summary length 6,919 chars —
  the summary succeeded on `hy4-flash-free` where DeepSeek had been content-filtered.
- Next request `opencode/deepseek-v4.1-flash-free#max` on the compacted fork sent
  **39,600** prompt tokens, replied `AFTERCOMPACT`, finish `stop`, exit 0.

## Web scraping add-on: Defuddle CLI + Scrapling skill (2026-12-22, v1.12.4)

Added to complement the existing stealth stack, all keyless and zero MCP schema cost:

- `defuddle` CLI **0.19.13** installed globally (`npm install -g defuddle@0.19.13`).
  Smoke test: `defuddle --version` -> `0.19.13`; `defuddle parse https://example.com --md`
  returned clean extracted page text (no API key, no account).
- Official Scrapling agent skill `scrapling-official` synced from
  `D4Vinci/Scrapling` (`agent-skill/Scrapling-Skill`, skill version 0.5.4), and `defuddle`
  skill synced from `obsidianmd/obsidian-skills` (`plugins/obsidian/skills/defuddle`), into
  `~/.config/opencode/skills` via `node bin/sync-skills.mjs --only defuddle,scrapling-official`.
- Local Scrapling CLI upgraded `0.5.3 -> 0.5.4` (`uv tool upgrade scrapling`), matching the
  skill version; `--ai-targeted` flag verified in `scrapling extract fetch --help`.
- Local and template `AGENTS.md` now route clean article/docs extraction to
  `defuddle parse <url> --md -o <file>` and anti-bot/JS or bulk crawls to Scrapling CLI
  (`scrapling extract fetch ... --ai-targeted` / `scrapling-official` skill).
- Repo: `bin/setup.mjs` step `4d. Web scraping tools` installs pinned `defuddle@0.19.13`,
  checks the Scrapling CLI, and syncs missing `defuddle` + `scrapling-official` skills;
  `--no-scrape` skips them. `bin/verify.mjs` checks defuddle/scrapling CLIs and both skills.
  Updated `README.md`, `AI-PROMPT.md`, `docs/ANTI-BOT.md`, CI, and `package.json` 1.12.4.

## agent-browser CLI integration (2026-12-22, v1.12.3)

Evaluated `vercel-labs/agent-browser` (Apache-2.0, native Rust CLI for AI agents; 56.7k
GitHub stars, latest npm 0.45.1, repo active the same day) and added it as a **CLI only**,
not an MCP server:

- Why CLI: MCP mode (`agent-browser mcp`) exposes 33 tools (~5,335 tokens of definitions in
  a third-party 0.43.0 benchmark) and wraps actions in ~124 tokens of JSON; the CLI costs
  zero MCP schema tokens. That benchmark measured ~288 output tokens / 0.28 s for the CLI
  vs ~1,550 tokens / 3.2 s for Playwright MCP on the same 11-call task (3/3 runs passed).
- Installed on this machine: `npm i -g agent-browser` (0.45.1) and `agent-browser install`
  (Chrome for Testing 159.0.8154.112, 208 MB in `~/.agent-browser/browsers`). npm skipped
  the postinstall script under allow-scripts; the native binary worked regardless.
- Smoke test: `agent-browser open https://example.com` → `snapshot -i` returned
  `- link "Learn more" [ref=e1]`, `get text body` returned the page text,
  `agent-browser close` closed cleanly; `agent-browser skills get core` prints the
  version-matched usage guide.
- Integration: `bin/setup.mjs` step 4c installs pinned `agent-browser@0.45.1` + Chrome
  (skippable with `--no-browser`); `bin/verify.mjs` reports CLI version and Chrome presence;
  `templates/AGENTS.md` (and this machine's `~/.config/opencode/AGENTS.md`) routes browser
  tasks/UI checks to the CLI and keeps the stealth stack for Google/Cloudflare; README,
  AI-PROMPT and CI updated. It is plain Chrome over CDP, so anti-bot capability is unchanged
  — `byparr`/`camofox`/`scrapling`/`stealth-browser` remain the stealth tiers.

## Stack audit and refresh (2026-12-22, v1.12.5)

Full local audit against npm/PyPI/GitHub and the 2026-12-22 releases:

- **OpenCode CLI** 2.4.5 -> **2.6.7** (`npm i -g @opencode/cli@2.6.7`; npm postinstall
  skipped per allow-scripts policy, shims restored on reinstall). 2.6.x brings native
  Rust/Rune Desktop+Web, head+tail tool-output truncation, 1 MiB Code Mode shell output,
  session export, and matches auto-compaction to official providers. The 2.6.x MCP
  `server/discover` probe still requires `"protocol": "legacy"` for the Python pydantic
  stealth server; added to the live config (template already had it).
- **Plugins** (pins applied to local config, `opencode.template.json`, `bin/setup.mjs`,
  README, AI-PROMPT, CI): `context-mode` 2.2.22 -> **2.2.24** (serverInfo version, CLI
  upgrade timeout, scratchpad, compaction payload recompute), `opencode-mem` 3.1.1 ->
  **3.2.0** (optional Git backups/restore/multi-device sync, recall/setup fixes),
  `@upstash/context7-opencode@0.2.2`, `@tarquinen/opencode-dcp@3.2.2`,
  `@mohak34/opencode-notifier@1.4.0`, local superpowers `v7.1.0` (commit 522986d) —
  all already current. `opencode plugin check` reports all package plugins current.
- **MCP**: `donsetch` 5.7.15 -> **5.7.17** (security release: isolated screenshot
  sessions, destination checks on requests/redirects, HttpOnly cookie protection, download
  limits, MCP concurrency limits, signed installers). Other local packages already
  current: `@playwright/mcp@0.0.88`, `open-websearch@2.2.0`, `@zhafron/mcp-web-search@1.3.0`,
  `mcp-flaresolverr`, `browserstealthmcp` 0.3.4, remotes context7/exa/parallel/
  microsoft-learn/grep-app. All 11 connected under v2.6.7.
- **Tools**: `uv` 0.13.14 -> **0.14.0** (`python -m pip install --upgrade uv`; standalone
  self-update not available for pip installs), `agent-browser` 0.45.1 (current), `defuddle`
  0.19.13 (current), Scrapling 0.5.4 (current).
- **Skills**: `node bin/sync-skills.mjs` synced all 27 curated manifest skills; local
  `~/.config/opencode/skills` now has **32** valid skills (27 manifest + 5 custom:
  csharp-nullable-reference-types, dependency-injection-patterns,
  modern-csharp-coding-standards, package-management, resilient-web-research).
  OpenCode auto-loaded the newly added web/React/Vercel/quality skills.
- **Cleanup**: removed redundant User-tier copy of `connect-integration` (moved to
  `%LOCALAPPDATA%\Temp\opencode\connect-integration-user-tier-backup\`) since the
  privileged Override copy is installed; `verify.mjs` no longer warns about a duplicate.
- **Session health** (`ses_d7232099affeimHplZcTO64RzE`): compacted once at compactionCount 2,
  estimatedTotal 145,430 / measured 73,046 against limit 200,000 / trigger 180,000.
  Prompt overhead is ~8.8k system + ~6.9k tools; MCP schemas stay behind Code Mode. The
  largest bucket is read files (67.6k tokens), not tool schemas — no missing MCP needed.
- **Trends**: Parallel's Dec 18 MCP list adds only Sentry (needs a Sentry account) and
  GitHub MCP (heavy; `gh` CLI preferred) beyond already-installed Parallel, Context7 and
  Playwright. Trending skills (superpowers, mattpocock/skills, last30days) are installed;
  specialized packs like ponytail or academic-research-skills were not added.
- **Verification**: `node --check bin/setup.mjs bin/verify.mjs` clean; `node bin/verify.mjs`
  exit 0, all hard checks passed (opencode v2.6.7, 11 MCP connected, 32 skills valid,
  deepseek 200k + compaction model hy4 ok); template validation/CI one-liner passed.
