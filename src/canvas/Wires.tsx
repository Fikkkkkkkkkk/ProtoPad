import type { PointerEvent } from 'react';
import { pinsOf } from '../parts/pins';
import { toWorldPoint } from '../parts/plugging';
import { WIRE_COLORS, wireEdge } from '../parts/wireColors';
import type { Part, PinRef, Point, Wire } from '../store/circuit';

/** A wire being drawn: its first pin, the bends so far, and the pointer position. */
export interface Draft {
  from: PinRef;
  points: Point[];
  cursor: Point | null;
}

function pinPosition(parts: Part[], ref: PinRef): Point | null {
  const part = parts.find((p) => p.id === ref.partId);
  const pin = part && pinsOf(part.type).find((p) => p.name === ref.pin);
  return part && pin ? toWorldPoint(part, pin) : null;
}

const toPoints = (points: Point[]) => points.map((p) => `${p.x},${p.y}`).join(' ');

/** Segments shorter than this, on screen, are too cramped for a handle in the middle. */
const MIN_SEGMENT = 30;

interface WiresProps {
  parts: Part[];
  wires: Wire[];
  draft: Draft | null;
  selected: string | null;
  zoom: number;
  onSelect: (id: string) => void;
  /** Drags the bend at an index of the given points. */
  onDragBend: (e: PointerEvent, id: string, points: Point[], index: number) => void;
  onBend: (id: string, points: Point[]) => void;
}

export function Wires({
  parts,
  wires,
  draft,
  selected,
  zoom,
  onSelect,
  onDragBend,
  onBend,
}: WiresProps) {
  const select = (e: PointerEvent, id: string) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    onSelect(id);
  };
  const selectedWire = wires.find((w) => w.id === selected);
  const handles = () => {
    const from = selectedWire && pinPosition(parts, selectedWire.from);
    const to = selectedWire && pinPosition(parts, selectedWire.to);
    if (!from || !to) return null;
    const { id, points } = selectedWire;
    const corners = [from, ...points, to];
    // Handles keep their size on screen.
    const size = { r: 5 / zoom, strokeWidth: 2 / zoom };
    return (
      <>
        {corners.slice(1).map((end, i) => {
          const start = corners[i] ?? end;
          if (Math.hypot(end.x - start.x, end.y - start.y) * zoom < MIN_SEGMENT) return null;
          const middle = { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 };
          return (
            <circle
              // biome-ignore lint/suspicious/noArrayIndexKey: a segment has no identity but its place
              key={`segment ${i}`}
              className="bend new"
              data-testid="new-bend"
              cx={middle.x}
              cy={middle.y}
              {...size}
              onPointerDown={(e) => onDragBend(e, id, points.toSpliced(i, 0, middle), i)}
            />
          );
        })}
        {points.map((point, i) => (
          // biome-ignore lint/a11y/noStaticElementInteractions: a handle for the mouse, like the wire itself
          <circle
            // biome-ignore lint/suspicious/noArrayIndexKey: a bend has no identity but its place
            key={`bend ${i}`}
            className="bend"
            data-testid="bend"
            cx={point.x}
            cy={point.y}
            {...size}
            onPointerDown={(e) => onDragBend(e, id, points, i)}
            onDoubleClick={() => onBend(id, points.toSpliced(i, 1))}
          />
        ))}
      </>
    );
  };
  const draftStart = draft && pinPosition(parts, draft.from);

  return (
    <svg className="wires" aria-hidden="true">
      {wires.map((wire) => {
        const from = pinPosition(parts, wire.from);
        const to = pinPosition(parts, wire.to);
        if (!from || !to) return null;
        const points = toPoints([from, ...wire.points, to]);
        return (
          <g
            key={wire.id}
            className={wire.id === selected ? 'wire selected' : 'wire'}
            data-testid="wire"
            onPointerDown={(e) => select(e, wire.id)}
          >
            <polyline className="wire-hit" points={points} />
            <polyline
              className="wire-outline"
              points={points}
              style={{ stroke: wireEdge(wire.color) }}
            />
            <polyline
              className="wire-line"
              points={points}
              style={{ stroke: WIRE_COLORS[wire.color] }}
            />
          </g>
        );
      })}
      {handles()}
      {draft && draftStart && (
        <polyline
          className="wire-line draft"
          points={toPoints([draftStart, ...draft.points, draft.cursor ?? draftStart])}
        />
      )}
    </svg>
  );
}
