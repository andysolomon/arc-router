// Policy Studio: Effect TS drag-and-drop workbench for runner-routing policies.
// Every mutation runs through the Effect PolicyStore (SubscriptionRef + typed
// errors + undo/redo history + live routing-core validation + browser draft
// persistence).

import { useEffect, useMemo, useState, type DragEvent } from 'react';
import { CANONICAL } from '../../canonical';
import { T3CODE_MODEL_BY_STABLE_ID } from '../../data/t3code-catalog';
import { T3CODE_REGISTRY } from '../../effect/services';
import type { PolicyActions } from '../../hooks/usePolicy';
import { chainRefs, rungOptions, type ChainRef } from '../../lib/policy-state';
import {
  EFFORT_LEVELS,
  chainPath,
  parseRungId,
  type Effort,
  type PolicyIssue,
  type RoutingPolicy,
  type RungId,
} from '../../routing-core/index';
import { Badge, BackendDot } from '../ui/Badge';
import { Button, Select, TABLE_CELL, TABLE_HEAD, TextInput } from '../ui/Controls';
import { ROW, Section } from '../ui/Section';
import { DragSessionProvider } from './DragContext';
import { useDragSession } from './drag-session';
import { DraggableChainRow } from './DraggableChainRow';
import { ModelPalette } from './ModelPalette';
import { WorkloadMatrixBoard } from './WorkloadMatrixBoard';

interface Props {
  readonly policy: RoutingPolicy;
  readonly actions: PolicyActions;
  readonly reset: () => void;
  readonly dirty: boolean;
  readonly issues: readonly PolicyIssue[];
  readonly staleDraftDropped: boolean;
  readonly canUndo: boolean;
  readonly canRedo: boolean;
  readonly diffCount: number;
  readonly usage: ReadonlyMap<RungId, number>;
  readonly lastAction: string | null;
  readonly lastError: string | null;
  readonly onOpenDiff?: () => void;
}

const SECTIONS: [string, string][] = [
  ['workloads', 'Workloads'],
  ['phases', 'Phases'],
  ['tail', 'Tail'],
  ['parent', 'Parent'],
  ['exclusions', 'Exclusions'],
  ['bindings', 'Bindings'],
  ['constraints', 'Constraints'],
];

const PARENT_MODELS = [
  'anthropic/claude-fable-5-2',
  'anthropic/claude-opus-5-6',
  'anthropic/claude-sonnet-5-6',
  'antigravity-cli/gemini-4-neon',
  'anthropic/claude-opus-5-5',
  'anthropic/claude-sonnet-5-5',
  'openai-codex/gpt-6.3-astra',
  'openai-codex/gpt-6.2-sol',
  'openai-codex/gpt-6.1-sol',
  'openai-codex/gpt-6-luna',
];

export function StudioPage(props: Props) {
  return (
    <DragSessionProvider>
      <StudioWorkbench {...props} />
    </DragSessionProvider>
  );
}

