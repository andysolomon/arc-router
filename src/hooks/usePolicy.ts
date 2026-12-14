import { Effect } from 'effect';
import { useCallback, useMemo, useSyncExternalStore } from 'react';
import { PolicyStore } from '../effect/policy-store';
import { getPolicySnapshot, runPolicyEffect, subscribePolicyStore } from '../effect/runtime';
import type { ChainRef, Effort, ParentDefault, RoutingPolicy } from '../routing-core/index';

export type PolicyUpdater = (fn: (draft: RoutingPolicy) => RoutingPolicy) => void;

export interface PolicyActions {
  readonly reorderRung: (chainRef: ChainRef, fromIndex: number, insertIndex: number) => void;
  readonly transferRung: (input: {
    readonly fromChain: ChainRef;
    readonly fromIndex: number;
    readonly toChain: ChainRef;
    readonly insertIndex: number;
    readonly mode?: 'move' | 'copy';
  }) => void;
  readonly dropFromPalette: (input: {
    readonly stableId: string;
    readonly effort: Effort;
    readonly toChain: ChainRef;
    readonly insertIndex: number;
  }) => void;
  readonly dropOnParentDefault: (input: {
    readonly surface: string;
    readonly stableId: string;
    readonly effort?: Effort;
  }) => void;
  readonly removeRung: (chainRef: ChainRef, index: number) => void;
  readonly setRungEffort: (chainRef: ChainRef, index: number, effort: Effort) => void;
  readonly setParentDefault: (surface: string, parent: ParentDefault) => void;
  readonly setExcludedModels: (models: string[]) => void;
  readonly toggleExcludedEffort: (effort: Effort) => void;
  readonly undo: () => void;
  readonly redo: () => void;
  readonly loadT3CodePreset: () => void;
  readonly copyPolicyBlock: () => void;
  readonly clearFeedback: () => void;
}

function withStore<A, E>(
  fn: (store: typeof PolicyStore.Service) => Effect.Effect<A, E>,
): Promise<A | null> {
  return runPolicyEffect(
    Effect.gen(function* () {
      const store = yield* PolicyStore;
      return yield* fn(store);
    }),
  );
}

export function usePolicy() {
  const snapshot = useSyncExternalStore(subscribePolicyStore, getPolicySnapshot, getPolicySnapshot);

  const setPolicy = useCallback<PolicyUpdater>((fn) => {
    void withStore((store) => store.applyEdit('Updated policy', fn));
  }, []);

  const reset = useCallback(() => {
    void withStore((store) => store.reset);
  }, []);

  const replace = useCallback((next: RoutingPolicy) => {
    void withStore((store) => store.replace(next));
  }, []);

  const actions = useMemo<PolicyActions>(
    () => ({
      reorderRung: (chainRef, fromIndex, insertIndex) => {
        void withStore((store) => store.reorderRung(chainRef, fromIndex, insertIndex));
      },
      transferRung: (input) => {
        void withStore((store) => store.transferRung(input));
      },
      dropFromPalette: (input) => {
        void withStore((store) => store.dropFromPalette(input));
      },
      dropOnParentDefault: (input) => {
        void withStore((store) => store.dropOnParentDefault(input));
      },
      removeRung: (chainRef, index) => {
        void withStore((store) => store.removeRung(chainRef, index));
      },
      setRungEffort: (chainRef, index, effort) => {
        void withStore((store) => store.setRungEffort(chainRef, index, effort));
      },
      setParentDefault: (surface, parent) => {
        void withStore((store) => store.setParentDefault(surface, parent));
      },
      setExcludedModels: (models) => {
        void withStore((store) => store.setExcludedModels(models));
      },
      toggleExcludedEffort: (effort) => {
        void withStore((store) => store.toggleExcludedEffort(effort));
      },
      undo: () => {
        void withStore((store) => store.undo);
      },
      redo: () => {
        void withStore((store) => store.redo);
      },
      loadT3CodePreset: () => {
        void withStore((store) => store.loadT3CodePreset);
      },
      copyPolicyBlock: () => {
        void withStore((store) => store.copyPolicyBlock);
      },
      clearFeedback: () => {
        void withStore((store) => store.clearFeedback);
      },
    }),
    [],
  );

  return {
    policy: snapshot.policy,
    setPolicy,
    replace,
    reset,
    dirty: snapshot.dirty,
    issues: [...snapshot.issues],
    invalid: snapshot.invalid,
    staleDraftDropped: snapshot.staleDraftDropped,
    canUndo: snapshot.past.length > 0,
    canRedo: snapshot.future.length > 0,
    undoDepth: snapshot.past.length,
    diffCount: snapshot.diffCount,
    usage: snapshot.usage,
    lastAction: snapshot.lastAction,
    lastError: snapshot.lastError,
    actions,
  };
}
