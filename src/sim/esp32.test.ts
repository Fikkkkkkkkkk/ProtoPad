import { readFileSync } from 'node:fs';
import { beforeAll, expect, test } from 'vitest';
import { createDevices } from './devices';
import { createEsp32, type Esp32Files } from './esp32';
import { ESP32_PROGRAM } from './esp32.fixture';

let files: Esp32Files;
beforeAll(async () => {
  const read = (name: string) => readFileSync(new URL(`./esp32/${name}`, import.meta.url));
  const emulator = await WebAssembly.compile(read('emulator.wasm'));
  files = { emulator, rom: new Uint8Array(read('rom.elf')) };
});

/** Runs until the program itself has started. */
function start() {
  const esp32 = createEsp32(ESP32_PROGRAM, files);
  esp32.run(100_000);
  esp32.readLevels();
  return esp32;
}

test('drives its pins at the right speed', () => {
  const esp32 = createEsp32(ESP32_PROGRAM, files);
  const changes: number[] = [];
  let was = false;
  esp32.onPinChange(() => {
    if (esp32.isHigh('D2') !== was) changes.push(Math.round(esp32.time() / 1000));
    was = esp32.isHigh('D2');
  });
  esp32.run(1_000_000);
  expect(changes).toEqual([419, 839]);
});

test('reads the circuit, or its own pull-up where nothing is connected', () => {
  const esp32 = start();
  const readAfter = (inputs: Record<string, number>) => {
    esp32.setInputs(inputs);
    esp32.run(2000);
    esp32.readLevels();
    esp32.run(2000);
    return esp32.readLevels().RX2;
  };
  expect(readAfter({})).toBe(1);
  expect(readAfter({ D4: 0 })).toBe(0);
  expect(readAfter({ D4: 1 })).toBe(1);
  expect(readAfter({ D4: 0 })).toBe(0);
  expect(readAfter({})).toBe(1);
  expect(esp32.readPulls()).toMatchObject({ D4: 1 });
  expect(esp32.readPulls()).not.toHaveProperty('RX2');
});

test('carries out PWM signals, so that a servo turns', () => {
  const esp32 = start();
  const devices = createDevices(esp32);
  devices.setWiring([{ id: 'servo', kind: 'servo', pins: { PWM: 'D18', 'V+': 1, GND: 0 } }]);
  esp32.run(100_000);
  expect(esp32.readLevels().D18).toBeCloseTo(0.075, 3);
  const angle = devices.read().servo;
  expect(angle?.kind === 'servo' && Math.abs(angle.angle - 93)).toBeLessThan(3);
});

test('leaves input pins out of the levels', () => {
  expect(Object.keys(start().readLevels()).sort()).toEqual(['D15', 'D18', 'D2', 'RX2']);
});

test('hides the report about starting up, and receives text of any length', () => {
  const esp32 = start();
  const text = 'A long line. '.repeat(40);
  expect(esp32.readSerial()).toBe('');
  esp32.sendSerial(text);
  esp32.run(200_000);
  expect(esp32.readSerial()).toBe(text);
});

test('explains a program that cannot run', () => {
  expect(() => createEsp32('', files)).toThrow('empty');
  expect(() => createEsp32(btoa('x'.repeat(4 * 1024 * 1024 + 1)), files)).toThrow('does not fit');
});
