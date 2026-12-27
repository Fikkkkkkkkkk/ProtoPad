import type { ElementPin } from '@wokwi/elements';
import { ART_SCALE } from './grid';
import { type PartType, partDef } from './registry';

const cache = new Map<PartType, ElementPin[]>();

/** Pins of a part type, with positions relative to the part's origin. */
export function pinsOf(type: PartType): ElementPin[] {
  let pins = cache.get(type);
  if (!pins) {
    const { tag, attrs = {}, onGrid, isRemote } = partDef(type);
    const element = document.createElement(tag) as HTMLElement & { pinInfo?: ElementPin[] };
    for (const [name, value] of Object.entries(attrs)) element.setAttribute(name, value);
    if (!element.pinInfo && !isRemote) {
      throw new Error(`<${tag}> has no pinInfo`);
    }
    const scale = onGrid ? 1 : ART_SCALE;
    pins = (element.pinInfo ?? []).map((pin) => ({ ...pin, x: pin.x * scale, y: pin.y * scale }));
    cache.set(type, pins);
  }
  return pins;
}
