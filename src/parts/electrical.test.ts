import { expect, test } from 'vitest';
import type { Circuit, PinRef } from '../store/circuit';
import { boardInputs, type Controls, deviceWiring, solveCircuit } from './electrical';
import { PART_TYPES, type PartType, partDef } from './registry';

const ref = (text: string): PinRef => {
  const [partId = '', pin = ''] = text.split(':');
  return { partId, pin };
};

const typeOf = (id: string) =>
  PART_TYPES.find((t) => t === id) ?? (id.replace(/\d/, '') as PartType);

/** Part ids are their type plus an optional digit. Wires are written as 'uno:13 led:A'. */
function circuit(ids: string[], connections: string[]): Circuit {
  return {
    parts: ids.map((id) => ({ id, type: typeOf(id), x: 0, y: 0 })),
    wires: connections.map((text) => {
      const [from = '', to = ''] = text.split(' ');
      return { id: text, from: ref(from), to: ref(to), points: [], color: 'green' };
    }),
  };
}

function light(on: Circuit, levels: Record<string, number> | null, controls: Controls = {}) {
  const { levelAt, ohmsAt } = solveCircuit(on, levels && { id: 'uno', levels }, controls);
  return partDef('led').visual?.(
    (pin) => levelAt({ partId: 'led', pin }),
    undefined,
    (pin) => ohmsAt({ partId: 'led', pin }),
  ).brightness;
}

function brightness(
  ids: string[],
  connections: string[],
  levels: Record<string, number> | null,
  controls: Controls = {},
) {
  return light(circuit(ids, connections), levels, controls);
}

const SERIES = ['uno:13 resistor:1', 'resistor:2 led:A', 'led:C uno:GND.1'];
const PARTS = ['uno', 'led', 'resistor'];

test('an LED behind a resistor follows its pin', () => {
  expect(brightness(PARTS, SERIES, { '13': 1 })).toBe(1);
  expect(brightness(PARTS, SERIES, { '13': 0.25 })).toBe(0.25);
  expect(brightness(PARTS, SERIES, { '13': 0 })).toBe(0);
});

test('an LED stays dark when stopped, unwired, half wired or on an input pin', () => {
  expect(brightness(PARTS, SERIES, null)).toBe(0);
  expect(brightness(PARTS, [], { '13': 1 })).toBe(0);
  expect(brightness(PARTS, SERIES.slice(0, 2), { '13': 1 })).toBe(0);
  expect(brightness(PARTS, SERIES, {})).toBe(0);
});

test('an LED only conducts forwards', () => {
  expect(brightness(['uno', 'led'], ['uno:13 led:C', 'led:A uno:GND.1'], { '13': 1 })).toBe(0);
  expect(brightness(['uno', 'led'], ['uno:13 led:C', 'led:A uno:5V'], { '13': 0 })).toBe(1);
});

test('pins with the same prefix are joined inside a part', () => {
  const viaGround = ['uno:13 led:A', 'led:C uno:GND.2'];
  expect(brightness(['uno', 'led'], viaGround, { '13': 1 })).toBe(1);
  const viaButton = ['uno:13 button:1.l', 'button:1.r led:A', 'led:C uno:GND.1'];
  expect(brightness(['uno', 'led', 'button'], viaButton, { '13': 1 })).toBe(1);
  const acrossOpenButton = ['uno:13 button:1.l', 'button:2.l led:A', 'led:C uno:GND.1'];
  expect(brightness(['uno', 'led', 'button'], acrossOpenButton, { '13': 1 })).toBe(0);
  expect(
    brightness(['uno', 'led', 'button'], acrossOpenButton, { '13': 1 }, { button: { pressed: 1 } }),
  ).toBe(1);
});

test('a direct connection wins over a resistor', () => {
  const pulledDown = [
    'uno:13 led:A',
    'led:A resistor:1',
    'resistor:2 uno:GND.1',
    'led:C uno:GND.2',
  ];
  expect(brightness(PARTS, pulledDown, { '13': 1 })).toBe(1);
});

