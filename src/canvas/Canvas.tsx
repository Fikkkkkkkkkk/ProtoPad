import {
  createElement,
  type DragEvent,
  type MouseEvent,
  type PointerEvent,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { solveCircuit } from '../parts/electrical';
import { pinsOf } from '../parts/pins';
import { type PartType, partDef } from '../parts/registry';
import { WIRE_COLOR_NAMES, WIRE_COLORS } from '../parts/wireColors';
import type { Level } from '../sim/netlist';
import { type Part, type PinRef, type Point, samePin, useCircuit } from '../store/circuit';
import { useSimulation } from '../store/simulation';
import { startDrag } from './drag';
import { droppedPart, isPartDrag, PartsTray, partSize } from './PartsTray';
import { findFreeSpot } from './placement';
import { type Viewport, zoomAt } from './viewport';
import { type Draft, Wires } from './Wires';

const GRID = 20;

export function Canvas() {
  const ref = useRef<HTMLElement>(null);
  const [view, setView] = useState<Viewport>({ x: 0, y: 0, zoom: 1 });
  const [selectedId, setSelected] = useState<string | null>(null);
  const [draftWire, setDraft] = useState<Draft | null>(null);
  // Kept out of the store until release, so that a whole drag is one undo step.
  const [moved, setMoved] = useState<(Point & { id: string }) | null>(null);
  const {
    parts: savedParts,
    wires,
    addPart,
    movePart,
    addWire,
    setWireColor,
    remove,
    undo,
    redo,
  } = useCircuit();

  const parts = moved
    ? savedParts.map((p) => (p.id === moved.id ? { ...p, ...moved } : p))
    : savedParts;
  const running = useSimulation((s) => s.running);
  const controls = useSimulation((s) => s.controls);
  const levelAt = useMemo(
    () => solveCircuit({ parts: savedParts, wires }, running, controls),
    [savedParts, wires, running, controls],
  );
  // Undo can remove the item that is selected or being wired.
  const selected = [...parts, ...wires].some((item) => item.id === selectedId) ? selectedId : null;
  const selectedWire = wires.find((w) => w.id === selected);
  const draft = parts.some((p) => p.id === draftWire?.from.partId) ? draftWire : null;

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

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (target.isContentEditable || target.matches('input, textarea, select')) return;
      const key = e.key.toLowerCase();
      if (e.ctrlKey || e.metaKey) {
        if (key === 'z') e.shiftKey ? redo() : undo();
        else if (key === 'y') redo();
        else return;
        e.preventDefault();
      } else if (key === 'escape') {
        setDraft(null);
        setSelected(null);
      } else if ((key === 'delete' || key === 'backspace') && selected) {
        remove(selected);
      }
    };
    // Capturing, because some of Wokwi's elements keep key presses to themselves.
    window.addEventListener('keydown', onKeyDown, { capture: true });
    return () => window.removeEventListener('keydown', onKeyDown, { capture: true });
  }, [selected, remove, undo, redo]);

  const toWorld = (e: { clientX: number; clientY: number }): Point => {
    const rect = ref.current?.getBoundingClientRect();
    if (!rect) throw new Error('Canvas is not mounted');
    return {
      x: (e.clientX - rect.left - view.x) / view.zoom,
      y: (e.clientY - rect.top - view.y) / view.zoom,
    };
  };

  const addInFreeSpot = (type: PartType) => {
    const canvas = ref.current;
    if (!canvas) return;
    const topLeft = { x: -view.x / view.zoom, y: -view.y / view.zoom };
    const visible = {
      ...topLeft,
      width: canvas.clientWidth / view.zoom,
      height: canvas.clientHeight / view.zoom,
    };
    const occupied = parts.map(({ x, y, type }) => ({ x, y, ...partSize(type) }));
    const { x, y } = findFreeSpot(partSize(type), visible, occupied);
    addPart(type, x, y);
  };

  const dropPart = (e: DragEvent) => {
    const type = droppedPart(e);
    if (!type) return;
    e.preventDefault();
    const at = toWorld(e);
    const { width, height } = partSize(type);
    addPart(type, at.x - width / 2, at.y - height / 2);
  };

  const pressBackground = (e: PointerEvent) => {
    if (e.button !== 0) return;
    const at = toWorld(e);
    startDrag(e, {
      onMove: (dx, dy) => setView((v) => ({ ...v, x: view.x + dx, y: view.y + dy })),
      onClick: () => {
        if (draft) setDraft((d) => d && { ...d, points: [...d.points, at] });
        else setSelected(null);
      },
    });
  };

  const pressPart = (e: PointerEvent, part: Part) => {
    // While drawing a wire, a part acts as background so that wires can bend over it.
    if (e.button !== 0 || draft) return;
    e.stopPropagation();
    setSelected(part.id);
    const element = e.currentTarget.firstElementChild;
    const { grip } = partDef(part.type);
    if (grip && element instanceof HTMLElement) {
      if (isInside(e, element.shadowRoot?.querySelector(grip.area))) {
        onNextRelease(() => grip.release?.(element));
        return;
      }
      // Without a mousedown, the element does not start turning along with the drag.
      e.preventDefault();
    }
    let position: Point = part;
    startDrag(e, {
      onMove: (dx, dy) => {
        position = { x: part.x + dx / view.zoom, y: part.y + dy / view.zoom };
        setMoved({ id: part.id, ...position });
      },
      onEnd: () => {
        movePart(part.id, position.x, position.y);
        setMoved(null);
      },
    });
  };

  const clickPin = (pin: PinRef) => {
    if (!draft) {
      setSelected(null);
      setDraft({ from: pin, points: [], cursor: null });
      return;
    }
    if (!samePin(draft.from, pin)) addWire(draft.from, pin, draft.points);
    setDraft(null);
  };

  const trackCursor = (e: MouseEvent) => {
    if (!draft) return;
    const cursor = toWorld(e);
    setDraft((d) => d && { ...d, cursor });
  };

  return (
    <>
      <main
        ref={ref}
        className={draft ? 'canvas wiring' : 'canvas'}
        aria-label="Circuit canvas"
        onPointerDown={pressBackground}
        onPointerMove={trackCursor}
        onDragOver={(e) => isPartDrag(e) && e.preventDefault()}
        onDrop={dropPart}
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
            <div
              key={part.id}
              className={part.id === selected ? 'part selected' : 'part'}
              data-testid={part.id}
              onPointerDown={(e) => pressPart(e, part)}
              style={{ transform: `translate(${part.x}px, ${part.y}px)` }}
            >
              <PartArt
                id={part.id}
                type={part.type}
                level={(pin) => levelAt({ partId: part.id, pin })}
              />
            </div>
          ))}
          <Wires
            parts={parts}
            wires={wires}
            draft={draft}
            selected={selected}
            onSelect={setSelected}
          />
          {parts.map((part) => (
            <Pins key={part.id} part={part} active={draft?.from ?? null} onClick={clickPin} />
          ))}
        </div>
        {(draft || selected) && (
          <div className="canvas-bar" onPointerDown={(e) => e.stopPropagation()}>
            {draft ? (
              <>
                Click a pin to connect, or the canvas to add a bend
                <button type="button" onClick={() => setDraft(null)}>
                  Cancel
                </button>
              </>
            ) : (
              <>
                {selectedWire && (
                  <fieldset className="swatches" aria-label="Wire colour">
                    {WIRE_COLOR_NAMES.map((color) => (
                      <button
                        key={color}
                        type="button"
                        className="swatch"
                        style={{ background: WIRE_COLORS[color] }}
                        title={color}
                        aria-label={color}
                        aria-pressed={color === selectedWire.color}
                        onClick={() => setWireColor(selectedWire.id, color)}
                      />
                    ))}
                  </fieldset>
                )}
                <button type="button" onClick={() => selected && remove(selected)}>
                  Delete selected
                </button>
              </>
            )}
          </div>
        )}
      </main>
      <PartsTray onAdd={addInFreeSpot} />
    </>
  );
}

