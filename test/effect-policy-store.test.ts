import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Effect, Layer, Option, Result } from 'effect';
import { describe, expect, test } from 'vitest';
import {
  T3CODE_MODELS,
  buildT3CodeRegistry,
  buildT3CodeV5Policy,
} from '../src/data/t3code-catalog';
import { decodeDragPayload, encodeDragPayload } from '../src/effect/drag-protocol';
import { PolicyStore, PolicyStoreLive } from '../src/effect/policy-store';
import {
  makeClipboardMemory,
  makeDraftStorageMemory,
  makeRoutingEngineLayer,
  type StoredDraft,
} from '../src/effect/services';
import { getChain } from '../src/lib/policy-state';
import {
  evaluateRouting,
  exportPolicyBundle,
  parseCapabilitySnapshot,
  parsePolicyBlock,
  parseRungId,
  renderPolicyBlock,
  validatePolicy,
  type ChainRef,
  type ModelDefinition,
  type RoutingPolicyDocument,
} from '../src/routing-core/index';

const core = resolve(__dirname, '../src/routing-core/generated');
const doc = JSON.parse(readFileSync(resolve(core, 'routing-policy.json'), 'utf8')) as RoutingPolicyDocument;
const registry = (JSON.parse(readFileSync(resolve(core, 'model-registry.json'), 'utf8')) as { entries: ModelDefinition[] }).entries;

function makeTestLayer(options?: { stored?: Option.Option<StoredDraft>; copied?: string[] }) {
  const deps = Layer.mergeAll(
    makeRoutingEngineLayer({
      canonicalPolicy: doc.policy,
      canonicalDigest: doc.source.digest,
      registry,
    }),
    makeDraftStorageMemory(options?.stored ?? Option.none()),
    makeClipboardMemory(options?.copied ?? []),
  );
  return PolicyStoreLive.pipe(Layer.provide(deps));
}

describe('Effect drag payload schema', () => {
  test('round-trips palette and chain-rung drag payloads', async () => {
    const palette = encodeDragPayload({
      kind: 'palette-model',
      stableId: 'opus-5.5',
      effort: 'high',
    });
    const decodedPalette = await Effect.runPromise(decodeDragPayload(palette));
    expect(decodedPalette).toEqual({
      kind: 'palette-model',
      stableId: 'opus-5.5',
      effort: 'high',
    });

    const rung = encodeDragPayload({
      kind: 'chain-rung',
      sourceChain: { kind: 'workload', key: 'hard-heavy' },
      index: 0,
      rungId: 'fable-5.1@high',
    });
    const decodedRung = await Effect.runPromise(decodeDragPayload(rung));
    expect(decodedRung).toEqual({
      kind: 'chain-rung',
      sourceChain: { kind: 'workload', key: 'hard-heavy' },
      index: 0,
      rungId: 'fable-5.1@high',
    });
  });

  test('fails with DragOperationError on invalid JSON or schema mismatch', async () => {
    const badJson = await Effect.runPromise(Effect.result(decodeDragPayload('{not-json')));
    expect(Result.isFailure(badJson)).toBe(true);
    if (Result.isFailure(badJson)) expect(badJson.failure.code).toBe('invalid-payload');

    const badSchema = await Effect.runPromise(
      Effect.result(
        decodeDragPayload(JSON.stringify({ kind: 'palette-model', stableId: '', effort: 'mega' })),
      ),
    );
    expect(Result.isFailure(badSchema)).toBe(true);
    if (Result.isFailure(badSchema)) expect(badSchema.failure.code).toBe('invalid-payload');
  });
});

