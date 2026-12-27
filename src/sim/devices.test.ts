import { expect, test } from 'vitest';
import { createDevices, type DeviceWiring, type PinSource } from './devices';
import { CLOCK_HZ } from './uno';

function setUp(kind: DeviceWiring['kind'], pins: Record<string, PinSource>) {
  const high = new Set<string>();
  let now = 0;
  let notify = () => {};
  const devices = createDevices({
    isHigh: (pin) => high.has(pin),
    onPinChange: (listener) => {
      notify = listener;
    },
    cycles: () => now,
  });
  devices.setWiring([{ id: 'x', kind, pins }]);
  return {
    devices,
    state: () => devices.read().x,
    wait: (microseconds: number) => {
      now += (microseconds / 1e6) * CLOCK_HZ;
    },
    set: (pin: string, value: boolean) => {
      if (value) high.add(pin);
      else high.delete(pin);
      notify();
    },
  };
}

test('a servo follows the length of the pulses, if it has power', () => {
  const pulse = (length: number, pins = {}) => {
    const { set, wait, state } = setUp('servo', { GND: 0, 'V+': 1, PWM: '9', ...pins });
    set('9', true);
    wait(length);
    set('9', false);
    return state();
  };
  expect(pulse(544)).toEqual({ kind: 'servo', angle: 0 });
  expect(pulse(1472)).toEqual({ kind: 'servo', angle: 90 });
  expect(pulse(2400)).toEqual({ kind: 'servo', angle: 180 });
  expect(pulse(2600)).toEqual({ kind: 'servo', angle: 180 });
  expect(pulse(500_000)).toEqual({ kind: 'servo', angle: 0 });
  expect(pulse(1472, { 'V+': null })).toEqual({ kind: 'servo', angle: 0 });
  expect(pulse(1472, { GND: null })).toEqual({ kind: 'servo', angle: 0 });
});

test.each([
  ['either way round', { '1': 0, '2': '8' }],
  ['against ground', { '1': '8', '2': 0 }],
])('a buzzer plays the frequency of its signal, %s', (_, pins) => {
  const { set, wait, state } = setUp('buzzer', pins);
  const play = (hertz: number, seconds: number) => {
    for (let i = 0; i < hertz * seconds; i++) {
      set('8', true);
      wait(5e5 / hertz);
      set('8', false);
      wait(5e5 / hertz);
    }
  };
  expect(state()).toEqual({ kind: 'buzzer', frequency: null });
  play(440, 0.05);
  expect(state()).toEqual({ kind: 'buzzer', frequency: 440 });
  play(880, 0.016);
  expect(state()).toEqual({ kind: 'buzzer', frequency: 880 });
  wait(100_000);
  expect(state()).toEqual({ kind: 'buzzer', frequency: null });
});

const LCD = {
  ...{ VSS: 0, VDD: 1, RW: 0, RS: 'rs', E: 'e' },
  ...{ D0: null, D1: null, D2: null, D3: null, D4: 'd4', D5: 'd5', D6: 'd6', D7: 'd7' },
};

function setUpLcd(pins: Record<string, PinSource> = LCD) {
  const board = setUp('lcd1602', pins);
  const nibble = (value: number) => {
    for (let bit = 0; bit < 4; bit++) board.set(`d${bit + 4}`, ((value >> bit) & 1) === 1);
    board.set('e', true);
    board.set('e', false);
  };
  const send = (rs: boolean, value: number) => {
    board.set('rs', rs);
    nibble(value >> 4);
    nibble(value & 15);
  };
  const command = (value: number) => send(false, value);
  const print = (text: string) => {
    for (const char of text) send(true, char.charCodeAt(0));
  };
  // The start-up sequence of Arduino's LiquidCrystal library.
  board.set('rs', false);
  for (const value of [3, 3, 3, 2]) nibble(value);
  for (const value of [0x28, 0x0c, 0x01, 0x06]) command(value);
  const screen = () => {
    const state = board.state();
    if (state?.kind !== 'lcd1602') throw new Error('Not a display');
    const text = String.fromCharCode(...state.characters);
    return { ...state, lines: [text.slice(0, 16), text.slice(16)] };
  };
  return { ...board, command, print, send, screen };
}

test('a display shows text on both lines, and clears', () => {
  const { command, print, screen } = setUpLcd();
  print('Hello');
  command(0x80 | 0x43);
  print('World');
  expect(screen()).toMatchObject({
    on: true,
    lines: ['Hello           ', '   World        '],
    cursorX: 8,
    cursorY: 1,
  });
  command(0x01);
  expect(screen()).toMatchObject({
    lines: [' '.repeat(16), ' '.repeat(16)],
    cursorX: 0,
    cursorY: 0,
  });
});

test('a display scrolls, turns off and shows its cursor', () => {
  const { command, print, screen } = setUpLcd();
  print('Hello');
  command(0x18);
  expect(screen().lines[0]).toBe('ello            ');
  command(0x1c);
  command(0x1c);
  expect(screen().lines[0]).toBe(' Hello          ');
  command(0x0f);
  expect(screen()).toMatchObject({ on: true, cursor: true, blink: true });
  command(0x08);
  expect(screen().on).toBe(false);
});

test('text runs on from the first line of a display to the second after 40 characters', () => {
  const { print, screen } = setUpLcd();
  print(`${'x'.repeat(40)}next`);
  expect(screen().lines[1]).toBe('next            ');
});

test('a display keeps characters that the program defines', () => {
  const { command, send, screen } = setUpLcd();
  command(0x40 | 8);
  for (const row of [1, 2, 4, 8, 16, 31, 0, 21]) send(true, row);
  command(0x80);
  send(true, 1);
  expect(screen().custom.slice(8, 16)).toEqual([1, 2, 4, 8, 16, 31, 0, 21]);
  expect(screen().characters[0]).toBe(1);
});

test('a display stays dark without power, and keeps its text when it is rewired', () => {
  expect(setUpLcd({ ...LCD, VDD: null }).screen().on).toBe(false);
  const { devices, print, screen } = setUpLcd();
  print('Hi');
  devices.setWiring([{ id: 'x', kind: 'lcd1602', pins: { ...LCD, D0: 0 } }]);
  expect(screen().lines[0]).toBe('Hi              ');
});
