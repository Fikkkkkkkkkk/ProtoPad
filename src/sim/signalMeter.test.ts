import { expect, test } from 'vitest';
import { createSignalMeter } from './signalMeter';

test('signals are averaged over the time in which something puts them out', () => {
  let now = 0;
  const { update, read } = createSignalMeter(() => now);
  update({ a: true, b: 0.5 });
  now = 30;
  update({ a: false });
  now = 40;
  expect(read()).toEqual({ a: 0.75, b: 0.5 });
  now = 50;
  expect(read()).toEqual({ a: 0 });
  update({});
  now = 60;
  expect(read()).toEqual({});
});