test('a short between any number of outputs has no level', () => {
  const shorted = ['uno:13 led:A', 'uno:12 led:A', 'uno:11 led:A', 'led:C uno:GND.1'];
  expect(brightness(['uno', 'led'], shorted, { '11': 1, '12': 0, '13': 1 })).toBe(0);
  expect(brightness(['uno', 'led'], shorted, { '11': 1, '12': 1, '13': 1 })).toBe(1);
});

test('a button pulls an input to ground while pressed, and leaves it floating otherwise', () => {
  const button = circuit(['uno', 'button'], ['uno:2 button:1.l', 'button:2.r uno:GND.1']);
  const running = { id: 'uno', levels: { '13': 1 } };
  expect(boardInputs(button, running, {})).toEqual({});
  expect(boardInputs(button, running, { button: { pressed: 1 } })).toEqual({ '2': 0 });
});

test('a pull-down resistor holds an input low until the button connects 5V', () => {
  const pulledDown = circuit(
    ['uno', 'button', 'resistor'],
    ['uno:5V button:1.l', 'button:2.l uno:2', 'uno:2 resistor:1', 'resistor:2 uno:GND.1'],
  );
  const running = { id: 'uno', levels: {} };
  expect(boardInputs(pulledDown, running, {})).toEqual({ '2': 0 });
  expect(boardInputs(pulledDown, running, { button: { pressed: 1 } })).toEqual({ '2': 1 });
});

test('an output reaches an input that is wired to it, but is not its own input', () => {
  const loop = circuit(['uno'], ['uno:13 uno:2']);
  expect(boardInputs(loop, { id: 'uno', levels: { '13': 1 } }, {})).toEqual({ '2': 1 });
  expect(boardInputs(loop, { id: 'uno', levels: { '13': 0.2 } }, {})).toEqual({ '2': 0.2 });
});

test('pin 3 is not connected to 3.3V', () => {
  const running = { id: 'uno', levels: {} };
  expect(boardInputs(circuit(['uno'], []), running, {})).toEqual({});
  const viaPin3 = ['uno:3 led:A', 'led:C uno:GND.1'];
  expect(brightness(['uno', 'led'], viaPin3, { '3': 0 })).toBe(0);
  expect(brightness(['uno', 'led'], viaPin3, { '3': 0.5 })).toBe(0.5);
  const via3V3 = ['uno:3.3V led:A', 'led:C uno:GND.1'];
  expect(brightness(['uno', 'led'], via3V3, { '3': 0 })).toBeCloseTo(0.66);
});

const POT = ['uno', 'potentiometer'];
const potInputs = (connections: string[], position: number, levels = {}) =>
  boardInputs(circuit(POT, connections), { id: 'uno', levels }, { potentiometer: { position } });
const SIGNAL = 'potentiometer:SIG uno:A0';

test('a potentiometer divides the voltage between its ends', () => {
  const wired = ['potentiometer:GND uno:GND.1', 'potentiometer:VCC uno:5V', SIGNAL];
  expect(potInputs(wired, 0)).toEqual({ A0: 0 });
  expect(potInputs(wired, 0.3)).toEqual({ A0: 0.3 });
  expect(potInputs(wired, 1)).toEqual({ A0: 1 });
  const reversed = ['potentiometer:GND uno:5V', 'potentiometer:VCC uno:GND.1', SIGNAL];
  expect(potInputs(reversed, 0.3)).toEqual({ A0: 0.7 });
  const from3V3 = ['potentiometer:GND uno:GND.1', 'potentiometer:VCC uno:3.3V', SIGNAL];
  expect(potInputs(from3V3, 0.5).A0).toBeCloseTo(0.33);
});

test('a potentiometer with one end connected passes that level on', () => {
  expect(potInputs(['potentiometer:VCC uno:5V', SIGNAL], 0.3)).toEqual({ A0: 1 });
  expect(potInputs([SIGNAL], 0.3)).toEqual({});
});

