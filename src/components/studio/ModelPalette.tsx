import { useMemo, useState } from 'react';
import {
  T3CODE_MODELS,
  T3_PROVIDERS,
  T3_PROVIDER_BY_ID,
  type T3ProviderId,
} from '../../data/t3code-catalog';
import type { PolicyActions } from '../../hooks/usePolicy';
import type { Effort, PolicyIssue, RoutingPolicy, RungId } from '../../routing-core/index';
import { Badge, BackendDot } from '../ui/Badge';
import { Button, Panel, TextInput } from '../ui/Controls';
import { useDragSession } from './drag-session';

interface Props {
  readonly policy: RoutingPolicy;
  readonly usage: ReadonlyMap<RungId, number>;
  readonly errors: readonly PolicyIssue[];
  readonly warnings: readonly PolicyIssue[];
  readonly dirty: boolean;
  readonly diffCount: number;
  readonly onReset: () => void;
  readonly onOpenDiff?: () => void;
  readonly actions: PolicyActions;
}

type ProviderFilter = 'favorites' | 'all' | T3ProviderId;

export function ModelPalette({
  policy,
  usage,
  errors,
  warnings,
  dirty,
  diffCount,
  onReset,
  onOpenDiff,
  actions,
}: Props) {
  const { activeDrag, beginDrag, endDrag, resolvePayload } = useDragSession();
  const [search, setSearch] = useState('');
  const [providerFilter, setProviderFilter] = useState<ProviderFilter>('favorites');
  const [effortOverrides, setEffortOverrides] = useState<Record<string, Effort>>({});
  const [trashHover, setTrashHover] = useState(false);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return T3CODE_MODELS.filter((model) => {
      if (policy.excludedModels.includes(model.stableId)) return false;
      if (providerFilter === 'favorites' && !model.favorite) return false;
      if (
        providerFilter !== 'all' &&
        providerFilter !== 'favorites' &&
        model.providerInstanceId !== providerFilter
      ) {
        return false;
      }
      if (!q) return true;
      return (
        model.label.toLowerCase().includes(q) ||
        model.stableId.toLowerCase().includes(q) ||
        model.providerModelId.toLowerCase().includes(q) ||
        model.providerInstanceId.toLowerCase().includes(q) ||
        model.family.toLowerCase().includes(q)
      );
    });
  }, [policy.excludedModels, providerFilter, search]);

  const totalUsageFor = (stableId: string) => {
    let count = 0;
    for (const [rungId, n] of usage) {
      if (rungId.startsWith(`${stableId}@`)) count += n;
    }
    return count;
  };

  const draggingChainRung = activeDrag?.kind === 'chain-rung';

  return (
    <aside
      aria-label="T3 Code model palette and validation"
      className="flex min-w-0 flex-col gap-4 lg:sticky lg:top-6 lg:max-h-[calc(100vh-3rem)]"
    >
      {draggingChainRung && (
        <div
          role="region"
          aria-label="Drop rung to remove"
          onDragOver={(event) => {
            event.preventDefault();
            event.dataTransfer.dropEffect = 'move';
            setTrashHover(true);
          }}
          onDragLeave={() => setTrashHover(false)}
          onDrop={(event) => {
            event.preventDefault();
            setTrashHover(false);
            const payload = resolvePayload(event);
            if (payload?.kind === 'chain-rung') {
              actions.removeRung(payload.sourceChain, payload.index);
            }
            endDrag();
          }}
          className={`flex items-center justify-center gap-2 rounded-[10px] border-2 border-dashed px-4 py-4 text-[13px] font-medium transition-colors ${
            trashHover
              ? 'border-danger bg-del-bg text-del-ink'
              : 'border-warnline bg-surface text-del-ink'
          }`}
        >
          <span>Drop here to remove rung</span>
        </div>
      )}

      <Panel
        title="T3 Code models"
        actions={<Badge tone="muted">{filtered.length} ready</Badge>}
        className="min-h-0"
      >
        <div className="flex flex-col gap-2 border-b border-line px-[12px] py-[10px]">
          <TextInput
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search Neon, Opus, Astra, Ember…"
            aria-label="Filter T3 Code model palette"
            className="w-full"
          />
          <div className="flex flex-wrap gap-1">
            {(
              [
                ['favorites', '★ favs'],
                ['all', 'all'],
                ...T3_PROVIDERS.map((p): [ProviderFilter, string] => [p.id, p.shortLabel]),
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setProviderFilter(id)}
                className={`cursor-pointer rounded-[5px] border px-2 py-[2px] font-mono text-[11px] ${
                  providerFilter === id
                    ? 'border-ink bg-ink text-bg'
                    : 'border-line bg-bg text-muted hover:text-ink'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          <p className="m-0 text-[11.5px] text-muted">
            6 enabled T3 Code providers. Drag any model into a matrix cell, phase lane, tail, or parent slot. Hold{' '}
            <kbd className="rounded border border-line bg-bg px-1 font-mono text-[10.5px]">Alt</kbd> to copy.
          </p>
        </div>

        <ul className="m-0 flex max-h-[42vh] list-none flex-col gap-[6px] overflow-y-auto p-[10px]">
          {filtered.map((model) => {
            const selectableEfforts = model.efforts.filter(
              (effort) => !policy.excludedEfforts.includes(effort),
            );
            const fallbackEffort = selectableEfforts.includes(model.defaultEffort)
              ? model.defaultEffort
              : (selectableEfforts[0] ?? model.defaultEffort);
            const selectedEffort = effortOverrides[model.stableId] ?? fallbackEffort;
            const chainCount = totalUsageFor(model.stableId);
            const providerMeta = T3_PROVIDER_BY_ID[model.providerInstanceId];

            return (
              <li
                key={model.stableId}
                draggable
                onDragStart={(event) =>
                  beginDrag(event, {
                    kind: 'palette-model',
                    stableId: model.stableId,
                    effort: selectedEffort,
                  })
                }
                onDragEnd={endDrag}
                title={model.note ?? `${providerMeta.label} · ${model.providerModelId}`}
                className="group flex cursor-grab flex-col gap-1 rounded-[7px] border border-line bg-bg px-[10px] py-[7px] transition-colors hover:border-ink active:cursor-grabbing"
              >
                <div className="flex items-center gap-[6px]">
                  <span
                    aria-hidden="true"
                    className="select-none font-mono text-[11px] tracking-[-0.1em] text-faint group-hover:text-ink"
                  >
                    ⋮⋮
                  </span>
                  <BackendDot backend={model.providerInstanceId} />
                  <span className="min-w-0 flex-1 truncate text-[12.5px] font-medium">
                    {model.label}
                  </span>
                  {model.favorite && (
                    <span aria-label="favorite" className="text-[11px] text-warn">
                      ★
                    </span>
                  )}
                  <Badge tone={chainCount > 0 ? 'neutral' : 'muted'}>
                    {chainCount > 0 ? `${chainCount}×` : 'idle'}
                  </Badge>
                </div>
                <div className="flex flex-wrap items-center gap-2 pl-4">
                  {selectableEfforts.length > 1 ? (
                    <select
                      value={selectedEffort}
                      aria-label={`default drag effort for ${model.label}`}
                      onClick={(event) => event.stopPropagation()}
                      onMouseDown={(event) => event.stopPropagation()}
                      onChange={(event) =>
                        setEffortOverrides((prev) => ({
                          ...prev,
                          [model.stableId]: event.target.value as Effort,
                        }))
                      }
                      className="rounded border border-line bg-surface px-1 py-px font-mono text-[11px]"
                    >
                      {selectableEfforts.map((effort) => (
                        <option key={effort} value={effort}>
                          @{effort}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <span className="font-mono text-[11px] text-muted2">@{selectedEffort}</span>
                  )}
                  <span className="font-mono text-[10.5px] text-muted">
                    {providerMeta.shortLabel}
                  </span>
                  {model.cursorBenchHigh && (
                    <span className="ml-auto font-mono text-[10.5px] text-muted">
                      {model.cursorBenchHigh.score.toFixed(1)}% · ${model.cursorBenchHigh.usdPerTask.toFixed(2)}
                    </span>
                  )}
                </div>
              </li>
            );
          })}
          {filtered.length === 0 && (
            <li className="py-4 text-center text-[12.5px] text-muted">
              No enabled T3 Code models match that filter.
            </li>
          )}
        </ul>
      </Panel>

      <Panel
        title="Validation & draft"
        actions={
          <>
            <Badge tone={errors.length ? 'bad' : 'ok'}>
              {errors.length ? `${errors.length} error${errors.length === 1 ? '' : 's'}` : 'valid'}
            </Badge>
            {warnings.length > 0 && (
              <Badge tone="warn">
                {warnings.length} warning{warnings.length === 1 ? '' : 's'}
              </Badge>
            )}
          </>
        }
      >
        <div className="flex max-h-[20vh] flex-col gap-2 overflow-y-auto px-[14px] py-3 text-[12.5px]">
          {errors.length === 0 && warnings.length === 0 && (
            <span className="text-muted">
              Draft validates against the T3 Code model registry.
              {dirty ? ` ${diffCount} semantic change${diffCount === 1 ? '' : 's'} vs canonical v4.` : ''}
            </span>
          )}
          {[...errors, ...warnings].map((issue) => (
            <div
              key={`${issue.path}-${issue.code}-${issue.message}`}
              className={issue.severity === 'error' ? 'text-del-ink' : 'text-warn'}
            >
              <span className="font-mono text-[11px]">{issue.path}</span> — {issue.message}
            </div>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2 border-t border-line px-[14px] py-3">
          <Button onClick={actions.copyPolicyBlock}>Copy block</Button>
          {onOpenDiff && (
            <Button primary={dirty && errors.length === 0} onClick={onOpenDiff}>
              Diff &amp; export{dirty ? ` (${diffCount})` : ''}
            </Button>
          )}
          <Button onClick={onReset} disabled={!dirty}>
            Canonical v4
          </Button>
        </div>
      </Panel>
    </aside>
  );
}
