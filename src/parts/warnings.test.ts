import { expect, test } from 'vitest';
import type { Circuit, PinRef } from '../store/circuit';
import { EXAMPLES } from '../store/examples';
import type { Controls } from './electrical';
import { PARTS, type PartType } from './registry';
import { findWarnings } from './warnings';

const ref = (text = ''): PinRef => {
  const [partId = '', pin = ''] = text.split(':');
  return { partId, pin };
};

interface Setup {
  controls?: Controls;
  /** Pins that the program holds low, in place of `levels`. Without either, nothing runs. */
  outputs?: string[] | null;
  levels?: Record<string, number>;
}

/** Finds the problems of a circuit. Part ids are their type plus an optional digit. */
function check(
  ids: string,
  wires: string[],
  { controls = {}, outputs = null, levels }: Setup = {},
) {
  const circuit: Circuit = {
    parts: ids.split(' ').map((id) => {
      const type = (id in PARTS ? id : id.replace(/\d$/, '')) as PartType;
      return { id, type, x: 0, y: 0 };
    }),
    wires: wires.map((id) => {
      const [from, to] = id.split(' ');
      return { id, from: ref(from), to: ref(to), points: [], color: 'green' };
    }),
  };
  const set = levels ?? (outputs && Object.fromEntries(outputs.map((pin) => [pin, 0])));
  return findWarnings(circuit, set && { id: 'uno', levels: set }, controls);
}
const problems = (...circuit: Parameters<typeof check>) => check(...circuit).map((w) => w.problem);

test.each(EXAMPLES.map((example) => [example.name, example] as const))(
  'the example %s has no warnings',
  (_, example) => {
    expect(findWarnings(example, null, {})).toEqual([]);
  },
);

test('an LED needs a resistor on either side', () => {
  const bare = ['uno:13 led:A', 'led:C uno:GND.1'];
  expect(check('uno led', bare)).toEqual([
    expect.objectContaining({ partId: 'led', problem: 'Red LED has no resistor' }),
  ]);
  expect(problems('uno led', ['uno:5V led:A', 'led:C uno:13'])).toHaveLength(1);
  expect(
    problems('uno led resistor', ['uno:13 resistor:1', 'resistor:2 led:A', 'led:C uno:GND.1']),
  ).toEqual([]);
  expect(
    problems('uno led resistor', ['uno:13 led:A', 'led:C resistor:1', 'resistor:2 uno:GND.1']),
  ).toEqual([]);
  // A resistor beside the LED does not protect it.
  expect(
    problems('uno led resistor', [...bare, 'uno:13 resistor:1', 'resistor:2 uno:GND.1']),
  ).toEqual(['Red LED has no resistor']);
  expect(problems('uno led', bare.slice(0, 1))).toEqual([]);
  expect(problems('led', [])).toEqual([]);
});

test('a digit has one warning for all its segments', () => {
  const segments = ['A', 'B', 'C'].map((name, i) => `uno:${i + 2} sevenSegment:${name}`);
  expect(problems('uno sevenSegment', [...segments, 'sevenSegment:COM uno:GND.1'])).toEqual([
    '7-segment digit has no resistor',
  ]);
  expect(problems('uno sevenSegment', [...segments, 'sevenSegment:COM uno:5V'])).toEqual([
    '7-segment digit cannot light up this way round',
  ]);
});

test('an LED that is the wrong way round never lights up', () => {
  const backwards = ['uno:13 resistor:1', 'resistor:2 led:C', 'led:A uno:GND.1'];
  expect(problems('uno led resistor', backwards)).toEqual([
    'Red LED cannot light up this way round',
  ]);
  const fromSupply = ['uno:5V resistor:1', 'resistor:2 led:A', 'led:C uno:13'];
  expect(problems('uno led resistor', fromSupply)).toEqual([]);
});

test('a short circuit is found, also when only a button makes it', () => {
  expect(problems('uno', ['uno:5V uno:GND.2'])).toEqual(['5V is connected straight to GND']);
  expect(problems('uno', ['uno:5V uno:3.3V'])).toEqual(['5V is connected straight to 3.3V']);
  expect(problems('mega', ['mega:5V.1 mega:IOREF'])).toEqual([]);
  const button = ['uno:5V button:1.l', 'button:2.l uno:GND.1'];
  expect(problems('uno button', button)).toEqual([]);
  expect(problems('uno button', button, { controls: { button: { pressed: 1 } } })).toHaveLength(1);
  // Everything that shares the supply would complain too, which hides the cause.
  expect(
    problems('uno servo', ['uno:5V uno:GND.1', 'uno:5V servo:V+', 'uno:GND.1 servo:GND']),
  ).toHaveLength(1);
});

test('an output must not be connected straight to a supply, but an input may', () => {
  const wires = ['uno:4 uno:GND.1'];
  expect(problems('uno', wires, { outputs: [] })).toEqual([]);
  expect(problems('uno', wires, { outputs: ['4'] })).toEqual([
    'Pin 4 is an output, but is connected straight to GND',
  ]);
});

