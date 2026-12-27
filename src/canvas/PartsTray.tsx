import { createElement, type DragEvent, useLayoutEffect, useRef, useState } from 'react';
import { ART_SCALE } from '../parts/grid';
import { CATEGORIES, PART_TYPES, PARTS, type PartType, partDef } from '../parts/registry';
import { PART_TYPE } from './PartCard';
import type { Size } from './placement';

const DRAG_TYPE = 'application/x-protopad-part';
const PREVIEW = { width: 68, height: 48 };

const sizes = new Map<PartType, Size>();

/** Size of a part on the canvas, measured from its preview. */
export const partSize = (type: PartType): Size => sizes.get(type) ?? { width: 0, height: 0 };

export const isPartDrag = (e: DragEvent) => e.dataTransfer.types.includes(DRAG_TYPE);

/** The part being dropped, or null if something else is. */
export function droppedPart(e: DragEvent): PartType | null {
  const type = e.dataTransfer.getData(DRAG_TYPE);
  return Object.hasOwn(PARTS, type) ? (type as PartType) : null;
}

export function PartsTray({ onAdd }: { onAdd: (type: PartType) => void }) {
  const [isOpen, setOpen] = useState(true);

  return (
    <aside className={isOpen ? 'tray' : 'tray closed'} aria-label="Parts">
      <button
        type="button"
        className="tray-toggle"
        aria-expanded={isOpen}
        onClick={() => setOpen(!isOpen)}
      >
        {isOpen ? 'Hide parts' : 'Parts'}
      </button>
      {/* Stays mounted while closed, because the previews provide the part sizes. */}
      <div className="tray-body" hidden={!isOpen}>
        {CATEGORIES.map((category) => (
          <section key={category} aria-label={category}>
            <h2>{category}</h2>
            <div className="tray-items">
              {PART_TYPES.filter((type) => partDef(type).category === category).map((type) => (
                <button
                  key={type}
                  type="button"
                  className="tray-item"
                  {...{ [PART_TYPE]: type }}
                  aria-label={`Add ${partDef(type).label}`}
                  draggable
                  onDragStart={(e) => {
                    e.dataTransfer.setData(DRAG_TYPE, type);
                    e.dataTransfer.effectAllowed = 'copy';
                  }}
                  onClick={() => onAdd(type)}
                >
                  <Preview type={type} />
                  {partDef(type).label}
                </button>
              ))}
            </div>
          </section>
        ))}
      </div>
    </aside>
  );
}

function Preview({ type }: { type: PartType }) {
  const art = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0);
  const { tag, attrs, onGrid } = partDef(type);

  useLayoutEffect(() => {
    const el = art.current;
    if (!el) return;
    // Wokwi's elements draw themselves a moment after they are added.
    const observer = new ResizeObserver(() => {
      const { offsetWidth: width, offsetHeight: height } = el;
      if (width === 0 || height === 0) return;
      sizes.set(type, { width, height });
      setScale(Math.min(1, PREVIEW.width / width, PREVIEW.height / height));
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [type]);

  return (
    <span className="preview" style={PREVIEW} inert>
      <div
        ref={art}
        className="preview-art"
        style={{ transform: `translate(-50%, -50%) scale(${scale})` }}
      >
        {createElement(tag, { ...attrs, style: onGrid ? undefined : { zoom: ART_SCALE } })}
      </div>
    </span>
  );
}
