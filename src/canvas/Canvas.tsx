import {
  createElement,
  type DragEvent,
  type MouseEvent,
  memo,
  type PointerEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { solveCircuit } from '../parts/electrical';
import { ART_SCALE, GRID, toGrid } from '../parts/grid';
import { pinsOf } from '../parts/pins';
import { partsOn, snap, toWorldPoint } from '../parts/plugging';
import { boardOf, labelOf, type PartType, partDef } from '../parts/registry';
import { findWarnings } from '../parts/warnings';
import { WIRE_COLOR_NAMES, WIRE_COLORS } from '../parts/wireColors';
import type { DeviceState } from '../sim/devices';
import { type Level, pinGroup } from '../sim/netlist';
import {
  type Part,
  type PinRef,
  type Placement,
  type Point,
  samePin,
  useCircuit,
} from '../store/circuit';
import { useSimulation } from '../store/simulation';
import { CardFiles } from './CardFiles';
import { startDrag } from './drag';
import { type Meter, Multimeter } from './Multimeter';
import { PART_LABEL, PART_TYPE, PartCard } from './PartCard';
import { droppedPart, isPartDrag, PartsTray, partSize } from './PartsTray';
import { boundsOf, findFreeSpot, quarterTurn, unionOf } from './placement';
import { Resistance } from './Resistance';
import { Settings } from './Settings';
import { fitTo, type Viewport, zoomAt } from './viewport';
import { WarningList } from './WarningList';
import { type Draft, Wires } from './Wires';

export function Canvas() {
  const ref = useRef<HTMLElement>(null);
  const [view, setView] = useState<Viewport>({ x: 0, y: 0, zoom: 1 });
  const [selectedId, setSelected] = useState<string | null>(null);
  const [draftWire, setDraft] = useState<Draft | null>(null);
  const [meter, setMeter] = useState<Meter | null>(null);
  // Kept out of the store until release, so that a whole drag is one undo step.
  const [moved, setMoved] = useState<Record<string, Placement> | null>(null);
  const [bent, setBent] = useState<{ id: string; points: Point[] } | null>(null);
  const {
    parts: savedParts,
    wires: savedWires,
    addPart,
    placeParts,
    addWire,
    setWireColor,
    bendWire,
    remove,
    undo,
    redo,
    revision,
  } = useCircuit();

  const parts = moved
    ? savedParts.map((p) => (p.id in moved ? { ...p, ...moved[p.id] } : p))
    : savedParts;
  const wires = bent
    ? savedWires.map((w) => (w.id === bent.id ? { ...w, points: bent.points } : w))
    : savedWires;
  const running = useSimulation((s) => s.running);
  const controls = useSimulation((s) => s.controls);
  const devices = useSimulation((s) => s.devices);
  const { levelAt, ohmsAt } = useMemo(
    () => solveCircuit({ parts: savedParts, wires: savedWires }, running, controls),
    [savedParts, savedWires, running, controls],
  );
  // Only outputs count, and not their levels, which change all the time.
  const outputs = running && Object.keys(running.levels).join(' ');
  const runningId = running?.id;
  const warnings = useMemo(() => {
    const levels = Object.fromEntries((outputs || '').split(' ').map((pin) => [pin, 0]));
    const board = runningId === undefined ? null : { id: runningId, levels };
    return findWarnings({ parts: savedParts, wires: savedWires }, board, controls);
  }, [savedParts, savedWires, outputs, runningId, controls]);
  // Undo can remove the item that is selected or being wired.
  const selected = [...parts, ...wires].some((item) => item.id === selectedId) ? selectedId : null;
  const selectedPart = savedParts.find((p) => p.id === selected);
  const canTurn = selectedPart !== undefined && !partDef(selectedPart.type).holes;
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

  // Another project may have its parts anywhere, so bring them into view.
  useEffect(() => {
    const el = ref.current;
    if (!el || revision === 0) return;
    const { parts } = useCircuit.getState();
    const area = unionOf(parts.map((part) => boundsOf(part, partSize(part.type))));
    const screen = { width: el.clientWidth, height: el.clientHeight };
    setView(area ? fitTo(area, screen) : { x: 0, y: 0, zoom: 1 });
    setSelected(null);
    setDraft(null);
    setMeter(null);
  }, [revision]);

  const toggleMeter = () => {
    setDraft(null);
    setMeter(meter ? null : { red: null, black: groundOf(savedParts), moving: 'red' });
  };

  const clickPin = (pin: PinRef) => {
    if (meter) {
      // Black mostly stays at ground, so red is the next one again.
      const next = { ...meter, [meter.moving]: pin };
      setMeter({ ...next, moving: next.black ? 'red' : 'black' });
      return;
    }
    if (!draft) {
      setSelected(null);
      setDraft({ from: pin, points: [], cursor: null });
      return;
    }
    if (!samePin(draft.from, pin)) addWire(draft.from, pin, draft.points);
    setDraft(null);
  };

  /** Selects a part, and moves the canvas if it is out of view. */
  const showPart = (id: string) => {
    const part = savedParts.find((p) => p.id === id);
    const canvas = ref.current;
    if (!part || !canvas) return;
    setDraft(null);
    setSelected(id);
    const { width, height, ...at } = boundsOf(part, partSize(part.type));
    const x = (at.x + width / 2) * view.zoom;
    const y = (at.y + height / 2) * view.zoom;
    const { clientWidth, clientHeight } = canvas;
    const isVisible =
      x + view.x > 0 && x + view.x < clientWidth && y + view.y > 0 && y + view.y < clientHeight;
    if (!isVisible) setView({ ...view, x: clientWidth / 2 - x, y: clientHeight / 2 - y });
  };

  const turnSelected = () => {
    if (!selectedPart || !canTurn) return;
    const turned = quarterTurn(selectedPart, partSize(selectedPart.type));
    const { x, y } = snap({ ...selectedPart, ...turned }, savedParts);
    placeParts({ [selectedPart.id]: { ...turned, x, y } });
  };

  // The latest handlers, for listeners that should not be replaced on every render.
  const latest = useRef({ turnSelected, clickPin, toggleMeter });
  useEffect(() => {
    latest.current = { turnSelected, clickPin, toggleMeter };
  });
  const onPinClick = useCallback((pin: PinRef) => latest.current.clickPin(pin), []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (target.isContentEditable || target.closest('input, textarea, select, dialog')) return;
      const key = e.key.toLowerCase();
      if (e.ctrlKey || e.metaKey) {
        if (key === 'z') e.shiftKey ? redo() : undo();
        else if (key === 'y') redo();
        else return;
        e.preventDefault();
      } else if (key === 'r') {
        latest.current.turnSelected();
      } else if (key === 'm') {
        latest.current.toggleMeter();
      } else if (key === 'escape') {
        setMeter(null);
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
    const occupied = parts.map((part) => boundsOf(part, partSize(part.type)));
    const spot = findFreeSpot(partSize(type), visible, occupied);
    const { x, y } = snap({ type, ...spot }, []);
    addPart(type, x, y);
  };

  const dropPart = (e: DragEvent) => {
    const type = droppedPart(e);
    if (!type) return;
    e.preventDefault();
    const at = toWorld(e);
    const { width, height } = partSize(type);
    const dropped = { type, x: at.x - width / 2, y: at.y - height / 2 };
    const { x, y } = snap(dropped, savedParts);
    addPart(type, x, y);
  };

  const pressBackground = (e: PointerEvent) => {
    if (e.button !== 0) return;
    const { x, y } = toWorld(e);
    const at = { x: toGrid(x), y: toGrid(y) };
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
      const areas = element.shadowRoot?.querySelectorAll(grip.area) ?? [];
      if ([...areas].some((area) => isInside(e, area))) {
        onNextRelease(() => grip.release?.(element));
        return;
      }
      // Without a mousedown, the element does not start turning along with the drag.
      e.preventDefault();
    }
    // Parts that are plugged into a breadboard move along with it.
    const carried = partDef(part.type).holes ? partsOn(part.id, savedParts) : new Set<string>();
    const others = savedParts.filter((p) => carried.has(p.id));
    let placements: Record<string, Placement> = {};
    startDrag(e, {
      onMove: (dx, dy) => {
        const dragged = { ...part, x: part.x + dx / view.zoom, y: part.y + dy / view.zoom };
        const { x, y } = snap(dragged, savedParts);
        placements = { [part.id]: { x, y } };
        for (const other of others) {
          placements[other.id] = { x: other.x + x - part.x, y: other.y + y - part.y };
        }
        setMoved(placements);
      },
      onEnd: () => {
        placeParts(placements);
        setMoved(null);
      },
    });
  };

  const dragBend = (e: PointerEvent, id: string, points: Point[], index: number) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    const start = points[index];
    if (!start) return;
    let next = points;
    startDrag(e, {
      onMove: (dx, dy) => {
        next = points.with(index, {
          x: toGrid(start.x + dx / view.zoom),
          y: toGrid(start.y + dy / view.zoom),
        });
        setBent({ id, points: next });
      },
      onEnd: () => {
        bendWire(id, next);
        setBent(null);
      },
    });
  };

  const trackCursor = (e: MouseEvent) => {
    if (!draft) return;
    const cursor = toWorld(e);
    setDraft((d) => d && { ...d, cursor });
  };

  const drawPart = (part: Part) => (
    <div
      key={part.id}
      className={part.id === selected ? 'part selected' : 'part'}
      data-testid={part.id}
      {...{ [PART_TYPE]: part.type, [PART_LABEL]: labelOf(part) }}
      onPointerDown={(e) => pressPart(e, part)}
      style={{ transform: `translate(${part.x}px, ${part.y}px) rotate(${part.rotation ?? 0}deg)` }}
    >
      <PartArt
        part={part}
        level={(pin) => levelAt({ partId: part.id, pin })}
        ohms={(pin) => ohmsAt({ partId: part.id, pin })}
        device={devices[part.id]}
      />
    </div>
  );
  const drawPins = (part: Part) => (
    <Pins
      key={`${part.id} pins`}
      part={part}
      active={draft?.from.partId === part.id ? draft.from : null}
      onClick={onPinClick}
    />
  );
  const boards = parts.filter((p) => partDef(p.type).holes);
  const others = parts.filter((p) => !partDef(p.type).holes);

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
          // Every fifth step has a brighter dot. Each is in the middle of its tile.
          backgroundPosition: [5, 1]
            .map((n) => (n * GRID * view.zoom) / 2)
            .map((half) => `${view.x - half}px ${view.y - half}px`)
            .join(),
          backgroundSize: [5, 1]
            .map((n) => `${n * GRID * view.zoom}px ${n * GRID * view.zoom}px`)
            .join(),
        }}
      >
        <div
          // Parts of another project start untouched, even where they have the same id.
          key={revision}
          className="world"
          style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.zoom})` }}
        >
          {/* Holes come first, so that a plugged part covers them and can still be operated. */}
          {boards.map(drawPart)}
          {boards.map(drawPins)}
          {others.map(drawPart)}
          <Wires
            parts={parts}
            wires={wires}
            draft={draft}
            selected={selected}
            zoom={view.zoom}
            onSelect={setSelected}
            onDragBend={dragBend}
            onBend={bendWire}
          />
          {others.map(drawPins)}
          {(['black', 'red'] as const).map((probe) => {
            const at = positionOf(meter?.[probe] ?? null, parts);
            return (
              at && <i key={probe} className={`probe ${probe}`} style={{ left: at.x, top: at.y }} />
            );
          })}
        </div>
        <Multimeter
          meter={meter}
          onToggle={toggleMeter}
          onMove={(moving) => setMeter((m) => m && { ...m, moving })}
        />
        <WarningList warnings={warnings} isRunning={running !== null} onSelect={showPart} />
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
                  <span className="bend-hint">
                    {selectedWire.points.length === 0
                      ? 'Drag a dot to bend'
                      : 'Drag a dot to bend, double-click to remove'}
                  </span>
                )}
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
                {selectedPart && <Settings key={selectedPart.id} part={selectedPart} />}
                {selectedPart && <Resistance key={`${selectedPart.id} ohms`} part={selectedPart} />}
                {selectedPart && partDef(selectedPart.type).device?.hasFiles && (
                  <CardFiles key={`${selectedPart.id} files`} partId={selectedPart.id} />
                )}
                {canTurn && (
                  <button type="button" title="Rotate (R)" onClick={turnSelected}>
                    Rotate
                  </button>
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
      <PartCard isBlocked={draft !== null || moved !== null} />
    </>
  );
}

/** The pin that people measure from: ground of the board that runs the program. */
function groundOf(parts: Part[]): PinRef | null {
  const board = boardOf(parts);
  if (!board) return null;
  const { supplies = {} } = partDef(board.type);
  const pin = pinsOf(board.type).find(({ name }) => supplies[pinGroup(name)] === 0);
  return pin ? { partId: board.id, pin: pin.name } : null;
}

function positionOf(ref: PinRef | null, parts: Part[]): Point | null {
  const part = parts.find((p) => p.id === ref?.partId);
  const pin = part && pinsOf(part.type).find(({ name }) => name === ref?.pin);
  return pin ? toWorldPoint(part, pin) : null;
}

function isInside(e: PointerEvent, area: Element) {
  const { left, right, top, bottom } = area.getBoundingClientRect();
  return e.clientX >= left && e.clientX <= right && e.clientY >= top && e.clientY <= bottom;
}

function onNextRelease(callback: () => void) {
  // The element itself handles the mouseup, which comes right after the pointerup.
  window.addEventListener('pointerup', () => setTimeout(callback), { once: true });
}

interface PartArtProps {
  part: Part;
  level: (pin: string) => Level;
  ohms: (pin: string) => number;
  device: DeviceState | undefined;
}

function PartArt({ part, level, ohms, device }: PartArtProps) {
  const { id, type } = part;
  const setControl = useSimulation((s) => s.setControl);
  const { tag, onGrid, attrs, resistance, visual, draw, controls } = partDef(type);
  const element = useRef<HTMLElement>(null);
  useEffect(() => {
    if (element.current) draw?.(element.current, device);
  }, [draw, device]);
  // React adds a listener on a custom element for any event, named after the "on".
  const listeners = controls?.events.map((event) => [
    `on${event}`,
    (e: Event) => setControl(id, controls.read(e.currentTarget as HTMLElement, e)),
  ]);
  return createElement(tag, {
    ref: element,
    ...attrs,
    ...(part.ohms === undefined ? {} : resistance?.attrs(part.ohms)),
    style: onGrid ? undefined : { zoom: ART_SCALE },
    ...visual?.(level, device, ohms),
    ...Object.fromEntries(listeners ?? []),
  });
}

interface PinsProps {
  part: Part;
  active: PinRef | null;
  onClick: (pin: PinRef) => void;
}

/** Remembered, because a breadboard has hundreds of pins and the canvas is redrawn for every signal. */
const Pins = memo(function Pins({ part, active, onClick }: PinsProps) {
  return pinsOf(part.type).map(({ name, ...position }) => {
    const { x, y } = toWorldPoint(part, position);
    const ref = { partId: part.id, pin: name };
    const label = `${labelOf(part)} pin ${name}`;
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
        style={{ left: x, top: y }}
      />
    );
  });
});