test('a part that is in use needs power', () => {
  expect(check('uno servo', ['uno:9 servo:PWM'])).toEqual([
    {
      partId: 'servo',
      problem: 'Servo has no power',
      advice: 'Connect its V+ to 5V and its GND to GND on the board.',
    },
  ]);
  const signal = 'uno:9 servo:PWM';
  expect(check('uno servo', [signal, 'uno:5V servo:V+'])[0]?.advice).toBe(
    'Connect its GND to GND on the board.',
  );
  expect(problems('uno servo', [signal, 'uno:5V servo:V+', 'uno:GND.1 servo:GND'])).toEqual([]);
  expect(problems('uno servo', [signal, 'uno:5V servo:GND', 'uno:GND.1 servo:V+'])).toEqual([
    'Servo has its power the wrong way round',
  ]);
  expect(problems('uno servo', [])).toEqual([]);
  // Some power small sensors from a pin.
  expect(problems('uno dht22', ['uno:7 dht22:VCC', 'uno:GND.1 dht22:GND'])).toEqual([]);
  expect(problems('uno oled', ['uno:3.3V oled:3V3', 'uno:GND.1 oled:GND'])).toEqual([]);
  expect(check('pico servo', ['pico:GP9 servo:PWM'])[0]?.advice).toContain('V+ to 3V3');
});

test('a part behind an open switch may have no power', () => {
  const wires = ['uno:5V button:1.l', 'button:2.l servo:V+', 'servo:GND uno:GND.1'];
  expect(problems('uno servo button', wires)).toEqual([]);
});

test('a potentiometer works either way round, but needs both ends', () => {
  const ends = ['uno:5V potentiometer:GND', 'uno:GND.1 potentiometer:VCC'];
  expect(problems('uno potentiometer', ends)).toEqual([]);
  expect(problems('uno potentiometer', ['uno:A0 potentiometer:SIG'])).toEqual([
    'Potentiometer has no power',
  ]);
});

test('the signal of a sensor does not power it', () => {
  expect(problems('uno lightSensor', ['uno:A0 lightSensor:AO'])).toHaveLength(1);
  expect(problems('uno tiltSwitch', ['uno:2 tiltSwitch:OUT', 'uno:5V tiltSwitch:VCC'])).toEqual([
    'Tilt switch has no power',
  ]);
});

const lightWith = (board: 'uno' | 'esp32', from: string, ohms: number) =>
  findWarnings(
    {
      parts: [
        { id: 'board', type: board, x: 0, y: 0 },
        { id: 'led', type: 'led', x: 0, y: 0 },
        { id: 'resistor', type: 'resistor', x: 0, y: 0, ohms },
      ],
      wires: [
        [`board:${from}`, 'resistor:1'],
        ['resistor:2', 'led:A'],
        ['led:C', 'board:GND.1'],
      ].map(([a, b]) => ({ id: `${a}`, from: ref(a), to: ref(b), points: [], color: 'green' })),
    },
    null,
    {},
  );

test('a resistor must suit the LED and the voltage of the board', () => {
  for (const ohms of [150, 220, 1000, 10_000]) expect(lightWith('uno', '13', ohms)).toEqual([]);
  expect(lightWith('uno', '13', 47)).toEqual([
    {
      partId: 'led',
      problem: 'Red LED gets too much current',
      advice: '47 Ω lets about 64 mA through, and most LEDs take 20 mA at most. Use 220 Ω.',
    },
  ]);
  expect(lightWith('uno', '13', 1_000_000)[0]?.problem).toBe('Red LED is too dim to see');
  // With 3.3V, less resistance is enough.
  expect(lightWith('esp32', 'D4', 100)).toEqual([]);
  expect(lightWith('esp32', 'D4', 47)).toHaveLength(1);
  expect(lightWith('uno', '3.3V', 100)).toEqual([]);
});

test('a motor and the base of a transistor must not be joined straight to a pin', () => {
  expect(problems('uno dcMotor', ['uno:9 dcMotor:1', 'dcMotor:2 uno:GND.1'])).toEqual([
    'DC motor gets its power straight from a pin',
  ]);
  const switched = ['uno:5V dcMotor:1', 'dcMotor:2 transistor:C', 'transistor:E uno:GND.1'];
  expect(problems('uno dcMotor transistor', [...switched, 'uno:9 transistor:B'])).toEqual([
    'Transistor (NPN) has no resistor at its base',
  ]);
  const limited = [...switched, 'uno:9 resistor:1', 'resistor:2 transistor:B'];
  expect(problems('uno dcMotor transistor resistor', limited)).toEqual([]);
});

test('a diode the wrong way round shorts the transistor beside it', () => {
  const wires = (anode: string, cathode: string) => [
    ...['uno:5V dcMotor:1', 'dcMotor:2 transistor:C', 'transistor:E uno:GND.1'],
    ...['uno:9 resistor:1', 'resistor:2 transistor:B'],
    ...[`dcMotor:2 diode:${anode}`, `dcMotor:1 diode:${cathode}`],
  ];
  const at = (duty: number, on: string[]) =>
    problems('uno dcMotor transistor resistor diode', on, { levels: { 9: duty } });
  expect([0, 0.25, 1].flatMap((duty) => at(duty, wires('A', 'C')))).toEqual([]);
  expect(at(0.25, wires('C', 'A'))).toEqual([
    'C of the Transistor (NPN) is connected straight to 5V',
  ]);
  expect(at(1, wires('C', 'A'))).toEqual(['5V is connected straight to GND']);
});
