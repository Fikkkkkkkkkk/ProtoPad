import { expect, test } from 'vitest';
import type { Circuit, PinRef } from '../store/circuit';
import { EXAMPLES } from '../store/examples';
import type { Controls } from './electrical';
import { measure } from './multimeter';
import { boardOf, PART_TYPES, partDef } from './registry';

const ref = (text: string): PinRef => {
  const [partId = '', pin = ''] = text.split(':');
  return { partId, pin };
};

interface Setup {
  /** Such as 'led2' or 'resistor 1000'. An id is a type and an optional digit. */
  parts: string[];
  wires: string[];
  levels?: Record<string, number>;
  controls?: Controls;
  pulls?: Record<string, number>;
  signals?: Record<string, number>;
}

/** Measures between pins, written as 'uno:13 uno:GND.1'. The first part is the board. */
function meterOf({ parts, wires, levels = {}, controls = {}, pulls = {}, signals = {} }: Setup) {
  const circuit: Circuit = {
    parts: parts.map((text) => {
      const [id = '', ohms] = text.split(' ');
      const type =
        PART_TYPES.find((t) => t === id) ?? PART_TYPES.find((t) => t === id.slice(0, -1));
      if (!type) throw new Error(`There is no part ${id}`);
      return { id, type, x: 0, y: 0, ...(ohms ? { ohms: Number(ohms) } : {}) };
    }),
    wires: wires.map((text) => {
      const [from = '', to = ''] = text.split(' ');
      return { id: text, from: ref(from), to: ref(to), points: [], color: 'green' };
    }),
  };
  const running = { id: parts[0] ?? '', levels };
  return (pins: string) => {
    const [red = '', black = ''] = pins.split(' ');
    const result = measure(circuit, running, controls, { pulls, signals }, ref(red), ref(black));
    return 'volts' in result ? Number(result.volts.toFixed(2)) : result.problem;
  };
}

const LED = {
  parts: ['uno', 'resistor 220', 'led'],
  wires: ['uno:13 resistor:1', 'resistor:2 led:A', 'led:C uno:GND.1'],
};

test('supplies have their voltage, and swapped probes give a negative one', () => {
  const volts = meterOf({ parts: ['uno'], wires: [] });
  expect(volts('uno:5V uno:GND.1')).toBe(5);
  expect(volts('uno:3.3V uno:GND.2')).toBe(3.3);
  expect(volts('uno:GND.1 uno:5V')).toBe(-5);
  expect(volts('uno:5V uno:3.3V')).toBe(1.7);
  expect(volts('uno:GND.1 uno:GND.2')).toBe(0);
});

test('boards with 3.3V also have a supply of 5V', () => {
  for (const [board, low, high, ground] of [
    ['pico', '3V3', 'VBUS', 'GND.1'],
    ['nanoRp2040', '3.3V', 'VIN', 'GND.1'],
    ['esp32', '3V3', 'VIN', 'GND.1'],
    ['raspberryPi', '3V3.1', '5V.1', 'GND.1'],
  ]) {
    const volts = meterOf({ parts: [`${board}`], wires: [] });
    expect(volts(`${board}:${low} ${board}:${ground}`)).toBe(3.3);
    expect(volts(`${board}:${high} ${board}:${ground}`)).toBe(5);
  }
});

test('an LED takes 2 V and its resistor the rest, also with PWM', () => {
  const on = meterOf({ ...LED, levels: { '13': 1 } });
  expect(on('led:A led:C')).toBeCloseTo(2.01, 2);
  expect(on('resistor:1 resistor:2')).toBeCloseTo(2.99, 2);
  const dimmed = meterOf({ ...LED, levels: { '13': 0.25 } });
  expect(dimmed('uno:13 uno:GND.1')).toBe(1.25);
  expect(dimmed('led:A led:C')).toBeCloseTo(0.5, 2);
  expect(meterOf({ ...LED, levels: { '13': 0 } })('led:A led:C')).toBe(0);
});

