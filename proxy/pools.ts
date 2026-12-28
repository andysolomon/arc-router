// Pools: who can serve a rung, where, and whether they are currently usable.
//
// A pool is one quota with one credential. The same model can be served by two
// pools (DeepSeek V4.1 Flash is on both OpenCode Go and Vercel Token Pass), so a
// rung expands to an ordered list of (pool, model) targets.

import { T3CODE_MODEL_BY_STABLE_ID } from '../src/data/t3code-catalog';
import type { Effort, RungId } from '../src/routing-core/index';

export type Protocol = 'messages' | 'responses' | 'chat';
export type PoolId = 'claude' | 'codex' | 'opencode-go' | 'token-pass';

export interface Target {
  readonly pool: PoolId;
  /** Model id exactly as the pool's API expects it. */
  readonly model: string;
  readonly rung: RungId;
  readonly effort: Effort;
  readonly vision: boolean;
}

/** Subscription pools use the caller's own credential; open pools use a key held by the proxy. */
export function isSubscription(pool: PoolId): pool is 'claude' | 'codex' {
  return pool === 'claude' || pool === 'codex';
}

type OpenPool = Exclude<PoolId, 'claude' | 'codex'>;

// Wire ids, checked 2026-12-28 against each pool's public /models list. They are
// written out because catalog ids are T3 Code names: `vercel-tp/glm-5.4` is
// `zai/glm-5.4` on the gateway. Order is preference; the second entry is the
// same model on the other pool.
const OPEN_ROUTES: Readonly<Record<string, readonly (readonly [OpenPool, string])[]>> = {
  'opencode-go-deepseek-v4-flash': [
    ['opencode-go', 'deepseek-v4.1-flash'],
    ['token-pass', 'deepseek/deepseek-v4.1-flash-1214'],
  ],
  'opencode-go-kimi-k3.1-pro': [
    ['opencode-go', 'kimi-k3.1-pro'],
    ['token-pass', 'moonshotai/kimi-k3.1-pro'],
  ],
  'opencode-go-minimax-m4': [['opencode-go', 'minimax-m4']],
  'opencode-go-glm-5.4': [
    ['opencode-go', 'glm-5.4'],
    ['token-pass', 'zai/glm-5.4'],
  ],
  'opencode-go-glm-5.3-flash': [
    ['opencode-go', 'glm-5.3-flash'],
    ['token-pass', 'zai/glm-5.3-flash'],
  ],
  'vercel-tp-glm-5.4': [
    ['token-pass', 'zai/glm-5.4'],
    ['opencode-go', 'glm-5.4'],
  ],
  'vercel-tp-deepseek-v4.1-flash': [
    ['token-pass', 'deepseek/deepseek-v4.1-flash-1214'],
    ['opencode-go', 'deepseek-v4.1-flash'],
  ],
  'vercel-tp-ergo-1.0': [['token-pass', 'amazon/ergo-1.0']],
};

const TEXT_ONLY = new Set(['vercel-tp-ergo-1.0']);

/** Expand a rung to its targets. Empty when no HTTP pool serves it (Cursor, Gemini CLI, free tiers). */
export function targetsForRung(stableId: string, effort: Effort): Target[] {
  const rung: RungId = `${stableId}@${effort}`;
  const vision = !TEXT_ONLY.has(stableId);
  const open = OPEN_ROUTES[stableId];
  if (open) return open.map(([pool, model]) => ({ pool, model, rung, effort, vision }));
  const entry = T3CODE_MODEL_BY_STABLE_ID.get(stableId);
  if (entry?.providerInstanceId === 'claudeAgent') {
    return [{ pool: 'claude', model: entry.providerModelId, rung, effort, vision }];
  }
  if (entry?.providerInstanceId === 'codex') {
    return [{ pool: 'codex', model: entry.providerModelId, rung, effort, vision }];
  }
  return [];
}

// ---------------------------------------------------------------------------
// Failure classification and circuit breaker
// ---------------------------------------------------------------------------

export type Failure =
  /** The caller must see this response: it is about their request or their login. */
  | { next: false }
  /** Try the next target. `scope` null leaves the circuit closed. */
  | { next: true; scope: 'pool' | 'model' | null; untilMs: number };

const SECOND = 1_000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;

/** When a limited pool says it resets, or null if it does not say. */
export function resetAtMs(headers: Headers, nowMs: number): number | null {
  const retryAfter = headers.get('retry-after');
  if (retryAfter) {
    const seconds = Number(retryAfter);
    const at = Number.isFinite(seconds) ? nowMs + seconds * SECOND : Date.parse(retryAfter);
    if (!Number.isNaN(at)) return at;
  }
  const epochSeconds = Number(headers.get('anthropic-ratelimit-unified-reset') ?? NaN);
  return Number.isFinite(epochSeconds) ? epochSeconds * SECOND : null;
}

export function classifyFailure(
  pool: PoolId,
  status: number,
  headers: Headers,
  body: string,
  nowMs: number,
): Failure {
  if (status === 429) {
    // Claude has per-model limits as well as plan limits, so a limited Fable
    // must not take Opus down with it. The other pools share one allowance.
    return {
      next: true,
      scope: pool === 'claude' ? 'model' : 'pool',
      untilMs: resetAtMs(headers, nowMs) ?? nowMs + MINUTE,
    };
  }
  if (status >= 500) return { next: true, scope: 'model', untilMs: nowMs + 30 * SECOND };
  // Clients recover from their own 400/401/403 by matching the upstream's exact
  // wording (OAuth refresh, dropping a beta), so those go back untouched.
  if (isSubscription(pool)) return { next: false };
  if (status === 401) return { next: true, scope: 'pool', untilMs: nowMs + 10 * MINUTE };
  if (status === 402) return { next: true, scope: 'pool', untilMs: nowMs + HOUR };
  if (status === 403) {
    const wholePool = /credits are used up|requires an active Vercel Token Pass|subscription required/i.test(body);
    return { next: true, scope: wholePool ? 'pool' : 'model', untilMs: nowMs + (wholePool ? HOUR : 10 * MINUTE) };
  }
  if (status === 404 || status === 410) return { next: true, scope: 'model', untilMs: nowMs + HOUR };
  // 400/413/422: this target refused this request's shape; another may accept it.
  return { next: true, scope: null, untilMs: nowMs };
}

export interface Circuit {
  readonly reason: string;
  readonly untilMs: number;
}

/** In-memory only: after a restart, a still-limited pool costs one extra round trip. */
export class CircuitBreaker {
  private readonly open = new Map<string, Circuit>();

  trip(target: Target, scope: 'pool' | 'model', circuit: Circuit): void {
    this.open.set(scope === 'pool' ? target.pool : `${target.pool}:${target.model}`, circuit);
  }

  blocking(target: Target, nowMs: number): Circuit | null {
    for (const key of [target.pool, `${target.pool}:${target.model}`]) {
      const circuit = this.open.get(key);
      if (!circuit) continue;
      if (circuit.untilMs > nowMs) return circuit;
      this.open.delete(key);
    }
    return null;
  }

  snapshot(nowMs: number): Record<string, Circuit> {
    return Object.fromEntries([...this.open].filter(([, circuit]) => circuit.untilMs > nowMs));
  }
}
