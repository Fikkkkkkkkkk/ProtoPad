import { Simulator } from 'rp2040js';
import { expect, test } from 'vitest';
import { pacePio } from './pioPacer';

const CTRL = 0;
const PIN = 16;
/** The programs of Arduino's `tone()` and `Servo` for the Pico, with the registers they set. */
const TONE = {
  code: [0x8080, 0xb827, 0xa047, 0x0083, 0xb047, 0x0085],
  execCtrl: 0x40005000,
};
const SERVO = {
  code: [0x9080, 0xa027, 0x0022, 0xa046, 0x00a6, 0x1807, 0xa042, 0x0084],
  execCtrl: 0x40007000,
};

function load({ code, execCtrl }: typeof TONE, x: number, isr: number) {
  const { rp2040, clock } = new Simulator();
  const [pio] = rp2040.pio;
  const [machine] = pio?.machines ?? [];
  const gpio = rp2040.gpio[PIN];
  if (!pio || !machine || !gpio) throw new Error('rp2040js has no PIO');
  gpio.ctrl = 6;
  pio.instructions.set(code);
  pio.pinDirections = 1 << PIN;
  Object.assign(machine, { execCtrl, x, inputShiftReg: isr, pinCtrl: 0x40000000 | (PIN << 10) });
  return { rp2040, clock, pio, machine, gpio };
}

/** Clock cycles between pin changes, by executing every single instruction. */
function stepByStep(program: typeof TONE, x: number, isr: number, count: number) {
  const { pio, machine, gpio } = load(program, x, isr);
  const changes: number[] = [];
  let at = 0;
  gpio.addListener(() => changes.push(at));
  while (changes.length <= count) {
    at = machine.cycles;
    machine.step();
    pio.checkChangedPins();
  }
  return changes.slice(1).map((time, i) => time - (changes[i] ?? 0));
}

test.each([
  ['a tone', TONE, 500, 0],
  ['a short tone', TONE, 1, 0],
  ['a servo', SERVO, 1000, 13_333],
  ['a servo with the shortest pulse', SERVO, 1, 50],
  ['a servo that is always on', SERVO, 50, 50],
])('%s has the same timing as when every instruction is executed', (_, program, x, isr) => {
  const { rp2040, clock, pio, gpio } = load(program, x, isr);
  pacePio(rp2040);
  const changes: number[] = [];
  gpio.addListener(() => changes.push(clock.nanos));
  pio.writeUint32(CTRL, 1);
  for (let i = 0; i < 20_000 && changes.length <= 6; i++) clock.tick(clock.nanosToNextAlarm);

  const cycles = changes.slice(1).map((time, i) => {
    return Math.round(((time - (changes[i] ?? 0)) * rp2040.clkSys) / 1e9);
  });
  expect(cycles.slice(0, 6)).toEqual(stepByStep(program, x, isr, 6));
});

test('stops when the program switches it off, and continues when on again', () => {
  const { rp2040, clock, pio, gpio } = load(TONE, 500, 0);
  pacePio(rp2040);
  let changes = 0;
  gpio.addListener(() => changes++);
  const changesIn = (nanos: number) => {
    const before = changes;
    clock.tick(nanos);
    return changes - before;
  };
  pio.writeUint32(CTRL, 1);
  expect(changesIn(100_000)).toBeGreaterThan(20);
  pio.writeUint32(CTRL, 0);
  expect(changesIn(100_000)).toBe(0);
  pio.writeUint32(CTRL, 1);
  expect(changesIn(100_000)).toBeGreaterThan(20);
});
