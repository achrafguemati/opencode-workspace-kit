# Prompt: fix and complete an OpenCode workspace

Paste everything below into another AI agent that has shell access to the machine.
Replace the three `<<< >>>` fields first.

---

You are configuring **OpenCode** on a real machine, end to end. Work until the
verification at the bottom passes. Do not stop at a plan.

## Target

- OS: `<<< Windows 11 / macOS 14 / Ubuntu 24.04 >>>`
- Shell: `<<< PowerShell 5.1 / zsh / bash >>>`
- Goal: a workspace where **web search, URL fetching, library docs, memory, notifications
  and skill-driven workflows all work**, using current plugins, MCP servers and skills —
  official where good, community where the official one is missing or worse.
- Existing state: `<<< fresh install / config already has providers — preserve them >>>`

## Hard rules (these are the traps; they were all measured, not guessed)

1. **MCP servers go under `mcp.servers.<name>`.** Placing them directly under `mcp`
   still "works" but is deprecated in v2.
2. **`enabled` is not a field. Never write it.** The schema is
   `additionalProperties: false` and the only switch is `disabled: true`.
3. **Plugins use the plural key `plugins`.** The singular `plugin` is deprecated.
   Local plugin paths must be **directories**, not files — a file path is silently skipped.
   Bare `.js`/`.ts` files dropped into `~/.config/opencode/plugins/` are auto-discovered
   anyway, so the array is only needed for npm packages and directories.
4. **`provider` is deprecated; `providers` is current** and uses `settings.apiKey`
   instead of `options.apiKey`. Don't migrate a working config unless asked.
5. **Never invent a version or a repo.** Check `npm view <pkg> version` and the GitHub API
   before installing. Half the "best tool" lists circulating contain repos that do not
   build on Windows, are abandoned, or have the star count wrong by 7x.
6. **Never print, commit or paste an API key.** If the config already contains one,
   leave it exactly where it is.
7. **A self-hosted search engine cannot fix a blocked IP.** SearXNG, Crawl4AI, local
   Playwright and MCP-fetch all run on the user's own egress. Google and Reddit block
   whole datacenter/VPN ranges. Only hosted services with their own IPs work there.
   Test before recommending.
8. **Star count is not a quality signal for search MCPs.** Measure. See the tier table.

## Verified stack to install

Install in this order. Everything below was tested on Windows 11 + Node 24 in December 2026.

### a. Plugins

```
opencode plugin add @upstash/context7-opencode@0.2.2
opencode plugin add @tarquinen/opencode-dcp@3.2.2        # dynamic context pruning
opencode plugin add opencode-mem@3.1.1             # persistent memory (local Turso, no cloud)
opencode plugin add @mohak34/opencode-notifier@1.4.0     # desktop notification when a turn ends
opencode plugin add "superpowers@git+https://github.com/obra/superpowers.git#v7.1.0"
opencode plugin add context-mode@2.2.22                   # intercepts large tool output; ctx_* tools after restart
```

- **`superpowers` is not the npm package of that name** — that one is an unrelated 2022
  package at v0.0.2. You must use the git URL. It registers ~15 process skills
  (brainstorming, systematic-debugging, TDD, writing-plans, verification-before-completion…).
- **Warning to surface to the user:** superpowers injects a large instruction block into
  *every* session, and it stacks badly with `opencode-dcp`. If a free/quantised model
  (GLM, Kimi) starts behaving worse, disable DCP by prefixing its entry with `-`.
- If `plugin add` fails for a git spec on Windows, fall back to
  `git clone --depth 1 --branch v7.1.0 https://github.com/obra/superpowers.git <dir>` and
  add the **directory** path to `plugins`.
- `context-mode` intercepts tool output over ~4 KB and stores the full text in
  `~/.context-mode/projects/<hash>/context.db` (SQLite; tables `sources`, `chunks`,
  `line_units`). Its native `ctx_search`/`ctx_execute` tools only appear after a restart;
  before that the harness shows `Cut, N B. Call ctx_search({...})` and the stored copy is
  already in that DB.