test('a direct connection wins over a potentiometer', () => {
  const wired = [
    'potentiometer:GND uno:GND.1',
    'potentiometer:VCC uno:5V',
    'potentiometer:SIG uno:13',
  ];
  expect(potInputs([...wired, 'uno:13 uno:2'], 0.3, { '13': 1 })).toEqual({ '2': 1 });
});

test('a potentiometer can feed another, which loads it, whatever their order', () => {
  const connections = [
    'potentiometer1:GND uno:GND.1',
    'potentiometer1:VCC potentiometer2:SIG',
    'potentiometer2:GND uno:GND.2',
    'potentiometer2:VCC uno:5V',
    'potentiometer1:SIG uno:A0',
  ];
  const controls = { potentiometer1: { position: 0.5 }, potentiometer2: { position: 0.5 } };
  for (const ids of [
    ['uno', 'potentiometer1', 'potentiometer2'],
    ['uno', 'potentiometer2', 'potentiometer1'],
  ]) {
    expect(boardInputs(circuit(ids, connections), { id: 'uno', levels: {} }, controls)).toEqual({
      A0: 0.2,
    });
  }
});

const inputsWith = (part: PartType, connections: string[], state: Record<string, number>) =>
  boardInputs(circuit(['uno', part], connections), { id: 'uno', levels: {} }, { [part]: state });

test('a slide switch joins its middle pin to one side', () => {
  const wired = ['slideSwitch:1 uno:GND.1', 'slideSwitch:2 uno:2', 'slideSwitch:3 uno:5V'];
  expect(inputsWith('slideSwitch', wired, {})).toEqual({ '2': 0 });
  expect(inputsWith('slideSwitch', wired, { right: 1 })).toEqual({ '2': 1 });
});

test('each DIP switch joins its own pins', () => {
  const wired = [
    'uno:GND.1 dipSwitch:1a',
    'dipSwitch:1b uno:2',
    'uno:5V dipSwitch:8a',
    'dipSwitch:8b uno:4',
  ];
  expect(inputsWith('dipSwitch', wired, {})).toEqual({});
  expect(inputsWith('dipSwitch', wired, { '1': 1 })).toEqual({ '2': 0 });
  expect(inputsWith('dipSwitch', wired, { '1': 1, '8': 1 })).toEqual({ '2': 0, '4': 1 });
});

test('a joystick rests in the middle and grounds SEL when pressed', () => {
  const wired = [
    'joystick:GND uno:GND.1',
    'joystick:VCC uno:5V',
    'joystick:HORZ uno:A0',
    'joystick:VERT uno:A1',
    'joystick:SEL uno:2',
  ];
  expect(inputsWith('joystick', wired, {})).toEqual({ A0: 0.5, A1: 0.5 });
  expect(inputsWith('joystick', wired, { x: 1, y: -1, pressed: 1 })).toEqual({
    A0: 1,
    A1: 0,
    '2': 0,
  });
});

test('displays light the segments that are driven', () => {
  const visual = (part: PartType, connections: string[]) => {
    const { levelAt } = solveCircuit(
      circuit(['uno', part], connections),
      { id: 'uno', levels: { '3': 0.5, '4': 1, '5': 0 } },
      {},
    );
    return partDef(part).visual?.((pin) => levelAt({ partId: part, pin }));
  };
  expect(
    visual('sevenSegment', [
      'uno:4 sevenSegment:B',
      'uno:5 sevenSegment:C',
      'sevenSegment:COM.2 uno:GND.1',
    ]),
  ).toEqual({ values: [0, 1, 0, 0, 0, 0, 0, 0] });
  expect(visual('ledBar', ['uno:4 ledBar:A10', 'ledBar:C10 uno:GND.1', 'uno:4 ledBar:A1'])).toEqual(
    {
      values: [0, 0, 0, 0, 0, 0, 0, 0, 0, 1],
    },
  );
  expect(visual('rgbLed', ['uno:3 rgbLed:R', 'uno:4 rgbLed:B', 'rgbLed:COM uno:GND.1'])).toEqual({
    ledRed: 0.5,
    ledGreen: 0,
    ledBlue: 1,
  });
});