function StudioWorkbench({
  policy,
  actions,
  reset,
  dirty,
  issues,
  staleDraftDropped,
  canUndo,
  canRedo,
  diffCount,
  usage,
  lastAction,
  lastError,
  onOpenDiff,
}: Props) {
  const [workloadView, setWorkloadView] = useState<'matrix' | 'list'>('matrix');
  const errors = issues.filter((issue) => issue.severity === 'error');
  const warnings = issues.filter((issue) => issue.severity === 'warning');
  const options = useMemo(() => rungOptions(policy, T3CODE_REGISTRY), [policy]);

  const phaseRefs = useMemo(() => chainRefs().filter((ref) => ref.kind === 'phase'), []);
  const workloadRefs = useMemo(() => chainRefs().filter((ref) => ref.kind === 'workload'), []);

  // Global Undo/Redo shortcuts when not typing in an input or textarea.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
      ) {
        return;
      }
      const mod = event.metaKey || event.ctrlKey;
      if (!mod) return;
      if (event.key.toLowerCase() === 'z' && !event.shiftKey) {
        if (canUndo) {
          event.preventDefault();
          actions.undo();
        }
      } else if (
        (event.key.toLowerCase() === 'z' && event.shiftKey) ||
        event.key.toLowerCase() === 'y'
      ) {
        if (canRedo) {
          event.preventDefault();
          actions.redo();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [actions, canUndo, canRedo]);

  return (
    <main className="mx-auto grid max-w-[1480px] grid-cols-1 items-start gap-8 px-4 pb-24 pt-6 sm:px-6 sm:pt-8 lg:grid-cols-[minmax(0,1fr)_minmax(310px,360px)] lg:gap-8 lg:px-8 lg:pt-8">
      <div className="flex min-w-0 flex-col gap-8 sm:gap-10">
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-baseline gap-2">
              <h1 className="m-0 text-[24px] font-semibold leading-[1.2] tracking-[-0.025em] sm:text-[28px]">
                Policy Studio
              </h1>
              <Badge tone="info">Effect TS · T3 Code Catalog</Badge>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button onClick={actions.loadT3CodePreset} title="Load curated v5 preset from your enabled T3 Code models">
                T3 Code v5 preset
              </Button>
              <Button onClick={actions.undo} disabled={!canUndo} title="Undo (Cmd/Ctrl+Z)">
                Undo
              </Button>
              <Button onClick={actions.redo} disabled={!canRedo} title="Redo (Cmd/Ctrl+Shift+Z)">
                Redo
              </Button>
              <Button onClick={reset} disabled={!dirty} title="Reset to vendored canonical v4 policy">
                Canonical v4
              </Button>
            </div>
          </div>

          <p className="m-0 max-w-[740px] text-pretty text-[13.5px] text-muted sm:text-[14px]">
            Built from your 7 enabled T3 Code providers (<span className="font-mono text-[12px]">antigravity-cli</span>,{' '}
            <span className="font-mono text-[12px]">claudeAgent</span>, <span className="font-mono text-[12px]">codex</span>,{' '}
            <span className="font-mono text-[12px]">cursor</span>, <span className="font-mono text-[12px]">opencode</span>,{' '}
            <span className="font-mono text-[12px]">fx</span>,{' '}
            <span className="font-mono text-[12px]">gemini-neon</span>). Drag models from the palette or between chains; every edit runs through Effect{' '}
            <span className="font-mono text-[12px]">SubscriptionRef</span> with typed validation and undo/redo.
          </p>

          {(lastError || lastAction) && (
            <div
              role="status"
              className={`flex items-center justify-between gap-3 rounded-md border px-3 py-2 text-[12.5px] ${
                lastError
                  ? 'border-warnline bg-del-bg text-del-ink'
                  : 'border-line bg-surface text-ink'
              }`}
            >
              <span className="font-mono text-[12px]">{lastError ?? lastAction}</span>
              <button
                type="button"
                aria-label="dismiss status"
                onClick={actions.clearFeedback}
                className="cursor-pointer bg-transparent text-[14px] leading-none text-muted hover:text-ink"
              >
                ×
              </button>
            </div>
          )}

          {staleDraftDropped && (
            <div className="rounded-md border border-warnline px-3 py-2 text-[12.5px] text-warn">
              A saved draft from an older canonical policy was discarded because the canonical digest changed.
            </div>
          )}
          {CANONICAL.loadErrors.length > 0 && (
            <div className="rounded-md border border-warnline bg-del-bg px-3 py-2 text-[12.5px] text-del-ink">
              Canonical artifacts failed validation: {CANONICAL.loadErrors.join('; ')}
            </div>
          )}
        </div>

        <SectionNav />

        <section id="workloads" aria-labelledby="workloads-h" className="flex scroll-mt-16 flex-col gap-2 lg:scroll-mt-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 id="workloads-h" className="m-0 text-[16px] font-semibold tracking-[-0.01em]">
                Workload routes
              </h2>
              <p className="mb-1 mt-0 text-pretty text-[13px] text-muted">
                Implement chains keyed by difficulty × volume. Drag rungs between cells or drop models from the palette.
              </p>
            </div>
            <div className="flex gap-[2px] rounded-lg border border-line bg-surface p-[2px]">
              <button
                type="button"
                aria-pressed={workloadView === 'matrix'}
                onClick={() => setWorkloadView('matrix')}
                className={`cursor-pointer rounded-md px-3 py-1 text-[12px] font-medium ${
                  workloadView === 'matrix' ? 'bg-ink text-bg' : 'bg-transparent text-muted hover:text-ink'
                }`}
              >
                3×3 Matrix
              </button>
              <button
                type="button"
                aria-pressed={workloadView === 'list'}
                onClick={() => setWorkloadView('list')}
                className={`cursor-pointer rounded-md px-3 py-1 text-[12px] font-medium ${
                  workloadView === 'list' ? 'bg-ink text-bg' : 'bg-transparent text-muted hover:text-ink'
                }`}
              >
                Chain lanes
              </button>
            </div>
          </div>

          {workloadView === 'matrix' ? (
            <WorkloadMatrixBoard policy={policy} actions={actions} options={options} />
          ) : (
            <div className="flex flex-col">
              {workloadRefs.map((ref) => (
                <DraggableChainRow
                  key={chainPath(ref)}
                  chainRef={ref}
                  policy={policy}
                  actions={actions}
                  options={options}
                  tailText={policy.emergencyTail.join(' · ') || 'none'}
                />
              ))}
            </div>
          )}
        </section>

        <ChainSection
          id="phases"
          title="Phase routes"
          desc="Worker chains per lifecycle phase. Analyze is parent-local and never delegates. Drop models directly into any phase lane."
          refs={phaseRefs}
          policy={policy}
          actions={actions}
          options={options}
          lockedRows={[{ label: 'analyze', sub: 'parent-local' }]}
        />

        <ChainSection
          id="tail"
          title="Emergency fallback tail"
          desc="Availability-only rungs appended to every automatic stack. The last rung is terminal."
          refs={[{ kind: 'tail' }]}
          policy={policy}
          actions={actions}
          options={options}
        />

        <ParentDefaultsSection policy={policy} actions={actions} />

        <Section id="exclusions" title="Exclusions" desc="Identifiers that must not appear in any automatic chain.">
          <div className={`${ROW} sm:items-center`}>
            <div className="font-mono text-[12px]">exclude-models</div>
            <div className="flex flex-wrap items-center gap-[6px]">
              {policy.excludedModels.map((model) => (
                <span key={model} className="flex items-center gap-1 rounded-[5px] bg-chip px-2 py-[3px] font-mono text-[12px]">
                  {model}
                  <button
                    type="button"
                    aria-label={`stop excluding ${model}`}
                    onClick={() =>
                      actions.setExcludedModels(policy.excludedModels.filter((entry) => entry !== model))
                    }
                    className="cursor-pointer text-muted hover:text-danger"
                  >
                    ×
                  </button>
                </span>
              ))}
              <AddExcludedModel
                onAdd={(model) =>
                  actions.setExcludedModels([...new Set([...policy.excludedModels, model])])
                }
              />
            </div>
          </div>
          <div className={`${ROW} sm:items-center`}>
            <div className="font-mono text-[12px]">exclude-efforts</div>
            <div className="flex flex-wrap gap-[6px]">
              {(['low', 'medium', 'high', 'xhigh', 'max'] as const).map((effort) => {
                const on = policy.excludedEfforts.includes(effort);
                return (
                  <button
                    key={effort}
                    type="button"
                    aria-pressed={on}
                    onClick={() => actions.toggleExcludedEffort(effort)}
                    className={`cursor-pointer rounded-[5px] border px-[10px] py-[3px] font-mono text-[12px] touch:min-h-[40px] touch:min-w-[64px] touch:px-4 ${
                      on ? 'border-ink bg-ink text-bg' : 'border-line bg-surface text-muted'
                    }`}
                  >
                    {effort}
                  </button>
                );
              })}
            </div>
          </div>
        </Section>

        <BindingsSection policy={policy} />
        <ConstraintsSection />
      </div>

      <ModelPalette
        policy={policy}
        usage={usage}
        errors={errors}
        warnings={warnings}
        dirty={dirty}
        diffCount={diffCount}
        onReset={reset}
        onOpenDiff={onOpenDiff}
        actions={actions}
      />
    </main>
  );
}

