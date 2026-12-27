import type { Level } from '../sim/netlist';
import { UNO_PINS } from '../sim/pins';

export interface PartDef {
  label: string;
  /** Custom element that draws the part and exposes its `pinInfo`. */
  tag: string;
  /** Attributes passed to the element. */
  attrs?: Record<string, string>;
  /** Pins that the user's program controls. Only boards have them. */
  programPins?: string[];
  /** Pins that the part holds at a fixed level while the simulation runs, where 1 is 5V. */
  supplies?: Record<string, number>;
  /** Pins joined through a resistance. */
  resistance?: [string, string];
  /** Pins joined while the part's control is on. */
  contacts?: [string, string];
  /** A resistance between two ends, whose tap follows the part's control from the first to the second. */
  divider?: { ends: [string, string]; tap: string };
  /** Events that the element sends when the user operates it, and the control value to read then. */
  controls?: Record<string, (element: HTMLElement) => number>;
  /** Selector of the area in the element that operates it, if dragging elsewhere should move the part. */
  grip?: string;
  /** Element properties that show the levels at the part's pins. */
  visual?: (level: (pin: string) => Level) => Record<string, unknown>;
}

export const PARTS = {
  uno: {
    label: 'Arduino Uno',
    tag: 'wokwi-arduino-uno',
    programPins: UNO_PINS,
    supplies: { GND: 0, '5V': 1, '3.3V': 3.3 / 5, IOREF: 1 },
    visual: (level) => ({ ledPower: level('5V') === 1, led13: (level('13') ?? 0) > 0 }),
  },
  led: {
    label: 'LED',
    tag: 'wokwi-led',
    attrs: { color: 'red' },
    visual: (level) => {
      const [anode, cathode] = [level('A'), level('C')];
      const brightness = anode === null || cathode === null ? 0 : Math.max(0, anode - cathode);
      return { value: brightness > 0, brightness };
    },
  },
  resistor: {
    label: 'Resistor',
    tag: 'wokwi-resistor',
    attrs: { value: '220' },
    resistance: ['1', '2'],
  },
  button: {
    label: 'Button',
    tag: 'wokwi-pushbutton',
    attrs: { color: 'green' },
    contacts: ['1.l', '2.l'],
    controls: { 'button-press': () => 1, 'button-release': () => 0 },
  },
  potentiometer: {
    label: 'Potentiometer',
    tag: 'wokwi-potentiometer',
    attrs: { min: '0', max: '1023' },
    divider: { ends: ['GND', 'VCC'], tap: 'SIG' },
    // The event itself is no use: keyboard input sends a second one that carries no value.
    controls: { input: (el) => Number((el as HTMLElement & { value: number }).value) / 1023 },
    grip: '#knob',
  },
} satisfies Record<string, PartDef>;

export type PartType = keyof typeof PARTS;

export const PART_TYPES = Object.keys(PARTS) as PartType[];

export const partDef = (type: PartType): PartDef => PARTS[type];
