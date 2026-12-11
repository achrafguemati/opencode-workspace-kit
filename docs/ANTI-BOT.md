# Anti-bot browser layer

Pages that fingerprint the browser, run a JS challenge, or redirect to `/sorry/` need a
real browser with a clean fingerprint. The servers below are ranked by what was measured
on a normal Windows 11 machine, not by star count alone.

## Tier table (measured 2026-12-11)

| Tier | Server | ★ | License | Engine | Install |
|---|---|---|---|---|---|
| **1** | [`FlareSolverr/FlareSolverr`](https://github.com/FlareSolverr/FlareSolverr) | 16464 | MIT | real Chrome + challenge solver | standalone binary, see below |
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

## Measured results — `stealth-browser-mcp` (Tier 1)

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
2. `flaresolverr` `flare_get` — the hammer: real Chrome, solves Cloudflare and `/sorry/`.
3. `webfetch` — plain HTML and APIs.
4. `stealth-browser` `spawn_browser` → `navigate` → `execute_script` for a JS-rendered page.
5. `invisible-playwright` `browser_open` → `browser_navigate` → `browser_snapshot`
   (see the measured limitation below before relying on it).
6. `playwright` (the plain one) — only when neither stealth engine is installed.

## Measured results — `invisible-playwright` (Tier 2)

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
