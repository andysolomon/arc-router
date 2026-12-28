// arc-proxy, driven as a function against fake upstreams.

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, test } from 'vitest';
import { createProxy, UPSTREAMS } from '../proxy/handler';
import { classifyFailure, targetsForRung } from '../proxy/pools';
import { classifyPrompt } from '../proxy/route';
import { buildT3CodeRegistry, buildT3CodeV5Policy } from '../src/data/t3code-catalog';
import { parseRungId, type ModelDefinition, type RoutingPolicyDocument } from '../src/routing-core/index';

const generated = resolve(__dirname, '../src/routing-core/generated');
const vendored = (JSON.parse(readFileSync(resolve(generated, 'model-registry.json'), 'utf8')) as { entries: ModelDefinition[] }).entries;
const canonical = (JSON.parse(readFileSync(resolve(generated, 'routing-policy.json'), 'utf8')) as RoutingPolicyDocument).policy;
const registry = buildT3CodeRegistry(vendored);
const policy = buildT3CodeV5Policy(canonical, vendored);

type Body = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
interface Sent { url: string; headers: Headers; raw: string; body: Body }
type Upstream = (sent: Sent) => Response;

const ok = () => Response.json({ type: 'message', model: 'upstream', content: [{ type: 'text', text: 'hi' }] });
const fail = (status: number, message = 'no', headers: Record<string, string> = {}) =>
  Response.json({ error: { message } }, { status, headers });

function harness(upstream: Upstream = ok, keys = { 'opencode-go': 'go-key', 'token-pass': 'tp-key' } as Record<string, string>) {
  const sent: Sent[] = [];
  let clock = 1_000_000;
  const proxy = createProxy({
    policy, registry, keys, now: () => clock,
    fetch: async (url, init) => {
      const raw = typeof init.body === 'string' ? init.body : new TextDecoder().decode((init.body as Uint8Array | null) ?? new Uint8Array());
      const record = { url, headers: new Headers(init.headers), raw, body: raw ? (JSON.parse(raw) as Body) : {} };
      sent.push(record);
      return upstream(record);
    },
  });
  const post = (path: string, body: Body, headers: Record<string, string> = {}) =>
    proxy(new Request(`http://127.0.0.1:8787${path}`, { method: 'POST', body: JSON.stringify(body), headers }));
  const claude = (body: Body, headers: Record<string, string> = {}) =>
    post('/v1/messages', { model: 'arc-auto', max_tokens: 100, ...body }, {
      authorization: 'Bearer claude-login', 'anthropic-beta': 'oauth-1', 'user-agent': 'claude-cli/2.1.346',
      'x-claude-code-session-id': 's1', 'x-claude-code-request-class': 'main', ...headers,
    });
  return { sent, proxy, post, claude, advance: (ms: number) => { clock += ms; } };
}

const user = (text: string) => ({ role: 'user', content: [{ type: 'text', text }] });
const HARD = 'refactor the auth middleware';
const EASY = 'fix the typo in a.txt';
const isAnthropic = (sent: Sent) => sent.url.startsWith(UPSTREAMS.anthropic);

describe('credentials', () => {
  test('a Claude turn keeps the login and beta headers; an open turn carries neither, nor any caller id', async () => {
    const h = harness();
    await h.claude({ messages: [user(HARD)] });
    await h.claude({ messages: [user(EASY)], metadata: { user_id: 'account-uuid' } });
    const [first, second] = h.sent as [Sent, Sent];
    expect(isAnthropic(first)).toBe(true);
    expect(first.headers.get('authorization')).toBe('Bearer claude-login');
    expect(first.headers.get('anthropic-beta')).toBe('oauth-1');
    expect(first.body).toMatchObject({ model: 'claude-fable-5-2', output_config: { effort: 'high' } });

    expect(second.url).toBe('https://opencode.ai/inference/go/anthropic/v1/messages');
    expect(second.headers.get('authorization')).toBe('Bearer go-key');
    expect(JSON.stringify([...second.headers]) + second.raw).not.toMatch(/claude-login|oauth-1|account-uuid/);
    expect(second.headers.get('x-opencode-session')).toBe('s1');
    expect(second.body.model).toBe('deepseek-v4.1-flash');
  });

  test('refuses browser and rebound-host requests', async () => {
    const h = harness();
    expect((await h.claude({ messages: [user(EASY)] }, { origin: 'https://evil.example' })).status).toBe(403);
    expect((await h.claude({ messages: [user(EASY)] }, { host: 'evil.example' })).status).toBe(403);
    expect(h.sent).toHaveLength(0);
  });

  test('an explicit model id is forwarded byte for byte, with no failover', async () => {
    const h = harness(() => fail(429));
    const body = { model: 'claude-opus-5-6', messages: [user(EASY)] };
    const response = await h.post('/v1/messages', body, { authorization: 'Bearer claude-login' });
    expect(response.status).toBe(429);
    expect(h.sent.map((s) => s.raw)).toEqual([JSON.stringify(body)]);
  });
});