function ParentDefaultsSection({
  policy,
  actions,
}: {
  policy: RoutingPolicy;
  actions: PolicyActions;
}) {
  const { activeDrag, endDrag, resolvePayload } = useDragSession();
  const [hoverSurface, setHoverSurface] = useState<string | null>(null);

  const handleDrop = (event: DragEvent, surface: string) => {
    event.preventDefault();
    setHoverSurface(null);
    const payload = resolvePayload(event);
    if (!payload) {
      endDrag();
      return;
    }
    if (payload.kind === 'palette-model') {
      actions.dropOnParentDefault({
        surface,
        stableId: payload.stableId,
        effort: payload.effort,
      });
    } else {
      const parsed = parseRungId(payload.rungId);
      if (parsed) {
        actions.dropOnParentDefault({
          surface,
          stableId: parsed.stableId,
          effort: parsed.effort,
        });
      }
    }
    endDrag();
  };

  return (
    <Section
      id="parent"
      title="Parent defaults"
      desc="The model each parent surface launches with. Drop any model onto a row or pick from the selector."
    >
      {Object.entries(policy.parentDefaults).map(([surface, parent]) => (
        <div
          key={surface}
          onDragOver={(event) => {
            event.preventDefault();
            event.dataTransfer.dropEffect = 'copy';
            setHoverSurface(surface);
          }}
          onDragLeave={() => setHoverSurface((prev) => (prev === surface ? null : prev))}
          onDrop={(event) => handleDrop(event, surface)}
          className={`${ROW} rounded-md transition-colors sm:items-center ${
            hoverSurface === surface
              ? 'bg-add-bg/60 px-2'
              : activeDrag
                ? 'bg-chip/30 px-2'
                : ''
          }`}
        >
          <div className="flex items-baseline gap-2 sm:block">
            <div className="font-medium">{surface}</div>
            <div className="font-mono text-[11px] text-muted">parent-default {surface}</div>
          </div>
          <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-2 sm:flex sm:flex-wrap sm:items-center">
            <Select
              value={`${parent.provider}/${parent.model}`}
              aria-label={`${surface} model`}
              onChange={(event) => {
                const [provider, model] = event.target.value.split('/') as [string, string];
                actions.setParentDefault(surface, { provider, model, effort: parent.effort });
              }}
            >
              {[...new Set([...PARENT_MODELS, `${parent.provider}/${parent.model}`])].map((option) => (
                <option key={option} value={option}>
                  {option}
                </option>
              ))}
            </Select>
            <Select
              value={parent.effort}
              aria-label={`${surface} effort`}
              onChange={(event) =>
                actions.setParentDefault(surface, { ...parent, effort: event.target.value as Effort })
              }
            >
              {EFFORT_LEVELS.filter((effort) => effort !== 'none').map((effort) => (
                <option key={effort} value={effort}>
                  @{effort}
                </option>
              ))}
            </Select>
            {activeDrag && (
              <span className="font-mono text-[11px] text-muted">drop to assign</span>
            )}
          </div>
        </div>
      ))}
    </Section>
  );
}

