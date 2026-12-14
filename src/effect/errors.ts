import { Data } from 'effect';

export class StorageError extends Data.TaggedError('StorageError')<{
  readonly operation: 'load' | 'save' | 'clear';
  readonly key: string;
  readonly cause: unknown;
}> {}

export type DragErrorCode =
  | 'invalid-payload'
  | 'duplicate-rung'
  | 'out-of-bounds'
  | 'unknown-model'
  | 'excluded-model'
  | 'no-op';

export class DragOperationError extends Data.TaggedError('DragOperationError')<{
  readonly code: DragErrorCode;
  readonly message: string;
}> {}

export class HistoryError extends Data.TaggedError('HistoryError')<{
  readonly direction: 'undo' | 'redo';
  readonly message: string;
}> {}

export class ClipboardError extends Data.TaggedError('ClipboardError')<{
  readonly cause: unknown;
}> {}
