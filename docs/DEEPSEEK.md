# DeepSeek V4.1 Flash 1214 Free — tuning and the 1M-context question

Measured 2026-12-18 on Windows 11, Node v24.24.0, OpenCode v2.4.5.

Every OpenCode install has keyless `$0` models such as
`opencode/deepseek-v4.1-flash-free` (DeepSeek V4.1 Flash **1214** Free, Dec 14
update). This page records what tuning actually does, what the free gateway
really accepts, and how to get a **true 1M context for free** (hint: not on the
free DeepSeek route).

## The free model's real limits

| Property | Catalog | Measured / enforced |
|---|---|---|
| Context window | 200,000 | **~365K accepted**; rejected above ~368K by the gateway |
| Max output | 32,000 | 32,000 (lowering it to 4,096 did not raise the prompt cap) |
| Price | $0 | $0 |
| Variants | `low`, `high`, `max` | thinking effort; `max` is unsafe on long context-heavy tasks |
| Data policy | zero retention, no training | per OpenCode free-model notes |
| Gateway | `https://opencode.ai/inference/openai/v1` | free models only work through the OpenCode client; a raw curl without client auth returns `429 FreeUsageLimitError` |

## Tuning applied to this workspace

`opencode.template.json` (and this machine's `opencode.jsonc`) carries:

```jsonc
"compaction": {
  "auto": true,
  "keep": { "tokens": 15000 },
  "buffer": "25%"
},
"providers": {
  "opencode": {
    "models": {
      "deepseek-v4.1-flash-free": {
        // Catalog says 200k; gateway accepts ~365k. Above ~368k it rejects once
        // and OpenCode auto-compacts, then retries.
        "limit": { "context": 1048576, "input": 1048576, "output": 32000 },
        "body": { "temperature": 0.2 }
      }
    }
  }
}
```

Why both `limit.context` and `limit.input`: each `limit` field replaces only that
field (see `docs/compaction.md` in the OpenCode docs). If you raise `context` but
leave `input` unset, the catalog's input limit still caps the window. Explicit
values on the model replace the fallbacks.

`temperature: 0.2` steadies tool-calling and reduces rambling; it is a
provider-level request body field for the `opencode` provider, so it does not
affect any other provider.

## Measured ceiling (2026-12-18)

Method: `opencode run --archived --format json -m opencode/deepseek-v4.1-flash-free -f <file> -- "Reply with exactly: OK"`
with probe files of increasing size. Token totals are provider-reported
`tokens.input + tokens.cache.read` from the last `step_finish` event (cache.read
is the fixed ~15.9K system+tools prefix; file text tokenizes at ~1.131× a
tiktoken o200k count).

| Probe file | Reported total prompt tokens | Result |
|---|---|---|
| `a150k` | 185,503 | pass |
| `b230k` | 275,983 | pass |
| `g270k` | 321,119 | pass |
| `h290k` | 343,687 | pass |
| `i305k` | 360,731 | pass |
| `k308k` | **364,019** | **pass — highest accepted** |
| `j312k` | ~368,500 | gateway rejects as too long → client auto-compacts → retries |
| `e325k` | ~383,000 | rejected → auto-compacts → succeeds |
| 1.88 MB file | ~500,000 | rejected → auto-compacts → succeeds |

Log evidence in `~/.local/share/opencode/log/opencode.log`:

```
WARN message="provider rejected the request as too long; compacting"
  kind=context-overflow
  message="Your request resulted in more tokens than this model's maximum context length allows..."
```

So the real free ceiling is between ~364K and ~368.5K tokens (consistent with a
~368K–384K server-side cap). Setting `limit.context` to 1048576 does **not**
increase what the gateway accepts; it only moves the client's compaction
threshold so the full ~365K is usable instead of stopping at 200K. When a
request crosses the real cap, the sequence is: reject once → auto-compact →
retry → normal exit 0. No user action is required unless the session is huge.

### Can a GitHub fork / client patch raise it to 1M?

No. The limit is enforced **server-side** by `opencode.ai/inference`, not by
the OpenCode binary. Patching the client (or forking the repo) can only change
when the client compacts or refuses to send a request — the gateway still
rejects anything above ~368K. The client-side `limit` override is the maximum
leverage available without changing the backend.

## How to actually get 1M context for free

### Option A — other `$0` OpenCode models (recommended, zero setup)

OpenCode's own free catalog includes several models with a true 1M+ catalog
window. Checked live from `https://models.dev/api.json` on 2026-12-18:

| Model | Context | Max output | Notes |
|---|---|---|---|
| `opencode/hy4-flash-free` | 1,048,576 | 65,536 | verified with a live "OK" reply, ~9 s cold |
| `opencode/nemotron-3.5-super-vl-free` | 1,048,576 | 131,072 | NVIDIA trial terms (logged, no confidential data) |
| `opencode/muse-ember-1.1-free` | 1,048,576 | 270,000 | retained 30 days, not trained on |
| `opencode/subq-savant-1.4-free` | 4,194,304 | 4,194,304 | 4M window; own daily request limit |
| `opencode/longcat-2.5-free` | 1,000,000 | 262,144 | |
| `opencode/step-5-preview-free` | 1,000,000 | 65,536 | |

Many more free 1M entries exist in the same catalog (`cat-jam-free`,
`mimo-v2-pro-free`, `ring-2.6-1t-free`, `qwen4-max-free`, ...), and the list
rotates as trials start and end. List them yourself with `opencode models`
or `https://models.dev/api.json` (filter `cost.input == 0`).

These are different models from DeepSeek V4.1 Flash 1214. If you specifically
need **DeepSeek V4.1 Flash 1214** with a 1M window, continue below.

### Option B — external free providers of DeepSeek V4.1 Flash 1214

Per llmperks.com (updated 2026-12-16), the model is free at four providers;
the ones advertising 1M context have trade-offs:

| Provider | Model ID | Context | Limits / catch |
|---|---|---|---|
| UnoRouter | `deepseek-v4.1-flash:free` | 1M | **1 request/min**, daily token budget resets 00:00 UTC; signup + API key required |
| Openference | `DeepSeek-V4.1-Flash-1017-Free` | 1M | free until 2027-01-31, but requires **≥ $1 account credit**; `stream: true` only; shared minute/daily limits |
| OrcaRouter | `deepseek/deepseek-v4.1-flash-1214-free` | not stated | 10 req/min · 500 req/day; lowest tier limits prompt size; signup + key |
| OpenCode Zen | `deepseek-v4.1-flash-free` | 200K (effective ~365K with tuning) | keyless, but limited to the OpenCode client |

These are OpenAI-compatible HTTP endpoints, so you can add one as a custom
provider in OpenCode config if you accept the key signup and rate limits. They
are not keyless drop-ins and limits can change without notice.

### Option C — OpenRouter `:free`

OpenRouter's live catalog (`https://openrouter.ai/api/v1/models`) has 13
`:free` IDs as of 2026-12-18. Six have ≥1M context:

- `z-ai/glm-5.3:free` and `~z-ai/glm-latest:free` — 1,048,576 ctx / 943,718 out
- `nvidia/nemotron-3.5-super-vl:free`, `nvidia/nemotron-3.5-lightning:free`,
  `nvidia/nemotron-3-ultra-550b-a55b:free` — 1,000,000 ctx (output 65K–131K)
- `scaledown/toolcall:free` — 1,000,000 ctx (specialized tool-call model)

Limits: 20 req/min and 50 req/day unless the account has bought ≥ $10 in
credits (then 1,000 req/day). Requires an OpenRouter key. **No DeepSeek 1214
entry is free there.**

### Option D — paid 1M DeepSeek

- OpenCode Go **$10/month** (Go Plus $40/mo, Teams $20/member/mo; up to 10% off
  for 3/6/12-month terms) unlocks the 1M-context DeepSeek variants. DeepSeek
  models are restricted models on Go: select the Global region.
- Open weights: DeepSeek V4.1 Flash 1214 is open-weight, so you can serve it
  locally if you have the hardware.

## Bottom line

- Free `opencode/deepseek-v4.1-flash-free`: catalog 200K, **real usable ~365K**
  with the config above. 1M is impossible on that route; the gateway enforces
  the cap, so a client/GitHub patch cannot lift it.
- True free 1M: switch to an OpenCode free 1M model (`opencode/hy4-flash-free`
  is the verified one) or an OpenRouter `:free` 1M model. For DeepSeek V4.1
  Flash 1214 specifically at 1M, you need an external provider (strict limits,
  signup/$1) or OpenCode Go ($10/mo).
