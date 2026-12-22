# Anti-bot browser layer

Pages that fingerprint the browser, run a JS challenge, or redirect to `/sorry/` need a
real browser with a clean fingerprint. The servers below are ranked by what was measured
on a normal Windows 11 machine, not by star count alone.

## Tier table (measured 2026-12-12)

| Tier | Server | ★ | License | Engine | Install |
|---|---|---|---|---|---|
| **0a** | [`jo-inc/camofox-browser`](https://github.com/jo-inc/camofox-browser) | 12687 | MIT | Camoufox REST server, persistent sessions | `npm i -g camofox-browser`, then `camofox open "<url>"` |
| **0b** | [`D4Vinci/Scrapling`](https://github.com/D4Vinci/Scrapling) | 109049 | BSD-3 | Camoufox stealth fetcher, returns clean text | `uv tool install "scrapling[all]"` — CLI, not an MCP |
| **1a** | [`ThePhaseless/Byparr`](https://github.com/ThePhaseless/Byparr) | 2184 | GPL-3 | Camoufox + invisible-playwright, FlareSolverr-compatible API plus `/load` text | `git clone` + `uv run main.py` on port 8192 |
| **1b** | [`FlareSolverr/FlareSolverr`](https://github.com/FlareSolverr/FlareSolverr) | 16464 | MIT | real Chrome + challenge solver | standalone binary, see below |
| **2** | [`vibheksoni/stealth-browser-mcp`](https://github.com/vibheksoni/stealth-browser-mcp) | 3433 | MIT | nodriver (CDP) | `uvx --from browserstealthmcp stealth-browser-mcp` |
| **3** | [`feder-cr/invisible_playwright_mcp`](https://github.com/feder-cr/invisible_playwright_mcp) | 699 | MIT | stealth Firefox | `uvx invisible-playwright-mcp` |
| **4** | [`redf0x1/camofox-mcp`](https://github.com/redf0x1/camofox-mcp) | 130 | MIT | Camoufox | see repo |
| **4** | [`whit3rabbit/camoufox-mcp`](https://github.com/whit3rabbit/camoufox-mcp) | 60 | MIT | Camoufox | see repo |
| 5 | `andresolbach/nodriver-mcp-server` | 8 | MIT | nodriver | minor |
| 5 | `devadminhu/patchright-mcp` | 3 | MIT | Patchright, 69 tools | minor |
| 5 | `esxr/camoufox-mcp` | 2 | none | Camoufox, 58 tools | minor |
| ✗ | `kelchm/playwright-stealth-mcp` | 0 | none | — | **archived, do not install** |

Caveats that decide the ranking:
- `playwright-extra@4.3.6` and `puppeteer-extra-plugin-stealth@2.11.2` have not shipped
  since 2023. They patch fingerprints that current detectors ignore.
- Patchright (`patchright@1.65.2`, 2026-12-09) is actively maintained, but its MCP
  wrappers are 0-3 star single-author projects. Use the library directly if you want it.
- Everything here needs `uv`. Setup skips these servers when `uvx` is not on PATH.

## Clean article extraction — `Defuddle` CLI (no API key)

Before opening a stealth browser, try `defuddle` for ordinary articles/docs pages:

```powershell
npm i -g defuddle@0.19.13
defuddle parse "<URL>" --md -o page.md
```

`defuddle` strips navigation and ads and returns clean Markdown (or `-p title` for metadata).
The `defuddle` skill teaches the agent this workflow; it costs no MCP schema tokens and needs
no account. Save output to a file and read targeted ranges for large pages.

## Measured results — `Scrapling` (Tier 0, the optimized reader)

Installed as a CLI, deliberately not as an MCP server: it costs no tool-schema context and
one command is the whole interface. The official `scrapling-official` agent skill is synced
with `node bin/sync-skills.mjs --only scrapling-official`.

```powershell
uv tool install "scrapling[all]"    # core-only install breaks the CLI: ModuleNotFoundError: click
scrapling install                   # one-time browser download
scrapling extract fetch "<URL>" "$env:TEMP\page.txt" --timeout 90000 --disable-resources --ai-targeted
```

`--ai-targeted` extracts only the main content and sanitizes hidden elements for AI use.

The `.txt` extension makes it return **extracted text**, not HTML.

| Target | Scrapling | FlareSolverr |
|---|---|---|
| `google.com/search?q=opencode+plugins` | ✅ **5.2 s**, 5.3 KB of real results | ✅ ~17 s, 739 KB HTML |
| `www.reddit.com/r/opencodeCLI/` | ✅ **8.3 s**, 20 KB of clean text, real titles | ✅ 10–20 s, 1.2 MB HTML |
| `scrapingcourse.com/cloudflare-challenge` (`--solve-cloudflare`) | ❌ **25.6 s**, still "Cloudflare Challenge" | ✅ **17 s**, `cf_clearance` issued |

They are complementary: **Scrapling for volume and speed, FlareSolverr when a challenge
actually blocks.** `--solve-cloudflare` retries for 10 s, gives up, and reports
"No Cloudflare challenge found" — do not trust it on a real managed challenge.

## Measured results — `stealth-browser-mcp` (Tier 2)

Spawned headless, 1920x1080, default fingerprint.

| Target | Result |
|---|---|
| `google.com/search` | ✅ **real SERP** — 6 organic `h3` results, no `/sorry/`, no captcha |
| `google.com` with `site:reddit.com` | ✅ real SERP, Reddit URLs in results |
| `bing.com/search` | ✅ full result page ("115,000 results") |
| `search.brave.com` | ✅ full result page |
| `html.duckduckgo.com` | ✅ full result page |
| `nowsecure.nl` (nodriver's own canary) | ✅ passes |
| `scrapingcourse.com/cloudflare-challenge` | ❌ held at "Just a moment..." (Cloudflare managed challenge) |
| `reddit.com/r/...` | ❌ "Prove your humanity" |
| `old.reddit.com` | ❌ login wall |
| `reddit.com/r/....json` | ❌ app shell, `blocked by network security` |

**The important distinction:** stealth browsers defeat *fingerprint* checks (Google's
`/sorry/`, JS challenges, `navigator.webdriver` styles). FlareSolverr goes further: it
drives a real Chrome until the challenge actually clears, holds the resulting
`cf_clearance` cookie, and then fetches the page. That is why it is the only layer here
that reads Google, Reddit and a Cloudflare challenge from the same machine.

What still cannot be fixed from this side is a *hard* IP ban — a `403` returned before any
HTML renders, with no challenge to solve. Reddit happens to serve a solvable challenge to
this address, so FlareSolverr gets through; a site that simply blocks the range would still
fail, and no browser setting changes that.


## Measured results - `Byparr` (Tier 1a)

Installed from source, no Docker: `git clone --depth 1 https://github.com/ThePhaseless/Byparr`,
then `uv run main.py` with `HOST=127.0.0.1` and `PORT=8192`. Autostart via
`C:\Users\achra\tools\byparr\start-hidden.vbs` and a Startup shortcut.

| Target | Byparr | FlareSolverr |
|---|---|---|
| Cloudflare challenge (warm) | **14.1 s** | 16.8 s |
| Google SERP | **11.0 s** | ~17 s |
| Reddit `/r/opencodeCLI` | **12.3 s** | 10-20 s |
| `POST /load` on Reddit | **10.5 s**, 19.5 KB clean text | not supported |

Caveats:
- First-ever challenge took **153.7 s** while the Camoufox browser downloaded. Do not abort.
- Idle RSS **170 MB** (2 processes) vs FlareSolverr's 52 MB; no warm browser is kept between requests.
- **DDoS-Guard is not implemented** - `challenge.py` only handles Cloudflare interstitial and
  Turnstile. The "DDoS-Guard" claim is just stealth browsing.
- **Turnstile is unverified** - demo pages returned no provable token (it is an input property,
  not HTML text) and no click appeared in the log.

The MCP entry is the same `mcp-flaresolverr` wrapper with `FLARESOLVERR_URL=http://127.0.0.1:8192`,
so the agent sees `tools["byparr"].flare_get` next to the FlareSolverr tools.
## FlareSolverr — install without Docker

The project ships a Windows binary in its releases:

1. Download `flaresolverr_windows_x64.zip` from the latest release (v3.5.2 tested, ~360 MB).
2. Extract so you have `...\flaresolverr\flaresolverr.exe` with `_internal\` beside it.
3. Start it: `flaresolverr.exe` — it listens on `http://127.0.0.1:8191` and exposes
   `GET /health` and `POST /v1`.
4. Point the MCP wrapper at it:

```json
"flaresolverr": {
  "type": "local",
  "command": ["npx", "-y", "mcp-flaresolverr"],
  "environment": { "FLARESOLVERR_URL": "http://127.0.0.1:8191" }
}
```

Autostart without admin rights: put a shortcut to `wscript.exe` running a one-line `.vbs`
(`sh.Run """...\flaresolverr.exe""", 0, False`) in
`%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup`. `schtasks /SC ONLOGON` returns
"Access is denied" on a non-elevated account.

Measured here: Cloudflare challenge solved in **17 s** (`cf_clearance` issued),
`google.com/search` → 739 k chars with a real SERP, `reddit.com/r/opencodeCLI/` → 1.15 M
chars with real post titles and scores.

Cost: it is a browser, so each solve is 5–20 s and the payload is raw HTML. Extract the
text; do not dump 1 MB into context.

## Practical order for a stubborn page

1. `donsetch` `web_fetch` — fastest, works on most sites including Google and Reddit.
2. `scrapling extract fetch "<URL>" out.txt --disable-resources` — stealth render, clean
   text, 5–8 s. The default upgrade when `donsetch` returns a shell.
3. `byparr` `flare_get` - fastest warm solve: Cloudflare 14.1 s, Google 11.0 s, Reddit 12.3 s; `/load` returns extracted text.
4. `flaresolverr` `flare_get` - battle-tested fallback: Cloudflare 17 s, Google 739 KB, Reddit 1.1 MB.
5. `webfetch` — plain HTML and APIs.
6. `stealth-browser` `spawn_browser` → `navigate` → `execute_script` for a JS-rendered page.
7. `invisible-playwright` `browser_open` → `browser_navigate` → `browser_snapshot`
   (see the measured limitation below before relying on it).
8. `playwright` (the plain one) — only when no stealth engine is installed.

## Measured results — `invisible-playwright` (Tier 3)

Run 2026-12-11 after its browser download finished:

| Target | Result |
|---|---|
| `example.com` | ✅ HTTP 200, element found |
| `google.com/search` | ❌ **HTTP 429 → `/sorry/`** (same wall as every other layer) |
| `reddit.com/r/opencodeCLI/` | ❌ loads `"Reddit"` title, no readable elements |
| `nowsecure.nl` | ⚠️ HTTP 200 but snapshot empty (content in unreadable frames) |

It is a genuine fallback **engine**, not a stronger one: on this IP it is strictly worse than
`stealth-browser`, and its gestures-only API makes text extraction awkward.

## Operating notes

- `stealth-browser` `get_page_content` auto-saves anything over ~100 KB to
  `%LOCALAPPDATA%\stealth-browser-mcp\element_clones\` and returns a file path. Use
  `execute_script` to pull just the text you need instead of the whole DOM.
- Call `close_instance` when done; leaked headless browsers hold hundreds of MB.
- `invisible-playwright` needs `browser_open` before any other tool, and keeps two
  browsers: `main` (your identity) and `support` (a second identity for signup flows).
- Never reach for a stealth browser to read Reddit. It cannot work from a blocked IP.
