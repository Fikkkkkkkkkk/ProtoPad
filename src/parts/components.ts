import uno from '../../components/arduino-uno/definition.json';
import led from '../../components/led-5mm/definition.json';
import pushbutton from '../../components/tactile-pushbutton/definition.json';

export const PIN_TYPES = ['digital', 'analog', 'power', 'ground', 'control', 'passive'] as const;

/** All positions and lengths are in steps of the grid. */
export interface ComponentPin {
  name: string;
  type: (typeof PIN_TYPES)[number];
  x: number;
  y: number;
}

/** What a part does in a circuit. */
export type Electrical =
  | { model: 'board'; board: string; supplies: Record<string, number> }
  | { model: 'led'; anode: string; cathode: string }
  | { model: 'switch'; joins: [string, string] };

/** The contents of a component's `definition.json`. */
export interface ComponentDefinition {
  name: string;
  category: string;
  size: { width: number; height: number };
  pins: ComponentPin[];
  electrical: Electrical;
  /** Small lights on a board, each shining along with a pin. */
  lamps?: { pin: string; x: number; y: number; width: number; height: number; color: string }[];
  /** Where the light of a lamp comes from. */
  light?: { x: number; y: number; radius: number };
  /** Colours that the part comes in. */
  tints?: Record<string, string>;
}

/** Checks what TypeScript cannot see in a JSON file. */
export function checkDefinition(definition: unknown): ComponentDefinition {
  const checked = definition as ComponentDefinition;
  const { name, size, pins, electrical, lamps = [] } = checked;
  const fail = (problem: string) => {
    throw new Error(`Component ${name}: ${problem}`);
  };
  const names = new Set(pins.map((pin) => pin.name));
  if (names.size !== pins.length) fail('two pins have the same name');
  for (const pin of pins) {
    if (!PIN_TYPES.includes(pin.type)) fail(`pin ${pin.name} has unknown type ${pin.type}`);
    if (!Number.isInteger(pin.x) || !Number.isInteger(pin.y))
      fail(`pin ${pin.name} is off the grid`);
    if (pin.x < 0 || pin.y < 0 || pin.x > size.width || pin.y > size.height) {
      fail(`pin ${pin.name} is outside the drawing`);
    }
  }
  const used = lamps.map((lamp) => lamp.pin);
  if (electrical.model === 'led') used.push(electrical.anode, electrical.cathode);
  else if (electrical.model === 'switch') used.push(...electrical.joins);
  else if (electrical.model !== 'board') fail('unknown electrical model');
  for (const pin of used) if (!names.has(pin)) fail(`there is no pin ${pin}`);
  return checked;
}

/** By the name of their folder in `components/`. */
export const COMPONENTS = {
  'arduino-uno': checkDefinition(uno),
  'led-5mm': checkDefinition(led),
  'tactile-pushbutton': checkDefinition(pushbutton),
};

export type ComponentId = keyof typeof COMPONENTS;

/** The custom element that draws a component. */
export const tagOf = (id: ComponentId) => `protopad-${id}`;
