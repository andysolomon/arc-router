import { Effect, Result } from 'effect';
import { useCallback, useEffect, useState, type DragEvent, type ReactNode } from 'react';
import { DRAG_MIME, decodeDragPayload, encodeDragPayload, type DragPayload } from '../../effect/drag-protocol';
import { DragSessionContext } from './drag-session';

export function DragSessionProvider({ children }: { children: ReactNode }) {
  const [activeDrag, setActiveDrag] = useState<DragPayload | null>(null);
  const [altCopy, setAltCopy] = useState(false);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Alt') setAltCopy(event.type === 'keydown');
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('keyup', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('keyup', onKey);
    };
  }, []);

  const beginDrag = useCallback((event: DragEvent, payload: DragPayload) => {
    const encoded = encodeDragPayload(payload);
    event.dataTransfer.setData(DRAG_MIME, encoded);
    event.dataTransfer.setData('text/plain', encoded);
    event.dataTransfer.effectAllowed = payload.kind === 'palette-model' ? 'copy' : 'copyMove';
    setAltCopy(event.altKey);
    setActiveDrag(payload);
  }, []);

  const endDrag = useCallback(() => {
    setActiveDrag(null);
    setAltCopy(false);
  }, []);

  const resolvePayload = useCallback(
    (event: DragEvent): DragPayload | null => {
      const raw =
        event.dataTransfer.getData(DRAG_MIME) || event.dataTransfer.getData('text/plain');
      if (raw) {
        const decoded = Effect.runSync(Effect.result(decodeDragPayload(raw)));
        if (Result.isSuccess(decoded)) return decoded.success;
      }
      return activeDrag;
    },
    [activeDrag],
  );

  return (
    <DragSessionContext.Provider
      value={{ activeDrag, altCopy, beginDrag, endDrag, resolvePayload }}
    >
      {children}
    </DragSessionContext.Provider>
  );
}
