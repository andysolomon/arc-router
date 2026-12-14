import { useMemo, useState, type DragEvent } from 'react';
import { T3CODE_MODEL_BY_STABLE_ID, T3_PROVIDER_BY_ID } from '../../data/t3code-catalog';
import { T3CODE_REGISTRY } from '../../effect/services';
import type { PolicyActions } from '../../hooks/usePolicy';
import { chainKey, effortsFor, getChain, type RungOption } from '../../lib/policy-state';
import {
  chainLabel,
  chainPath,
  validateChain,
  type ChainRef,
  type Effort,
  type RoutingPolicy,
} from '../../routing-core/index';
import { Badge, BackendDot } from '../ui/Badge';
import { ROW } from '../ui/Section';
import { useDragSession } from './drag-session';

interface Props {
  readonly chainRef: ChainRef;
  readonly policy: RoutingPolicy;
  readonly actions: PolicyActions;
  readonly options: readonly RungOption[];
  readonly tailText: string | null;
}

export function DraggableChainRow({ chainRef, policy, actions, options, tailText }: Props) {
  const { activeDrag, altCopy, beginDrag, endDrag, resolvePayload } = useDragSession();
  const [dropSlot, setDropSlot] = useState<number | null>(null);
  const [laneActive, setLaneActive] = useState(false);

  const chain = getChain(policy, chainRef);
  const issues = useMemo(
    () => validateChain(policy, chainRef, { registry: T3CODE_REGISTRY }),
    [policy, chainRef],
  );
  const issueAt = (index: number) =>
    issues.filter((issue) => issue.path === `${chainPath(chainRef)}[${index}]`);
  const label = chainRef.kind === 'tail' ? 'tail' : chainRef.key;

  const commitDrop = (event: DragEvent, insertIndex: number) => {
    event.preventDefault();
    event.stopPropagation();
    setDropSlot(null);
    setLaneActive(false);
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

  const handleCardDragOver = (event: DragEvent<HTMLLIElement>, index: number) => {
    event.preventDefault();
    event.stopPropagation();
    const rect = event.currentTarget.getBoundingClientRect();
    const after = event.clientX > rect.left + rect.width / 2;
    const nextSlot = after ? index + 1 : index;
    event.dataTransfer.dropEffect =
      activeDrag?.kind === 'palette-model' || event.altKey || altCopy ? 'copy' : 'move';
    setLaneActive(true);
    setDropSlot(nextSlot);
  };

  const handleLaneDragOver = (event: DragEvent<HTMLOListElement>) => {
    event.preventDefault();
    event.dataTransfer.dropEffect =
      activeDrag?.kind === 'palette-model' || event.altKey || altCopy ? 'copy' : 'move';
    setLaneActive(true);
    if (dropSlot === null) setDropSlot(chain.length);
  };

  const handleLaneDragLeave = (event: DragEvent<HTMLOListElement>) => {
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
      setLaneActive(false);
      setDropSlot(null);
    }
  };

  const isSource = (index: number) =>
    activeDrag?.kind === 'chain-rung' &&
    chainKey(activeDrag.sourceChain) === chainKey(chainRef) &&
    activeDrag.index === index;

  return (
    <div className={`${ROW} sm:py-[14px]`}>
      <div className="flex items-baseline gap-2 sm:block">
        <div className="font-medium">
          {chainRef.kind === 'workload' ? label.replace('-', ' · ') : label}
        </div>
        <div className="font-mono text-[11px] text-muted">{chainLabel(chainRef)}</div>
      </div>
      <div className="flex min-w-0 flex-col gap-2">
        <ol
          onDragOver={handleLaneDragOver}
          onDragLeave={handleLaneDragLeave}
          onDrop={(event) => commitDrop(event, dropSlot ?? chain.length)}
          className={`m-0 flex min-h-[58px] list-none flex-col items-stretch gap-[6px] rounded-[9px] border p-[5px] transition-colors sm:flex-row sm:flex-wrap ${
            laneActive
              ? 'border-ink bg-chip/60'
              : activeDrag
                ? 'border-dashed border-dash bg-bg/50'
                : 'border-transparent p-0'
          }`}
        >
          {chain.map((rung, index) => {
            const at = rung.lastIndexOf('@');
            const stableId = rung.slice(0, at);
            const effort = rung.slice(at + 1);
            const option = options.find((candidate) => candidate.stableId === stableId);
            const t3 = T3CODE_MODEL_BY_STABLE_ID.get(stableId);
            const efforts = effortsFor(stableId, policy, T3CODE_REGISTRY);
            const rungIssues = issueAt(index);
            const entry = T3CODE_REGISTRY.find((row) => row.stableId === stableId);
            const dotKey = t3?.providerInstanceId ?? entry?.transportBackend ?? null;
            const providerLabel = t3
              ? T3_PROVIDER_BY_ID[t3.providerInstanceId].shortLabel
              : (entry?.transportBackend ?? 'not in registry');
            const showBefore = dropSlot === index;
            const showAfter = dropSlot === index + 1 && index === chain.length - 1;
            const draggingMe = isSource(index);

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
                  setDropSlot(null);
                  setLaneActive(false);
                  endDrag();
                }}
                onDragOver={(event) => handleCardDragOver(event, index)}
                onDrop={(event) => commitDrop(event, dropSlot ?? index)}
                className={`relative flex w-full min-w-0 cursor-grab flex-col gap-1 rounded-[7px] border bg-surface py-[7px] pl-[10px] pr-1 transition-opacity active:cursor-grabbing sm:w-auto sm:min-w-[184px] ${
                  rungIssues.length
                    ? 'border-warnline'
                    : index === 0 && chainRef.kind !== 'tail'
                      ? 'border-ink/45'
                      : 'border-line'
                } ${draggingMe ? 'opacity-40' : ''}`}
                title={rungIssues.map((issue) => issue.message).join('\n') || 'Drag to reorder or move across chains'}
              >
                {showBefore && (
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute -left-[4px] top-1 bottom-1 w-[3px] rounded-full bg-ink"
                  />
                )}
                {showAfter && (
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute -right-[4px] top-1 bottom-1 w-[3px] rounded-full bg-ink"
                  />
                )}
                <div className="flex min-w-0 items-center gap-[6px]">
                  <span
                    aria-hidden="true"
                    className="select-none font-mono text-[11px] tracking-[-0.1em] text-faint"
                  >
                    ⋮⋮
                  </span>
                  <span className="w-[10px] flex-none font-mono text-[10.5px] text-muted">
                    {index + 1}
                  </span>
                  <BackendDot backend={dotKey} />
                  <span className="min-w-0 truncate text-[13px] font-medium sm:whitespace-nowrap">
                    {t3?.label ?? option?.label ?? policy.surfaces[stableId]?.name ?? stableId}
                  </span>
                  {index === 0 && chainRef.kind !== 'tail' && (
                    <Badge tone="info">lead</Badge>
                  )}
                  <span className="flex-1" />
                  <RungButton
                    label="earlier"
                    disabled={index === 0}
                    onClick={() => actions.reorderRung(chainRef, index, index - 1)}
                  >
                    ‹
                  </RungButton>
                  <RungButton
                    label="later"
                    disabled={index === chain.length - 1}
                    onClick={() => actions.reorderRung(chainRef, index, index + 2)}
                  >
                    ›
                  </RungButton>
                  <RungButton
                    label="remove"
                    danger
                    onClick={() => actions.removeRung(chainRef, index)}
                  >
                    ×
                  </RungButton>
                </div>
                <div className="flex items-center gap-2 pl-6">
                  {efforts.length > 1 ? (
                    <select
                      value={effort}
                      aria-label={`${stableId} effort`}
                      onClick={(event) => event.stopPropagation()}
                      onMouseDown={(event) => event.stopPropagation()}
                      onChange={(event) =>
                        actions.setRungEffort(chainRef, index, event.target.value as Effort)
                      }
                      className="rounded border border-line bg-bg px-[3px] py-px font-mono text-[11.5px] touch:min-h-[40px] touch:px-2 touch:text-[16px]"
                    >
                      {[...new Set([...efforts, effort])].map((candidate) => (
                        <option key={candidate} value={candidate}>
                          @{candidate}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <span className="font-mono text-[12.5px] text-muted2 sm:text-[11.5px]">
                      @{effort}
                    </span>
                  )}
                  <span className="font-mono text-[11px] text-muted">{providerLabel}</span>
                  {rungIssues.length > 0 && (
                    <Badge tone="bad">
                      {rungIssues.length} issue{rungIssues.length === 1 ? '' : 's'}
                    </Badge>
                  )}
                </div>
              </li>
            );
          })}

          <li
            onDragOver={(event) => {
              event.preventDefault();
              event.stopPropagation();
              setLaneActive(true);
              setDropSlot(chain.length);
            }}
            onDrop={(event) => commitDrop(event, chain.length)}
            className="flex sm:self-center"
          >
            {activeDrag ? (
              <div
                className={`flex min-h-[44px] w-full items-center justify-center rounded-[7px] border border-dashed px-3 font-mono text-[11.5px] sm:w-auto ${
                  dropSlot === chain.length
                    ? 'border-ink bg-add-bg text-add-ink'
                    : 'border-dash text-muted'
                }`}
              >
                {activeDrag.kind === 'palette-model' || altCopy ? '+ Copy here' : '+ Move here'}
              </div>
            ) : (
              <select
                value=""
                aria-label={`add rung to ${label}`}
                onChange={(event) => {
                  const stableId = event.target.value;
                  event.target.value = '';
                  const option = options.find((candidate) => candidate.stableId === stableId);
                  if (option) {
                    actions.dropFromPalette({
                      stableId,
                      effort: option.defaultEffort,
                      toChain: chainRef,
                      insertIndex: chain.length,
                    });
                  }
                }}
                className="w-full cursor-pointer rounded-[7px] border border-dashed border-dash bg-transparent px-2 py-[6px] text-[12.5px] text-muted2 sm:w-auto touch:min-h-[44px] touch:text-[16px]"
              >
                <option value="">+ Add or drop rung</option>
                {options.map((option) => (
                  <option key={option.stableId} value={option.stableId}>
                    {option.label} · {option.backend}
                  </option>
                ))}
              </select>
            )}
          </li>
        </ol>
        {tailText && (
          <div className="font-mono text-[11px] text-muted">then tail → {tailText}</div>
        )}
        {issues.map((issue) => (
          <div
            key={`${issue.path}-${issue.code}-${issue.message}`}
            className={`text-[12.5px] ${issue.severity === 'error' ? 'text-del-ink' : 'text-warn'}`}
          >
            <span className="font-mono text-[11px]">{issue.code}</span> {issue.message}
          </div>
        ))}
      </div>
    </div>
  );
}

function RungButton({
  label,
  disabled = false,
  danger = false,
  onClick,
  children,
}: {
  label: string;
  disabled?: boolean;
  danger?: boolean;
  onClick: () => void;
  children: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      title={label}
      className={`inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-md bg-transparent text-[14px] leading-none text-muted hover:bg-chip disabled:cursor-default disabled:opacity-30 disabled:hover:bg-transparent touch:h-10 touch:w-10 touch:text-[17px] ${danger ? 'hover:text-danger' : 'hover:text-ink'}`}
    >
      {children}
    </button>
  );
}