- **Bundled Desktop plugin (optional, OpenCode Desktop 1.1.1):** copy
  `plugins/connect-integration` to `plugins-override/connect-integration` (Override tier,
  privileged) when the Desktop app config dir exists (`%APPDATA%\rune-opencode.stable`
  on Windows). Only fall back to `~/.config/opencode/plugins/connect-integration`
  (User tier) when that config dir is missing: the User tier is also auto-loaded by the
  CLI/server on every workspace, and it is denied `provider.connect` (Settings → Providers
  fallback). The composer `+` and `Ctrl+Alt+C` open the real **Integrations** dialog from
  the Override tier. Approve Desktop's "Enable plugin" trust prompt (full host access),
  then restart Desktop.

### b. MCP servers (merge into `mcp.servers`, preserving existing entries)

```json
{
  "context7": { "type": "remote", "url": "https://mcp.context7.com/mcp" },
  "exa":      { "type": "remote", "url": "https://mcp.exa.ai/mcp" },
  "parallel": { "type": "remote", "url": "https://mcp.parallel.ai/mcp" },
  "microsoft-learn": { "type": "remote", "url": "https://learn.microsoft.com/api/mcp" },
  "grep-app": { "type": "remote", "url": "https://mcp.grep.app" },
  "playwright": {
    "type": "local",
    "command": ["npx", "-y", "@playwright/mcp@0.0.88", "--headless"],
    "timeout": { "startup": 120000, "catalog": 60000 }
  },
  "donsetch": {
    "type": "local",
    "command": ["npx", "-y", "donsetch@5.7.15", "mcp", "--stdio"],
    "timeout": { "startup": 180000, "catalog": 60000 }
  },
  "open-websearch": {
    "type": "local",
    "command": ["npx", "-y", "open-websearch@2.2.0"],
    "environment": {
      "DEFAULT_SEARCH_ENGINE": "duckduckgo",
      "ALLOWED_SEARCH_ENGINES": "duckduckgo"
    },
    "timeout": { "startup": 120000, "catalog": 60000 }
  },
  "zhafron-search": {
    "type": "local",
    "command": ["npx", "-y", "@zhafron/mcp-web-search@1.3.0"],
    "timeout": { "startup": 120000, "catalog": 60000 }
  }
}
```

Also set `"websearch": { "provider": "random" }` at the top level.

Notes that save hours:
- **Web research order (2026-12-18):** `parallel.web_search` → `donsetch` → `exa` →
  built-in `websearch`. `parallel` is a keyless hosted remote MCP (measured 1.1 s for one
  query, own egress). Call `web_fetch` only for specific URLs or when excerpts are thin.
  `microsoft-learn` answers Microsoft/.NET API questions from official docs; `grep-app`
  searches GitHub code examples without a PAT. `zhafron-search` is a DuckDuckGo fallback
  (its query arg is `q`). `parallel` signatures: `web_search({ objective, search_queries? })`,
  `web_fetch({ urls[], objective })`.
- **Per-server timeouts:** `"timeout": { "startup": 120000, "catalog": 60000 }` (180000
  startup for `donsetch` and uvx tools) avoids false startup failures on cold npx caches.
- `donsetch` **requires the `mcp --stdio` arguments**. Without them the server exits
  with code 0 and OpenCode reports `failed: MCP server process exited with code 0`.
- `exa`'s `web_search_exa` requires **both** `query` and `objective`. Omitting either
  is a validation error.
- `open-websearch`'s default engine (bing) fails with "exceeded the regional redirect
  limit"; pin it to DuckDuckGo as above.
- First `opencode mcp list` often shows `pending` for npx-based servers. Wait, then re-run.

### b2. Anti-bot browsers (only when pages run fingerprint or JS challenges)

`stealth-browser` and `invisible-playwright` need `uv`/`uvx`; skip them if `uvx` is not on
PATH. `byparr` and `flaresolverr` are the two that beat Cloudflare, and each is a separate
install — a Windows binary plus a thin MCP wrapper.

