// Turn classification and routing. Classification is a few deterministic rules
// over the request; the model order comes from the policy, walked by the same
// `evaluateRouting` the SPA's Simulator and Replay use.

import { createHash } from 'node:crypto';
import {
  evaluateRouting,
  unavailableObservations,
  type Backend,
  type ModelDefinition,
  type RoutingPolicy,
  type TaskPhase,
  type WorkloadClass,
} from '../src/routing-core/index';
import { targetsForRung, type Protocol, type Target } from './pools';
import { contentBlocks, isObject, objects, type Json } from './wire';

export interface TurnClass {
  readonly phase: TaskPhase;
  readonly workloadClass: WorkloadClass | null;
  readonly reason: string;
}

export interface Turn extends TurnClass {
  /** Restrict to the caller's own subscription. */
  readonly subscriptionOnly: boolean;
  /** A step inside a tool loop: stay on the model that started it. */
  readonly continuation: boolean;
  /** Side request (title, summary, permission classifier): do not raise its effort or remember it. */
  readonly auxiliary: boolean;
  readonly sessionKey: string;
}

const HARD = /\b(architect\w*|migrat\w*|refactor\w*|redesign\w*|security|vulnerab\w*|auth\w*|concurren\w*|race condition|deadlock|root cause|debug\w*|investigat\w*)\b/i;
const EASY = /\b(rename|typos?|format(ting)?|lint\w*|comments?|bump|unit tests?|changelog|docstrings?|sort imports)\b/i;
const PLAN = /\b(plan|propose|design|trade-?offs?|approach(es)?|should we|how (would|should))\b/i;
const EXPLORE = /^(where|what|which|why|how (does|do|is|are)|explain|find|show|list|summari[sz]e)\b/i;
/** An easy cue in a long brief usually names one step of a larger job. */
const EASY_MAX_CHARS = 600;

export function classifyPrompt(prompt: string): TurnClass {
  const implement = (workloadClass: WorkloadClass, reason: string): TurnClass => ({ phase: 'implement', workloadClass, reason });
  if (PLAN.test(prompt)) return { phase: 'plan', workloadClass: null, reason: 'planning cue' };
  if (HARD.test(prompt)) return implement('hard-medium', 'hard cue');
  if (EXPLORE.test(prompt)) return { phase: 'explore', workloadClass: null, reason: 'question' };
  if (EASY.test(prompt) && prompt.length <= EASY_MAX_CHARS) return implement('easy-light', 'easy cue');
  return implement('medium-medium', 'default');
}

function textOf(content: unknown): string {
  return contentBlocks(content)
    .map((block) => (typeof block.text === 'string' ? block.text : ''))
    .join('\n')
    .replace(/<([a-z]+[-_][a-z_-]+)>[\s\S]*?<\/\1>/g, '') // injected context such as <system-reminder>
    .trim();
}

function entries(protocol: Protocol, body: Json): Json[] {
  if (protocol === 'responses' && typeof body.input === 'string') return [{ role: 'user', content: body.input }];
  return objects(protocol === 'responses' ? body.input : body.messages).filter(
    (entry) => entry.role !== 'system' && entry.role !== 'developer',
  );
}

function isToolResult(entry: Json | undefined): boolean {
  if (!entry) return false;
  return (
    entry.role === 'tool' ||
    String(entry.type).endsWith('_output') ||
    contentBlocks(entry.content).some((block) => block.type === 'tool_result')
  );
}

export function describeTurn(protocol: Protocol, headers: Headers, body: Json): Turn {
  const history = entries(protocol, body);
  const prompts = history.filter((entry) => entry.role === 'user').map((entry) => textOf(entry.content)).filter(Boolean);
  const session =
    headers.get('x-claude-code-session-id') ?? headers.get('session-id') ?? headers.get('x-opencode-session') ??
    createHash('sha256').update(prompts[0] ?? '').digest('hex').slice(0, 32);
  const common = {
    sessionKey: [session, headers.get('x-claude-code-agent-id')].filter(Boolean).join('/'),
    continuation: isToolResult(history.at(-1)),
    auxiliary: false,
    subscriptionOnly: false,
  };
  const classified = classifyPrompt(prompts.at(-1) ?? '');

  if (!headers.get('user-agent')?.startsWith('claude-cli')) return { ...common, ...classified };

  // Claude Code says what each request is for when hint headers are on.
  const requestClass = headers.get('x-claude-code-request-class');
  if (requestClass === 'compaction') return { ...common, ...classified, continuation: true, reason: 'compaction' };
  if (requestClass === 'auxiliary' || requestClass === null) {
    // Auxiliary requests include auto mode's permission classifier, which must
    // not run on an arbitrary model. Without hints it cannot be told apart from
    // a normal turn, so nothing leaves the subscription.
    const auxiliary = requestClass === 'auxiliary';
    return {
      ...common, auxiliary, subscriptionOnly: true,
      ...(auxiliary
        ? { phase: 'implement', workloadClass: 'medium-light', continuation: false, reason: 'auxiliary' }
        : { ...classified, reason: `${classified.reason}; no hint headers, open pools off` }),
    };
  }
  const agentType = headers.get('x-claude-code-agent-type');
  if (agentType === 'Explore') return { ...common, phase: 'explore', workloadClass: null, reason: 'Explore agent' };
  if (agentType === 'Plan') return { ...common, phase: 'plan', workloadClass: null, reason: 'Plan agent' };
  return { ...common, ...classified };
}

/** Ordered targets for a turn. `backends` are the subscriptions this request carries a login for. */
export function routeTurn(
  turn: TurnClass,
  policy: RoutingPolicy,
  registry: readonly ModelDefinition[],
  backends: readonly Backend[],
  nowMs: number,
): Target[] {
  const reachable = new Set<Backend>([...backends, 'opencode']);
  const unreachable = (['claude', 'codex', 'composer', 'minimax', 'kimi'] as const).filter((b) => !reachable.has(b));
  const { traversal, error } = evaluateRouting({
    policy, registry, snapshot: null,
    context: {
      phase: turn.phase, workloadClass: turn.workloadClass, nowMs,
      availability: { backends: unavailableObservations(unreachable, nowMs, 'missing_binary') },
    },
  });
  if (!traversal) throw new Error(`policy ${policy.label} cannot route ${turn.phase}: ${error?.message ?? 'no stack'}`);
  return traversal.steps
    .filter((step) => step.status === 'selected' || step.status === 'runnable')
    .flatMap((step) => targetsForRung(step.stableId, step.effort));
}

/** Accept a bare policy or the document Diff & Export writes. */
export function policyFrom(value: unknown): RoutingPolicy {
  const policy = isObject(value) && isObject(value.policy) ? value.policy : value;
  if (!isObject(policy) || typeof policy.label !== 'string') throw new Error('not a routing policy');
  return policy as unknown as RoutingPolicy;
}
