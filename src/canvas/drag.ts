import type { PointerEvent } from 'react';

/**
 * Reports the total pointer movement in screen pixels until release.
 * Uses window listeners because pointer capture would swallow the mouseup that
 * interactive parts such as the pushbutton rely on.
 */
export function startDrag(start: PointerEvent, onMove: (dx: number, dy: number) => void) {
  const controller = new AbortController();
  const { signal } = controller;
  const stop = (e: globalThis.PointerEvent) => {
    if (e.pointerId === start.pointerId) controller.abort();
  };
  window.addEventListener(
    'pointermove',
    (e) => {
      if (e.pointerId === start.pointerId) {
        onMove(e.clientX - start.clientX, e.clientY - start.clientY);
      }
    },
    { signal },
  );
  window.addEventListener('pointerup', stop, { signal });
  window.addEventListener('pointercancel', stop, { signal });
}