describe('failover', () => {
  test('a limited pool moves the same model to its twin, and stays skipped until it resets', async () => {
    const h = harness((s) => (s.url.includes('opencode.ai') ? fail(429, 'limit', { 'retry-after': '120' }) : ok()));
    const response = await h.claude({ messages: [user(EASY)] });
    expect(response.status).toBe(200);
    expect(response.headers.get('x-arc-pool')).toBe('token-pass');
    expect(h.sent.map((s) => s.body.model)).toEqual(['deepseek-v4.1-flash', 'deepseek/deepseek-v4.1-flash-1214']);

    await h.claude({ messages: [user(EASY)] });
    expect(h.sent).toHaveLength(3); // went straight to token-pass
    h.advance(121_000);
    await h.claude({ messages: [user(EASY)] });
    expect(h.sent[3]!.url).toContain('opencode.ai');
  });

  test('Token Pass requests are pinned so they cannot spill into paid credits', async () => {
    const h = harness(ok, { 'token-pass': 'tp-key' });
    await h.claude({ messages: [user(EASY)] });
    expect(h.sent[0]!.body.providerOptions).toEqual({ gateway: { only: ['token-pass'] } });
  });

  test('a limited Claude model falls to the next Claude model, then to an open pool', async () => {
    const h = harness((s) => (isAnthropic(s) ? fail(429) : ok()));
    expect((await h.claude({ messages: [user(HARD)] })).status).toBe(200);
    expect(h.sent.map((s) => s.body.model)).toEqual(['claude-fable-5-2', 'claude-opus-5-6', 'deepseek-v4.1-flash']);
  });

  test("Claude's own 400 and 401 reach the client unmodified", async () => {
    for (const status of [400, 401]) {
      const h = harness(() => fail(status, 'exact wording'));
      const response = await h.claude({ messages: [user(HARD)] });
      expect(response.status).toBe(status);
      expect(await response.json()).toEqual({ error: { message: 'exact wording' } });
      expect(h.sent).toHaveLength(1);
    }
  });

  test('with every pool cooling down, answers 429 with the earliest reset and calls nobody', async () => {
    const h = harness(() => fail(429, 'limit', { 'retry-after': '90' }));
    await h.claude({ messages: [user(HARD)] });
    const calls = h.sent.length;
    const response = await h.claude({ messages: [user(HARD)] });
    expect(response.status).toBe(429);
    expect(response.headers.get('retry-after')).toBe('90');
    expect(h.sent).toHaveLength(calls);
  });

  test('a spent Token Pass month closes the pool; an unavailable model closes only itself', () => {
    const classify = (message: string) => classifyFailure('token-pass', 403, new Headers(), message, 0);
    expect(classify('Your Vercel Token Pass credits are used up until your next billing cycle.')).toMatchObject({ scope: 'pool' });
    expect(classify('This model is not available in your region')).toMatchObject({ scope: 'model' });
  });
});

