import { expect, test } from 'vitest';
import { type Project, STARTER_SKETCH } from './circuit';
import { parseCircuit, serializeCircuit } from './persistence';

const circuit: Project = {
  sketch: 'void setup() {}',
  parts: [
    { id: 'a', type: 'uno', x: 1, y: 2 },
    { id: 'b', type: 'led', x: 3, y: 4 },
  ],
  wires: [
    {
      id: 'w',
      from: { partId: 'a', pin: '13' },
      to: { partId: 'b', pin: 'A' },
      points: [{ x: 5, y: 6 }],
    },
  ],
};

test('a circuit survives a save and load', () => {
  expect(parseCircuit(serializeCircuit(circuit))).toEqual(circuit);
});

test('a circuit saved before sketches existed gets the starter sketch', () => {
  const { sketch, ...old } = circuit;
  expect(parseCircuit(JSON.stringify({ version: 1, ...old })).sketch).toBe(STARTER_SKETCH);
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
  ['a dangling wire', JSON.stringify({ version: 1, parts: [uno], wires: [wire] })],
  ['a duplicate id', JSON.stringify({ version: 1, parts: [uno, { ...led, id: 'a' }], wires: [] })],
])('rejects %s', (_, json) => {
  expect(() => parseCircuit(json)).toThrow();
});