describe('Effect PolicyStore drag-and-drop & history', () => {
  const hardHeavy: ChainRef = { kind: 'workload', key: 'hard-heavy' };
  const hardMedium: ChainRef = { kind: 'workload', key: 'hard-medium' };

  test('drops a model from palette at exact index and blocks duplicate or excluded drops', async () => {
    const program = Effect.gen(function* () {
      const store = yield* PolicyStore;
      const snap = yield* store.dropFromPalette({
        stableId: 'opus-5.5',
        effort: 'high',
        toChain: hardHeavy,
        insertIndex: 0,
      });
      expect(getChain(snap.policy, hardHeavy)[0]).toBe('opus-5.5@high');
      expect(snap.dirty).toBe(true);
      expect(snap.diffCount).toBeGreaterThan(0);

      const dup = yield* Effect.result(
        store.dropFromPalette({
          stableId: 'opus-5.5',
          effort: 'high',
          toChain: hardHeavy,
          insertIndex: 1,
        }),
      );
      expect(Result.isFailure(dup)).toBe(true);
      if (Result.isFailure(dup)) expect(dup.failure.code).toBe('duplicate-rung');

      const excluded = yield* Effect.result(
        store.dropFromPalette({
          stableId: 'haiku-4.5',
          effort: 'low',
          toChain: hardHeavy,
          insertIndex: 0,
        }),
      );
      expect(Result.isFailure(excluded)).toBe(true);
      if (Result.isFailure(excluded)) expect(excluded.failure.code).toBe('excluded-model');
    });

    await Effect.runPromise(program.pipe(Effect.provide(makeTestLayer())));
  });

  test('reorders within a chain with accurate insertion-slot index adjustment', async () => {
    const program = Effect.gen(function* () {
      const store = yield* PolicyStore;
      const before = getChain((yield* store.getSnapshot).policy, hardHeavy);

      // Drag index 0 and drop at insertion slot 3 -> lands at index 2.
      const movedForward = yield* store.reorderRung(hardHeavy, 0, 3);
      const afterForward = getChain(movedForward.policy, hardHeavy);
      expect(afterForward[2]).toBe(before[0]);
      expect(afterForward[0]).toBe(before[1]);

      // Drag index 2 back to insertion slot 0 -> restores lead.
      const movedBack = yield* store.reorderRung(hardHeavy, 2, 0);
      expect(getChain(movedBack.policy, hardHeavy)[0]).toBe(before[0]);

      // Dropping into own slot returns no-op error without mutating history.
      const noop = yield* Effect.result(store.reorderRung(hardHeavy, 0, 1));
      expect(Result.isFailure(noop)).toBe(true);
      if (Result.isFailure(noop)) expect(noop.failure.code).toBe('no-op');
    });

    await Effect.runPromise(program.pipe(Effect.provide(makeTestLayer())));
  });

  test('transfers a rung across chains in move and copy modes, with undo/redo', async () => {
    const program = Effect.gen(function* () {
      const store = yield* PolicyStore;
      const sourceBefore = getChain((yield* store.getSnapshot).policy, hardHeavy);
      expect(sourceBefore[0]).toBe('fable-5.1@high');

      // Move fable-5.1@high from hard-heavy[0] to hard-medium[0]
      const moved = yield* store.transferRung({
        fromChain: hardHeavy,
        fromIndex: 0,
        toChain: hardMedium,
        insertIndex: 0,
        mode: 'move',
      });
      expect(getChain(moved.policy, hardHeavy)).not.toContain('fable-5.1@high');
      expect(getChain(moved.policy, hardMedium)[0]).toBe('fable-5.1@high');

      // Undo restores both chains atomically
      const undone = yield* store.undo;
      expect(getChain(undone.policy, hardHeavy)[0]).toBe('fable-5.1@high');
      expect(getChain(undone.policy, hardMedium)).not.toContain('fable-5.1@high');

      // Redo re-applies
      const redone = yield* store.redo;
      expect(getChain(redone.policy, hardMedium)[0]).toBe('fable-5.1@high');

      // Copy mode keeps source intact
      const afterReset = yield* store.reset;
      expect(afterReset.dirty).toBe(false);
      const copied = yield* store.transferRung({
        fromChain: hardHeavy,
        fromIndex: 0,
        toChain: hardMedium,
        insertIndex: 0,
        mode: 'copy',
      });
      expect(getChain(copied.policy, hardHeavy)[0]).toBe('fable-5.1@high');
      expect(getChain(copied.policy, hardMedium)[0]).toBe('fable-5.1@high');
    });

    await Effect.runPromise(program.pipe(Effect.provide(makeTestLayer())));
  });

  test('drops a model onto parent default and copies policy block via ClipboardService', async () => {
    const copied: string[] = [];
    const program = Effect.gen(function* () {
      const store = yield* PolicyStore;
      const snap = yield* store.dropOnParentDefault({
        surface: 'claude-code',
        stableId: 'opus-5.5',
        effort: 'high',
      });
      expect(snap.policy.parentDefaults['claude-code']).toEqual({
        provider: 'anthropic',
        model: 'claude-opus-5-5',
        effort: 'high',
      });

      const block = yield* store.copyPolicyBlock;
      expect(block).toContain('parent-default claude-code: anthropic/claude-opus-5-5@high');
      expect(copied).toHaveLength(1);
    });

    await Effect.runPromise(program.pipe(Effect.provide(makeTestLayer({ copied }))));
  });

  test('drops stale persisted draft when canonical digest changes', async () => {
    const staleLayer = makeTestLayer({
      stored: Option.some({
        canonicalDigest: 'outdated-digest',
        policy: doc.policy,
      }),
    });
    const snap = await Effect.runPromise(
      Effect.gen(function* () {
        const store = yield* PolicyStore;
        return yield* store.getSnapshot;
      }).pipe(Effect.provide(staleLayer)),
    );
    expect(snap.staleDraftDropped).toBe(true);
    expect(snap.dirty).toBe(false);
  });
});