function SectionNav() {
  return (
    <nav
      aria-label="Sections"
      className="sticky top-0 z-10 -mx-4 border-b border-line bg-bg/90 px-4 py-2 backdrop-blur sm:-mx-6 sm:px-6 lg:hidden"
    >
      <ul className="scrollbar-none m-0 flex list-none gap-[6px] overflow-x-auto p-0">
        {SECTIONS.map(([id, label]) => (
          <li key={id} className="flex-none">
            <a
              href={`#${id}`}
              className="inline-flex min-h-[32px] items-center rounded-full border border-line bg-surface px-3 text-[12.5px] text-muted2 no-underline touch:min-h-[40px]"
            >
              {label}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}

interface ChainSectionProps {
  readonly id: string;
  readonly title: string;
  readonly desc: string;
  readonly refs: readonly ChainRef[];
  readonly policy: RoutingPolicy;
  readonly actions: PolicyActions;
  readonly options: ReturnType<typeof rungOptions>;
  readonly lockedRows?: ReadonlyArray<{ label: string; sub: string }>;
}

function ChainSection({
  id,
  title,
  desc,
  refs,
  policy,
  actions,
  options,
  lockedRows = [],
}: ChainSectionProps) {
  const tailText = policy.emergencyTail.join(' · ') || 'none';
  return (
    <Section id={id} title={title} desc={desc}>
      {lockedRows.map((row) => (
        <div key={row.label} className={`${ROW} sm:py-[14px]`}>
          <div className="flex items-baseline gap-2 sm:block">
            <div className="font-medium">{row.label}</div>
            <div className="font-mono text-[11px] text-muted">{row.sub}</div>
          </div>
          <div className="text-[13px] text-muted sm:py-[6px]">
            Parent-local. The parent runs analyze itself and never delegates.
          </div>
        </div>
      ))}
      {refs.map((ref) => (
        <DraggableChainRow
          key={chainPath(ref)}
          chainRef={ref}
          policy={policy}
          actions={actions}
          options={options}
          tailText={ref.kind === 'tail' ? null : tailText}
        />
      ))}
    </Section>
  );
}

function AddExcludedModel({ onAdd }: { onAdd: (model: string) => void }) {
  const [value, setValue] = useState('');
  return (
    <form
      className="flex items-center gap-1"
      onSubmit={(event) => {
        event.preventDefault();
        const trimmed = value.trim().toLowerCase();
        if (trimmed) onAdd(trimmed);
        setValue('');
      }}
    >
      <TextInput
        value={value}
        onChange={(event) => setValue(event.target.value)}
        placeholder="stable id"
        aria-label="exclude model"
        className="w-[140px]"
      />
      <Button
        onClick={() => {
          const trimmed = value.trim().toLowerCase();
          if (trimmed) onAdd(trimmed);
          setValue('');
        }}
      >
        Exclude
      </Button>
    </form>
  );
}

function BindingsSection({ policy }: { policy: RoutingPolicy }) {
  return (
    <Section
      id="bindings"
      title="Provider / model bindings"
      desc="Public route bases and the registry identities they pin. Bindings come from the policy document and are verified against the registry; edit them in arc-pi, not here."
    >
      <div className="overflow-x-auto rounded-[10px] border border-line bg-surface">
        <table className="w-full border-collapse">
          <thead>
            <tr>
              <th className={TABLE_HEAD}>base</th>
              <th className={TABLE_HEAD}>surface</th>
              <th className={TABLE_HEAD}>stable id</th>
              <th className={TABLE_HEAD}>provider model id</th>
              <th className={TABLE_HEAD}>backend</th>
              <th className={TABLE_HEAD}>effort</th>
              <th className={TABLE_HEAD}>registry</th>
            </tr>
          </thead>
          <tbody>
            {policy.routeBindings.map((binding) => {
              const entry = T3CODE_REGISTRY.find((row) => row.stableId === binding.stableId);
              const t3 = T3CODE_MODEL_BY_STABLE_ID.get(binding.stableId);
              const surface = policy.surfaces[binding.stableId];
              return (
                <tr key={binding.base}>
                  <td className={`${TABLE_CELL} font-mono text-[11.5px]`}>{binding.base}</td>
                  <td className={TABLE_CELL}>
                    {surface?.name ?? '—'}
                    {surface?.fixedEffort ? (
                      <Badge tone="muted">fixed {surface.fixedEffort}</Badge>
                    ) : null}
                  </td>
                  <td className={`${TABLE_CELL} font-mono text-[11.5px]`}>{binding.stableId}</td>
                  <td className={`${TABLE_CELL} font-mono text-[11.5px]`}>
                    {binding.providerModelId}
                  </td>
                  <td className={TABLE_CELL}>
                    <span className="flex items-center gap-2">
                      <BackendDot backend={t3?.providerInstanceId ?? binding.backend} />
                      {t3 ? `${t3.providerInstanceId} (${binding.backend})` : binding.backend}
                    </span>
                  </td>
                  <td className={`${TABLE_CELL} font-mono text-[11.5px]`}>
                    {binding.defaultEffort ?? entry?.fixedEffort ?? '—'}
                  </td>
                  <td className={TABLE_CELL}>
                    {entry ? (
                      <Badge tone={entry.maturity === 'available' ? 'ok' : 'warn'}>
                        {entry.maturity}
                      </Badge>
                    ) : (
                      <Badge tone="bad">missing</Badge>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Section>
  );
}

function ConstraintsSection() {
  return (
    <Section
      id="constraints"
      title="Routing constraints"
      desc="Fixed contract facts the runtime enforces; shown so a policy edit can be judged against them."
    >
      <div className="overflow-x-auto rounded-[10px] border border-line bg-surface">
        <table className="w-full border-collapse">
          <thead>
            <tr>
              <th className={TABLE_HEAD}>capability route</th>
              <th className={TABLE_HEAD}>mode</th>
              <th className={TABLE_HEAD}>sandbox</th>
              <th className={TABLE_HEAD}>output contract</th>
              <th className={TABLE_HEAD}>phases</th>
            </tr>
          </thead>
          <tbody>
            {CANONICAL.capabilityRoutes.map((route) => (
              <tr key={route.id}>
                <td className={`${TABLE_CELL} font-mono text-[11.5px]`}>{route.id}</td>
                <td className={TABLE_CELL}>{route.mode}</td>
                <td className={`${TABLE_CELL} font-mono text-[11.5px]`}>{route.sandbox}</td>
                <td className={`${TABLE_CELL} font-mono text-[11.5px]`}>{route.outputContract}</td>
                <td className={`${TABLE_CELL} text-muted`}>
                  {route.id.startsWith('explore')
                    ? 'explore, research, plan'
                    : route.id.startsWith('implement')
                      ? 'implement, deploy'
                      : route.id.startsWith('check')
                        ? 'verify'
                        : 'opus-review surface'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ul className="m-0 mt-3 list-disc pl-5 text-[12.5px] text-muted">
        <li>
          Fallback is availability-only: a completed result, a quality concern, or a validation failure never advances a stack.
        </li>
        <li>
          Explicit route pins execute one candidate and never inherit the automatic chains or the tail.
        </li>
        <li>
          Budget policy {`budget-limits/v1`}: a root cost ceiling of $10 and a $2.50 dispatch reservation; quota is ordering input, never an admission gate.
        </li>
        <li>
          Capability snapshot {CANONICAL.snapshot.snapshotVersion} (bands of width{' '}
          {CANONICAL.snapshot.bandWidth}); unknown capability is never treated as low.
        </li>
      </ul>
    </Section>
  );
}