test('a dark LED takes the whole voltage, as no current flows through the resistor', () => {
  const reversed = meterOf({
    ...LED,
    wires: ['uno:13 resistor:1', 'resistor:2 led:C', 'led:A uno:GND.1'],
    levels: { '13': 1 },
  });
  expect(reversed('led:A led:C')).toBe(-5);
  expect(reversed('resistor:1 resistor:2')).toBe(0);
});

test('LEDs in a row share the voltage', () => {
  const volts = meterOf({
    parts: ['uno', 'resistor 1000', 'led1', 'led2'],
    wires: ['uno:5V resistor:1', 'resistor:2 led1:A', 'led1:C led2:A', 'led2:C uno:GND.1'],
  });
  expect(volts('led1:A led1:C')).toBe(2);
  expect(volts('led2:A led2:C')).toBe(2);
  expect(volts('resistor:1 resistor:2')).toBe(1);
});

test('resistors and potentiometers divide the voltage', () => {
  const divider = meterOf({
    parts: ['uno', 'resistor1 1000', 'resistor2 4000'],
    wires: ['uno:5V resistor1:1', 'resistor1:2 resistor2:1', 'resistor2:2 uno:GND.1'],
  });
  expect(divider('resistor2:1 uno:GND.1')).toBe(4);
});

test('an input shows its pull-up, a pressed button and what a sensor puts out', () => {
  const button = { parts: ['uno', 'button'], wires: ['uno:2 button:1.l', 'button:2.l uno:GND.1'] };
  expect(meterOf(button)('uno:2 uno:GND.1')).toBe('Nothing gives the red pin a voltage');
  expect(meterOf({ ...button, pulls: { '2': 1 } })('uno:2 uno:GND.1')).toBe(5);
  const pressed = meterOf({ ...button, pulls: { '2': 1 }, controls: { button: { pressed: 1 } } });
  expect(pressed('uno:2 uno:GND.1')).toBe(0);
  expect(meterOf({ ...button, signals: { '2': 0.5 } })('uno:2 uno:GND.1')).toBe(2.5);
});

test('explains why there is nothing to measure', () => {
  const half = meterOf({ ...LED, wires: LED.wires.slice(0, 2), levels: { '13': 1 } });
  expect(half('led:A uno:GND.1')).toBe(5);
  expect(half('led:A led:C')).toBe('Nothing gives the black pin a voltage');
  const short = meterOf({ parts: ['uno'], wires: ['uno:5V uno:GND.1'] });
  expect(short('uno:5V uno:GND.1')).toContain('Short circuit');
  const pwm = meterOf({ parts: ['uno'], wires: ['uno:9 uno:GND.1'], levels: { '9': 0.5 } });
  expect(pwm('uno:9 uno:GND.1')).toContain('Short circuit');
});

test.each(EXAMPLES.map((e) => [e.name, e] as const))('%s has no short circuit', (_, example) => {
  const board = boardOf(example.parts);
  if (!board) throw new Error('There is no board');
  const { supplies = {} } = partDef(board.type);
  const [ground, supply] = [0, 1].map((level) => ({
    partId: board.id,
    pin: Object.keys(supplies).find((pin) => supplies[pin] === level) ?? '',
  }));
  if (!ground || !supply) throw new Error('There are no supplies');
  const sources = { pulls: {}, signals: {} };
  const result = measure(example, { id: board.id, levels: {} }, {}, sources, supply, ground);
  expect(result).toHaveProperty('volts');
});

test('a diode takes 0.7 V, and blocks the other way', () => {
  const parts = ['uno', 'diode', 'resistor 1000'];
  const right = meterOf({
    parts,
    wires: ['uno:5V diode:A', 'diode:C resistor:1', 'resistor:2 uno:GND.1'],
  });
  expect(right('diode:A diode:C')).toBeCloseTo(0.7, 1);
  const wrong = meterOf({
    parts,
    wires: ['uno:5V diode:C', 'diode:A resistor:1', 'resistor:2 uno:GND.1'],
  });
  expect(wrong('resistor:1 uno:GND.1')).toBeCloseTo(0, 1);
});
