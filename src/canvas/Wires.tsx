import type { PointerEvent } from 'react';
import { pinsOf } from '../parts/pins';
import { WIRE_COLORS } from '../parts/wireColors';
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
  return part && pin ? { x: part.x + pin.x, y: part.y + pin.y } : null;
}

const toPoints = (points: Point[]) => points.map((p) => `${p.x},${p.y}`).join(' ');

interface WiresProps {
  parts: Part[];
  wires: Wire[];
  draft: Draft | null;
  selected: string | null;
  onSelect: (id: string) => void;
}

export function Wires({ parts, wires, draft, selected, onSelect }: WiresProps) {
  const select = (e: PointerEvent, id: string) => {
    // While drawing, a click on a wire is a bend point, which the canvas handles.
    if (e.button !== 0 || draft) return;
    e.stopPropagation();
    onSelect(id);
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
            <polyline className="wire-outline" points={points} />
            <polyline
              className="wire-line"
              points={points}
              style={{ stroke: WIRE_COLORS[wire.color] }}
            />
          </g>
        );
      })}
      {draft && draftStart && (
        <polyline
          className="wire-line draft"
          points={toPoints([draftStart, ...draft.points, draft.cursor ?? draftStart])}
        />
      )}
    </svg>
  );
}
