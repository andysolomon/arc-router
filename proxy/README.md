# arc-proxy

A local HTTP proxy that routes each turn of an interactive session with the
same policy arc-router edits. Point a client at it, choose the model
`arc-auto`, and each new prompt goes to the first usable rung of the matching
chain. When a pool is rate limited, the turn moves to the next rung.

## Run

```sh
export OPENCODE_API_KEY=...     # OpenCode Go
export AI_GATEWAY_API_KEY=...   # Vercel; use a Token Pass-scoped key
npm run proxy                   # http://127.0.0.1:8787, needs Bun
```

Both keys are optional; a pool without a key is skipped.

| Variable | Default | Meaning |
| --- | --- | --- |
| `ARC_PROXY_PORT` | `8787` | Port, always on 127.0.0.1 |
| `ARC_PROXY_POLICY` | the v5 T3 Code preset | JSON exported from Diff & Export |

**Claude Code** keeps its own login: do not set `ANTHROPIC_AUTH_TOKEN`.

```sh
ANTHROPIC_BASE_URL=http://127.0.0.1:8787 \
CLAUDE_CODE_GATEWAY_HINT_HEADERS=1 \
ENABLE_TOOL_SEARCH=false \
ANTHROPIC_DEFAULT_HAIKU_MODEL=claude-haiku-5-5 \
claude --model arc-auto
```

- Hint headers say which requests are side requests. Without them, nothing
  leaves your Claude plan.
- Tool search uses Claude-only message blocks. Leaving it on keeps any
  conversation that has used it on Claude.
- The Haiku setting keeps titles and summaries off Opus.

**Codex**, in `~/.codex/config.toml`, then `codex -c model_provider=arc -m arc-auto`:

```toml
[model_providers.arc]
name = "arc-proxy"
base_url = "http://127.0.0.1:8787/v1"
requires_openai_auth = true
wire_api = "responses"
```

**OpenCode, Pi, and other Chat Completions clients**: base URL
`http://127.0.0.1:8787/v1`, any API key, model `arc-auto`. They use the open
pools only.

## Models

| Model | Behavior |
| --- | --- |
| `arc-auto` | Routed, with failover |
| `arc/<stable-id>[@effort]` | That rung only, on either pool that serves it. Default effort `high` |
| anything else | Forwarded to Anthropic or OpenAI unchanged, no failover |

`x-arc-pool` and `x-arc-rung` response headers name what answered, and each
turn logs one line. `GET /arc/status` lists pools that are cooling down.

## How a turn is routed

1. **Classify** (`route.ts`). Keyword rules pick a phase or workload class. A
   tool-loop step keeps the class and model that started the loop.
2. **Order** (`route.ts`). `evaluateRouting` walks the authored chain; each rung
   expands to the pools that serve it. The caller's own subscription is appended
   last, because the easy chains name no Claude or Codex rung.
3. **Filter** (`handler.ts`). Drops pools without a credential, text-only models
   when there are images, and open pools when a request needs Claude.
4. **Send**, and fail over on 429, 5xx, and network errors. Open pools also fail
   over on 4xx. Claude's and OpenAI's own 4xx go back unmodified, because the
   clients recover by matching their wording.

Order comes from the authored chain, not from `select()`: `select()` ranks by
capability snapshot, and the vendored snapshot predates v5's models.

## Rules worth keeping

- **Logins stay with their provider.** Open pools get a new header set and an
  allowlisted body, without the account and device ids in `metadata`.
- **Token Pass is pinned** with `providerOptions.gateway.only`. Otherwise a
  standard gateway key bills AI Gateway credits when the allowance runs out.
- **Reasoning goes back only to the model that wrote it.** Open-model thinking
  is tagged in its `signature`, which the client stores and returns.
- **Auxiliary requests stay on the subscription.** They include auto mode's
  permission classifier.

## Limits

- Cursor and Gemini CLI rungs have no HTTP endpoint here and are skipped. So is
  `opencode-go-muse-ember-1.1-free`: OpenCode's free tier rejects other clients.
- A failure after streaming has started cannot be retried on another pool.
- Cooldowns and loop state are in memory and reset on restart.
- Turns are not written to `routing-trace-v2.jsonl` yet.
- Anthropic documents forwarding a claude.ai login through a gateway, but does
  not support routing Claude Code to non-Claude models. Run this for yourself
  only; its terms forbid relaying other people's logins.
