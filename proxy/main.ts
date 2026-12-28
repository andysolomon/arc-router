// arc-proxy entry point: `npm run proxy`. Configuration is environment only;
// see README.md in this directory.

import { readFileSync } from 'node:fs';
import { buildT3CodeRegistry, buildT3CodeV5Policy } from '../src/data/t3code-catalog';
import policyJson from '../src/routing-core/generated/routing-policy.json';
import registryJson from '../src/routing-core/generated/model-registry.json';
import { validatePolicy, type ModelDefinition } from '../src/routing-core/index';
import { createProxy } from './handler';
import { policyFrom } from './route';

declare const Bun: {
  serve(options: {
    hostname: string; port: number; idleTimeout: number;
    fetch(request: Request): Promise<Response>;
  }): { url: URL };
};

const env = process.env;
const vendored = registryJson.entries as unknown as ModelDefinition[];
const registry = buildT3CodeRegistry(vendored);
const policy = env.ARC_PROXY_POLICY
  ? policyFrom(JSON.parse(readFileSync(env.ARC_PROXY_POLICY, 'utf8')))
  : buildT3CodeV5Policy(policyFrom(policyJson), vendored);

const errors = validatePolicy(policy, { registry }).filter((issue) => issue.severity === 'error');
if (errors.length > 0) {
  console.error(`arc-proxy: policy ${policy.label} is invalid:\n${errors.map((e) => `  ${e.path}: ${e.message}`).join('\n')}`);
  process.exit(1);
}

const keys = { 'opencode-go': env.OPENCODE_API_KEY, 'token-pass': env.AI_GATEWAY_API_KEY };
const handle = createProxy({
  policy, registry, keys,
  // Bun aborts a fetch after five minutes by default; long thinking takes longer.
  fetch: (url, init) => fetch(url, { ...init, timeout: false } as RequestInit),
  log: (line) => console.error(`${new Date().toISOString()} ${line}`),
});

const server = Bun.serve({
  hostname: '127.0.0.1',
  port: Number(env.ARC_PROXY_PORT ?? 8787),
  idleTimeout: 0, // the default closes a stream after ten quiet seconds
  async fetch(request) {
    try {
      return await handle(request);
    } catch (cause) {
      if (!request.signal.aborted) console.error('arc-proxy:', cause);
      return Response.json({ type: 'error', error: { type: 'api_error', message: 'arc-proxy: upstream request failed' } }, { status: 502 });
    }
  },
});

const pools = Object.entries(keys).filter(([, key]) => key).map(([pool]) => pool);
console.error(`arc-proxy on ${server.url} | policy ${policy.label} | open pools: ${pools.join(', ') || 'none (set OPENCODE_API_KEY or AI_GATEWAY_API_KEY)'}`);
