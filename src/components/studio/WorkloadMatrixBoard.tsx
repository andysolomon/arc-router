import { useState, type DragEvent } from 'react';
import { T3CODE_MODEL_BY_STABLE_ID } from '../../data/t3code-catalog';
import { T3CODE_REGISTRY } from '../../effect/services';
import type { PolicyActions } from '../../hooks/usePolicy';
import { chainKey, effortsFor, getChain, type RungOption } from '../../lib/policy-state';
import {
  validateChain,
  type ChainRef,
  type Difficulty,
  type Effort,
  type RoutingPolicy,
  type Volume,
  type WorkloadClass,
} from '../../routing-core/index';
import { Badge, BackendDot } from '../ui/Badge';
import { useDragSession } from './drag-session';

interface Props {
  readonly policy: RoutingPolicy;
  readonly actions: PolicyActions;
  readonly options: readonly RungOption[];
}

const DIFFICULTIES: readonly Difficulty[] = ['hard', 'medium', 'easy'];
const VOLUMES: readonly Volume[] = ['heavy', 'medium', 'light'];

export function WorkloadMatrixBoard({ policy, actions, options }: Props) {
  return (
    <div className="overflow-x-auto pb-1">
      <div className="grid min-w-[680px] grid-cols-[64px_repeat(3,minmax(0,1fr))] gap-2">
        <div className="px-1 py-1 font-mono text-[11px] text-muted">diff \ vol</div>
        {VOLUMES.map((volume) => (
          <div
            key={volume}
            className="px-2 py-1 font-mono text-[11.5px] uppercase tracking-[0.04em] text-muted"
          >
            {volume}
          </div>
        ))}

        {DIFFICULTIES.map((difficulty) => (
          <div key={difficulty} className="contents">
            <div className="flex items-start pt-3 font-mono text-[11.5px] uppercase tracking-[0.04em] text-muted">
              {difficulty}
            </div>
            {VOLUMES.map((volume) => {
              const workloadKey = `${difficulty}-${volume}` as WorkloadClass;
              return (
                <MatrixCell
                  key={workloadKey}
                  chainRef={{ kind: 'workload', key: workloadKey }}
                  policy={policy}
                  actions={actions}
                  options={options}
                />
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}

function MatrixCell({
  chainRef,
  policy,
  actions,
  options,
}: {
  chainRef: Extract<ChainRef, { kind: 'workload' }>;
  policy: RoutingPolicy;
  actions: PolicyActions;
  options: readonly RungOption[];
}) {
  const { activeDrag, altCopy, beginDrag, endDrag, resolvePayload } = useDragSession();
  const [dropIndex, setDropIndex] = useState<number | null>(null);
  const [cellActive, setCellActive] = useState(false);

  const chain = getChain(policy, chainRef);
  const issues = validateChain(policy, chainRef, { registry: T3CODE_REGISTRY });
  const hasErrors = issues.some((i) => i.severity === 'error');

  const commitDrop = (event: DragEvent, insertIndex: number) => {
    event.preventDefault();
    event.stopPropagation();
    setDropIndex(null);
    setCellActive(false);
    const payload = resolvePayload(event);
    if (!payload) {
      endDrag();
      return;
    }
    if (payload.kind === 'palette-model') {
      actions.dropFromPalette({
        stableId: payload.stableId,
        effort: payload.effort,
        toChain: chainRef,
        insertIndex,
      });
    } else {
      const mode = event.altKey || altCopy ? 'copy' : 'move';
      actions.transferRung({
        fromChain: payload.sourceChain,
        fromIndex: payload.index,
        toChain: chainRef,
        insertIndex,
        mode,
      });
    }
    endDrag();
  };

  return (
    <div
      onDragOver={(event) => {
        event.preventDefault();
        event.dataTransfer.dropEffect =
          activeDrag?.kind === 'palette-model' || event.altKey || altCopy ? 'copy' : 'move';
        setCellActive(true);
        if (dropIndex === null) setDropIndex(chain.length);
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
          setCellActive(false);
          setDropIndex(null);
        }
      }}
      onDrop={(event) => commitDrop(event, dropIndex ?? chain.length)}
      className={`flex min-h-[150px] flex-col gap-[5px] rounded-[9px] border p-2 transition-colors ${
        cellActive
          ? 'border-ink bg-chip/70'
          : hasErrors
            ? 'border-warnline bg-surface'
            : activeDrag
              ? 'border-dashed border-dash bg-surface'
              : 'border-line bg-surface'
      }`}
    >
      <div className="flex items-center justify-between gap-1 px-[2px] pb-1">
        <span className="font-mono text-[11px] text-muted">{chainRef.key}</span>
        {issues.length > 0 && (
          <Badge tone={hasErrors ? 'bad' : 'warn'}>{issues.length}</Badge>
        )}
      </div>

      <ol className="m-0 flex flex-1 list-none flex-col gap-[5px] p-0">
        {chain.map((rung, index) => {
          const at = rung.lastIndexOf('@');
          const stableId = rung.slice(0, at);
          const effort = rung.slice(at + 1);
          const option = options.find((c) => c.stableId === stableId);
          const t3 = T3CODE_MODEL_BY_STABLE_ID.get(stableId);
          const efforts = effortsFor(stableId, policy, T3CODE_REGISTRY);
          const entry = T3CODE_REGISTRY.find((r) => r.stableId === stableId);
          const dotKey = t3?.providerInstanceId ?? entry?.transportBackend ?? null;
          const draggingMe =
            activeDrag?.kind === 'chain-rung' &&
            chainKey(activeDrag.sourceChain) === chainKey(chainRef) &&
            activeDrag.index === index;

          return (
            <li
              key={`${index}-${rung}`}
              draggable
              onDragStart={(event) =>
                beginDrag(event, {
                  kind: 'chain-rung',
                  sourceChain: chainRef,
                  index,
                  rungId: rung,
                })
              }
              onDragEnd={() => {
                setCellActive(false);
                setDropIndex(null);
                endDrag();
              }}
              onDragOver={(event) => {
                event.preventDefault();
                event.stopPropagation();
                const rect = event.currentTarget.getBoundingClientRect();
                const after = event.clientY > rect.top + rect.height / 2;
                setCellActive(true);
                setDropIndex(after ? index + 1 : index);
              }}
              onDrop={(event) => commitDrop(event, dropIndex ?? index)}
              className={`relative flex cursor-grab items-center gap-[5px] rounded-[6px] border px-[7px] py-[5px] text-[12px] active:cursor-grabbing ${
                index === 0 ? 'border-ink/45 bg-bg font-medium' : 'border-line bg-bg/60'
              } ${draggingMe ? 'opacity-40' : ''}`}
            >
              {dropIndex === index && (
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute -top-[4px] left-1 right-1 h-[2.5px] rounded-full bg-ink"
                />
              )}
              {dropIndex === index + 1 && index === chain.length - 1 && (
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute -bottom-[4px] left-1 right-1 h-[2.5px] rounded-full bg-ink"
                />
              )}
              <span className="font-mono text-[10px] text-faint">{index + 1}</span>
              <BackendDot backend={dotKey} />
              <span className="min-w-0 flex-1 truncate">
                {t3?.label ?? option?.label ?? policy.surfaces[stableId]?.name ?? stableId}
              </span>
              {efforts.length > 1 ? (
                <select
                  value={effort}
                  aria-label={`${chainRef.key} ${stableId} effort`}
                  onClick={(event) => event.stopPropagation()}
                  onMouseDown={(event) => event.stopPropagation()}
                  onChange={(event) =>
                    actions.setRungEffort(chainRef, index, event.target.value as Effort)
                  }
                  className="rounded border border-line bg-surface px-[2px] py-px font-mono text-[10.5px]"
                >
                  {[...new Set([...efforts, effort])].map((candidate) => (
                    <option key={candidate} value={candidate}>
                      @{candidate}
                    </option>
                  ))}
                </select>
              ) : (
                <span className="font-mono text-[10.5px] text-muted">@{effort}</span>
              )}
              <button
                type="button"
                aria-label={`remove ${stableId} from ${chainRef.key}`}
                onClick={() => actions.removeRung(chainRef, index)}
                className="cursor-pointer bg-transparent px-1 text-[13px] leading-none text-muted hover:text-danger"
              >
                ×
              </button>
            </li>
          );
        })}
      </ol>

      {activeDrag && (
        <div
          className={`mt-1 rounded-[5px] border border-dashed py-1 text-center font-mono text-[10.5px] ${
            cellActive ? 'border-ink bg-add-bg text-add-ink' : 'border-dash text-muted'
          }`}
        >
          {activeDrag.kind === 'palette-model' || altCopy ? '+ drop to copy' : '+ drop to move'}
        </div>
      )}
    </div>
  );
}