describe('T3 Code live catalog & v5 preset', () => {
  test('T3 Code v5 preset validates cleanly with zero issues, round-trips arc-model-policy, and honors effort & tier rules', () => {
    const t3Registry = buildT3CodeRegistry(registry);
    const v5 = buildT3CodeV5Policy(doc.policy, registry);
    expect(validatePolicy(v5, { registry: t3Registry })).toEqual([]);
    expect(validatePolicy(doc.policy, { registry: t3Registry })).toEqual([]);

    // Rendered arc-model-policy block round-trips cleanly through the strict single-slash parser.
    const block = renderPolicyBlock(v5);
    expect(parsePolicyBlock(block)).toEqual(v5);
    const bundle = exportPolicyBundle({
      current: doc.policy,
      candidate: v5,
      digest: 'test-digest',
      registry: t3Registry,
    });
    expect(bundle.valid).toBe(true);

    // High-reasoning enforcement: low, medium, xhigh excluded; @max only on DeepSeek, @none only on Ergo 1.0 / Composer 2.5.
    expect(v5.excludedEfforts).toEqual(['low', 'medium', 'xhigh']);
    expect(v5.parentDefaults.pi).toEqual({
      provider: 'anthropic',
      model: 'claude-fable-5-2',
      effort: 'high',
    });
    expect(v5.parentDefaults['claude-code']).toEqual({
      provider: 'anthropic',
      model: 'claude-fable-5-2',
      effort: 'high',
    });

    // Frontier leads & Opus 5.6 swap + Vercel Token Pass emergency tail.
    expect(v5.phaseChains.explore[0]).toBe('gemini-4-neon@high');
    expect(v5.phaseChains.research[0]).toBe('fable-5.2@high');
    expect(v5.phaseChains.plan[0]).toBe('fable-5.2@high');
    expect(v5.phaseChains.verify[0]).toBe('gpt-6.3-astra@high');
    expect(v5.phaseChains.deploy[0]).toBe('opus-5.6@high');

    expect(v5.workloadChains['hard-heavy']).toEqual([
      'fable-5.2@high',
      'gpt-6.3-astra@high',
      'opus-5.6@high',
      'gemini-4-neon@high',
      'gemini-cli-4-neon@high',
      'opencode-go-deepseek-v4-flash@max',
    ]);
    expect(v5.workloadChains['hard-light'][0]).toBe('gpt-6.3-astra@high');
    expect(v5.workloadChains['medium-medium'][0]).toBe('gpt-6.3-astra@high');
    expect(v5.workloadChains['medium-light'][0]).toBe('opus-5.6@high');
    expect(v5.workloadChains['easy-heavy'][0]).toBe('gemini-4-neon@high');
    expect(v5.workloadChains['easy-medium'][0]).toBe('opencode-go-deepseek-v4-flash@max');
    expect(v5.workloadChains['easy-light']).toEqual([
      'opencode-go-deepseek-v4-flash@max',
      'cursor-muse-ember-1.1@high',
    ]);

    expect(v5.emergencyTail).toEqual([
      'opencode-go-kimi-k3.1-pro@high',
      'opencode-go-minimax-m4@high',
      'vercel-tp-glm-5.4@high',
      'vercel-tp-ergo-1.0@none',
      'opencode-go-muse-ember-1.1-free@high',
      'opencode-go-glm-5.3-flash@high',
      'composer-2.5@none',
    ]);

    const allRungs = [
      ...Object.values(v5.phaseChains).flat(),
      ...Object.values(v5.workloadChains).flat(),
      ...v5.emergencyTail,
    ];
    for (const rung of allRungs) {
      const parsed = parseRungId(rung)!;
      expect(v5.excludedEfforts).not.toContain(parsed.effort);
      if (parsed.effort === 'max') {
        expect(parsed.stableId).toMatch(/deepseek/);
      } else if (parsed.effort === 'none') {
        expect(['vercel-tp-ergo-1.0', 'composer-2.5']).toContain(parsed.stableId);
      } else {
        expect(parsed.effort).toBe('high');
      }
    }

    // Every lead rung is runnable under evaluateRouting (not skipped as missing runnable evidence).
    const rawSnap = JSON.parse(readFileSync(resolve(core, 'capability-snapshot.json'), 'utf8'));
    const snapParsed = parseCapabilitySnapshot(rawSnap, { entries: t3Registry, nowMs: 0 });
    expect(snapParsed.ok).toBe(true);
    if (snapParsed.ok) {
      const nowMs = Date.parse('2026-12-28T00:00:00Z');
      const cases: Array<[{ phase: 'explore' | 'verify' | 'deploy' | 'implement'; workloadClass?: 'hard-heavy' | 'medium-light' | 'easy-light' }, string]> = [
        [{ phase: 'explore' }, 'gemini-4-neon@high'],
        [{ phase: 'verify' }, 'gpt-6.3-astra@high'],
        [{ phase: 'deploy' }, 'opus-5.6@high'],
        [{ phase: 'implement', workloadClass: 'hard-heavy' }, 'fable-5.2@high'],
        [{ phase: 'implement', workloadClass: 'medium-light' }, 'opus-5.6@high'],
        [{ phase: 'implement', workloadClass: 'easy-light' }, 'opencode-go-deepseek-v4-flash@max'],
      ];
      for (const [ctx, expected] of cases) {
        const ev = evaluateRouting({
          policy: v5,
          registry: t3Registry,
          snapshot: snapParsed.snapshot,
          context: { ...ctx, nowMs },
        });
        expect(ev.error).toBeNull();
        expect(ev.traversal?.selected?.rungId).toBe(expected);
      }
    }
  });

  test('dropping an unbound T3 Code model (gemini-4-neon) auto-binds it cleanly with 0 errors', async () => {
    const t3Registry = buildT3CodeRegistry(registry);
    const layer = PolicyStoreLive.pipe(
      Layer.provide(
        Layer.mergeAll(
          makeRoutingEngineLayer({
            canonicalPolicy: doc.policy,
            canonicalDigest: doc.source.digest,
            registry: t3Registry,
          }),
          makeDraftStorageMemory(),
          makeClipboardMemory(),
        ),
      ),
    );

    const snap = await Effect.runPromise(
      Effect.gen(function* () {
        const store = yield* PolicyStore;
        return yield* store.dropFromPalette({
          stableId: 'gemini-4-neon',
          effort: 'high',
          toChain: { kind: 'phase', key: 'explore' },
          insertIndex: 0,
        });
      }).pipe(Effect.provide(layer)),
    );

    expect(getChain(snap.policy, { kind: 'phase', key: 'explore' })[0]).toBe('gemini-4-neon@high');
    expect(snap.policy.routeBindings.some((b) => b.stableId === 'gemini-4-neon')).toBe(true);
    expect(snap.invalid).toBe(false);
    expect(T3CODE_MODELS.some((m) => m.stableId === 'gemini-4-neon')).toBe(true);
  });
});