test('devices are traced to the pins that drive them, also through a resistor', () => {
  const connections = [
    'uno:9 resistor:1',
    'resistor:2 servo:PWM',
    'servo:V+ uno:5V',
    'servo:GND uno:GND.1',
    'uno:8 buzzer:1',
  ];
  const wiring = deviceWiring(
    circuit(['uno', 'resistor', 'servo', 'buzzer'], connections),
    { id: 'uno', levels: {} },
    {},
  );
  expect(wiring).toEqual([
    { id: 'servo', kind: 'servo', pins: { GND: 0, 'V+': 1, PWM: '9' } },
    { id: 'buzzer', kind: 'buzzer', pins: { '1': '8', '2': null } },
  ]);
});

test('a display that is off keeps everything it needs to draw itself', () => {
  const level = () => null;
  const off = partDef('lcd').visual?.(level);
  const on = partDef('lcd').visual?.(level, {
    kind: 'lcd1602',
    on: true,
    characters: Array(32).fill(0x41),
    custom: Array(64).fill(0),
    cursor: true,
    blink: true,
    cursorX: 3,
    cursorY: 1,
  });
  expect(Object.keys(off ?? {}).sort()).toEqual(Object.keys(on ?? {}).sort());
  expect(Object.values(off ?? {})).not.toContain(undefined);
});

test('a light sensor gives less voltage in more light, and switches its digital output', () => {
  const wired = circuit(
    ['uno', 'lightSensor'],
    [
      'uno:5V lightSensor:VCC',
      'uno:GND.1 lightSensor:GND',
      'lightSensor:AO uno:A0',
      'lightSensor:DO uno:2',
    ],
  );
  const inputs = (light?: number) => {
    const controls: Controls = light === undefined ? {} : { lightSensor: { light } };
    return boardInputs(wired, { id: 'uno', levels: {} }, controls);
  };
  expect(inputs(20).A0).toBeCloseTo(0.8);
  expect(inputs(20)['2']).toBe(1);
  expect(inputs(90).A0).toBeCloseTo(0.1);
  expect(inputs(90)['2']).toBe(0);
  expect(inputs()).toEqual(inputs(70));
});

test('sensors are told what they measure, also before the user sets it', () => {
  const wired = circuit(
    ['uno', 'dht22', 'resistor'],
    ['dht22:SDA uno:2', 'uno:5V dht22:VCC', 'dht22:VCC resistor:1', 'resistor:2 dht22:SDA'],
  );
  const running = { id: 'uno', levels: {} };
  expect(deviceWiring(wired, running, { dht22: { temperature: -5 } })).toEqual([
    {
      id: 'dht22',
      kind: 'dht22',
      pins: { VCC: 1, SDA: '2', GND: null },
      settings: { temperature: -5, humidity: 50 },
    },
  ]);
});

test('a relay connects its other contact while its coil has power', () => {
  const connections = [
    ...['uno:8 relay:COIL1', 'relay:COIL2 uno:GND.1', 'relay:P1 uno:5V'],
    ...['relay:NO1 resistor:1', 'resistor:2 led:A', 'led:C uno:GND.1'],
  ];
  const ids = [...PARTS, 'relay'];
  expect(brightness(ids, connections, { 8: 1 })).toBe(1);
  expect(brightness(ids, connections, { 8: 0 })).toBe(0);
  expect(brightness(ids, connections, {})).toBe(0);
  const closed = connections.map((wire) => wire.replace('NO1', 'NC1'));
  expect(brightness(ids, closed, { 8: 1 })).toBe(0);
  expect(brightness(ids, closed, { 8: 0 })).toBe(1);
});

