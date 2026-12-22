---
name: resilient-web-research
description: Redundant layered fallback protocol for web search and URL fetching, led by the keyless Parallel MCP (~1.1 s) and the donsetch MCP (reads Reddit and Google SERPs), with exa, built-in websearch, reader proxies, camofox/Scrapling and Byparr/FlareSolverr as fallbacks. Use whenever looking up current web facts, documentation, packages, Reddit threads, or reading external URLs.
---

# Resilient Web Research Protocol

Execute the ladder below in strict order. Advance immediately to the next step on any failure without apologizing or retrying the same layer.

## Failure Triggers (Advance Immediately to Next Step)
1. Tool error, missing-credential error, timeout, connection refusal, or MCP unavailable.
2. HTTP status `401`, `402`, `403`, `407`, `429`, `500`, `502`, `503`, or `504`.
3. Response contains CAPTCHA, Cloudflare/Akamai challenge, `"are you a bot"`, `"select all squares"`, `"enable JavaScript"`, `"Prove your humanity"`, `"Our systems have detected unusual traffic"`, a `/sorry/` redirect, or an empty/skeleton shell (< 200 chars of substantive text).
4. `donsetch` returns `ok:false` (read the `code` and `next_action` fields — code 3 means "walled", do not retry that URL with donsetch).

---

## A. Search Ladder (Run in Order)

1. **Step 1 — `parallel` Web Search (PRIMARY, keyless hosted):**
   - Tool: `tools["parallel"].web_search`. Hosted keyless MCP at `https://mcp.parallel.ai/mcp`.
   - **Measured 1.1 s** on 2026-12-18 on this machine. Use it first for current facts, packages, Reddit pointers and general web questions; pass the fields its schema asks for.
   - If the excerpts are thin and you need a specific URL, call `tools["parallel"].web_fetch` before falling down the ladder.

2. **Step 2 — `donsetch` Web Search (PRIMARY for Google/Reddit edge cases):**
   - Tool: `tools["donsetch"].web_search`.
   - Args: `query`, plus optional `intent` (`auto|web|code|paper|news|entity|image`) and `max_results` (default 7, max 12).
   - Use `intent: "code"` for programming questions — it adds GitHub, Hacker News, StackExchange, MDN, npm and PyPI sources.
   - Use `intent: "paper"` for arXiv/DOI/literature, `"news"` for recent events.
   - Measured: 1.1 s for 4 results; `intent: code` 0.8 s including a github.com hit.
   - Results arrive as MCP content blocks: join the text blocks, the **first line is a `[meta]` JSON object** (state/`ok`), the rest is source evidence.
   - For library/SDK API questions, `context7` (Step 3) is usually faster and cheaper than a web search — prefer it there.

3. **Step 3 — Library / SDK Docs Fast-Path (`context7` MCP):**
   - `resolve-library-id` → `query-docs`.
   - For Microsoft/.NET official docs use `tools["microsoft-learn"]`; for GitHub code examples use `tools["grep-app"]` (both keyless, no PAT).
   - Only for software libraries, frameworks, SDKs, CLIs and cloud services. If no match, go to Step 4.

4. **Step 4 — Keyless Hosted Search (`exa` Remote MCP):**
   - `web_search_exa` and **always pass BOTH required arguments**:
     - `query`: concise keyword search string
     - `objective`: one-sentence description of what information is needed
   - Omitting either throws a validation error.

5. **Step 5 — Built-in `websearch`:**
   - Configured as `websearch.provider = "random"`. Measured working (returns Reddit results normally).
   - On `HTTP 402` or a missing-backend error, do NOT retry — go to Step 6.

6. **Step 6 — `open-websearch` (DuckDuckGo only):**
   - Tool: `tools["open-websearch"].search`.
   - Pinned via env `DEFAULT_SEARCH_ENGINE=duckduckgo`, `ALLOWED_SEARCH_ENGINES=duckduckgo`; bing/brave/startpage all fail on this machine.
   - Useful for a quick second opinion when donsetch and exa both come back thin.

7. **Step 7 — Local Headless Browser Search (`playwright` MCP):**
   - Navigate to `https://lite.duckduckgo.com/lite/?q=<URL_ENCODED_QUERY>`, read via `browser_snapshot`.

8. **Step 8 — Raw HTTP Search Proxy (`webfetch`):**
   - `https://r.jina.ai/https://lite.duckduckgo.com/lite/?q=<URL_ENCODED_QUERY>` with `format: "markdown"`.

---

## A2. Search Engine Routing (measured 2026-12-12)

When a query needs a *specific* engine rather than whatever `donsetch` aggregates, use this table.

