import { beforeEach, expect, test } from 'vitest';
import { useCircuit } from './circuit';

beforeEach(() => useCircuit.setState(useCircuit.getInitialState(), true));

test('addPart appends a part with a unique id', () => {
  const before = useCircuit.getState().parts.length;
  useCircuit.getState().addPart('led');
  useCircuit.getState().addPart('led');
  const { parts } = useCircuit.getState();
  expect(parts).toHaveLength(before + 2);
  expect(new Set(parts.map((p) => p.id)).size).toBe(parts.length);
});

test('movePart changes only the target part', () => {
  const others = useCircuit.getState().parts.filter((p) => p.id !== 'led-1');
  useCircuit.getState().movePart('led-1', 5, 6);
  const { parts } = useCircuit.getState();
  expect(parts.find((p) => p.id === 'led-1')).toMatchObject({ x: 5, y: 6 });
  expect(parts.filter((p) => p.id !== 'led-1')).toEqual(others);
});