test('a relay can switch another, and one that switches itself off does not hang', () => {
  const chain = [
    ...['uno:8 relay1:COIL1', 'relay1:COIL2 uno:GND.1', 'relay1:P1 uno:5V'],
    ...['relay1:NO1 relay2:COIL1', 'relay2:COIL2 uno:GND.1', 'relay2:P1 uno:5V'],
    ...['relay2:NO1 resistor:1', 'resistor:2 led:A', 'led:C uno:GND.1'],
  ];
  // The second comes first in the circuit, so that one round is not enough.
  expect(brightness(['relay2', 'relay1', ...PARTS], chain, { 8: 1 })).toBe(1);
  const buzzing = ['relay:P1 uno:5V', 'relay:NC1 relay:COIL1', 'relay:COIL2 uno:GND.1'];
  expect(brightness(['relay', ...PARTS], buzzing, {})).toBe(0);
});

test('chained lights share the pin of the first, and know how many come before', () => {
  const connections = [
    ...['uno:6 resistor:1', 'resistor:2 pixelStrip:DIN', 'pixelStrip:DOUT pixel1:DIN'],
    'pixel1:DOUT pixel2:DIN',
  ];
  const ids = ['uno', 'pixel2', 'resistor', 'pixel1', 'pixelStrip'];
  const wiring = (wires: string[]) =>
    deviceWiring(circuit(ids, wires), { id: 'uno', levels: {} }, {}).map(
      ({ id, pins, settings }) => [id, pins.DIN, settings?.skip],
    );
  expect(wiring(connections)).toEqual([
    ['pixel2', '6', 9],
    ['pixel1', '6', 8],
    ['pixelStrip', '6', 0],
  ]);
  // A loop has no start.
  const loop = ['pixel1:DOUT pixel2:DIN', 'pixel2:DOUT pixel1:DIN'];
  expect(wiring(loop).map(([, pin]) => pin)).toEqual([null, null, null]);
});

test('a remote reaches receivers without wires', () => {
  const wired = circuit(['uno', 'irRemote', 'irReceiver'], ['uno:2 irReceiver:DAT']);
  const heard = (controls: Controls) =>
    deviceWiring(wired, { id: 'uno', levels: {} }, controls).map(({ kind, settings }) => [
      kind,
      settings,
    ]);
  expect(heard({})).toEqual([['irReceiver', { code: 0 }]]);
  expect(heard({ irRemote: { code: 0xa2 } })).toEqual([['irReceiver', { code: 0xa2 }]]);
});

/** Gives resistors their values, by part id. */
const withOhms = ({ parts, wires }: Circuit, ohms: Record<string, number>): Circuit => ({
  parts: parts.map((p) => ({ ...p, ohms: ohms[p.id] })),
  wires,
});

test('a larger resistor dims an LED, also when it is on the other side', () => {
  const lit = (ohms: number, wires = SERIES) =>
    Number(light(withOhms(circuit(PARTS, wires), { resistor: ohms }), { '13': 1 }));
  expect(lit(220)).toBe(1);
  expect(lit(100)).toBe(1);
  expect(lit(1000)).toBeCloseTo(0.59, 2);
  expect(lit(10_000)).toBeCloseTo(0.26, 2);
  expect(lit(1_000_000)).toBeLessThan(0.06);
  const below = ['uno:13 led:A', 'led:C resistor:1', 'resistor:2 uno:GND.1'];
  expect(lit(1000, below)).toBe(lit(1000));
});

test('two resistors divide the voltage by their values', () => {
  const divider = circuit(
    ['uno', 'resistor1', 'resistor2'],
    ['uno:5V resistor1:1', 'resistor1:2 uno:A0', 'uno:A0 resistor2:1', 'resistor2:2 uno:GND.1'],
  );
  const inputs = (first: number, second: number) =>
    boardInputs(
      withOhms(divider, { resistor1: first, resistor2: second }),
      { id: 'uno', levels: {} },
      {},
    );
  expect(inputs(1000, 1000)).toEqual({ A0: 0.5 });
  expect(inputs(1000, 2000)).toEqual({ A0: 0.66667 });
  expect(inputs(10_000_000, 1)).toEqual({ A0: 0 });
});