| Engine | Working layer | Measured |
|---|---|---|
| Google | `camofox-browser` | 4.4 s, 261 KB |
| Bing | `camofox-browser` | 5.0 s, 124 KB |
| DuckDuckGo Lite | `camofox-browser` | 5.6 s, 11 KB |
| Brave | `camofox-browser` | 11.6 s, 139 KB |
| Qwant | `camofox-browser` | 11.2 s, 103 KB |
| Ecosia | **`flaresolverr`** | 17.3 s, 152 KB (camofox gets only a 3.5 KB shell) |
| Mojeek | **`flaresolverr`** | 33.4 s, 188 KB (camofox cannot open it at all) |
| Startpage | ❌ both layers walled | "Verify" page |
| SearX.be | ❌ captcha | — |
| Yandex | ❌ everything fails | "not a robot" SmartCaptcha |

- Yandex's SmartCaptcha is **not** Cloudflare, so FlareSolverr's solver does not apply. `donsetch` never queries Yandex (`yandex: 0/not-asked`) and has no `--sources` flag. Only a paid SERP API reaches it.
- **Harness trap:** one camofox session dies after ~5 tabs and then silently returns the *previous* page. Use a distinct `--user bench<N>` session per target.
- uBlock Origin Lite cannot help here: it is Chromium-only (MV3) while the bypass stack is Firefox-based, and ad blocking has nothing to do with bot detection.

---

## B. Fetch / Read URL Ladder (Run in Order)

1. **Step 1 — `parallel` Web Fetch (PRIMARY for specific URLs):**
   - Tool: `tools["parallel"].web_fetch` (use the fields its schema asks for). Hosted, keyless, own egress.
   - Use it for a specific URL or when Parallel search excerpts are insufficient. If it returns a wall, empty text or a login page, advance immediately to Step 2.
   - `microsoft-learn` is the direct route for Microsoft/.NET docs; `grep-app` is the direct route for GitHub code examples.

2. **Step 2 — `donsetch` Web Fetch (PRIMARY for bot-walled pages):**
   - Tool: `tools["donsetch"].web_fetch`.
   - Reads a URL as markdown with in-process JS and PDF support, and fails honestly instead of returning a shell.
   - **Measured working on:** `https://www.reddit.com/r/opencodeCLI/` (full subreddit listing: titles, scores, authors, comment counts) · a Reddit **thread** URL (complete post + threaded comments with usernames, points, timestamps) · `https://www.google.com/search?q=...` (real SERP, not `/sorry/`).
   - This is the only layer proven to read **both** Google and Reddit from this machine. Try it first for anything bot-walled.

3. **Step 3 — Local Stealth Fetch (`scrapling` CLI, then `flaresolverr` MCP) — for bot walls, JS pages, Google/Reddit:**
   - **2a. camofox-browser (fastest — warm persistent server):**
     ```
     camofox open "<URL>" --format json
     camofox get-text
     ```
     Port `9377` (`CAMOFOX_PORT`). **Measured 2026-12-11:** Google SERP **3.9 s** / 274 KB · Reddit `/r/opencodeCLI` **4.1 s** / 134 KB with real titles ("Operation GLM Phase 1", "Muse Ember…") · Cloudflare managed challenge ❌ **49.6 s, never solved**. First run needs `npm run browser:install` in the package dir.
   - **2b. Scrapling (faster than FlareSolverr, returns clean text):**
     ```
     scrapling extract fetch "<URL>" "$env:TEMP\page.txt" --timeout 90000 --disable-resources
     ```
     Reads the `.txt` file afterwards. **Measured 2026-12-11:** Google SERP **5.2 s**, 5.3 KB of real results · Reddit `/r/opencodeCLI` **8.3 s**, 20 KB of clean text with real post titles · Cloudflare managed challenge ❌ 25 s, not solved.
     Add `--solve-cloudflare` for Turnstile pages — it does not always succeed, which is why 2b exists.
   - **2c. Solver ladder - Byparr first, FlareSolverr as fallback:**
     - **Byparr** `tools["byparr"].flare_get({ url })` on `127.0.0.1:8192` (Camoufox + invisible-playwright, FlareSolverr-compatible `POST /v1`, plus `POST /load` for Trafilatura text). Measured: Cloudflare **14.1 s** warm vs FlareSolverr 16.8 s, Google **11.0 s**, Reddit **12.3 s**. The first challenge ever takes ~154 s while the browser downloads - do not abort.
     - **FlareSolverr** `tools["flaresolverr"].flare_get({ url })` on `127.0.0.1:8191`: battle-tested fallback, Cloudflare **17 s**, Google 739 KB, Reddit 1.1 MB.
     - Both wait out "Just a moment...", return `cf_clearance` cookies and raw HTML. Extract the text, never dump the document into context.
     - Service down: `wscript C:\Users\achra\tools\byparr\start-hidden.vbs` or `C:\Users\achra\tools\flaresolverr\start-hidden.vbs`. Byparr binds `127.0.0.1`; FlareSolverr binds `0.0.0.0:8191` - firewall it.
   - Rule of thumb: **Scrapling for volume, Byparr for the fastest solve plus `/load` text, FlareSolverr when Byparr is cold or fails.**