function isInside(e: PointerEvent, area: Element | null | undefined) {
  if (!area) return false;
  const { left, right, top, bottom } = area.getBoundingClientRect();
  return e.clientX >= left && e.clientX <= right && e.clientY >= top && e.clientY <= bottom;
}

function onNextRelease(callback: () => void) {
  // The element itself handles the mouseup, which comes right after the pointerup.
  window.addEventListener('pointerup', () => setTimeout(callback), { once: true });
}

interface PartArtProps {
  id: string;
  type: PartType;
  level: (pin: string) => Level;
}

function PartArt({ id, type, level }: PartArtProps) {
  const setControl = useSimulation((s) => s.setControl);
  const { tag, attrs, visual, controls } = partDef(type);
  // React adds a listener on a custom element for any event, named after the "on".
  const listeners = controls?.events.map((event) => [
    `on${event}`,
    (e: Event) => setControl(id, controls.read(e.currentTarget as HTMLElement)),
  ]);
  return createElement(tag, {
    ...attrs,
    ...visual?.(level),
    ...Object.fromEntries(listeners ?? []),
  });
}

interface PinsProps {
  part: Part;
  active: PinRef | null;
  onClick: (pin: PinRef) => void;
}

function Pins({ part, active, onClick }: PinsProps) {
  return pinsOf(part.type).map(({ name, x, y }) => {
    const ref = { partId: part.id, pin: name };
    const label = `${partDef(part.type).label} pin ${name}`;
    return (
      <button
        key={name}
        type="button"
        className={active && samePin(active, ref) ? 'pin active' : 'pin'}
        aria-label={label}
        title={label}
        data-pin={`${part.id}:${name}`}
        onPointerDown={(e) => e.stopPropagation()}
        onClick={() => onClick(ref)}
        style={{ left: part.x + x, top: part.y + y }}
      />
    );
  });
}