describe('turn routing', () => {
  test('a tool loop stays on the model that started it', async () => {
    const h = harness((s) => (s.url.includes('opencode.ai') ? fail(500) : ok()));
    await h.claude({ messages: [user(EASY)] });
    h.advance(60_000); // the first-choice pool is healthy again, but the loop has started elsewhere
    await h.claude({
      messages: [
        user(EASY),
        { role: 'assistant', content: [{ type: 'tool_use', id: 't1', name: 'Read', input: {} }] },
        { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't1', content: 'refactor the auth architecture' }] },
      ],
    });
    expect(h.sent.at(-1)!.body.model).toBe('deepseek/deepseek-v4.1-flash-1214');
    expect(h.sent).toHaveLength(3);
  });

  test('side requests and unhinted Claude Code requests never reach an open pool', async () => {
    const h = harness((s) => (isAnthropic(s) ? fail(429) : ok()));
    const auxiliary = await h.claude({ messages: [user(EASY)], output_config: { effort: 'low' } }, { 'x-claude-code-request-class': 'auxiliary' });
    expect(auxiliary.status).toBe(429);
    expect(h.sent[0]!.body.output_config.effort).toBe('low');

    const other = harness();
    await other.post('/v1/messages', { model: 'arc-auto', messages: [user(EASY)] }, { authorization: 'x', 'user-agent': 'claude-cli/2' });
    expect(other.sent.every(isAnthropic)).toBe(true);
  });

  test('requests only Anthropic can run stay on Claude, even when the prompt is easy', async () => {
    const h = harness();
    await h.claude({ messages: [user(EASY)], tools: [{ type: 'web_search_20260318', name: 'web_search' }] });
    expect(isAnthropic(h.sent[0]!)).toBe(true);
  });

  test('an easy turn uses the subscription when no open pool can take it', async () => {
    const h = harness(ok, {});
    expect((await h.claude({ messages: [user(EASY)] })).status).toBe(200);
    expect(h.sent.map((s) => s.body.model)).toEqual(['claude-opus-5-6']);
  });

  test('token counting for arc-auto asks Claude about a real model', async () => {
    const h = harness();
    await h.post('/v1/messages/count_tokens?beta=true', { model: 'arc-auto', messages: [user(EASY)] }, { authorization: 'x' });
    expect(h.sent[0]!.url).toBe(`${UPSTREAMS.anthropic}/v1/messages/count_tokens?beta=true`);
    expect(h.sent[0]!.body.model).toBe('claude-opus-5-6');
  });

  test('image turns skip text-only models', async () => {
    const h = harness(() => fail(500));
    await h.claude({ messages: [{ role: 'user', content: [{ type: 'image', source: {} }, { type: 'text', text: EASY }] }] });
    expect(h.sent.map((s) => s.body.model)).not.toContain('amazon/ergo-1.0');
    const pinned = await h.claude({ model: 'arc/vercel-tp-ergo-1.0@none', messages: [{ role: 'user', content: [{ type: 'image', source: {} }] }] });
    expect(pinned.status).toBe(503);
  });

  test('prompts map to phases and classes', () => {
    expect(classifyPrompt(EASY).workloadClass).toBe('easy-light');
    expect(classifyPrompt(HARD).workloadClass).toBe('hard-medium');
    expect(classifyPrompt('add a logout button').workloadClass).toBe('medium-medium');
    expect(classifyPrompt('where is the session stored?').phase).toBe('explore');
    expect(classifyPrompt('propose an approach for caching').phase).toBe('plan');
  });

  test('every v5 rung is served, or is a known non-HTTP surface', () => {
    const chains = [policy.emergencyTail, ...Object.values(policy.phaseChains), ...Object.values(policy.workloadChains)];
    const unserved = new Set(chains.flat().map((rung) => parseRungId(rung)!).filter((r) => targetsForRung(r.stableId, r.effort).length === 0).map((r) => r.stableId));
    expect([...unserved].sort()).toEqual([
      'composer-2.5', 'cursor-muse-ember-1.1', 'gemini-4-neon', 'gemini-cli-4-neon', 'opencode-go-muse-ember-1.1-free',
    ]);
  });

  test('chat clients use open pools only, and Codex keeps its ChatGPT login', async () => {
    const h = harness();
    await h.post('/v1/chat/completions', { model: 'arc-auto', messages: [{ role: 'user', content: HARD }] }, { authorization: 'Bearer anything' });
    expect(h.sent[0]!.url).toBe('https://opencode.ai/inference/go/openai/v1/chat/completions');
    expect(h.sent[0]!.body.reasoning_effort).toBe('max');

    await h.post('/v1/responses', { model: 'arc-auto', input: [{ type: 'message', role: 'user', content: [{ type: 'input_text', text: HARD }] }] },
      { authorization: 'Bearer chatgpt-login', 'chatgpt-account-id': 'acct', 'session-id': 's2' });
    expect(h.sent[1]!.url).toBe('https://chatgpt.com/backend-api/codex/responses');
    expect(h.sent[1]!.headers.get('chatgpt-account-id')).toBe('acct');
    expect(h.sent[1]!.body).toMatchObject({ model: 'gpt-6.3-astra', reasoning: { effort: 'high' } });
  });
});

