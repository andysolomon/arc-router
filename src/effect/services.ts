import { Context, Effect, Layer, Option, Ref } from 'effect';
import { CANONICAL } from '../canonical';
import { buildT3CodeRegistry, buildT3CodeV5Policy } from '../data/t3code-catalog';
import { getItem, KEYS, removeItem, setItem } from '../lib/storage';
import {
  diffPolicies,
  renderPolicyBlock,
  validatePolicy,
  type ModelDefinition,
  type PolicyDiff,
  type PolicyIssue,
  type RoutingPolicy,
} from '../routing-core/index';
import { ClipboardError, StorageError } from './errors';

export interface StoredDraft {
  readonly canonicalDigest: string;
  readonly policy: RoutingPolicy;
}

function isStoredDraft(value: unknown): value is StoredDraft {
  if (!value || typeof value !== 'object') return false;
  const draft = value as Partial<StoredDraft>;
  return (
    typeof draft.canonicalDigest === 'string' &&
    !!draft.policy &&
    typeof draft.policy === 'object' &&
    typeof (draft.policy as RoutingPolicy).label === 'string'
  );
}

export interface DraftStorageShape {
  readonly load: Effect.Effect<Option.Option<StoredDraft>, StorageError>;
  readonly save: (draft: StoredDraft) => Effect.Effect<void, StorageError>;
  readonly clear: Effect.Effect<void, StorageError>;
}

export class DraftStorage extends Context.Service<DraftStorage, DraftStorageShape>()(
  'arc-router/DraftStorage',
) {}

export const DraftStorageBrowserLive = Layer.succeed(DraftStorage, {
  load: Effect.try({
    try: () => {
      const raw = getItem(KEYS.policy);
      if (!raw) return Option.none<StoredDraft>();
      const parsed: unknown = JSON.parse(raw);
      return isStoredDraft(parsed) ? Option.some(parsed) : Option.none<StoredDraft>();
    },
    catch: (cause) => new StorageError({ operation: 'load', key: KEYS.policy, cause }),
  }),
  save: (draft) =>
    Effect.try({
      try: () => {
        setItem(KEYS.policy, JSON.stringify(draft));
      },
      catch: (cause) => new StorageError({ operation: 'save', key: KEYS.policy, cause }),
    }),
  clear: Effect.try({
    try: () => {
      removeItem(KEYS.policy);
    },
    catch: (cause) => new StorageError({ operation: 'clear', key: KEYS.policy, cause }),
  }),
});

export function makeDraftStorageMemory(initial: Option.Option<StoredDraft> = Option.none()) {
  return Layer.effect(
    DraftStorage,
    Effect.gen(function* () {
      const ref = yield* Ref.make<Option.Option<StoredDraft>>(initial);
      return {
        load: Ref.get(ref),
        save: (draft) => Ref.set(ref, Option.some(draft)),
        clear: Ref.set(ref, Option.none()),
      };
    }),
  );
}

export interface ClipboardServiceShape {
  readonly writeText: (text: string) => Effect.Effect<void, ClipboardError>;
}

export class ClipboardService extends Context.Service<ClipboardService, ClipboardServiceShape>()(
  'arc-router/ClipboardService',
) {}

export const ClipboardBrowserLive = Layer.succeed(ClipboardService, {
  writeText: (text) =>
    Effect.tryPromise({
      try: async () => {
        if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
          await navigator.clipboard.writeText(text);
          return;
        }
        throw new Error('Clipboard API unavailable');
      },
      catch: (cause) => new ClipboardError({ cause }),
    }),
});

export function makeClipboardMemory(captured: string[] = []) {
  return Layer.succeed(ClipboardService, {
    writeText: (text) =>
      Effect.sync(() => {
        captured.push(text);
      }),
  });
}

export interface RoutingEngineShape {
  readonly canonicalPolicy: RoutingPolicy;
  readonly defaultPolicy: RoutingPolicy;
  readonly t3CodePresetPolicy: RoutingPolicy;
  readonly canonicalDigest: string;
  readonly registry: readonly ModelDefinition[];
  readonly validate: (policy: RoutingPolicy) => readonly PolicyIssue[];
  readonly diff: (policy: RoutingPolicy) => PolicyDiff;
  readonly renderBlock: (policy: RoutingPolicy) => string;
}

export class RoutingEngine extends Context.Service<RoutingEngine, RoutingEngineShape>()(
  'arc-router/RoutingEngine',
) {}

export function makeRoutingEngineLayer(input: {
  readonly canonicalPolicy: RoutingPolicy;
  readonly defaultPolicy?: RoutingPolicy;
  readonly t3CodePresetPolicy?: RoutingPolicy;
  readonly canonicalDigest: string;
  readonly registry: readonly ModelDefinition[];
}) {
  return Layer.succeed(RoutingEngine, {
    canonicalPolicy: input.canonicalPolicy,
    defaultPolicy: input.defaultPolicy ?? input.canonicalPolicy,
    t3CodePresetPolicy: input.t3CodePresetPolicy ?? input.canonicalPolicy,
    canonicalDigest: input.canonicalDigest,
    registry: input.registry,
    validate: (policy) => validatePolicy(policy, { registry: input.registry }),
    diff: (policy) => diffPolicies(input.canonicalPolicy, policy),
    renderBlock: (policy) => renderPolicyBlock(policy),
  });
}

export const T3CODE_REGISTRY = buildT3CodeRegistry(CANONICAL.registry);
export const T3CODE_V5_POLICY = buildT3CodeV5Policy(CANONICAL.policy, CANONICAL.registry);

export const RoutingEngineLive = makeRoutingEngineLayer({
  canonicalPolicy: CANONICAL.policy,
  defaultPolicy: T3CODE_V5_POLICY,
  t3CodePresetPolicy: T3CODE_V5_POLICY,
  canonicalDigest: `${CANONICAL.source.digest}:t3code-v1`,
  registry: T3CODE_REGISTRY,
});
