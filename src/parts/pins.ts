import type { ElementPin } from '@wokwi/elements';
import { type PartType, partDef } from './registry';

const cache = new Map<PartType, ElementPin[]>();

/** Pins of a part type, with positions relative to the part's origin. */
export function pinsOf(type: PartType): ElementPin[] {
  let pins = cache.get(type);
  if (!pins) {
    const { tag, attrs = {} } = partDef(type);
    const element = document.createElement(tag) as HTMLElement & { pinInfo?: ElementPin[] };
    for (const [name, value] of Object.entries(attrs)) element.setAttribute(name, value);
    if (!element.pinInfo) {
      throw new Error(`<${tag}> has no pinInfo`);
    }
    pins = element.pinInfo;
    cache.set(type, pins);
  }
  return pins;
}