describe('reasoning ownership', () => {
  const stream = (chunks: string[]) =>
    new Response(new ReadableStream({
      start(controller) {
        for (const chunk of chunks) controller.enqueue(new TextEncoder().encode(chunk));
        controller.close();
      },
    }), { headers: { 'content-type': 'text/event-stream' } });
  const frame = (event: Body) => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`;
  const events = (text: string) => text.split('\n\n').filter(Boolean).map((f) => JSON.parse(f.split('data: ')[1]!) as Body);

  test('open-model thinking is tagged in the stream, replayed to its owner, and withheld from Claude', async () => {
    const sse = [
      { type: 'message_start', message: { model: 'x', content: [] } },
      { type: 'content_block_start', index: 0, content_block: { type: 'thinking', thinking: '', signature: '' } },
      { type: 'content_block_delta', index: 0, delta: { type: 'thinking_delta', thinking: 'héllo' } },
      { type: 'content_block_stop', index: 0 },
      { type: 'message_stop' },
    ].map(frame).join('');
    const cut = sse.indexOf('llo') - 20; // split inside a frame
    const h = harness((s) => (s.url.includes('opencode.ai') ? stream([sse.slice(0, cut), sse.slice(cut)]) : ok()));
    const response = await h.claude({ messages: [user(EASY)], stream: true });
    const out = events(await response.text());
    expect(out.map((e) => e.type)).toEqual([
      'message_start', 'content_block_start', 'content_block_delta', 'content_block_delta', 'content_block_stop', 'message_stop',
    ]);
    expect(out[0]!.message.model).toBe('deepseek-v4.1-flash');
    expect(out[2]!.delta.thinking).toBe('héllo');
    const signature = out[3]!.delta.signature as string;
    expect(signature).toMatch(/^arc:/);

    const history = [
      user(EASY),
      { role: 'assistant', content: [{ type: 'thinking', thinking: 'héllo', signature }, { type: 'text', text: 'done' }] },
      { role: 'assistant', content: [{ type: 'thinking', thinking: 'mine', signature: 'claude-sig' }, { type: 'text', text: 'ok' }] },
    ];
    const thinking = (sent: Sent) =>
      (sent.body.messages as Body[]).flatMap((m) => m.content as Body[]).filter((b) => b.type === 'thinking').map((b) => [b.thinking, b.signature]);

    await h.claude({ messages: [...history, user(EASY)] });
    expect(thinking(h.sent.at(-1)!)).toEqual([['héllo', '']]);
    await h.claude({ messages: [...history, user(HARD)] });
    expect(thinking(h.sent.at(-1)!)).toEqual([['mine', 'claude-sig']]);
    // Also when the user leaves arc-auto for a real model mid-session.
    await h.claude({ model: 'claude-opus-5-6', messages: [...history, user(HARD)] });
    expect(thinking(h.sent.at(-1)!)).toEqual([['mine', 'claude-sig']]);
  });

  test('mid-conversation system messages and Claude-only fields are folded away for open models', async () => {
    const h = harness();
    await h.claude({
      messages: [user(EASY), { role: 'system', content: [{ type: 'text', text: 'reminder' }] }],
      system: [{ type: 'text', text: 'x-anthropic-billing-header: v' }, { type: 'text', text: 'be brief' }],
      tools: [{ name: 'Later', defer_loading: true }, { name: 'Read', description: 'd', input_schema: {}, strict: true }],
      context_management: { edits: [] },
    });
    const { body } = h.sent[0]!;
    expect(body.messages).toEqual([{ role: 'user', content: [{ type: 'text', text: EASY }, { type: 'text', text: 'reminder' }] }]);
    expect(body.system).toEqual([{ type: 'text', text: 'be brief' }]);
    expect(body.tools).toEqual([{ name: 'Read', description: 'd', input_schema: {} }]);
    expect(body).not.toHaveProperty('context_management');
  });

  test('Codex never receives reasoning items it did not write', async () => {
    const h = harness();
    const input = [
      { type: 'message', role: 'user', content: [{ type: 'input_text', text: HARD }] },
      { type: 'reasoning', summary: [], encrypted_content: 'openai' },
      { type: 'reasoning', summary: [], encrypted_content: null },
    ];
    await h.post('/v1/responses', { model: 'arc-auto', input }, { authorization: 'Bearer k' });
    expect((h.sent[0]!.body.input as Body[]).map((i) => i.encrypted_content)).toEqual([undefined, 'openai']);
  });
});
