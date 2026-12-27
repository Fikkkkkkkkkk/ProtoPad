export interface PartDef {
  label: string;
  /** Custom element that draws the part and exposes its `pinInfo`. */
  tag: string;
  /** Attributes passed to the element. */
  attrs?: Record<string, string>;
}

export const PARTS = {
  uno: { label: 'Arduino Uno', tag: 'wokwi-arduino-uno' },
  led: { label: 'LED', tag: 'wokwi-led', attrs: { color: 'red' } },
  resistor: { label: 'Resistor', tag: 'wokwi-resistor', attrs: { value: '220' } },
  button: { label: 'Button', tag: 'wokwi-pushbutton', attrs: { color: 'green' } },
} satisfies Record<string, PartDef>;

export type PartType = keyof typeof PARTS;

export const PART_TYPES = Object.keys(PARTS) as PartType[];

export const partDef = (type: PartType): PartDef => PARTS[type];