test('a ladder of resistors has a level at every step', () => {
  const ladder = circuit(
    ['uno', 'resistor1', 'resistor2', 'resistor3', 'resistor4'],
    [
      ...['uno:5V resistor1:1', 'resistor1:2 uno:A0', 'uno:A0 resistor2:1', 'resistor2:2 uno:A1'],
      ...['uno:A1 resistor3:1', 'resistor3:2 uno:A2', 'uno:A2 resistor4:1'],
      'resistor4:2 uno:GND.1',
    ],
  );
  expect(boardInputs(ladder, { id: 'uno', levels: {} }, {})).toEqual({
    A0: 0.75,
    A1: 0.5,
    A2: 0.25,
  });
});

test('a TMP36 gives the same voltage from every supply', () => {
  const read = (supply: string) => {
    const wires = [`tmp36:VCC uno:${supply}`, 'tmp36:GND uno:GND.1', 'tmp36:VOUT uno:A0'];
    const on = circuit(['uno', 'tmp36'], wires);
    return boardInputs(on, { id: 'uno', levels: {} }, { tmp36: { temperature: 25 } }).A0;
  };
  // 0.75 V of 5 V.
  expect(read('5V')).toBeCloseTo(0.15, 3);
  expect(read('3.3V')).toBeCloseTo(0.15, 3);
});

test('the second of two shift registers gets its bits from the first', () => {
  const chip = (id: string) => [`${id}:VCC uno:5V`, `${id}:GND uno:GND.1`];
  const wires = [...chip('shiftRegister1'), ...chip('shiftRegister2')];
  wires.push('uno:4 shiftRegister1:DS', 'shiftRegister1:Q7S shiftRegister2:DS');
  const on = circuit(['uno', 'shiftRegister1', 'shiftRegister2'], wires);
  const wirings = deviceWiring(on, { id: 'uno', levels: {} }, {});
  expect(wirings.map(({ pins, settings }) => [pins.DS, settings?.skip])).toEqual([
    ['4', 0],
    ['4', 8],
  ]);
});

const speedOf = (on: Circuit, levels: Record<string, number>) => {
  const { levelAt } = solveCircuit(on, { id: 'uno', levels }, {});
  return partDef('dcMotor').visual?.((pin) => levelAt({ partId: 'dcMotor', pin })).speed;
};

test('a transistor switches a motor, and PWM sets its speed', () => {
  const wires = [
    ...['uno:5V dcMotor:1', 'dcMotor:2 transistor:C', 'transistor:E uno:GND.1'],
    ...['uno:9 resistor:1', 'resistor:2 transistor:B'],
  ];
  const on = circuit(['uno', 'dcMotor', 'transistor', 'resistor'], wires);
  expect(speedOf(on, { 9: 1 })).toBe(1);
  expect(speedOf(on, { 9: 0.25 })).toBe(0.25);
  expect(speedOf(on, { 9: 0 })).toBe(0);
  expect(speedOf(on, {})).toBe(0);
  const open = circuit(['uno', 'dcMotor', 'transistor', 'resistor'], wires.toSpliced(2, 1));
  expect(speedOf(open, { 9: 1 })).toBe(0);
});

test('an L293D turns a motor both ways', () => {
  const wires = [
    ...['uno:5V motorDriver:VCC', 'uno:5V motorDriver:VMOT', 'uno:GND.1 motorDriver:GND.1'],
    ...['uno:9 motorDriver:EN1', 'uno:8 motorDriver:IN1', 'uno:7 motorDriver:IN2'],
    ...['motorDriver:OUT1 dcMotor:1', 'motorDriver:OUT2 dcMotor:2'],
  ];
  const on = circuit(['uno', 'dcMotor', 'motorDriver'], wires);
  expect(speedOf(on, { 9: 1, 8: 1, 7: 0 })).toBe(1);
  expect(speedOf(on, { 9: 0.5, 8: 0, 7: 1 })).toBe(-0.5);
  expect(speedOf(on, { 9: 1, 8: 1, 7: 1 })).toBe(0);
  expect(speedOf(on, { 9: 0, 8: 1, 7: 0 })).toBe(0);
  const without = (pin: string) =>
    speedOf(
      circuit(
        ['uno', 'dcMotor', 'motorDriver'],
        wires.filter((w) => !w.endsWith(pin)),
      ),
      {
        ...{ 9: 1, 8: 1, 7: 0 },
      },
    );
  expect(['VCC', 'VMOT', 'GND.1', 'EN1'].map(without)).toEqual([0, 0, 0, 0]);
});

