import { Context, Effect, Layer, Option, SubscriptionRef } from 'effect';
import { ensureT3ModelBound, T3CODE_MODEL_BY_STABLE_ID } from '../data/t3code-catalog';
import {
  chainKey,
  displayName,
  effortsFor,
  getChain,
  moveRung,
  rungUsage,
  setExcludedEfforts,
  setExcludedModels,
  setParentDefault,
  setRungEffort,
  withChain,
} from '../lib/policy-state';
import {
  chainLabel,
  clonePolicy,
  parseRungId,
  policiesEqual,
  policyHasErrors,
  type ChainRef,
  type Effort,
  type ParentDefault,
  type PolicyIssue,
  type RoutingPolicy,
  type RungId,
} from '../routing-core/index';
import { ClipboardError, DragOperationError, HistoryError } from './errors';
import { ClipboardService, DraftStorage, RoutingEngine, type RoutingEngineShape } from './services';

const MAX_HISTORY = 50;

export interface PolicySnapshot {
  readonly policy: RoutingPolicy;
  readonly past: readonly RoutingPolicy[];
  readonly future: readonly RoutingPolicy[];
  readonly staleDraftDropped: boolean;
  readonly lastAction: string | null;
  readonly lastError: string | null;
  readonly dirty: boolean;
  readonly issues: readonly PolicyIssue[];
  readonly invalid: boolean;
  readonly diffCount: number;
  readonly usage: ReadonlyMap<RungId, number>;
}

export interface PolicyStoreService {
  readonly state: SubscriptionRef.SubscriptionRef<PolicySnapshot>;
  readonly getSnapshot: Effect.Effect<PolicySnapshot>;
  readonly applyEdit: (
    label: string,
    fn: (draft: RoutingPolicy) => RoutingPolicy,
  ) => Effect.Effect<PolicySnapshot>;
  readonly reorderRung: (
    chainRef: ChainRef,
    fromIndex: number,
    insertIndex: number,
  ) => Effect.Effect<PolicySnapshot, DragOperationError>;
  readonly transferRung: (input: {
    readonly fromChain: ChainRef;
    readonly fromIndex: number;
    readonly toChain: ChainRef;
    readonly insertIndex: number;
    readonly mode?: 'move' | 'copy';
  }) => Effect.Effect<PolicySnapshot, DragOperationError>;
  readonly dropFromPalette: (input: {
    readonly stableId: string;
    readonly effort: Effort;
    readonly toChain: ChainRef;
    readonly insertIndex: number;
  }) => Effect.Effect<PolicySnapshot, DragOperationError>;
  readonly dropOnParentDefault: (input: {
    readonly surface: string;
    readonly stableId: string;
    readonly effort?: Effort;
  }) => Effect.Effect<PolicySnapshot, DragOperationError>;
  readonly removeRung: (
    chainRef: ChainRef,
    index: number,
  ) => Effect.Effect<PolicySnapshot, DragOperationError>;
  readonly setRungEffort: (
    chainRef: ChainRef,
    index: number,
    effort: Effort,
  ) => Effect.Effect<PolicySnapshot, DragOperationError>;
  readonly setParentDefault: (
    surface: string,
    parent: ParentDefault,
  ) => Effect.Effect<PolicySnapshot>;
  readonly setExcludedModels: (models: string[]) => Effect.Effect<PolicySnapshot>;
  readonly toggleExcludedEffort: (effort: Effort) => Effect.Effect<PolicySnapshot>;
  readonly undo: Effect.Effect<PolicySnapshot, HistoryError>;
  readonly redo: Effect.Effect<PolicySnapshot, HistoryError>;
  readonly loadT3CodePreset: Effect.Effect<PolicySnapshot>;
  readonly reset: Effect.Effect<PolicySnapshot>;
  readonly replace: (next: RoutingPolicy, label?: string) => Effect.Effect<PolicySnapshot>;
  readonly copyPolicyBlock: Effect.Effect<string, ClipboardError>;
  readonly clearFeedback: Effect.Effect<void>;
}

export class PolicyStore extends Context.Service<PolicyStore, PolicyStoreService>()(
  'arc-router/PolicyStore',
) {}

function parentProviderFor(backend: string | null): string {
  switch (backend) {
    case 'claude':
      return 'anthropic';
    case 'codex':
      return 'openai-codex';
    case 'composer':
      return 'cursor';
    case 'opencode':
      return 'opencode-go';
    default:
      return backend ?? 'custom';
  }
}

