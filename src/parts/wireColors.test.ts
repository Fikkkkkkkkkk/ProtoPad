import { expect, test } from 'vitest';
import type { Part, PinRef, Wire } from '../store/circuit';
import { pickWireColor, type WireColor } from './wireColors';

const parts: Part[] = [
  { id: 'uno', type: 'uno', x: 0, y: 0 },
  { id: 'pot', type: 'potentiometer', x: 0, y: 0 },
  { id: 'seg', type: 'sevenSegment', x: 0, y: 0 },
];
const ref = (text: string): PinRef => {
  const [partId = '', pin = ''] = text.split(':');
  return { partId, pin };
};
const wire = (from: string, to: string, color: WireColor): Wire => ({
  id: `${from} ${to}`,
  from: ref(from),
  to: ref(to),
  points: [],
  color,
});
const pick = (from: string, to: string, wires: Wire[] = []) =>
  pickWireColor({ from: ref(from), to: ref(to) }, parts, wires);

test('power is red and ground is black, from either end', () => {
  expect(pick('uno:5V', 'pot:VCC')).toBe('red');
  expect(pick('pot:VCC', 'uno:3.3V')).toBe('red');
  expect(pick('pot:GND', 'uno:GND.3')).toBe('black');
});

test('a wire that continues power or ground keeps its colour', () => {
  const ground = wire('uno:GND.1', 'seg:COM.1', 'black');
  expect(pick('seg:COM.2', 'pot:GND', [ground])).toBe('black');
  expect(pick('seg:A', 'uno:2', [ground])).toBe('green');
});

test('signal wires vary, and repeat only once every colour is used', () => {
  const wires: Wire[] = [];
  for (let pin = 2; pin < 14; pin++) {
    wires.push(wire(`uno:${pin}`, 'seg:A', pick(`uno:${pin}`, 'seg:A', wires)));
  }
  const colors = wires.map((w) => w.color);
  expect(new Set(colors.slice(0, 6)).size).toBe(6);
  expect(colors.slice(6)).toEqual(colors.slice(0, 6));
  expect(colors).not.toContain('red');
  expect(colors).not.toContain('black');
});