test('a stepper motor behind an L293D gets the signals of the pins', () => {
  const wires = [
    ...['uno:5V motorDriver:VCC', 'uno:5V motorDriver:VMOT', 'uno:GND.1 motorDriver:GND.1'],
    ...['uno:5V motorDriver:EN1', 'uno:8 motorDriver:IN1', 'uno:7 motorDriver:IN2'],
    ...['motorDriver:OUT1 stepper:A+', 'motorDriver:OUT2 stepper:A-'],
  ];
  const pinsOf = (connections: string[]) =>
    deviceWiring(
      circuit(['uno', 'stepper', 'motorDriver'], connections),
      { id: 'uno', levels: { 8: 0.5, 7: 0 } },
      {},
    )[0]?.pins;
  expect(pinsOf(wires)).toMatchObject({ 'A+': '8', 'A-': '7' });
  // Outputs that lead back to their own input have no source.
  const loop = [...wires.filter((w) => !w.startsWith('uno:8')), 'motorDriver:OUT1 motorDriver:IN1'];
  expect(pinsOf(loop)).toMatchObject({ 'A+': 0, 'A-': '7' });
});

test('a diode conducts one way only, also several in a row', () => {
  const chain = (first: string, second: string) =>
    brightness(
      ['diode1', 'diode2', ...PARTS],
      [
        ...[`uno:8 diode1:${first}`, `diode1:${first === 'A' ? 'C' : 'A'} diode2:${second}`],
        ...[
          `diode2:${second === 'A' ? 'C' : 'A'} resistor:1`,
          'resistor:2 led:A',
          'led:C uno:GND.1',
        ],
      ],
      { 8: 1 },
    );
  expect(chain('A', 'A')).toBe(1);
  expect(chain('C', 'A')).toBe(0);
  expect(chain('A', 'C')).toBe(0);
});

test('diodes join two signals without letting them touch', () => {
  const wires = [
    ...['uno:8 diode1:A', 'uno:7 diode2:A', 'diode1:C resistor:1', 'diode2:C resistor:1'],
    ...['resistor:2 led:A', 'led:C uno:GND.1'],
  ];
  const either = (a: number, b: number) =>
    brightness(['diode1', 'diode2', ...PARTS], wires, { 8: a, 7: b });
  expect([either(0, 0), either(1, 0), either(0, 1), either(1, 1)]).toEqual([0, 1, 1, 1]);
});

test('a diode across a motor changes nothing, unless it is backwards', () => {
  const wires = (anode: string, cathode: string) => [
    ...['uno:5V dcMotor:1', 'dcMotor:2 transistor:C', 'transistor:E uno:GND.1'],
    ...['uno:9 resistor:1', 'resistor:2 transistor:B'],
    ...[`dcMotor:2 diode:${anode}`, `dcMotor:1 diode:${cathode}`],
  ];
  const parts = ['uno', 'dcMotor', 'transistor', 'resistor', 'diode'];
  const right = circuit(parts, wires('A', 'C'));
  expect([1, 0.25, 0].map((duty) => speedOf(right, { 9: duty }))).toEqual([1, 0.25, 0]);
  const backwards = circuit(parts, wires('C', 'A'));
  expect([1, 0.25, 0].map((duty) => speedOf(backwards, { 9: duty }))).toEqual([0, 0, 0]);
});
