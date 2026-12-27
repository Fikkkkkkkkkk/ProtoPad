import { expect, test } from 'vitest';
import type { Circuit, PinRef } from '../store/circuit';
import { boardInputs, solveCircuit } from './electrical';
import { type PartType, partDef } from './registry';

const ref = (text: string): PinRef => {
  const [partId = '', pin = ''] = text.split(':');
  return { partId, pin };
};

/** Part ids are their type plus an optional digit. Wires are written as 'uno:13 led:A'. */
function circuit(ids: string[], connections: string[]): Circuit {
  return {
    parts: ids.map((id) => ({ id, type: id.replace(/\d/, '') as PartType, x: 0, y: 0 })),
    wires: connections.map((text) => {
      const [from = '', to = ''] = text.split(' ');
      return { id: text, from: ref(from), to: ref(to), points: [] };
    }),
  };
}

function brightness(
  ids: string[],
  connections: string[],
  levels: Record<string, number> | null,
  pressed: string[] = [],
) {
  const level = solveCircuit(circuit(ids, connections), levels && { id: 'uno', levels }, pressed);
  return partDef('led').visual?.((pin) => level({ partId: 'led', pin })).brightness;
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
  expect(brightness(['uno', 'led', 'button'], acrossOpenButton, { '13': 1 }, ['button'])).toBe(1);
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
  expect(boardInputs(button, running, [])).toEqual({});
  expect(boardInputs(button, running, ['button'])).toEqual({ '2': false });
});

test('a pull-down resistor holds an input low until the button connects 5V', () => {
  const pulledDown = circuit(
    ['uno', 'button', 'resistor'],
    ['uno:5V button:1.l', 'button:2.l uno:2', 'uno:2 resistor:1', 'resistor:2 uno:GND.1'],
  );
  const running = { id: 'uno', levels: {} };
  expect(boardInputs(pulledDown, running, [])).toEqual({ '2': false });
  expect(boardInputs(pulledDown, running, ['button'])).toEqual({ '2': true });
});

test('an output reaches an input that is wired to it, but is not its own input', () => {
  const loop = circuit(['uno'], ['uno:13 uno:2']);
  expect(boardInputs(loop, { id: 'uno', levels: { '13': 1 } }, [])).toEqual({ '2': true });
  expect(boardInputs(loop, { id: 'uno', levels: { '13': 0.2 } }, [])).toEqual({ '2': false });
});

test('pin 3 is not connected to 3.3V', () => {
  const running = { id: 'uno', levels: {} };
  expect(boardInputs(circuit(['uno'], []), running, [])).toEqual({});
  const viaPin3 = ['uno:3 led:A', 'led:C uno:GND.1'];
  expect(brightness(['uno', 'led'], viaPin3, { '3': 0 })).toBe(0);
  expect(brightness(['uno', 'led'], viaPin3, { '3': 0.5 })).toBe(0.5);
  const via3V3 = ['uno:3.3V led:A', 'led:C uno:GND.1'];
  expect(brightness(['uno', 'led'], via3V3, { '3': 0 })).toBe(1);
});