```json
"stealth-browser": {
  "type": "local",
  "command": ["uvx", "--from", "browserstealthmcp", "stealth-browser-mcp"],
  "protocol": "legacy",
  "timeout": { "startup": 180000, "catalog": 60000 }
},
"invisible-playwright": {
  "type": "local",
  "command": ["uvx", "invisible-playwright-mcp"],
  "protocol": "legacy",
  "timeout": { "startup": 180000, "catalog": 60000 }
},
"flaresolverr": {
  "type": "local",
  "command": ["npx", "-y", "mcp-flaresolverr"],
  "environment": { "FLARESOLVERR_URL": "http://127.0.0.1:8191" },
  "timeout": { "startup": 120000, "catalog": 60000 }
},
"byparr": {
  "type": "local",
  "command": ["npx", "-y", "mcp-flaresolverr"],
  "environment": { "FLARESOLVERR_URL": "http://127.0.0.1:8192" },
  "timeout": { "startup": 120000, "catalog": 60000 }
}
```

- **OpenCode 2.6.x MCP protocol note:** the client's default `auto` handshake probes the 2026-07-28 revision with `server/discover`; Python `uvx` MCP servers pinned to `mcp<2` crash on it with a pydantic `literal_error`. Both entries above set `"protocol": "legacy"` (schema enum `legacy | auto | 2026-07-28`) to force the classic initialize handshake. Keep it on any Python MCP server.
- **General browser CLI — `agent-browser` 0.45.1 (not MCP):** `npm i -g agent-browser@0.45.1`, then `agent-browser install` once (downloads Chrome for Testing, ~208 MB). Native Rust CLI over CDP with compact snapshots and `@eN` refs: `agent-browser open <url>` → `agent-browser snapshot -i` → act on refs → `agent-browser close`. Costs zero MCP tool-schema tokens (MCP mode would add ~5,335 tokens of definitions); third-party benchmark v0.43.0: ~288 output tokens / 0.28 s vs Playwright MCP ~1,550 tokens / 3.2 s on an 11-call task. Run `agent-browser skills get core` for the version-matched guide. Plain Chrome — it does not pass Google/Cloudflare; use the stealth tiers below for those. For untrusted sites add `--allowed-domains`, `--action-policy`, `--max-output`. `setup.mjs` installs it (`--no-browser` skips).
- **Clean article/docs text — `defuddle` 0.19.13 (CLI, no MCP, no API key):** `npm i -g defuddle@0.19.13`, then `defuddle parse <url> --md -o page.md` (or `-p title` / `--json`). Best first try for plain articles/docs; strips nav/ads. For big pages save to a file and read only needed ranges. `setup.mjs` installs it (`--no-scrape` skips).
- **Tier 0a - `camofox-browser` (12.7k*star*):** `npm i -g camofox-browser`, then `camofox open "<URL>" --format json` and `camofox get-text`. Server on port 9377. Measured Google 3.9 s, Reddit 4.1 s, Cloudflare FAIL. First run needs `npm run browser:install` in the package dir.
- **Tier 0 — `scrapling` (109k★), a CLI not an MCP.** `uv tool install "scrapling[all]"` then
  `scrapling install` once. Core-only installs are broken (`ModuleNotFoundError: click`).
  Fetch with `scrapling extract fetch "<URL>" "$env:TEMP\page.txt" --timeout 90000
  --disable-resources --ai-targeted`; the `.txt` extension returns extracted text, not HTML.
  Measured: Google **5.2 s**, Reddit **8.3 s** with real titles, Cloudflare ❌ even with
  `--solve-cloudflare`. Keep it as a CLI — adding it as an MCP costs schema context for one
  command. Install the official `scrapling-official` skill (below) so the agent uses the
  current API and always passes `--ai-targeted` to CLI commands.
- **Tier 1a - `byparr` (2.2k stars).** Clone `https://github.com/ThePhaseless/Byparr`, then
  run `uv run main.py` with `HOST=127.0.0.1` and `PORT=8192`. Same `/v1` API as FlareSolverr,
  so the same `mcp-flaresolverr` wrapper works. Measured: Cloudflare **14.1 s** warm (vs 16.8 s),
  Google **11.0 s**, Reddit **12.3 s**. `POST /load {"urls":[...]}` returns Trafilatura text
  instead of HTML. The first challenge ever takes ~154 s while Camoufox downloads - do not abort.
  DDoS-Guard and Turnstile claims are unverified; `challenge.py` implements Cloudflare only.