4. **Step 4 — Direct Built-in Fetch (`webfetch`):**
   - `webfetch` on `<TARGET_URL>` with `format: "markdown"`.
   - Cheap and reliable on plain sites and APIs (verified on example.com, api.github.com). Fails on Google/Reddit.

5. **Step 5 — Hosted Scraper (`exa` MCP `web_fetch_exa`):**
   - `{ urls: ["<TARGET_URL>"], maxCharacters: 20000 }`. Batch multiple URLs in one call.
   - Uses Exa's own egress IPs; the fallback of choice when `donsetch` is rate-limited.

6. **Step 6 — Markdown Reader Proxies (`webfetch`):**
   - `https://r.jina.ai/<TARGET_URL>` (keep the `https://` scheme), then `https://defuddle.md/<HOST/PATH>` if that returns `429`/`403`.
   - Verified weak (2026-12-08): r.jina.ai → `403` on Google, Reddit's own "blocked by network security"; defuddle.md → `502` on Google, metadata-only shells on Reddit.

7. **Step 7 — Local Headless Chromium Render (`playwright` MCP):**
   - `browser_navigate` → `browser_snapshot` / `browser_evaluate`.
   - Expect `429` + `/sorry/` on Google and "Prove your humanity" on Reddit on datacenter/VPN IPs. Not a local bug.

8. **Step 8 — Visual Last Resort (`donsetch` `web_screenshot`):**
   - Opens the URL in a real browser and returns a PNG. Use only when text extraction fails everywhere and the user can read an image.

---

## STOP — DO NOT RETRY Rules
1. **Never retry a failed layer** with the same query or URL.
2. **Hard stop after the final step:** Once the ladder is exhausted, **STOP immediately**. Report which layers ran and the exact status/error at each step, then ask the user for an alternative URL or local file.

---

## Measured Tier Table (2026-12-08, this machine)

| Tier | Tool | Search | Fetch | Notes |
|---|---|---|---|---|
| **1 — primary** | `parallel` remote MCP | ✅ **1.1 s** | ✅ hosted fetch | Keyless `https://mcp.parallel.ai/mcp`; first in the search order |
| **1 — primary** | `donsetch` 5.7.17 (MCP) | ✅ 1.1 s, 4 hits | ✅ **Google SERP + Reddit threads** | Self-downloads a checksum-verified win32-x64 binary on first run |
| **1 — primary** | `exa` remote MCP | ✅ | ✅ Reddit via its own egress | `web_search_exa` needs `query` **and** `objective` |
| **1 — primary** | `context7` MCP | ✅ library docs | — | Best for API/version questions |
| **1 — primary** | built-in `websearch` | ✅ | — | `provider: "random"` |
| **2 — search only** | `open-websearch` 2.2.0 | ✅ DDG only | ❌ returns 2-char garbage on Reddit | bing/brave/startpage all fail here |
| **2 — search only** | `@fffangchenghao/dsh-web-search` 0.24.8 | ✅ 8 hits, 3.3 k chars | ❌ needs a local Playwright | Strongest non-Tier-1 search; warns on `cn.bing` |
| **2 — search only** | `@zhafron/mcp-web-search` 1.3.0 | ✅ 3 hits via DDG | untested | **Arg is `q`, not `query`** |
| **3 — fails here** | `wigolo` 0.3.6 | ❌ `DDG returned 202 captcha challenge` | — | 5.6 k stars but non-functional on this IP |
| **3 — fails here** | `duckduckgo-mcp-server` (pip) | ❌ bot detection | — | |
| **3 — fails here** | `@dragoscirjan/mcp-searchable` 1.0.4 | ❌ returns `[]` | — | |
| **3 — fails here** | `agent-web-search` v0.3.0 exe | ❌ `mojeek … timed out` | — | Arg is `search_query`; 28.9 MB exe |
| **3 — unreliable** | `ddgs` 9.16.1 (lib) | ⚠️ brave/yahoo OK, then rate-limited to "No results" within minutes | — | Never use unattended |
| **4 — not runnable** | `sweetcornna/free-search-mcp` | — | — | **No Windows build**; releases are darwin/linux only, not on npm |
| **4 — not runnable** | `Role1776/mcp-retrieval` | — | — | Requires Go 1.25.5 |
| **4 — not runnable** | `delta97/local-search` | — | — | Docker Compose + 4 GB images |
| **4 — not runnable** | `bumbaRasch/searxng-mcp-server` | — | — | Needs a running SearXNG instance |
| **4 — not runnable** | `tamb/simple-web-search-mcp` | — | — | Not published on npm |
| **4 — not runnable** | `micaelmalta/fetch-mcp` | — | — | `uvx` only, uv not installed |
| **inert** | `firecrawl` MCP | ❌ "Anonymous keyless access is unavailable" | ❌ | Needs `Authorization: Bearer` key; consider removing to save context |

