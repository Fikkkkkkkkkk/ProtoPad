import { beforeEach, expect, test } from 'vitest';
import { useCircuit } from './circuit';

beforeEach(() => useCircuit.setState(useCircuit.getInitialState(), true));

test('addPart appends a part with a unique id', () => {
  const before = useCircuit.getState().parts.length;
  useCircuit.getState().addPart('led', 1, 2);
  useCircuit.getState().addPart('led', 1, 2);
  const { parts } = useCircuit.getState();
  expect(parts).toHaveLength(before + 2);
  expect(new Set(parts.map((p) => p.id)).size).toBe(parts.length);
});

test('placeParts changes only the target part', () => {
  const others = useCircuit.getState().parts.filter((p) => p.id !== 'led-1');
  useCircuit.getState().placeParts({ 'led-1': { x: 5, y: 6 } });
  const { parts } = useCircuit.getState();
  expect(parts.find((p) => p.id === 'led-1')).toMatchObject({ x: 5, y: 6 });
  expect(parts.filter((p) => p.id !== 'led-1')).toEqual(others);
});

const led = { partId: 'led-1', pin: 'A' };
const uno = { partId: 'uno-1', pin: '13' };
const circuit = () => {
  const { parts, wires } = useCircuit.getState();
  return { parts, wires };
};

test('addWire ignores self-connections and duplicates in either direction', () => {
  const { addWire } = useCircuit.getState();
  addWire(led, led, []);
  expect(useCircuit.getState().wires).toHaveLength(0);
  addWire(led, uno, [{ x: 1, y: 2 }]);
  addWire(uno, led, []);
  expect(useCircuit.getState().wires).toMatchObject([
    { from: led, to: uno, points: [{ x: 1, y: 2 }] },
  ]);
  expect(useCircuit.getState().past).toHaveLength(1);
});

test('recolouring a wire is one undo step, and picking the same colour is none', () => {
  const { addWire, setWireColor, undo } = useCircuit.getState();
  addWire(led, uno, []);
  const [wire] = useCircuit.getState().wires;
  if (!wire) throw new Error('No wire was added');
  setWireColor(wire.id, wire.color);
  expect(useCircuit.getState().past).toHaveLength(1);
  setWireColor(wire.id, 'pink');
  expect(useCircuit.getState().wires).toEqual([{ ...wire, color: 'pink' }]);
  undo();
  expect(useCircuit.getState().wires).toEqual([wire]);
});

test('changing a resistor is one undo step, and keeping its value is none', () => {
  const { addPart, setOhms, undo } = useCircuit.getState();
  addPart('resistor', 0, 0);
  const [resistor] = useCircuit.getState().parts.slice(-1);
  if (!resistor) throw new Error('No resistor was added');
  setOhms(resistor.id, 220);
  expect(useCircuit.getState().parts.at(-1)).toEqual(resistor);
  setOhms(resistor.id, 1000);
  expect(useCircuit.getState().parts.at(-1)).toEqual({ ...resistor, ohms: 1000 });
  undo();
  expect(useCircuit.getState().parts.at(-1)).toEqual(resistor);
});

test('bending a wire is one undo step', () => {
  const { addWire, bendWire, undo } = useCircuit.getState();
  addWire(led, uno, []);
  const [wire] = useCircuit.getState().wires;
  if (!wire) throw new Error('No wire was added');
  bendWire(wire.id, [{ x: 1, y: 2 }]);
  expect(useCircuit.getState().wires).toEqual([{ ...wire, points: [{ x: 1, y: 2 }] }]);
  undo();
  expect(useCircuit.getState().wires).toEqual([wire]);
});

test('removing a part removes its wires, and one undo restores both', () => {
  useCircuit.getState().addWire(led, uno, []);
  const before = circuit();
  useCircuit.getState().remove('led-1');
  expect(circuit().wires).toEqual([]);
  expect(circuit().parts.some((p) => p.id === 'led-1')).toBe(false);
  useCircuit.getState().undo();
  expect(circuit()).toEqual(before);
});

test('undo leaves the sketch alone', () => {
  const { placeParts, setSketch, undo } = useCircuit.getState();
  placeParts({ 'led-1': { x: 1, y: 1 } });
  setSketch('new code');
  undo();
  expect(useCircuit.getState().sketch).toBe('new code');
});

test('undo and redo walk the history, and a new edit clears redo', () => {
  const { placeParts, undo, redo } = useCircuit.getState();
  const start = circuit();
  placeParts({ 'led-1': { x: 1, y: 1 } });
  placeParts({ 'led-1': { x: 2, y: 2 } });
  const end = circuit();
  undo();
  undo();
  undo();
  expect(circuit()).toEqual(start);
  redo();
  redo();
  redo();
  expect(circuit()).toEqual(end);
  undo();
  placeParts({ 'led-1': { x: 3, y: 3 } });
  expect(useCircuit.getState().future).toEqual([]);
});
