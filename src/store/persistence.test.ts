import { expect, test } from 'vitest';
import { type Project, STARTER_PYTHON, STARTER_SKETCH } from './circuit';
import { parseCircuit, serializeCircuit } from './persistence';

const circuit: Project = {
  name: 'Test',
  sketch: 'void setup() {}',
  python: 'print(1)',
  parts: [
    { id: 'a', type: 'uno', x: 1, y: 2 },
    { id: 'b', type: 'led', x: 3, y: 4, rotation: 90 },
    { id: 'c', type: 'resistor', x: 5, y: 6, ohms: 4700 },
  ],
  wires: [
    {
      id: 'w',
      from: { partId: 'a', pin: '13' },
      to: { partId: 'b', pin: 'A' },
      points: [{ x: 5, y: 6 }],
      color: 'pink',
    },
  ],
};

test('a circuit survives a save and load', () => {
  expect(parseCircuit(serializeCircuit(circuit))).toEqual(circuit);
});

test('a circuit saved before programs existed gets the starter ones', () => {
  const { sketch, python, ...old } = circuit;
  expect(parseCircuit(JSON.stringify({ version: 1, ...old }))).toMatchObject({
    sketch: STARTER_SKETCH,
    python: STARTER_PYTHON,
  });
});

test('wires saved before they had colours are given some', () => {
  const uncoloured = circuit.wires.map(({ color, ...old }) => old);
  const ground = { ...uncoloured[0], id: 'g', from: { partId: 'a', pin: 'GND.1' } };
  const json = JSON.stringify({ version: 1, ...circuit, wires: [...uncoloured, ground] });
  expect(parseCircuit(json).wires.map((w) => w.color)).toEqual(['green', 'black']);
});

const [uno, led] = circuit.parts;
const [wire] = circuit.wires;

test.each([
  ['invalid JSON', '{'],
  ['null', 'null'],
  ['another version', JSON.stringify({ version: 5, ...circuit })],
  ['no wires', JSON.stringify({ version: 1, parts: [] })],
  [
    'an unknown part',
    JSON.stringify({ version: 1, parts: [{ ...uno, type: 'toString' }], wires: [] }),
  ],
  ['a missing coordinate', JSON.stringify({ version: 1, parts: [{ ...uno, x: null }], wires: [] })],
  ['an odd rotation', JSON.stringify({ version: 1, parts: [{ ...uno, rotation: 45 }], wires: [] })],
  ['an odd resistance', JSON.stringify({ version: 4, parts: [{ ...uno, ohms: -1 }], wires: [] })],
  ['a dangling wire', JSON.stringify({ version: 1, parts: [uno], wires: [wire] })],
  [
    'an unknown wire colour',
    JSON.stringify({ version: 1, ...circuit, wires: [{ ...wire, color: 'toString' }] }),
  ],
  ['a duplicate id', JSON.stringify({ version: 1, parts: [uno, { ...led, id: 'a' }], wires: [] })],
])('rejects %s', (_, json) => {
  expect(() => parseCircuit(json)).toThrow();
});

test('a circuit from before the 2.54 mm grid grows, and its pins stay in place', () => {
  const { parts, wires } = parseCircuit(JSON.stringify({ version: 1, ...circuit }));
  const [oldUno, oldLed] = parts;
  const scale = 10 / 9.6;
  // Pin 0 was at (255.5, 9) in the old drawing, and is at (280, 10) in the new one.
  expect((oldUno?.x ?? 0) + 280).toBeCloseTo((1 + 255.5) * scale);
  expect((oldUno?.y ?? 0) + 10).toBeCloseTo((2 + 9) * scale);
  // The cathode of an LED that is turned by 90 degrees went from (15, 42) to (10, 50).
  expect((oldLed?.x ?? 0) - 50).toBeCloseTo((3 - 42) * scale);
  expect((oldLed?.y ?? 0) + 10).toBeCloseTo((4 + 15) * scale);
  expect(wires[0]?.points).toEqual([{ x: 5 * scale, y: 6 * scale }]);
});

test('resistors of 10 kΩ, once a part of their own, keep their value', () => {
  const old = { type: 'resistor10k', x: 0, y: 0 };
  const parts = [
    { ...old, id: 'a' },
    { ...old, id: 'b', ohms: 4700, rotation: 90 },
  ];
  expect(parseCircuit(JSON.stringify({ version: 4, parts, wires: [] })).parts).toEqual([
    { id: 'a', type: 'resistor', x: 0, y: 0, ohms: 10_000 },
    { id: 'b', type: 'resistor', x: 0, y: 0, ohms: 4700, rotation: 90 },
  ]);
});