- **Tier 1b - `flaresolverr` (16.4k stars).** Download `flaresolverr_windows_x64.zip` from its
  GitHub releases, extract, run `flaresolverr.exe`. Measured: Cloudflare solved in **17 s**
  with `cf_clearance`, Google SERP, Reddit threads. It binds `0.0.0.0:8191`; Byparr binds
  `127.0.0.1`. Output is raw HTML - extract the text, never dump 1 MB into context.
Tier 2 — `stealth-browser` (3.4k★, nodriver).** Measured passing Google, Bing, DDG and
  Brave; failing Cloudflare's managed challenge and Reddit.
- **Tier 3 — `invisible-playwright` (699★, stealth Firefox).** First run downloads a browser,
  so `browser_open` returns `{"opened": false, "cause": "downloading"}` until it finishes.
  Measured worse than both above on this IP.
- **What none of them fix:** a hard IP ban (a `403` before any challenge renders). If that is
  the failure, only a different egress — residential proxy or Tor — changes it.
- Do not install `playwright-stealth-mcp` (archived) or `playwright-extra` /
  `puppeteer-extra-plugin-stealth` (no release since 2023).
- `stealth-browser`'s `get_page_content` saves pages over ~100 KB to a file and returns a
  path. Use `execute_script` to extract just the text you need.
- Autostart for both solvers without admin: a startup-folder shortcut to `wscript.exe`
  running a `.vbs` with `sh.Run """...\flaresolverr.exe""", 0, False` (Byparr uses `uv.exe run main.py` with `HOST`/`PORT` set in the process environment).
  `schtasks /SC ONLOGON` fails with "Access is denied" on a non-elevated account.

### b3. Search-engine routing (only if the user needs a specific engine)

| Engine | Layer | Time |
|---|---|---|
| Google, Bing, DuckDuckGo, Brave, Qwant | camofox-browser | 4-12 s |
| Ecosia, Mojeek | flaresolverr | 17-33 s |
| Startpage, SearX.be | neither works | - |
| Yandex | none works | SmartCaptcha is not Cloudflare; only a paid SERP API reaches it |

Use a distinct camofox --user session per target: one session dies after about five tabs
and then silently returns the previous page.
### b4. Safe downloads

Never run a freshly downloaded file. Route it through `bin/safe-download.ps1`, which
downloads to `%LOCALAPPDATA%\opencode\quarantine`, records the SHA256, runs
`MpCmdRun -Scan -ScanType 3 -File`, and moves the file out only on exit 0 (clean).
Exit 2 means Defender found a threat: stop, report the path, do not open it.
Official sources only; verify a published hash when there is one; never disable
Defender, add an exclusion, or run elevated to make a tool work.
### b5. Keyless trust ladder

Never run a fresh download. `bin/safe-download.ps1` quarantines it, hashes it, checks the
Authenticode signature (publisher plus integrity), asks VirusTotal only if `VT_API_KEY` is
set, then runs Defender, and only then moves it out. Measured end to end: 1.5 s for a signed
binary, 1.0 s for a plain file. There is no keyless VirusTotal API, so the signature is the
strongest free signal; `-RequireSigned` holds anything unsigned. Exit 2 means threat and the
file stays in quarantine.
### c. Skills

Copy any skill folder into `~/.config/opencode/skills/<id>/SKILL.md`.
The folder name becomes the skill id, and a skill without `description` in its
frontmatter is never advertised.

Reliable sources (shallow-clone and copy, do **not** use `npx skills update -g` —
verified to crash the OpenCode server):

