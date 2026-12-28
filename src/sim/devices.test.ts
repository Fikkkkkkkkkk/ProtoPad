import { afterEach, expect, test, vi } from 'vitest';
import type { I2cBus, PinSignals, SpiTransfer } from './board';
import { createDevices, type DeviceState, type DeviceWiring, type PinSource } from './devices';
import { createTimers } from './timers';

function setUp(
  kind: DeviceWiring['kind'],
  pins: Record<string, PinSource>,
  settings: Record<string, number> = {},
) {
  const low = new Set<string>();
  const timers = createTimers();
  let signals: PinSignals = {};
  let i2c: I2cBus | null = null;
  let transfer: SpiTransfer | null = null;
  const high = new Set<string>();
  let now = 0;
  let notify = () => {};
  const devices = createDevices({
    isHigh: (pin) => high.has(pin),
    isLow: (pin) => low.has(pin),
    at: timers.add,
    setI2c: (bus) => {
      i2c = bus;
    },
    setSpi: (next) => {
      transfer = next;
    },
    setSignals: (next) => {
      signals = next;
    },
    onPinChange: (listener) => {
      notify = listener;
    },
    time: () => now,
  });
  devices.setWiring([{ id: 'x', kind, pins, settings }]);
  return {
    devices,
    operate: (next: Record<string, number>) =>
      devices.setWiring([{ id: 'x', kind, pins, settings: next }]),
    state: () => devices.read().x,
    wait: (microseconds: number) => {
      const until = now + microseconds;
      for (let timer = timers.take(until); timer; timer = timers.take(until)) {
        now = Math.max(now, timer.at);
        timer.callback();
      }
      now = until;
    },
    signals: () => signals,
    /** Sends a byte over SPI at pins 13, 11 and 12. */
    spi: (byte: number) => transfer?.({ sck: '13', mosi: '11', miso: '12' }, byte),
    /** Sends bytes over I2C at pins 1 and 2. Returns whether a part accepted them. */
    send: (address: number, ...bytes: number[]) => {
      const isThere = i2c?.start('1', '2', address, false) ?? false;
      for (const byte of bytes) i2c?.write(byte);
      i2c?.stop();
      return isThere;
    },
    /** Reads registers of a part at pins 1 and 2, as hexadecimal numbers. */
    receive: (address: number, register: number, count: number) => {
      i2c?.start('1', '2', address, false);
      i2c?.write(register);
      i2c?.start('1', '2', address, true);
      const bytes = Array.from({ length: count }, () => i2c?.read() ?? 0);
      i2c?.stop();
      return bytes.map((byte) => byte.toString(16).padStart(2, '0')).join(' ');
    },
    /** Holds a pin low, or lets go of it. */
    hold: (pin: string, isHeld: boolean) => {
      if (isHeld) low.add(pin);
      else low.delete(pin);
      notify();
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

const SONAR = { VCC: 1, GND: 0, TRIG: '8', ECHO: '9' };
const DHT = { VCC: 1, GND: 0, SDA: '7' };

/** Asks a distance sensor with a pulse, and returns how long its echo lasts. */
function echoOf(pins: Record<string, PinSource>, distance: number, request = 10) {
  const { set, wait, signals } = setUp('hcsr04', pins, { distance });
  set('8', true);
  wait(request);
  set('8', false);
  let length = 0;
  for (let i = 0; i < 40_000; i++) {
    wait(1);
    if (signals()['9']) length++;
  }
  return length;
}

test('a distance sensor answers with a pulse as long as the sound was on its way', () => {
  expect(echoOf(SONAR, 100)).toBeCloseTo(5831, -1);
  expect(echoOf(SONAR, 2)).toBeCloseTo(117, -1);
  expect(echoOf(SONAR, 100, 3)).toBe(0);
  expect(echoOf({ ...SONAR, VCC: null }, 100)).toBe(0);
  expect(setUp('hcsr04', SONAR).signals()).toEqual({ '9': false });
  expect(setUp('hcsr04', { ...SONAR, GND: null }).signals()).toEqual({});
});

/** Asks a DHT22, and returns the bytes that it sends. */
function readDht(settings: Record<string, number>, pins: Record<string, PinSource> = DHT) {
  const { hold, wait, signals } = setUp('dht22', pins, settings);
  hold('7', true);
  wait(1100);
  hold('7', false);
  const pulses: number[] = [];
  let length = 0;
  for (let i = 0; i < 6000; i++) {
    wait(1);
    if (signals()['7']) length++;
    else if (length > 0) {
      pulses.push(length);
      length = 0;
    }
  }
  expect(signals()).toEqual({});
  const bits = pulses.slice(1).map((pulse) => (pulse > 50 ? '1' : '0'));
  return bits
    .join('')
    .match(/.{8}/g)
    ?.map((byte) => Number.parseInt(byte, 2));
}

test('a DHT22 sends humidity, temperature and a checksum', () => {
  expect(readDht({ humidity: 65.2, temperature: 35.1 })).toEqual([2, 140, 1, 95, 238]);
  expect(readDht({ humidity: 65.2, temperature: -10.1 })).toEqual([2, 140, 128, 101, 115]);
  expect(readDht({ humidity: 50, temperature: 20 }, { ...DHT, VCC: null })).toBeUndefined();
});

test('a sensor that is removed while it answers lets go of its pin', () => {
  const { hold, wait, signals, devices } = setUp('dht22', DHT, { humidity: 50, temperature: 20 });
  hold('7', true);
  wait(1100);
  hold('7', false);
  wait(50);
  expect(signals()).toEqual({ '7': false });
  devices.setWiring([]);
  expect(signals()).toEqual({});
  wait(6000);
  expect(signals()).toEqual({});
});

const I2C_LCD = { GND: 0, VCC: 1, SDA: '1', SCL: '2' };
const OLED = { GND: 0, VIN: 1, '3V3': null, DATA: '1', CLK: '2' };

test('an LCD shows what its I2C adapter receives, one half of a byte at a time', () => {
  const { send, state } = setUp('lcd1602i2c', I2C_LCD);
  const half = (value: number) => {
    for (const byte of [value | 0x08, value | 0x0c, value | 0x08]) send(0x27, byte);
  };
  const byte = (value: number, rs = 0) => {
    half((value & 0xf0) | rs);
    half(((value << 4) & 0xf0) | rs);
  };
  for (const value of [0x30, 0x30, 0x30, 0x20]) half(value);
  for (const value of [0x28, 0x0c, 0x01, 0x06]) byte(value);
  for (const character of 'Hi') byte(character.charCodeAt(0), 1);
  expect(state()).toMatchObject({ on: true, backlight: true, cursorX: 2 });
  expect(state()).toHaveProperty('characters.0', 72);
  expect(state()).toHaveProperty('characters.1', 105);
  send(0x27, 0);
  expect(state()).toMatchObject({ on: true, backlight: false });
});

/** The pixels of an OLED display that are lit, as 'x,y'. */
function litPixels(state: DeviceState | undefined) {
  if (state?.kind !== 'ssd1306' || state.pixels === null) return null;
  const columns = atob(state.pixels);
  return Array.from({ length: 128 * 64 }, (_, i) => [i % 128, Math.floor(i / 128)] as const)
    .filter(([x, y]) => (columns.charCodeAt((y >> 3) * 128 + x) >> (y & 7)) & 1)
    .map(([x, y]) => `${x},${y}`);
}

test('an OLED display shows its memory once it is on', () => {
  const { send, state } = setUp('ssd1306', OLED);
  send(0x3c, 0x00, 0x20, 0x00, 0xa1, 0xc8, 0x21, 10, 11, 0x22, 1, 2);
  // Four bytes fill the window of two columns and two lines, and the fifth starts again.
  send(0x3c, 0x40, 0x00, 0x01, 0x80, 0x00, 0x02);
  expect(litPixels(state())).toBeNull();
  // A command can also arrive in parts, each after its own control byte.
  send(0x3c, 0x80, 0x8d, 0x80, 0x14);
  send(0x3c, 0x00, 0xaf);
  expect(litPixels(state())).toEqual(['11,8', '10,9', '10,23']);
  send(0x3c, 0x00, 0xc0);
  expect(litPixels(state())).toEqual(['10,40', '10,54', '11,55']);
  send(0x3c, 0x00, 0xa7);
  expect(litPixels(state())).toHaveLength(128 * 64 - 3);
});

test('a part answers only at its address, on its pins and with power', () => {
  expect(setUp('ssd1306', OLED).send(0x3c)).toBe(true);
  expect(setUp('ssd1306', OLED).send(0x3d)).toBe(false);
  expect(setUp('ssd1306', { ...OLED, VIN: null }).send(0x3c)).toBe(false);
  expect(setUp('ssd1306', { ...OLED, VIN: null, '3V3': 1 }).send(0x3c)).toBe(true);
  expect(setUp('ssd1306', { ...OLED, DATA: '2', CLK: '1' }).send(0x3c)).toBe(false);
});

test('a part also follows a program that sets the I2C pins itself', () => {
  const { hold, signals, state } = setUp('lcd1602i2c', I2C_LCD);
  const isDataLow = () => signals()['1'] === false;
  const clock = () => {
    hold('2', false);
    const isLow = isDataLow();
    hold('2', true);
    return isLow;
  };
  const start = () => {
    hold('1', false);
    hold('2', false);
    hold('1', true);
    hold('2', true);
  };
  /** Sends a byte, and returns whether it was acknowledged. */
  const send = (byte: number) => {
    for (let bit = 7; bit >= 0; bit--) {
      hold('1', ((byte >> bit) & 1) === 0);
      clock();
    }
    hold('1', false);
    return clock();
  };
  const stop = () => {
    hold('1', true);
    hold('2', false);
    hold('1', false);
  };
  start();
  expect(send(0x27 << 1)).toBe(true);
  expect(send(0x05)).toBe(true);
  expect(state()).toMatchObject({ backlight: false });
  start();
  expect(send((0x27 << 1) | 1)).toBe(true);
  expect(Array.from({ length: 8 }, () => (clock() ? 0 : 1)).join('')).toBe('00000101');
  clock();
  stop();
  start();
  expect(send(0x26 << 1)).toBe(false);
  stop();
  expect(signals()).toEqual({});
});

const CLOCK = { '5V': 1, GND: 0, SDA: '1', SCL: '2', SQW: '3' };
afterEach(() => void vi.useRealTimers());

function clockAt(...time: [number, number, number, number, number, number]) {
  vi.useFakeTimers({ now: new Date(...time) });
  return setUp('ds1307', CLOCK);
}

test("a clock starts at the computer's time and goes on in simulated time", () => {
  // A Thursday, one second before a leap day.
  const { receive, wait } = clockAt(2024, 1, 28, 23, 59, 59);
  expect(receive(0x68, 0, 7)).toBe('59 59 23 03 28 02 24');
  wait(999_999);
  expect(receive(0x68, 0, 1)).toBe('59');
  wait(1);
  expect(receive(0x68, 0, 7)).toBe('00 00 00 04 29 02 24');
  wait(86_400_000_000);
  expect(receive(0x68, 0, 7)).toBe('00 00 00 05 01 03 24');
});

test('a clock can be set, stopped and used with 12 hours, and has free memory', () => {
  const { receive, send, wait } = clockAt(2026, 0, 1, 12, 0, 0);
  wait(700_000);
  // 11:59:58 PM on the last day of the week. Setting the seconds begins a new one.
  send(0x68, 0, 0x58, 0x59, 0x71, 7, 0x31, 0x12, 0x25);
  wait(1_000_000);
  expect(receive(0x68, 0, 3)).toBe('59 59 71');
  wait(1_000_000);
  expect(receive(0x68, 0, 7)).toBe('00 00 52 01 01 01 26');
  send(0x68, 0, 0x80);
  wait(5_000_000);
  expect(receive(0x68, 0, 1)).toBe('80');
  send(0x68, 0x3f, 0xab);
  expect(receive(0x68, 0x3f, 2)).toBe('ab 80');
});

test('a clock pulls its output low at each new second', () => {
  const { send, signals, wait } = clockAt(2026, 0, 1, 12, 0, 0);
  expect(signals()).toEqual({});
  send(0x68, 7, 0x10);
  wait(400_000);
  expect(signals()).toEqual({ 3: false });
  wait(200_000);
  expect(signals()).toEqual({});
  wait(500_000);
  expect(signals()).toEqual({ 3: false });
  send(0x68, 7, 0x80);
  wait(1_000_000);
  expect(signals()).toEqual({});
});

test('a motion sensor measures gravity and rotation once it is awake', () => {
  const pins = { VCC: 1, GND: 0, SDA: '1', SCL: '2', AD0: null };
  const settings = { roll: 90, pitch: 0, turnX: 0, turnY: -100, turnZ: 500 };
  const { receive, send } = setUp('mpu6050', pins, settings);
  const all = () => receive(0x68, 0x3b, 14);
  expect(receive(0x68, 0x75, 1)).toBe('68');
  expect(all()).toBe(Array(14).fill('00').join(' '));
  send(0x68, 0x6b, 0);
  // 500 degrees a second are too fast for the most sensitive range.
  expect(all()).toBe('00 00 40 00 00 00 f0 b0 00 00 cc d4 7f ff');
  send(0x68, 0x1b, 0x18, 0x18);
  expect(all()).toBe('00 00 08 00 00 00 f0 b0 00 00 f9 9b 1f fc');
  send(0x68, 0x6b, 0x80);
  expect(receive(0x68, 0x6b, 1)).toBe('40');
  expect(receive(0x68, 0x1c, 1)).toBe('00');
});

test('a motion sensor moves to another address, next to a clock', () => {
  const pins = { VCC: 1, GND: 0, SDA: '1', SCL: '2', AD0: 1 };
  expect(setUp('mpu6050', pins).send(0x68)).toBe(false);
  expect(setUp('mpu6050', pins).send(0x69)).toBe(true);
  expect(setUp('mpu6050', { ...pins, AD0: 0 }).send(0x68)).toBe(true);
});

test('a keypad joins the row and column of each key that is held', () => {
  const pins = { R1: '1', R2: '2', R3: '3', R4: '4', C1: '5', C2: '6', C3: '7', C4: '8' };
  const { hold, operate, signals } = setUp('keypad', pins);
  hold('2', true);
  expect(signals()).toEqual({});
  operate({ 5: 1 });
  expect(signals()).toEqual({ 6: false });
  hold('2', false);
  expect(signals()).toEqual({});
  // Libraries also scan the other way around.
  hold('6', true);
  expect(signals()).toEqual({ 2: false });
  hold('6', false);
  // Three keys at the corners of a rectangle also show the fourth one.
  operate({ 1: 1, 2: 1, 5: 1 });
  hold('2', true);
  expect(signals()).toEqual({ 1: false, 5: false, 6: false });
  operate({});
  expect(signals()).toEqual({});
});

/** Sends colors as 0xGGRRBB to pin 6, the way WS2812 lights expect them. */
function sendColors({ set, wait }: ReturnType<typeof setUp>, colors: number[]) {
  for (const color of colors) {
    for (let bit = 23; bit >= 0; bit--) {
      const isOne = (color >> bit) & 1;
      set('6', true);
      wait(isOne ? 0.8 : 0.4);
      set('6', false);
      wait(isOne ? 0.45 : 0.85);
    }
  }
}

test('lights show their colors after a pause', () => {
  const lights = setUp('pixels', { VCC: 1, GND: 0, DIN: '6' }, { count: 3, skip: 1 });
  expect(lights.state()).toEqual({ kind: 'pixels', colors: [] });
  lights.wait(300);
  sendColors(lights, [0x111111, 0x00ff00, 0x804020]);
  lights.wait(300);
  const colors = [0xff0000, 0x408020, 0];
  expect(lights.state()).toEqual({ kind: 'pixels', colors });
  // The next message starts again at the first light, and the others keep their color.
  sendColors(lights, [0, 0x0000ff]);
  expect(lights.state()).toEqual({ kind: 'pixels', colors });
  lights.wait(300);
  expect(lights.state()).toEqual({ kind: 'pixels', colors: [0x0000ff, 0x408020, 0] });
});

test('lights without power stay dark', () => {
  const lights = setUp('pixels', { VDD: null, VSS: 0, DIN: '6' }, { count: 1, skip: 0 });
  lights.wait(300);
  sendColors(lights, [0xffffff]);
  lights.wait(300);
  expect(lights.state()).toEqual({ kind: 'pixels', colors: [] });
});

test('a knob sends one pulse per notch, whose order gives the direction', () => {
  const pins = { CLK: '2', DT: '3', SW: '4', VCC: 1, GND: 0 };
  const { operate, signals, wait } = setUp('ky040', pins);
  const levels = () => [signals()['2'], signals()['3'], signals()['4']];
  const watch = () =>
    Array.from({ length: 5 }, () => {
      const now = levels().slice(0, 2);
      wait(2000);
      return now.map(Number).join('');
    }).join(' ');
  expect(levels()).toEqual([true, true, undefined]);
  operate({ angle: 18, pressed: 0 });
  wait(1000);
  expect(watch()).toBe('01 00 10 11 11');
  operate({ angle: 0, pressed: 0 });
  wait(1000);
  expect(watch()).toBe('10 00 01 11 11');
  // Past zero, it goes on in the same direction.
  operate({ angle: 342, pressed: 1 });
  wait(1000);
  expect(levels()[2]).toBe(false);
  expect(watch()).toBe('10 00 01 11 11');
});

test('a stepper motor follows the order of its coils', () => {
  const { set, state } = setUp('stepper', { 'A+': '1', 'B+': '2', 'A-': '3', 'B-': '4' });
  const coils = ['1', '2', '3', '4'];
  const hold = (...on: string[]) => {
    for (const coil of coils) if (on.includes(coil)) set(coil, true);
    for (const coil of coils) if (!on.includes(coil)) set(coil, false);
  };
  hold('1');
  hold('2');
  hold('3');
  expect(state()).toEqual({ kind: 'stepper', angle: 3.6 });
  hold('3', '4');
  expect(state()).toEqual({ kind: 'stepper', angle: 4.5 });
  // The last coil that lets go pulls the shaft towards itself, and then it stays there.
  hold();
  expect(state()).toEqual({ kind: 'stepper', angle: 5.4 });
  hold('3');
  hold('2');
  hold('1');
  hold('4');
  expect(state()).toEqual({ kind: 'stepper', angle: 358.2 });
});

test('a display with four rows shows the rest of each line two rows further down', () => {
  const { send, state } = setUp('lcd2004i2c', I2C_LCD);
  const byte = (value: number, rs = 0) => {
    for (const half of [value & 0xf0, (value << 4) & 0xf0]) {
      for (const bits of [0x08, 0x0c, 0x08]) send(0x27, half | rs | bits);
    }
  };
  for (const value of [0x30, 0x30, 0x30, 0x20]) {
    for (const bits of [0x08, 0x0c, 0x08]) send(0x27, value | bits);
  }
  for (const value of [0x28, 0x0e, 0x01, 0x06]) byte(value);
  // Where Arduino's libraries say that each row starts.
  [0x00, 0x40, 0x14, 0x54].forEach((start, row) => {
    byte(0x80 | start);
    byte(0x41 + row, 1);
  });
  const shown = state();
  if (shown?.kind !== 'lcd1602') throw new Error('Not a display');
  const text = String.fromCharCode(...shown.characters);
  expect(text).toBe(['A', 'B', 'C', 'D'].map((row) => row.padEnd(20)).join(''));
  expect(shown).toMatchObject({ cursorX: 1, cursorY: 3 });
});

test('lights also take whole messages, and then ignore pulses', () => {
  let send: (pin: string, bits: boolean[]) => void = () => {};
  let notify = () => {};
  let isHigh = false;
  let now = 0;
  const devices = createDevices({
    isHigh: () => isHigh,
    isLow: () => !isHigh,
    at: () => {},
    setI2c: () => {},
    setSpi: () => {},
    setSignals: () => {},
    onPinChange: (listener) => {
      notify = listener;
    },
    onMessage: (listener) => {
      send = listener;
    },
    time: () => now,
  });
  const pins = { VCC: 1, GND: 0, DIN: '6' };
  devices.setWiring([{ id: 'x', kind: 'pixels', pins, settings: { count: 1, skip: 1 } }]);
  const bits = [0x123456, 0x00ff80].flatMap((color) =>
    Array.from({ length: 24 }, (_, i) => ((color >> (23 - i)) & 1) === 1),
  );
  send('7', bits);
  expect(devices.read().x).toEqual({ kind: 'pixels', colors: [] });
  send('6', bits);
  for (let i = 0; i < 100; i++) {
    isHigh = !isHigh;
    now += 6;
    notify();
  }
  now += 100;
  expect(devices.read().x).toEqual({ kind: 'pixels', colors: [0xff0080] });
});

test('an infrared receiver sends what a remote button means, and repeats while it is held', () => {
  const { operate, signals, wait } = setUp('irReceiver', { VCC: 1, GND: 0, DAT: '2' }, { code: 0 });
  /** Lengths of the levels on the pin, in units of 560 microseconds. */
  const listen = (duration: number) => {
    const lengths: number[] = [];
    let level = signals()['2'];
    let length = 0;
    for (let time = 0; time < duration; time += 10) {
      wait(10);
      length += 10;
      if (signals()['2'] === level) continue;
      lengths.push(Math.round(length / 560));
      level = signals()['2'];
      length = 0;
    }
    return lengths;
  };
  expect(listen(1000)).toEqual([]);
  expect(signals()['2']).toBe(true);
  operate({ code: 0xa2 });
  operate({ code: 0 });
  const [first, leader, gap, ...bits] = listen(109_000);
  expect([first, leader, gap]).toEqual([0, 16, 8]);
  const sent = bits.filter((_, i) => i % 2 === 1).map((length) => (length === 3 ? '1' : '0'));
  expect(sent.join('')).toBe('00000000' + '11111111' + '10100010' + '01011101');
  expect(listen(200_000)).toEqual([]);

  operate({ code: 0x30 });
  expect(listen(109_000)).toHaveLength(68);
  // The first length includes the pause after the message.
  expect(listen(110_000).slice(1)).toEqual([16, 4, 1]);
  operate({ code: 0 });
});

test('a weight sensor sends 24 bits per reading, and the pulses after them set the gain', () => {
  const pins = { VCC: 1, GND: 0, DT: '3', SCK: '4' };
  const { operate, set, signals, wait } = setUp('hx711', pins, { weight: 1000 });
  const isReady = () => signals()['3'] === false;
  const read = (pulses = 25) => {
    let value = 0;
    for (let i = 0; i < pulses; i++) {
      set('4', true);
      wait(1);
      if (i < 24) value = (value << 1) | Number(signals()['3']);
      set('4', false);
      wait(1);
    }
    return value;
  };
  expect(isReady()).toBe(false);
  wait(400_000);
  expect(isReady()).toBe(true);
  expect(read(27)).toBe(419_430);
  expect(isReady()).toBe(false);
  wait(100_000);
  expect(read()).toBe(209_715);
  operate({ weight: 0 });
  wait(100_000);
  expect(read()).toBe(0);
  wait(100_000);
  // A long pulse switches it off, and its first reading then takes longer.
  set('4', true);
  wait(100);
  expect(isReady()).toBe(false);
  set('4', false);
  wait(300_000);
  expect(isReady()).toBe(false);
  wait(100_000);
  expect(isReady()).toBe(true);
});

const SCREEN = {
  ...{ VCC: 1, GND: 0, LED: 1, CS: '10', 'D/C': '9', RST: '8' },
  ...{ SCK: '13', MOSI: '11', MISO: '12' },
};

function setUpScreen(pins: Record<string, PinSource> = SCREEN) {
  const board = setUp('ili9341', pins);
  const { set, hold, wait, state } = board;
  return {
    ...board,
    send: (transfer: (byte: number) => unknown, command: number, ...data: number[]) => {
      hold('10', true);
      set('9', false);
      transfer(command);
      set('9', true);
      const answers = data.map(transfer);
      hold('10', false);
      return answers;
    },
    /** Finds the pixels that are not black, as column, row and color. */
    pixels: () => {
      wait(50_000);
      const shown = state();
      if (shown?.kind !== 'ili9341' || shown.pixels === null) return null;
      const bytes = Buffer.from(shown.pixels, 'base64');
      return Array.from({ length: 240 * 320 }, (_, i) => bytes.readUInt16LE(2 * i)).flatMap(
        (color, i) => (color ? [[i % 240, Math.floor(i / 240), color.toString(16)]] : []),
      );
    },
  };
}

test('a colour screen shows pixels in every orientation', () => {
  const { send, spi, pixels, state } = setUpScreen();
  const draw = (orientation: number, color = 0xf800) => {
    send(spi, 0x36, orientation);
    send(spi, 0x2a, 0, 5, 0, 6);
    send(spi, 0x2b, 0, 7, 0, 7);
    send(spi, 0x2c, color >> 8, color & 0xff, 0, 0x1f);
    const drawn = pixels();
    send(spi, 0x2c, 0, 0, 0, 0);
    return drawn;
  };
  expect(state()).toEqual({ kind: 'ili9341', isLit: true, pixels: null });
  send(spi, 0x11);
  send(spi, 0x3a, 0x55);
  send(spi, 0x29);
  expect(send(spi, 0x0a, 0)).toEqual([0x9c]);
  // As Adafruit's library sets them for its rotations 0 to 3.
  expect(draw(0x48)).toEqual([
    [5, 7, 'f800'],
    [6, 7, '1f'],
  ]);
  expect(draw(0x28)).toEqual([
    [232, 5, 'f800'],
    [232, 6, '1f'],
  ]);
  expect(draw(0x88)).toEqual([
    [233, 312, '1f'],
    [234, 312, 'f800'],
  ]);
  expect(draw(0xe8)).toEqual([
    [7, 313, '1f'],
    [7, 314, 'f800'],
  ]);
  // Without the bit for it, red and blue change places.
  expect(draw(0x40)?.[0]).toEqual([5, 7, '1f']);
  send(spi, 0x28);
  expect(pixels()).toBeNull();
});

test('a colour screen only listens while it is selected, and needs power for its light', () => {
  const { spi, send, pixels, state } = setUpScreen({ ...SCREEN, LED: null, MISO: null });
  for (const byte of [0x11, 0x29]) spi(byte);
  expect(pixels()).toBeNull();
  expect(state()).toMatchObject({ isLit: false });
  expect(send(spi, 0x0a, 0)).toEqual([0xff]);
  send(spi, 0x11);
  send(spi, 0x29);
  expect(pixels()).toEqual([]);
});

test('a colour screen follows programs that set the SPI pins themselves', () => {
  const { send, set, pixels } = setUpScreen();
  const byHand = (byte: number) => {
    for (let bit = 7; bit >= 0; bit--) {
      set('11', ((byte >> bit) & 1) === 1);
      set('13', true);
      set('13', false);
    }
  };
  send(byHand, 0x11);
  send(byHand, 0x3a, 0x55);
  send(byHand, 0x36, 0x48);
  send(byHand, 0x29);
  send(byHand, 0x2c, 0x07, 0xe0);
  expect(pixels()).toEqual([[0, 0, '7e0']]);
});

test('a shift register shows its bits when the latch goes high', () => {
  const wires = { VCC: 1, GND: 0, DS: '11', SHCP: '13', STCP: '10', MR: '9', OE: '8' };
  const chip = setUp('shiftRegister', wires, { count: 8, skip: 0 });
  const shown = () => {
    const state = chip.state();
    if (state?.kind !== 'shiftRegister') throw new Error('Not a shift register');
    const { on, ...outputs } = state.switches;
    return on ? [7, 6, 5, 4, 3, 2, 1, 0].map((i) => outputs[`Q${i}`]).join('') : 'off';
  };
  const latch = () => {
    chip.set('10', true);
    chip.set('10', false);
  };
  chip.set('9', true);
  for (const bit of [1, 1, 0, 1]) {
    chip.set('11', bit === 1);
    chip.set('13', true);
    chip.set('13', false);
  }
  expect(shown()).toBe('00000000');
  latch();
  expect(shown()).toBe('00001101');
  // The SPI hardware sends whole bytes.
  chip.spi(0xa6);
  latch();
  expect(shown()).toBe('10100110');
  chip.set('8', true);
  expect(shown()).toBe('off');
  chip.set('8', false);
  chip.hold('9', true);
  expect(shown()).toBe('10100110');
  latch();
  expect(shown()).toBe('00000000');
  expect(
    setUp('shiftRegister', { ...wires, VCC: null }, { count: 8, skip: 0 }).state(),
  ).toMatchObject({ switches: { on: 0 } });
});
