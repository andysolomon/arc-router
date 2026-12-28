// The proxy as a plain `Request -> Response` function, so tests can drive it
// without a server and with fake upstreams.

import { gunzipSync, zstdDecompressSync } from 'node:zlib';
import type { ModelDefinition, RoutingPolicy } from '../src/routing-core/index';
import { isEffort } from '../src/routing-core/index';
import { CircuitBreaker, classifyFailure, isSubscription, targetsForRung, type PoolId, type Protocol, type Target } from './pools';
import { describeTurn, routeTurn, type Turn } from './route';
import { bodyFor, cleanHistory, hasImage, isObject, needsClaude, tagMessage, tagStream, type Json } from './wire';

export const AUTO_MODEL = 'arc-auto';
const PIN_PREFIX = 'arc/';
const MAX_SESSIONS = 1_000;

export const UPSTREAMS = {
  anthropic: 'https://api.anthropic.com',
  openai: 'https://api.openai.com/v1',
  chatgpt: 'https://chatgpt.com/backend-api/codex',
  opencodeGo: 'https://opencode.ai/inference/go',
  vercel: 'https://ai-gateway.vercel.sh/v1',
};

export interface ProxyOptions {
  readonly policy: RoutingPolicy;
  readonly registry: readonly ModelDefinition[];
  readonly keys: Partial<Record<'opencode-go' | 'token-pass', string>>;
  readonly upstreams?: typeof UPSTREAMS;
  readonly fetch?: (url: string, init: RequestInit) => Promise<Response>;
  readonly now?: () => number;
  readonly log?: (line: string) => void;
}

const PROTOCOLS: Readonly<Record<string, Protocol>> = {
  '/v1/messages': 'messages',
  '/v1/responses': 'responses',
  '/v1/chat/completions': 'chat',
};

const SUBSCRIPTION_FOR: Readonly<Record<Protocol, 'claude' | 'codex' | null>> = {
  messages: 'claude', responses: 'codex', chat: null,
};

// Connection-level headers, plus encodings `fetch` has already undone.
const DROP_HEADERS = ['host', 'connection', 'keep-alive', 'transfer-encoding', 'content-length', 'content-encoding', 'accept-encoding'];

function strip(headers: Headers): Headers {
  const out = new Headers(headers);
  for (const name of DROP_HEADERS) out.delete(name);
  return out;
}

function decode(bytes: Uint8Array, encoding: string | null): Uint8Array {
  // Codex compresses request bodies when signed in with ChatGPT.
  if (encoding === 'zstd') return zstdDecompressSync(bytes);
  if (encoding === 'gzip') return gunzipSync(bytes);
  return bytes;
}

function errorResponse(status: number, type: string, message: string, headers: Record<string, string> = {}): Response {
  // Readable by both SDK families: Anthropic checks `type`, OpenAI reads `error`.
  return Response.json({ type: 'error', error: { type, message: `arc-proxy: ${message}` } }, { status, headers });
}

/** Browsers must not be able to spend these pools: refuse cross-site calls and DNS rebinding. */
function isLocalClient(request: Request): boolean {
  if (request.headers.has('origin')) return false;
  const host = request.headers.get('host') ?? new URL(request.url).host;
  return /^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/.test(host);
}