| Repo | Skills |
|---|---|
| `obra/superpowers` | installed automatically by the plugin |
| `vercel-labs/agent-skills` | web-design-guidelines, react-best-practices, vercel-optimize, composition-patterns, deploy-to-vercel, vercel-cli-with-tokens, react-view-transitions, writing-guidelines |
| `mblode/agent-skills` | ui-design, ui-verification, typography-audit |
| `addyosmani/web-quality-skills` | accessibility, best-practices, core-web-vitals, performance, seo, web-quality-audit |
| `mattpocock/skills` | code-review, diagnosing-bugs, improve-codebase-architecture, tdd (under `skills/engineering/`) |
| `getsentry/skills` | security-review |
| `anthropics/skills` | frontend-design |
| `vercel-labs/skills` | find-skills |
| `mvanhorn/last30days-skill` | last30days |
| `D4Vinci/Scrapling` | scrapling-official (under `agent-skill/Scrapling-Skill`) |
| `obsidianmd/obsidian-skills` | defuddle (under `plugins/obsidian/skills/defuddle`) |

A skill that is a folder of loose files with no `SKILL.md` at its root **will not load**.
This happened with `vercel-optimize` from a package-manager install; verify with
`Test-Path <dir>/SKILL.md`.

### d. Recommended custom skill

Install `resilient-web-research` from this repo (`skills/resilient-web-research/`).
It encodes the measured fallback ladder so the agent stops retrying layers that are
known to fail on the machine.

### e. DeepSeek tuning, global AGENTS.md and free 1M context (updated 2026-12-22)

Copy `templates/AGENTS.md` to `~/.config/opencode/AGENTS.md` **only when it does not
exist** (never overwrite user rules; `setup.mjs --no-agents` skips this). It encodes the
research order above, context discipline for `context-mode`, reliability rules and
code-change rules.

If the machine uses the free `opencode/deepseek-v4.1-flash-free` model, add this block:

```jsonc
"compaction": { "auto": true, "keep": { "tokens": 15000 }, "buffer": "10%" },
"agents": { "compaction": { "model": "opencode/hy4-flash-free" } },
"providers": {
  "opencode": {
    "models": {
      "deepseek-v4.1-flash-free": {
        "limit": { "context": 200000, "input": 200000, "output": 32000 },
        "body": { "temperature": 0.2 }
      }
    }
  }
}
```

- **Do not raise `limit` to 1,048,576.** That old override deferred compaction to ~786K,
  so a real long session hit HTTP 400 `context_length_exceeded` at ~279K with
  `compactionCount: 0`. Its auto-compaction summaries were also blocked by DeepSeek
  (`provider.content-filter`: "Compaction summary was blocked by the provider").
- Keep the client window at the catalog **200,000** (plus `output: 32000`) and set
  `buffer: "10%"` so auto-compaction fires at ~180K. Set **both** `limit.context` and
  `limit.input` — each `limit` field replaces only itself.
- Set `agents.compaction.model` to `opencode/hy4-flash-free` (free, 1M context). Verified
  2026-12-22 on a fork of the stuck session: manual compaction completed (267,945 input
  tokens → 6,919-char summary) and the next request sent 39,600 prompt tokens and
  succeeded.
- Clean probes on 2026-12-22 accepted 364,007 tokens (default) and 287,215 tokens
  (default and `#max`), and a 273K fork reply succeeded with `#max`; why the original
  session got 400 at ~279K is unresolved (likely gateway-side accounting/routing), so the
  conservative 200k window is intentional.
- A GitHub fork or client patch **cannot** raise the free model to 1M — the
  `opencode.ai/inference` gateway enforces the cap server-side. A client change only
  shifts when the client compacts or refuses.
- For true free 1M context use another `$0` OpenCode model: `opencode/hy4-flash-free`
  (1,048,576 ctx, verified reply), `opencode/nemotron-3.5-super-vl-free` (1M),
  `opencode/muse-ember-1.1-free` (1M), `opencode/subq-savant-1.4-free` (4M). External
  free DeepSeek V4.1 Flash 1214 routes exist but have strict keys/limits; paid OpenCode
  Go ($10/mo) unlocks 1M DeepSeek variants. Full measurements: `docs/DEEPSEEK.md`.
- `opencode-mem` on CPU-only Windows: if embeddings time out at 60 s, set
  `embeddingModel` to `Xenova/all-MiniLM-L6-v2` (384 dims), raise the timeout to 300 s,
  and delete the stale ~5.3 GB cache before restarting.

## What NOT to install, and why

