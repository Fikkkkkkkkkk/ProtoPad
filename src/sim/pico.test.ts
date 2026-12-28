import { expect, test } from 'vitest';
import { createPico } from './pico';
import { PICO_PROGRAM, PICO_SLEEPER } from './pico.fixture';

test('drives its pins at the right speed', () => {
  const pico = createPico(PICO_PROGRAM);
  const changes: number[] = [];
  let was = false;
  pico.onPinChange(() => {
    if (pico.isHigh('GP15') !== was) changes.push(pico.time() / 1000);
    was = pico.isHigh('GP15');
  });
  pico.run(1_700_000);
  expect(changes.map(Math.round)).toEqual([524, 1049, 1573]);
  pico.readLevels();
  pico.run(1000);
  expect(pico.readLevels()).toMatchObject({ GP15: 1, GP25: 1 });
});

test('reads the circuit, or its own pull-up where nothing is connected', () => {
  const pico = createPico(PICO_PROGRAM);
  const readAfter = (inputs: Record<string, number>) => {
    pico.setInputs(inputs);
    pico.run(1000);
    pico.readLevels();
    pico.run(1000);
    return pico.readLevels().GP16;
  };
  expect(readAfter({})).toBe(1);
  expect(readAfter({ GP14: 0 })).toBe(0);
  expect(readAfter({ GP14: 1 })).toBe(1);
  expect(readAfter({ GP14: 0 })).toBe(0);
  expect(readAfter({})).toBe(1);
  expect(pico.readPulls()).toMatchObject({ GP14: 1 });
  expect(pico.readPulls()).not.toHaveProperty('GP16');
});

test('leaves input pins out of the levels', () => {
  const pico = createPico(PICO_PROGRAM);
  pico.run(1000);
  expect(Object.keys(pico.readLevels()).sort()).toEqual(['GP15', 'GP16', 'GP25']);
});

test('explains a program that cannot run', () => {
  expect(() => createPico('')).toThrow('empty');
  expect(() => createPico(btoa('x'.repeat(2 * 1024 * 1024 + 1)))).toThrow('does not fit');
  const crash = atob(PICO_PROGRAM).split('');
  crash[0x200] = '\x00';
  crash[0x201] = '\xbe';
  expect(() => createPico(btoa(crash.join(''))).run(1000)).toThrow('crashed');
});

test('a sleeping program wakes for a signal at the moment it comes', () => {
  const pico = createPico(PICO_SLEEPER);
  pico.setSignals({ GP14: true });
  pico.run(1000);
  const start = pico.time();
  const changes: number[] = [];
  let was = pico.isHigh('GP15');
  pico.onPinChange(() => {
    if (pico.isHigh('GP15') !== was) changes.push(Math.round((pico.time() - start) / 1000));
    was = pico.isHigh('GP15');
  });
  const pulse = (at: number) => {
    pico.at(start + at, () => pico.setSignals({ GP14: false }));
    pico.at(start + at + 1000, () => pico.setSignals({ GP14: true }));
  };
  // The first one is due at once.
  pulse(0);
  pulse(5000);
  pico.run(10_000);
  expect(changes).toEqual([0, 5]);
});
