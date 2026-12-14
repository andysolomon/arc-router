import { createContext, useContext, type DragEvent } from 'react';
import type { DragPayload } from '../../effect/drag-protocol';

export interface DragSessionValue {
  readonly activeDrag: DragPayload | null;
  readonly altCopy: boolean;
  readonly beginDrag: (event: DragEvent, payload: DragPayload) => void;
  readonly endDrag: () => void;
  readonly resolvePayload: (event: DragEvent) => DragPayload | null;
}

export const DragSessionContext = createContext<DragSessionValue | null>(null);

export function useDragSession(): DragSessionValue {
  const ctx = useContext(DragSessionContext);
  if (!ctx) {
    throw new Error('useDragSession must be used inside DragSessionProvider');
  }
  return ctx;
}