| Tool | Reason |
|---|---|
| `firecrawl` MCP without a key | connects fine, then every call returns "Anonymous keyless access is unavailable" — pure context cost |
| GitHub MCP without a PAT | `api.githubcopilot.com/mcp/` returns 401; needs `GITHUB_PERSONAL_ACCESS_TOKEN`. Note the URL is **https**, not http |
| Sequential-Thinking MCP | the OpenCode community explicitly recommends dropping it; it costs tokens for little gain |
| Memory MCP | duplicates `opencode-mem` |
| SearXNG / `searxng-mcp-server` | needs a running SearXNG instance (Docker); still uses your IP |
| `sweetcornna/free-search-mcp` | **no Windows build** — releases are darwin/linux only, and it is not on npm |
| `free-search-mcp` via `uvx` | `uv` is usually absent; don't assume it |
| `wigolo` | high stars, but returns "DDG returned 202 captcha challenge" on datacenter IPs |
| `mcpsurfr` | ~273 downloads/month, 2 releases ever — unmaintained risk |
| Vercel `ui-ux-pro-max-cli` | only if no local `ui-ux-pro-max` skill already exists |
| `agent-browser mcp` | works, but adds ~5,335 tokens of tool definitions and JSON action wrappers — use the CLI instead |

## Procedure

1. Detect: `node -v`, `npm -v`, `git --version`, `opencode --version`, and whether
   `go`, `cargo`, `uv`, `uvx`, `docker` exist. **Record which are missing** — that decides
   what is even installable. Do not install a Go/Docker/uvx tool on a machine without them.
2. Back up the config:
   `Copy-Item ~/.config/opencode/opencode.json ~/.config/opencode/opencode.json.bak-<ts>`
3. Install plugins (section a). Re-run `opencode plugin list` after each batch.
4. Merge MCP servers (section b) with a **JSON round-trip**: read → parse → mutate →
   `JSON.stringify(obj, null, 2)` → parse again to validate → write UTF-8 without BOM.
   Do not hand-edit whitespace: `opencode.json` written by PowerShell `ConvertTo-Json`
   has non-uniform indentation that breaks naive find-and-replace, and a failed splice
   can corrupt the file. Keep the backup until verification passes.
5. Install skills (section c). Verify each has `SKILL.md`.
6. Copy `templates/AGENTS.md` to `~/.config/opencode/AGENTS.md` only when missing. Apply
   DeepSeek tuning (section e) only if the free DeepSeek model is used.
7. Install `agent-browser@0.45.1` globally and run `agent-browser install` (Chrome for
   Testing); keep it as a CLI, not an MCP server. Smoke test:
   `agent-browser open https://example.com; agent-browser snapshot -i; agent-browser close`.
8. Install `defuddle@0.19.13` globally (`--no-scrape` skips), upgrade Scrapling CLI if
   present, and sync the `defuddle` + `scrapling-official` skills with
   `node bin/sync-skills.mjs --only defuddle,scrapling-official` (never `npx skills update -g`).
   Smoke test: `defuddle parse https://example.com --md -o scraped.md`.
9. Restart OpenCode, then run the verification below.

## Verification — all of these must pass

```powershell
opencode mcp list        # every server "connected", none "failed" (incl. parallel, microsoft-learn, grep-app)
opencode plugin list     # every package listed with a version (incl. context-mode, superpowers 7.1.0)
node bin/verify.mjs      # config schema, agent-browser/defuddle/scrapling CLIs, AGENTS.md, defuddle+scrapling-official skills, search readiness (parallel+donsetch+exa+context7)
```

Then prove the two things the workspace exists for, with real calls:

1. **Search** — run a query ("opencode plugins") through `donsetch` and through the
   built-in `websearch`. Both must return actual results with URLs, not an error body.
2. **Fetch a hostile page** — fetch `https://www.reddit.com/r/opencodeCLI/` and
   `https://www.google.com/search?q=opencode+plugins`.
   `donsetch` should return real content for both. If it returns a consent wall or
   `/sorry/`, the network path is filtered — report that plainly instead of pretending.

Finish with a table: what is installed (name, version, source), what was skipped and why,
what still needs a human (API keys, PATs), and the exact rollback command for the config backup.