export function createProxy(options: ProxyOptions): (request: Request) => Promise<Response> {
  const upstreams = options.upstreams ?? UPSTREAMS;
  const send = options.fetch ?? fetch;
  const now = options.now ?? Date.now;
  const log = options.log ?? (() => {});
  const breaker = new CircuitBreaker();
  const sessions = new Map<string, { turn: Turn; target: Target }>();

  function remember(turn: Turn, target: Target): void {
    sessions.delete(turn.sessionKey);
    sessions.set(turn.sessionKey, { turn, target });
    if (sessions.size > MAX_SESSIONS) sessions.delete(sessions.keys().next().value!);
  }

  function subscriptionUrl(pool: 'claude' | 'codex', headers: Headers, path: string): string {
    if (pool === 'claude') return upstreams.anthropic + path;
    return (headers.has('chatgpt-account-id') ? upstreams.chatgpt : upstreams.openai) + path.replace(/^\/v1/, '');
  }

  function openUrl(pool: PoolId, protocol: Protocol): string {
    const path = { messages: '/messages', responses: '/responses', chat: '/chat/completions' }[protocol];
    if (pool === 'token-pass') return upstreams.vercel + path;
    return `${upstreams.opencodeGo}/${protocol === 'messages' ? 'anthropic' : 'openai'}/v1${path}`;
  }

  /** Open pools get a fresh header set: the caller's login never leaves for a third party. */
  function openHeaders(pool: 'opencode-go' | 'token-pass', request: Request, sessionKey: string): Headers {
    const headers = new Headers({
      authorization: `Bearer ${options.keys[pool]}`,
      'content-type': 'application/json',
      accept: request.headers.get('accept') ?? '*/*',
      'user-agent': 'arc-proxy/0.1',
      'anthropic-version': '2023-06-01',
    });
    // Go requires a stable session id for routing and prompt caching.
    if (pool === 'opencode-go') headers.set('x-opencode-session', sessionKey);
    return headers;
  }

  function relay(response: Response, extra: Record<string, string> = {}, body: BodyInit | null = response.body): Response {
    const headers = strip(response.headers);
    for (const [name, value] of Object.entries(extra)) headers.set(name, value);
    return new Response(body, { status: response.status, headers });
  }

  /** Forward to the caller's own provider without routing. */
  async function passThrough(pool: 'claude' | 'codex', request: Request, path: string, body: Uint8Array | string | null): Promise<Response> {
    return relay(await send(subscriptionUrl(pool, request.headers, path), {
      method: request.method, headers: strip(request.headers), body: body as BodyInit | null, signal: request.signal,
    }));
  }

  async function attempt(request: Request, protocol: Protocol, path: string, target: Target, turn: Turn, body: Json): Promise<Response> {
    const { pool } = target;
    const payload = JSON.stringify(bodyFor(protocol, body, target, turn.auxiliary));
    if (isSubscription(pool)) {
      return send(subscriptionUrl(pool, request.headers, path), {
        method: 'POST', headers: strip(request.headers), body: payload, signal: request.signal,
      });
    }
    return send(openUrl(pool, protocol), {
      method: 'POST', headers: openHeaders(pool, request, turn.sessionKey), body: payload, signal: request.signal,
    });
  }

  async function finish(protocol: Protocol, target: Target, response: Response): Promise<Response> {
    const extra = { 'x-arc-pool': target.pool, 'x-arc-rung': target.rung };
    if (protocol !== 'messages' || isSubscription(target.pool)) return relay(response, extra);
    if (response.headers.get('content-type')?.includes('text/event-stream') && response.body) {
      return relay(response, extra, response.body.pipeThrough(tagStream(target)));
    }
    const message: unknown = await response.json();
    return relay(response, extra, JSON.stringify(isObject(message) ? tagMessage(message, target) : message));
  }

  /**
   * The caller's own subscription models, cheapest policy class first. The easy
   * chains name none, and an idle subscription beats an error.
   */
  function lastResort(pool: 'claude' | 'codex'): Target[] {
    return [
      { phase: 'implement', workloadClass: 'medium-light', reason: '' } as const,
      { phase: 'plan', workloadClass: null, reason: '' } as const,
    ].flatMap((turn) => routeTurn(turn, options.policy, options.registry, [pool], now())).filter((target) => target.pool === pool);
  }

  function candidates(protocol: Protocol, request: Request, body: Json, turn: Turn, pinned: Target[] | null): Target[] {
    const login = request.headers.has('authorization') || request.headers.has('x-api-key');
    const subscription = login ? SUBSCRIPTION_FOR[protocol] : null;
    const targets = pinned ?? [
      ...routeTurn(turn, options.policy, options.registry, subscription ? [subscription] : [], now()),
      ...(subscription ? lastResort(subscription) : []),
    ];
    const vision = hasImage(body.messages) || hasImage(body.input);
    const claudeOnly = protocol === 'messages' && needsClaude(body);
    const seen = new Set<string>();
    return targets.filter((target) => {
      const key = `${target.pool}:${target.model}`;
      if (seen.has(key)) return false;
      seen.add(key);
      if (isSubscription(target.pool)) return target.pool === subscription;
      return Boolean(options.keys[target.pool]) && !turn.subscriptionOnly && !claudeOnly && (!vision || target.vision);
    });
  }

  async function routed(request: Request, protocol: Protocol, path: string, body: Json, pinned: Target[] | null): Promise<Response> {
    let turn = describeTurn(protocol, request.headers, body);
    const previous = turn.continuation ? sessions.get(turn.sessionKey) : undefined;
    if (previous) {
      turn = { ...turn, phase: previous.turn.phase, workloadClass: previous.turn.workloadClass, reason: 'tool loop' };
    }
    let targets = candidates(protocol, request, body, turn, pinned);
    if (previous) {
      const same = (target: Target) => target.pool === previous.target.pool && target.model === previous.target.model;
      targets = [...targets.filter(same), ...targets.filter((target) => !same(target))];
    }
    const label = `${turn.workloadClass ?? turn.phase} (${turn.reason})`;
    if (targets.length === 0) {
      log(`${label} -> no pool can serve this request`);
      return errorResponse(503, 'api_error', `no configured pool can serve this ${label} request`);
    }

    const skipped: string[] = [];
    let last: Response | null = null;
    let earliestReset = Infinity;
    for (const target of targets) {
      const name = `${target.pool}:${target.model}`;
      const blocked = breaker.blocking(target, now());
      if (blocked) {
        earliestReset = Math.min(earliestReset, blocked.untilMs);
        skipped.push(`${name} ${blocked.reason}`);
        continue;
      }
      let response: Response;
      try {
        response = await attempt(request, protocol, path, target, turn, body);
      } catch (cause) {
        if (request.signal.aborted) throw cause;
        breaker.trip(target, 'model', { reason: 'network error', untilMs: now() + 30_000 });
        skipped.push(`${name} network error`);
        continue;
      }
      if (response.ok) {
        if (!turn.auxiliary) remember(turn, target);
        log(`${label} -> ${name}@${target.effort}${skipped.length ? ` after ${skipped.join(', ')}` : ''}`);
        return finish(protocol, target, response);
      }
      const text = await response.text();
      const failure = classifyFailure(target.pool, response.status, response.headers, text, now());
      last = relay(response, { 'x-arc-pool': target.pool, 'x-arc-rung': target.rung }, text);
      if (!failure.next) {
        log(`${label} -> ${name} returned ${response.status} to the client`);
        return last;
      }
      if (failure.scope) breaker.trip(target, failure.scope, { reason: String(response.status), untilMs: failure.untilMs });
      skipped.push(`${name} ${response.status}`);
    }
    log(`${label} -> exhausted: ${skipped.join(', ')}`);
    if (last) return last;
    if (earliestReset === Infinity) return errorResponse(502, 'api_error', `every pool failed: ${skipped.join(', ')}`);
    return errorResponse(429, 'rate_limit_error', `every pool is cooling down: ${skipped.join(', ')}`, {
      'retry-after': String(Math.max(1, Math.ceil((earliestReset - now()) / 1_000))),
    });
  }

  function pin(model: string): Target[] {
    const [stableId = '', effort] = model.slice(PIN_PREFIX.length).split('@');
    return targetsForRung(stableId, isEffort(effort) ? effort : 'high');
  }

  return async (request) => {
    if (!isLocalClient(request)) return errorResponse(403, 'permission_error', 'local clients only');
    const url = new URL(request.url);
    const path = url.pathname + url.search;

    if (url.pathname === '/arc/status') {
      return Response.json({
        policy: options.policy.label,
        openPools: Object.keys(options.keys).filter((pool) => options.keys[pool as keyof typeof options.keys]),
        coolingDown: breaker.snapshot(now()),
      });
    }

    // Endpoints with nothing to route still have to reach the right provider.
    const owner =
      url.pathname.startsWith('/v1/responses') || request.headers.has('chatgpt-account-id') ? 'codex'
      : url.pathname.startsWith('/v1/messages') || url.pathname.startsWith('/api/') || request.headers.has('anthropic-version') ? 'claude'
      : null;
    if (request.method !== 'POST') {
      if (!owner && url.pathname === '/v1/models') {
        return Response.json({ object: 'list', data: [{ id: AUTO_MODEL, object: 'model', owned_by: 'arc-proxy' }] });
      }
      return owner ? passThrough(owner, request, path, null) : errorResponse(404, 'not_found_error', `no route for ${url.pathname}`);
    }

    const bytes = decode(new Uint8Array(await request.arrayBuffer()), request.headers.get('content-encoding'));
    let body: unknown = null;
    try {
      body = JSON.parse(new TextDecoder().decode(bytes));
    } catch {
      // Not JSON: nothing to route, so forward the bytes as they came.
    }
    const protocol = PROTOCOLS[url.pathname];
    const model = isObject(body) && typeof body.model === 'string' ? body.model : '';

    if (protocol && isObject(body)) {
      if (model === AUTO_MODEL) return routed(request, protocol, path, body, null);
      if (model.startsWith(PIN_PREFIX)) {
        const targets = pin(model);
        if (targets.length === 0) return errorResponse(404, 'not_found_error', `no HTTP pool serves ${model}`);
        return routed(request, protocol, path, body, targets);
      }
    }
    if (!owner) {
      return errorResponse(404, 'not_found_error', `use model "${AUTO_MODEL}" or "${PIN_PREFIX}<stable-id>" on ${url.pathname}`);
    }

    // A real model id is the user's explicit choice: no routing and no failover.
    // The bytes change only if the history holds another model's reasoning.
    if (!isObject(body)) return passThrough(owner, request, path, bytes);
    let changed = cleanHistory(owner === 'claude' ? 'messages' : 'responses', body, owner);
    if (model.startsWith(AUTO_MODEL) || model.startsWith(PIN_PREFIX)) {
      // Token counting and compaction need a real model from this provider.
      const target = lastResort(owner)[0];
      if (!target) return errorResponse(404, 'not_found_error', `policy ${options.policy.label} has no ${owner} model`);
      body.model = target.model;
      changed = true;
    }
    return passThrough(owner, request, path, changed ? JSON.stringify(body) : bytes);
  };
}
