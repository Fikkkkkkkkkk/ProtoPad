import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { COMPONENTS, type ComponentId, checkDefinition } from './components';

const ids = Object.keys(COMPONENTS) as ComponentId[];
const read = (path: string) => readFileSync(path, 'utf8');

test('every folder in components/ is in use', () => {
  expect(readdirSync('components').sort()).toEqual([...ids].sort());
});

test.each(ids)('%s has the size, source and credits that it should', (id) => {
  const { size } = COMPONENTS[id];
  const svg = read(`components/${id}/visual.svg`);
  expect(svg).toContain(`viewBox="0 0 ${size.width * 10} ${size.height * 10}"`);
  expect(existsSync(`components/${id}/source.json`)).toBe(true);
  expect(read('CREDITS.md')).toContain(`components/${id}/`);
});

test('the pins of an Uno are 2.54 mm apart, with one step between its headers', () => {
  const at = (name: string) => COMPONENTS['arduino-uno'].pins.find((pin) => pin.name === name)?.x;
  expect(['A5.2', '13', '8', '7', '0'].map(at)).toEqual([10, 14, 19, 21, 28]);
});

test.each([
  ['a pin off the grid', { pins: [{ name: 'A', type: 'passive', x: 1.5, y: 0 }] }],
  ['an unknown type of pin', { pins: [{ name: 'A', type: 'magic', x: 1, y: 0 }] }],
  ['a pin outside the drawing', { pins: [{ name: 'A', type: 'passive', x: 9, y: 0 }] }],
  ['a missing pin', { pins: [] }],
])('rejects %s', (_, change) => {
  const electrical = { model: 'switch', joins: ['A', 'A'] };
  const definition = { name: 'Part', size: { width: 3, height: 3 }, electrical, ...change };
  expect(() => checkDefinition(definition)).toThrow('Component Part');
});
