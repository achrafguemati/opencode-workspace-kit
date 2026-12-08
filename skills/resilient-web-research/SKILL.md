---
name: resilient-web-research
description: Redundant layered fallback protocol for web search and URL fetching, led by the donsetch MCP (keyless, reads Reddit and Google SERPs) with exa, built-in websearch, reader proxies and headless Playwright as fallbacks. Use whenever looking up current web facts, documentation, packages, Reddit threads, or reading external URLs.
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

1. **Step 1 — `donsetch` Web Search (PRIMARY):**
   - Tool: `tools["donsetch"].web_search`.
   - Args: `query`, plus optional `intent` (`auto|web|code|paper|news|entity|image`) and `max_results` (default 7, max 12).
   - Use `intent: "code"` for programming questions — it adds GitHub, Hacker News, StackExchange, MDN, npm and PyPI sources.
   - Use `intent: "paper"` for arXiv/DOI/literature, `"news"` for recent events.
   - Measured: 1.1 s for 4 results; `intent: code` 0.8 s including a github.com hit.
   - Results arrive as MCP content blocks: join the text blocks, the **first line is a `[meta]` JSON object** (state/`ok`), the rest is source evidence.
   - For library/SDK API questions, `context7` (Step 2) is usually faster and cheaper than a web search — prefer it there.

2. **Step 2 — Library / SDK Docs Fast-Path (`context7` MCP):**
   - `resolve-library-id` → `query-docs`.
   - Only for software libraries, frameworks, SDKs, CLIs and cloud services. If no match, go to Step 3.

3. **Step 3 — Built-in `websearch`:**
   - Configured as `websearch.provider = "random"`. Measured working (returns Reddit results normally).
   - On `HTTP 402` or a missing-backend error, do NOT retry — go to Step 4.

4. **Step 4 — Keyless Hosted Search (`exa` Remote MCP):**
   - `web_search_exa` and **always pass BOTH required arguments**:
     - `query`: concise keyword search string
     - `objective`: one-sentence description of what information is needed
   - Omitting either throws a validation error.

5. **Step 5 — `open-websearch` (DuckDuckGo only):**
   - Tool: `tools["open-websearch"].search`.
   - Pinned via env `DEFAULT_SEARCH_ENGINE=duckduckgo`, `ALLOWED_SEARCH_ENGINES=duckduckgo`; bing/brave/startpage all fail on this machine.
   - Useful for a quick second opinion when donsetch and exa both come back thin.

6. **Step 6 — Local Headless Browser Search (`playwright` MCP):**
   - Navigate to `https://lite.duckduckgo.com/lite/?q=<URL_ENCODED_QUERY>`, read via `browser_snapshot`.

7. **Step 7 — Raw HTTP Search Proxy (`webfetch`):**
   - `https://r.jina.ai/https://lite.duckduckgo.com/lite/?q=<URL_ENCODED_QUERY>` with `format: "markdown"`.

---

## B. Fetch / Read URL Ladder (Run in Order)

1. **Step 1 — `donsetch` Web Fetch (PRIMARY):**
   - Tool: `tools["donsetch"].web_fetch`.
   - Reads a URL as markdown with in-process JS and PDF support, and fails honestly instead of returning a shell.
   - **Measured working on:** `https://www.reddit.com/r/opencodeCLI/` (full subreddit listing: titles, scores, authors, comment counts) · a Reddit **thread** URL (complete post + threaded comments with usernames, points, timestamps) · `https://www.google.com/search?q=...` (real SERP, not `/sorry/`).
   - This is the only layer proven to read **both** Google and Reddit from this machine. Try it first for anything bot-walled.

2. **Step 2 — Direct Built-in Fetch (`webfetch`):**
   - `webfetch` on `<TARGET_URL>` with `format: "markdown"`.
   - Cheap and reliable on plain sites and APIs (verified on example.com, api.github.com). Fails on Google/Reddit.

3. **Step 3 — Hosted Scraper (`exa` MCP `web_fetch_exa`):**
   - `{ urls: ["<TARGET_URL>"], maxCharacters: 20000 }`. Batch multiple URLs in one call.
   - Uses Exa's own egress IPs; the fallback of choice when `donsetch` is rate-limited.

4. **Step 4 — Markdown Reader Proxies (`webfetch`):**
   - `https://r.jina.ai/<TARGET_URL>` (keep the `https://` scheme), then `https://defuddle.md/<HOST/PATH>` if that returns `429`/`403`.
   - Verified weak (2026-12-08): r.jina.ai → `403` on Google, Reddit's own "blocked by network security"; defuddle.md → `502` on Google, metadata-only shells on Reddit.

5. **Step 5 — Local Headless Chromium Render (`playwright` MCP):**
   - `browser_navigate` → `browser_snapshot` / `browser_evaluate`.
   - Expect `429` + `/sorry/` on Google and "Prove your humanity" on Reddit on datacenter/VPN IPs. Not a local bug.

6. **Step 6 — Visual Last Resort (`donsetch` `web_screenshot`):**
   - Opens the URL in a real browser and returns a PNG. Use only when text extraction fails everywhere and the user can read an image.

---

## STOP — DO NOT RETRY Rules
1. **Never retry a failed layer** with the same query or URL.
2. **Hard stop after the final step:** Once the ladder is exhausted, **STOP immediately**. Report which layers ran and the exact status/error at each step, then ask the user for an alternative URL or local file.

---

## Measured Tier Table (2026-12-08, this machine)

| Tier | Tool | Search | Fetch | Notes |
|---|---|---|---|---|
| **1 — primary** | `donsetch` 5.7.10 (MCP) | ✅ 1.1 s, 4 hits | ✅ **Google SERP + Reddit threads** | Self-downloads a checksum-verified win32-x64 binary on first run |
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
- `go`, `cargo`, `uv`, `uvx`, `docker` are **not installed** on this machine. Any tool requiring them is out of scope regardless of star count.
- Star counts are a poor signal for search MCPs: `wigolo` has 5.6 k stars and fails; `donsetch` works. Always test before adopting.
- `firecrawl` is connected but inert without an API key — it costs context tokens for zero capability.
