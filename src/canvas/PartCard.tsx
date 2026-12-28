import { useEffect, useState } from 'react';
import { DESCRIPTIONS } from '../parts/descriptions';
import { PARTS, type PartType, partDef } from '../parts/registry';
import type { Point } from '../store/circuit';

/** Attribute with the type of the part that an element shows. */
export const PART_TYPE = 'data-part-type';
/** Attribute with its name, for one that differs from others of its type. */
export const PART_LABEL = 'data-part-label';

const DELAY_MS = 500;
const WIDTH = 264;
/** Room for the longest description. */
const HEIGHT = 170;
const GAP = 14;

/** A card about the part that the pointer rests on, on the canvas or in the tray. */
export function PartCard({ isBlocked }: { isBlocked: boolean }) {
  const [shown, setShown] = useState<{ type: PartType; label: string; at: Point } | null>(null);

  useEffect(() => {
    if (isBlocked) return;
    let over: Element | null = null;
    let pointer = { x: 0, y: 0 };
    let timer = 0;
    const hide = () => {
      clearTimeout(timer);
      setShown(null);
    };
    const onOver = (e: PointerEvent) => {
      const element = e.target instanceof Element ? e.target.closest(`[${PART_TYPE}]`) : null;
      if (element === over) return;
      over = element;
      hide();
      const type = element?.getAttribute(PART_TYPE);
      if (!type || !Object.hasOwn(PARTS, type) || e.pointerType === 'touch') return;
      const show = () => {
        const known = type as PartType;
        const label = element?.getAttribute(PART_LABEL) ?? partDef(known).label;
        setShown({ type: known, label, at: pointer });
      };
      timer = window.setTimeout(show, DELAY_MS);
    };
    const onMove = (e: PointerEvent) => {
      pointer = { x: e.clientX, y: e.clientY };
    };
    const onLeave = () => {
      over = null;
      hide();
    };
    // After a press it stays away until the pointer comes back, so that it never covers what the user does.
    const hiding = ['pointerdown', 'wheel', 'keydown', 'dragstart', 'blur'];
    window.addEventListener('pointerover', onOver);
    window.addEventListener('pointermove', onMove);
    document.documentElement.addEventListener('pointerleave', onLeave);
    for (const event of hiding) window.addEventListener(event, hide, { capture: true });
    return () => {
      hide();
      window.removeEventListener('pointerover', onOver);
      window.removeEventListener('pointermove', onMove);
      document.documentElement.removeEventListener('pointerleave', onLeave);
      for (const event of hiding) window.removeEventListener(event, hide, { capture: true });
    };
  }, [isBlocked]);

  if (!shown) return null;
  const { type, label, at } = shown;
  const { about, tip } = DESCRIPTIONS[type];
  const isLeft = at.x + GAP + WIDTH > window.innerWidth;
  const isAbove = at.y + GAP + HEIGHT > window.innerHeight;
  return (
    <div
      className="part-card"
      role="tooltip"
      style={{
        width: WIDTH,
        left: isLeft ? at.x - GAP - WIDTH : at.x + GAP,
        ...(isAbove ? { bottom: window.innerHeight - at.y + GAP } : { top: at.y + GAP }),
      }}
    >
      <strong>{label}</strong>
      <p>{about}</p>
      <p className="tip">{tip}</p>
    </div>
  );
}