**Structural insight:** every self-hosted option (SearXNG, crawl4ai, local Playwright, MCP fetch) runs on this machine's IP, which Google and Reddit block. Only hosted services with their own egress — donsetch, Exa, Firecrawl-with-key, Crawl4AI Cloud — can read those two sites.

## Notes
- `go`, `cargo`, `docker` are not installed; `uv`/`uvx` are present at `C:\Users\achra\AppData\Local\hermes\bin` (used by `stealth-browser`, `invisible-playwright`, `scrapling`). Tools requiring Go, Rust or Docker are out of scope regardless of star count.
- Star counts are a poor signal for search MCPs: `wigolo` has 5.6 k stars and fails; `donsetch` works. Always test before adopting.
- `firecrawl` is connected but inert without an API key — it costs context tokens for zero capability.
- Versions refreshed 2026-12-22: donsetch 5.7.17, @playwright/mcp 0.0.88, scrapling 0.5.4, opencode-mem 3.2.0, context-mode 2.2.24, context7 0.2.2, dcp 3.2.2, notifier 1.4.0, superpowers v7.1.0, OpenCode CLI 2.6.7, agent-browser 0.45.1, defuddle 0.19.13, Byparr 3.1.1 (commit 8958265).

---

## C. Safe Acquisition (every download)

A download is untrusted until it has been scanned. This applies to installers, archives, git release assets, pip/npm tarballs and anything a web page hands over.

1. **Official source only.** Vendor site, npm, PyPI, or the upstream repo's GitHub Releases. A mirror, re-upload or "crack" is never acceptable, however much faster it is.
2. **Verify when the publisher gives a hash or signature.** If nothing is published, record the SHA256 anyway — it makes later tampering detectable.
3. **Route it through the scanner:**
   C:\Users\achra\opencode-workspace-kit\bin\safe-download.ps1 -Url <url> [-Sha256 <hex>] [-Destination <dir>]
   It downloads to `%LOCALAPPDATA%\opencode\quarantine`, hashes, runs Defender's MpCmdRun -Scan, and only moves the file out on exit 0. Exit 2 = threat found: stop, report the path, do not open it.
4. **Never execute, import or unzip a fresh download before that scan** — not .\file.exe, not Add-Type, not python -c "import x".
5. **Never disable Defender, add an exclusion, or run elevated** to get a tool working. If something only runs with protection off, that is the finding worth reporting.

Local automation services stay on 127.0.0.1. Ad blocking is a DNS/desktop-browser concern; automation browsers purposely have no extensions.

## C2. Reputation gate (no API key)

`safe-download.ps1` needs no key and uploads nothing. Order, fastest first:

1. **Publisher checksum** - pass `-Sha256` when the project publishes one.
2. **Authenticode** - `Get-AuthenticodeSignature`, 15-70 ms. `Valid` means publisher identity
   plus unmodified bytes, the strongest free signal. `HashMismatch` = exit 2 (tampered).
3. **VirusTotal** - only if `VT_API_KEY` is set. 7-day cache by SHA256 in
   `%LOCALAPPDATA%\opencode\quarantine\vt-cache.json`. Free tier: 4/min, 500/day; 429 means
   slow down.
4. **Defender** - `MpCmdRun -Scan -ScanType 3 -File`, always runs. Exit 2 = threat, blocked.

```powershell
bin\safe-download.ps1 -Url <url>                    # keyless: signature + Defender
bin\safe-download.ps1 -Url <url> -RequireSigned     # hold anything unsigned (npm/PyPI/GitHub installers)
bin\safe-download.ps1 -Url <url> -Sha256 <hex>      # pinned hash, strongest
```

There is no keyless VirusTotal API: `/api/v3/files` answers 401, `/ui/files` answers 429, and
the GUI is a JavaScript app that never paints in a headless browser. CIRCL hashlookup is alive
but 404s on modern Windows files. abuse.ch needs a free Auth-Key. Team Cymru's hash registry is
dead. **Signature + Defender is the fastest free gate; do not block a download waiting for a
reputation API that does not exist.**