function deriveSnapshot(
  engine: RoutingEngineShape,
  input: {
    policy: RoutingPolicy;
    past: readonly RoutingPolicy[];
    future: readonly RoutingPolicy[];
    staleDraftDropped: boolean;
    lastAction: string | null;
    lastError: string | null;
  },
): PolicySnapshot {
  const issues = engine.validate(input.policy);
  const dirty = !policiesEqual(input.policy, engine.canonicalPolicy);
  const diff = dirty ? engine.diff(input.policy) : null;
  return {
    ...input,
    dirty,
    issues,
    invalid: policyHasErrors(issues),
    diffCount: diff ? diff.changes.length : 0,
    usage: rungUsage(input.policy),
  };
}

export const PolicyStoreLive = Layer.effect(
  PolicyStore,
  Effect.gen(function* () {
    const engine = yield* RoutingEngine;
    const storage = yield* DraftStorage;
    const clipboard = yield* ClipboardService;

    const loaded = yield* storage.load.pipe(Effect.catch(() => Effect.succeed(Option.none())));

    let initialPolicy = clonePolicy(engine.defaultPolicy);
    let staleDraftDropped = false;

    if (Option.isSome(loaded)) {
      if (loaded.value.canonicalDigest === engine.canonicalDigest) {
        initialPolicy = clonePolicy(loaded.value.policy);
      } else {
        yield* storage.clear.pipe(Effect.catch(() => Effect.void));
        staleDraftDropped = true;
      }
    }

    const stateRef = yield* SubscriptionRef.make<PolicySnapshot>(
      deriveSnapshot(engine, {
        policy: initialPolicy,
        past: [],
        future: [],
        staleDraftDropped,
        lastAction: null,
        lastError: null,
      }),
    );

    const persistPolicy = (policy: RoutingPolicy) =>
      policiesEqual(policy, engine.canonicalPolicy)
        ? storage.clear.pipe(Effect.catch(() => Effect.void))
        : storage
            .save({ canonicalDigest: engine.canonicalDigest, policy })
            .pipe(Effect.catch(() => Effect.void));

    const recordError = (message: string) =>
      SubscriptionRef.update(stateRef, (current) => ({
        ...current,
        lastError: message,
      }));

    const commit = (
      nextPolicy: RoutingPolicy,
      label: string | null,
      options?: {
        pushHistory?: boolean;
        past?: readonly RoutingPolicy[];
        future?: readonly RoutingPolicy[];
        staleDraftDropped?: boolean;
      },
    ): Effect.Effect<PolicySnapshot> =>
      Effect.gen(function* () {
        const current = yield* SubscriptionRef.get(stateRef);
        const pushHistory = options?.pushHistory ?? true;
        const past =
          options?.past ??
          (pushHistory
            ? [...current.past.slice(-(MAX_HISTORY - 1)), current.policy]
            : current.past);
        const future = options?.future ?? (pushHistory ? [] : current.future);
        const snapshot = deriveSnapshot(engine, {
          policy: nextPolicy,
          past,
          future,
          staleDraftDropped: options?.staleDraftDropped ?? current.staleDraftDropped,
          lastAction: label,
          lastError: null,
        });
        yield* SubscriptionRef.set(stateRef, snapshot);
        yield* persistPolicy(nextPolicy);
        return snapshot;
      });

    const applyEdit = (
      label: string,
      fn: (draft: RoutingPolicy) => RoutingPolicy,
    ): Effect.Effect<PolicySnapshot> =>
      Effect.gen(function* () {
        const current = yield* SubscriptionRef.get(stateRef);
        const nextPolicy = fn(current.policy);
        if (policiesEqual(nextPolicy, current.policy)) {
          return current;
        }
        return yield* commit(nextPolicy, label);
      });

    const reorderRung = (
      chainRef: ChainRef,
      fromIndex: number,
      insertIndex: number,
    ): Effect.Effect<PolicySnapshot, DragOperationError> =>
      Effect.gen(function* () {
        const current = yield* SubscriptionRef.get(stateRef);
        const chain = getChain(current.policy, chainRef);
        if (fromIndex < 0 || fromIndex >= chain.length) {
          const err = new DragOperationError({
            code: 'out-of-bounds',
            message: `Rung index ${fromIndex} is outside ${chainLabel(chainRef)}.`,
          });
          yield* recordError(err.message);
          return yield* Effect.fail(err);
        }
        const clampedInsert = Math.max(0, Math.min(chain.length, insertIndex));
        const targetIndex = fromIndex < clampedInsert ? clampedInsert - 1 : clampedInsert;
        if (targetIndex === fromIndex) {
          return yield* Effect.fail(
            new DragOperationError({
              code: 'no-op',
              message: 'Rung is already in that position.',
            }),
          );
        }
        const rung = chain[fromIndex]!;
        const parsed = parseRungId(rung);
        const name = parsed
          ? `${displayName(parsed.stableId, current.policy, engine.registry)} @ ${parsed.effort}`
          : rung;
        const nextPolicy = withChain(current.policy, chainRef, (list) =>
          moveRung(list, fromIndex, targetIndex),
        );
        return yield* commit(
          nextPolicy,
          `Reordered ${name} to #${targetIndex + 1} in ${chainLabel(chainRef)}`,
        );
      });

    const transferRung = (input: {
      readonly fromChain: ChainRef;
      readonly fromIndex: number;
      readonly toChain: ChainRef;
      readonly insertIndex: number;
      readonly mode?: 'move' | 'copy';
    }): Effect.Effect<PolicySnapshot, DragOperationError> =>
      Effect.gen(function* () {
        const mode = input.mode ?? 'move';
        const sameChain = chainKey(input.fromChain) === chainKey(input.toChain);
        if (sameChain && mode === 'move') {
          return yield* reorderRung(input.fromChain, input.fromIndex, input.insertIndex);
        }

        const current = yield* SubscriptionRef.get(stateRef);
        const source = getChain(current.policy, input.fromChain);
        if (input.fromIndex < 0 || input.fromIndex >= source.length) {
          const err = new DragOperationError({
            code: 'out-of-bounds',
            message: `Rung index ${input.fromIndex} is outside ${chainLabel(input.fromChain)}.`,
          });
          yield* recordError(err.message);
          return yield* Effect.fail(err);
        }

        const rung = source[input.fromIndex]!;
        const target = getChain(current.policy, input.toChain);
        if (target.includes(rung)) {
          const err = new DragOperationError({
            code: 'duplicate-rung',
            message: `${rung} is already in ${chainLabel(input.toChain)}.`,
          });
          yield* recordError(err.message);
          return yield* Effect.fail(err);
        }

        const clamped = Math.max(0, Math.min(target.length, input.insertIndex));
        let nextPolicy = withChain(current.policy, input.toChain, (list) => {
          const next = [...list];
          next.splice(clamped, 0, rung);
          return next;
        });

        if (mode === 'move') {
          nextPolicy = withChain(nextPolicy, input.fromChain, (list) =>
            list.filter((_, idx) => idx !== input.fromIndex),
          );
        }

        const parsed = parseRungId(rung);
        const name = parsed
          ? `${displayName(parsed.stableId, current.policy, engine.registry)} @ ${parsed.effort}`
          : rung;
        const verb = mode === 'copy' ? 'Copied' : 'Moved';
        return yield* commit(
          nextPolicy,
          `${verb} ${name} to ${chainLabel(input.toChain)} #${clamped + 1}`,
        );
      });

    const dropFromPalette = (input: {
      readonly stableId: string;
      readonly effort: Effort;
      readonly toChain: ChainRef;
      readonly insertIndex: number;
    }): Effect.Effect<PolicySnapshot, DragOperationError> =>
      Effect.gen(function* () {
        const current = yield* SubscriptionRef.get(stateRef);
        const entry = engine.registry.find((row) => row.stableId === input.stableId);
        if (!entry) {
          const err = new DragOperationError({
            code: 'unknown-model',
            message: `${input.stableId} is not in the model registry.`,
          });
          yield* recordError(err.message);
          return yield* Effect.fail(err);
        }
        if (current.policy.excludedModels.includes(input.stableId)) {
          const err = new DragOperationError({
            code: 'excluded-model',
            message: `${input.stableId} is excluded by policy.`,
          });
          yield* recordError(err.message);
          return yield* Effect.fail(err);
        }

        const allowed = effortsFor(input.stableId, current.policy, engine.registry);
        const effort: Effort = allowed.includes(input.effort)
          ? input.effort
          : (allowed[0] ?? input.effort);
        const rung: RungId = `${input.stableId}@${effort}`;
        const target = getChain(current.policy, input.toChain);

        if (target.includes(rung)) {
          const err = new DragOperationError({
            code: 'duplicate-rung',
            message: `${displayName(input.stableId, current.policy, engine.registry)} @ ${effort} is already in ${chainLabel(input.toChain)}.`,
          });
          yield* recordError(err.message);
          return yield* Effect.fail(err);
        }

        const clamped = Math.max(0, Math.min(target.length, input.insertIndex));
        const boundPolicy = ensureT3ModelBound(current.policy, input.stableId);
        const nextPolicy = withChain(boundPolicy, input.toChain, (list) => {
          const next = [...list];
          next.splice(clamped, 0, rung);
          return next;
        });

        const name = displayName(input.stableId, boundPolicy, engine.registry);
        return yield* commit(
          nextPolicy,
          `Added ${name} @ ${effort} to ${chainLabel(input.toChain)} #${clamped + 1}`,
        );
      });

    const dropOnParentDefault = (input: {
      readonly surface: string;
      readonly stableId: string;
      readonly effort?: Effort;
    }): Effect.Effect<PolicySnapshot, DragOperationError> =>
      Effect.gen(function* () {
        const current = yield* SubscriptionRef.get(stateRef);
        const entry = engine.registry.find((row) => row.stableId === input.stableId);
        if (!entry) {
          const err = new DragOperationError({
            code: 'unknown-model',
            message: `${input.stableId} is not in the model registry.`,
          });
          yield* recordError(err.message);
          return yield* Effect.fail(err);
        }
        const t3 = T3CODE_MODEL_BY_STABLE_ID.get(input.stableId);
        const binding = current.policy.routeBindings.find(
          (row) => row.stableId === input.stableId,
        );
        const rawProviderModel =
          t3?.providerModelId ?? binding?.providerModelId ?? entry.providerModelId ?? input.stableId;
        const slash = rawProviderModel.indexOf('/');
        const provider =
          slash > 0
            ? rawProviderModel.slice(0, slash)
            : t3?.providerInstanceId === 'claudeAgent'
              ? 'anthropic'
              : t3?.providerInstanceId === 'codex'
                ? 'openai-codex'
                : (t3?.providerInstanceId ?? parentProviderFor(entry.transportBackend));
        const model = slash > 0 ? rawProviderModel.slice(slash + 1) : rawProviderModel;
        const currentParent = current.policy.parentDefaults[input.surface];
        const allowed = effortsFor(input.stableId, current.policy, engine.registry).filter(
          (e) => e !== 'none',
        );
        const chosenEffort: Effort =
          input.effort && input.effort !== 'none'
            ? input.effort
            : currentParent?.effort && currentParent.effort !== 'none'
              ? currentParent.effort
              : (allowed.includes('high') ? 'high' : (allowed[0] ?? 'high'));

        const nextPolicy = setParentDefault(current.policy, input.surface, {
          provider,
          model,
          effort: chosenEffort,
        });
        return yield* commit(
          nextPolicy,
          `Set parent-default ${input.surface} to ${provider}/${model}@${chosenEffort}`,
        );
      });

    const removeRung = (
      chainRef: ChainRef,
      index: number,
    ): Effect.Effect<PolicySnapshot, DragOperationError> =>
      Effect.gen(function* () {
        const current = yield* SubscriptionRef.get(stateRef);
        const chain = getChain(current.policy, chainRef);
        if (index < 0 || index >= chain.length) {
          const err = new DragOperationError({
            code: 'out-of-bounds',
            message: `Rung index ${index} is outside ${chainLabel(chainRef)}.`,
          });
          yield* recordError(err.message);
          return yield* Effect.fail(err);
        }
        const removed = chain[index]!;
        const parsed = parseRungId(removed);
        const name = parsed
          ? `${displayName(parsed.stableId, current.policy, engine.registry)} @ ${parsed.effort}`
          : removed;
        const nextPolicy = withChain(current.policy, chainRef, (list) =>
          list.filter((_, position) => position !== index),
        );
        return yield* commit(nextPolicy, `Removed ${name} from ${chainLabel(chainRef)}`);
      });

    const updateRungEffort = (
      chainRef: ChainRef,
      index: number,
      effort: Effort,
    ): Effect.Effect<PolicySnapshot, DragOperationError> =>
      Effect.gen(function* () {
        const current = yield* SubscriptionRef.get(stateRef);
        const chain = getChain(current.policy, chainRef);
        if (index < 0 || index >= chain.length) {
          const err = new DragOperationError({
            code: 'out-of-bounds',
            message: `Rung index ${index} is outside ${chainLabel(chainRef)}.`,
          });
          yield* recordError(err.message);
          return yield* Effect.fail(err);
        }
        const parsed = parseRungId(chain[index]!);
        const nextPolicy = withChain(current.policy, chainRef, (list) =>
          setRungEffort(list, index, effort),
        );
        const name = parsed
          ? displayName(parsed.stableId, current.policy, engine.registry)
          : chain[index]!;
        return yield* commit(
          nextPolicy,
          `Set ${name} to @${effort} in ${chainLabel(chainRef)}`,
        );
      });

    const updateParentDefault = (surface: string, parent: ParentDefault) =>
      applyEdit(
        `Updated parent-default ${surface} to ${parent.provider}/${parent.model}@${parent.effort}`,
        (draft) => setParentDefault(draft, surface, parent),
      );

    const updateExcludedModels = (models: string[]) =>
      applyEdit('Updated excluded models', (draft) => setExcludedModels(draft, models));

    const toggleExcludedEffort = (effort: Effort) =>
      applyEdit(`Toggled excluded effort @${effort}`, (draft) => {
        const on = draft.excludedEfforts.includes(effort);
        return setExcludedEfforts(
          draft,
          on
            ? draft.excludedEfforts.filter((entry) => entry !== effort)
            : [...draft.excludedEfforts, effort],
        );
      });

    const undo: Effect.Effect<PolicySnapshot, HistoryError> = Effect.gen(function* () {
      const current = yield* SubscriptionRef.get(stateRef);
      if (current.past.length === 0) {
        return yield* Effect.fail(
          new HistoryError({ direction: 'undo', message: 'Nothing to undo.' }),
        );
      }
      const previous = current.past[current.past.length - 1]!;
      const nextPast = current.past.slice(0, -1);
      const nextFuture = [current.policy, ...current.future.slice(0, MAX_HISTORY - 1)];
      return yield* commit(previous, 'Undid last edit', {
        pushHistory: false,
        past: nextPast,
        future: nextFuture,
      });
    });

    const redo: Effect.Effect<PolicySnapshot, HistoryError> = Effect.gen(function* () {
      const current = yield* SubscriptionRef.get(stateRef);
      if (current.future.length === 0) {
        return yield* Effect.fail(
          new HistoryError({ direction: 'redo', message: 'Nothing to redo.' }),
        );
      }
      const next = current.future[0]!;
      const nextPast = [...current.past.slice(-(MAX_HISTORY - 1)), current.policy];
      const nextFuture = current.future.slice(1);
      return yield* commit(next, 'Redid edit', {
        pushHistory: false,
        past: nextPast,
        future: nextFuture,
      });
    });

    const loadT3CodePreset: Effect.Effect<PolicySnapshot> = commit(
      clonePolicy(engine.t3CodePresetPolicy),
      'Loaded T3 Code v5 preset (Fable 5.2 / Astra / Opus 5.6 / Neon + Vercel Token Pass tail)',
    );

    const reset: Effect.Effect<PolicySnapshot> = Effect.gen(function* () {
      yield* storage.clear.pipe(Effect.catch(() => Effect.void));
      return yield* commit(clonePolicy(engine.canonicalPolicy), 'Reset to canonical policy', {
        pushHistory: false,
        past: [],
        future: [],
        staleDraftDropped: false,
      });
    });

    const replace = (next: RoutingPolicy, label = 'Replaced policy draft') =>
      commit(clonePolicy(next), label);

    const copyPolicyBlock: Effect.Effect<string, ClipboardError> = Effect.gen(function* () {
      const current = yield* SubscriptionRef.get(stateRef);
      const block = engine.renderBlock(current.policy);
      yield* clipboard.writeText(block);
      yield* SubscriptionRef.update(stateRef, (snap) => ({
        ...snap,
        lastAction: 'Copied arc-model-policy block to clipboard',
        lastError: null,
      }));
      return block;
    });

    const clearFeedback = SubscriptionRef.update(stateRef, (current) => ({
      ...current,
      lastAction: null,
      lastError: null,
    }));

    return {
      state: stateRef,
      getSnapshot: SubscriptionRef.get(stateRef),
      applyEdit,
      reorderRung,
      transferRung,
      dropFromPalette,
      dropOnParentDefault,
      removeRung,
      setRungEffort: updateRungEffort,
      setParentDefault: updateParentDefault,
      setExcludedModels: updateExcludedModels,
      toggleExcludedEffort,
      undo,
      redo,
      loadT3CodePreset,
      reset,
      replace,
      copyPolicyBlock,
      clearFeedback,
    };
  }),
);
