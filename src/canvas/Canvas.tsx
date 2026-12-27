import { createElement, type PointerEvent, useEffect, useRef, useState } from 'react';
import { partDef } from '../parts/registry';
import { type Part, useCircuit } from '../store/circuit';
import { startDrag } from './drag';
import { type Viewport, zoomAt } from './viewport';

const GRID = 20;

export function Canvas() {
  const ref = useRef<HTMLElement>(null);
  const [view, setView] = useState<Viewport>({ x: 0, y: 0, zoom: 1 });
  const parts = useCircuit((s) => s.parts);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    // React registers wheel listeners as passive, which would block preventDefault.
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = el.getBoundingClientRect();
      const factor = Math.exp(-e.deltaY * 0.0015);
      setView((v) => zoomAt(v, e.clientX - rect.left, e.clientY - rect.top, factor));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  const pan = (e: PointerEvent) => {
    if (e.button !== 0) return;
    startDrag(e, (dx, dy) => setView((v) => ({ ...v, x: view.x + dx, y: view.y + dy })));
  };

  return (
    <main
      ref={ref}
      className="canvas"
      aria-label="Circuit canvas"
      onPointerDown={pan}
      style={{
        backgroundPosition: `${view.x}px ${view.y}px`,
        backgroundSize: `${GRID * view.zoom}px ${GRID * view.zoom}px`,
      }}
    >
      <div
        className="world"
        style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.zoom})` }}
      >
        {parts.map((part) => (
          <PartView key={part.id} part={part} zoom={view.zoom} />
        ))}
      </div>
    </main>
  );
}

function PartView({ part, zoom }: { part: Part; zoom: number }) {
  const movePart = useCircuit((s) => s.movePart);
  const def = partDef(part.type);

  const drag = (e: PointerEvent) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    startDrag(e, (dx, dy) => movePart(part.id, part.x + dx / zoom, part.y + dy / zoom));
  };

  return (
    <div
      className="part"
      data-testid={part.id}
      onPointerDown={drag}
      style={{ transform: `translate(${part.x}px, ${part.y}px)` }}
    >
      {createElement(def.tag, def.attrs)}
    </div>
  );
}
