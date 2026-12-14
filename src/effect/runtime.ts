import { Effect, Layer, ManagedRuntime, Stream, SubscriptionRef } from 'effect';
import { PolicyStore, PolicyStoreLive, type PolicySnapshot } from './policy-store';
import { ClipboardBrowserLive, DraftStorageBrowserLive, RoutingEngineLive } from './services';

export const PolicyAppLayerLive = PolicyStoreLive.pipe(
  Layer.provideMerge(
    Layer.mergeAll(RoutingEngineLive, DraftStorageBrowserLive, ClipboardBrowserLive),
  ),
);

export const policyRuntime = ManagedRuntime.make(PolicyAppLayerLive);

type Listener = () => void;

const listeners = new Set<Listener>();
let latestSnapshot: PolicySnapshot = policyRuntime.runSync(
  Effect.gen(function* () {
    const store = yield* PolicyStore;
    return yield* store.getSnapshot;
  }),
);
let streamStarted = false;

function ensureStreamStarted() {
  if (streamStarted) return;
  streamStarted = true;
  const program = Effect.gen(function* () {
    const store = yield* PolicyStore;
    yield* SubscriptionRef.changes(store.state).pipe(
      Stream.runForEach((snapshot) =>
        Effect.sync(() => {
          latestSnapshot = snapshot;
          for (const listener of listeners) listener();
        }),
      ),
    );
  });
  policyRuntime.runFork(program);
}

export function subscribePolicyStore(listener: Listener): () => void {
  ensureStreamStarted();
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getPolicySnapshot(): PolicySnapshot {
  return latestSnapshot;
}

export function runPolicyEffect<A, E>(
  effect: Effect.Effect<A, E, PolicyStore>,
): Promise<A | null> {
  return policyRuntime.runPromise(
    effect.pipe(Effect.catch(() => Effect.succeed(null as A | null))),
  );
}
