import { Effect, Schema } from 'effect';
import { EFFORT_LEVELS, WORKER_PHASES, WORKLOAD_CLASSES, type ChainRef, type Effort, type RungId } from '../routing-core/index';
import { DragOperationError } from './errors';

export const DRAG_MIME = 'application/x-arc-router-drag';

const EffortSchema = Schema.Literals(EFFORT_LEVELS);
const WorkerPhaseSchema = Schema.Literals(WORKER_PHASES);
const WorkloadClassSchema = Schema.Literals(WORKLOAD_CLASSES);

const ChainRefSchema = Schema.Union([
  Schema.Struct({ kind: Schema.Literal('tail') }),
  Schema.Struct({ kind: Schema.Literal('phase'), key: WorkerPhaseSchema }),
  Schema.Struct({ kind: Schema.Literal('workload'), key: WorkloadClassSchema }),
]);

export const PaletteDragSchema = Schema.Struct({
  kind: Schema.Literal('palette-model'),
  stableId: Schema.String.check(Schema.isMinLength(1)),
  effort: EffortSchema,
});

export const ChainRungDragSchema = Schema.Struct({
  kind: Schema.Literal('chain-rung'),
  sourceChain: ChainRefSchema,
  index: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
  rungId: Schema.String.check(Schema.isMinLength(1)),
});

export const DragPayloadSchema = Schema.Union([PaletteDragSchema, ChainRungDragSchema]);

export type PaletteDragPayload = {
  readonly kind: 'palette-model';
  readonly stableId: string;
  readonly effort: Effort;
};

export type ChainRungDragPayload = {
  readonly kind: 'chain-rung';
  readonly sourceChain: ChainRef;
  readonly index: number;
  readonly rungId: RungId;
};

export type DragPayload = PaletteDragPayload | ChainRungDragPayload;

export function encodeDragPayload(payload: DragPayload): string {
  return JSON.stringify(payload);
}

const decodePayload = Schema.decodeUnknownEffect(DragPayloadSchema);

export function decodeDragPayload(raw: string): Effect.Effect<DragPayload, DragOperationError> {
  return Effect.try({
    try: () => JSON.parse(raw) as unknown,
    catch: () =>
      new DragOperationError({
        code: 'invalid-payload',
        message: 'Drag payload was not valid JSON.',
      }),
  }).pipe(
    Effect.flatMap((parsed) =>
      decodePayload(parsed).pipe(
        Effect.map((decoded) => decoded as DragPayload),
        Effect.mapError(
          () =>
            new DragOperationError({
              code: 'invalid-payload',
              message: 'Drag payload did not match the ARC router drag schema.',
            }),
        ),
      ),
    ),
  );
}
