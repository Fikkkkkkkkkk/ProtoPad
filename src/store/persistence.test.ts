import { expect, test } from 'vitest';
import { type Project, STARTER_PYTHON, STARTER_SKETCH } from './circuit';
import { parseCircuit, serializeCircuit } from './persistence';

const circuit: Project = {
  sketch: 'void setup() {}',
  python: 'print(1)',
  parts: [
    { id: 'a', type: 'uno', x: 1, y: 2 },
    { id: 'b', type: 'led', x: 3, y: 4, rotation: 90 },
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
  ['another version', JSON.stringify({ version: 2, ...circuit })],
  ['no wires', JSON.stringify({ version: 1, parts: [] })],
  [
    'an unknown part',
    JSON.stringify({ version: 1, parts: [{ ...uno, type: 'toString' }], wires: [] }),
  ],
  ['a missing coordinate', JSON.stringify({ version: 1, parts: [{ ...uno, x: null }], wires: [] })],
  ['an odd rotation', JSON.stringify({ version: 1, parts: [{ ...uno, rotation: 45 }], wires: [] })],
  ['a dangling wire', JSON.stringify({ version: 1, parts: [uno], wires: [wire] })],
  [
    'an unknown wire colour',
    JSON.stringify({ version: 1, ...circuit, wires: [{ ...wire, color: 'toString' }] }),
  ],
  ['a duplicate id', JSON.stringify({ version: 1, parts: [uno, { ...led, id: 'a' }], wires: [] })],
])('rejects %s', (_, json) => {
  expect(() => parseCircuit(json)).toThrow();
});
