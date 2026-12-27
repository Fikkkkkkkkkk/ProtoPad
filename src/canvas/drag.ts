import type { PointerEvent } from 'react';

/** Movement below this many screen pixels counts as a click. */
const THRESHOLD = 3;

interface DragHandlers {
  /** Total movement since the press, in screen pixels. */
  onMove: (dx: number, dy: number) => void;
  onEnd?: () => void;
  onClick?: () => void;
}

/**
 * Tracks a press until release and reports it as either a drag or a click.
 * Uses window listeners because pointer capture would swallow the mouseup that
 * interactive parts such as the pushbutton rely on.
 */
export function startDrag(start: PointerEvent, { onMove, onEnd, onClick }: DragHandlers) {
  const controller = new AbortController();
  const { signal } = controller;
  let dragging = false;

  const listen = (
    type: 'pointermove' | 'pointerup' | 'pointercancel',
    handler: (e: globalThis.PointerEvent) => void,
  ) =>
    window.addEventListener(type, (e) => e.pointerId === start.pointerId && handler(e), { signal });

  listen('pointermove', (e) => {
    const dx = e.clientX - start.clientX;
    const dy = e.clientY - start.clientY;
    dragging ||= Math.hypot(dx, dy) >= THRESHOLD;
    if (dragging) onMove(dx, dy);
  });
  listen('pointerup', () => {
    controller.abort();
    if (dragging) {
      swallowClick();
      onEnd?.();
    } else {
      onClick?.();
    }
  });
  listen('pointercancel', () => {
    controller.abort();
    if (dragging) onEnd?.();
  });
}

/** The browser ends a drag with a click, which would flip a switch that was only being moved. */
function swallowClick() {
  const swallow = (e: Event) => e.stopPropagation();
  window.addEventListener('click', swallow, { capture: true });
  setTimeout(() => window.removeEventListener('click', swallow, { capture: true }));
}
