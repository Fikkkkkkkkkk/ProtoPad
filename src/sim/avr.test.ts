import { expect, test } from 'vitest';
import { createMega, createNano, createUno } from './avr';
import { MEGA_HEX, NANO_HEX } from './avrBoards.fixture';
import { BLINK_HEX } from './blink.fixture';
import { parseHex } from './hex';

/** For tests whose timing matters to the clock cycle. */
const CYCLES_PER_MICROSECOND = 16;

test('Blink toggles pin 13 every second', () => {
  const uno = createUno(BLINK_HEX);
  const levelAfter = (seconds: number) => {
    uno.run(seconds * 1e6);
    uno.readLevels();
    uno.run(1000 / CYCLES_PER_MICROSECOND);
    return uno.readLevels();
  };
  expect(levelAfter(0.9)).toEqual({ '13': 1 });
  expect(levelAfter(0.2)).toEqual({ '13': 0 });
  expect(levelAfter(0.8)).toEqual({ '13': 0 });
  expect(levelAfter(0.2)).toEqual({ '13': 1 });
});

test('readLevels averages the level since the previous read', () => {
  const uno = createUno(BLINK_HEX);
  uno.run(2.001 * 1e6);
  expect(uno.readLevels()['13']).toBeCloseTo(0.5, 2);
});

test('parseHex places bytes at their address, low byte first', () => {
  const words = parseHex(':0400020034127856E6\r\n:00000001FF\r\n', 16);
  expect([...words]).toEqual([0, 0x1234, 0x5678, 0, 0, 0, 0, 0]);
});

test.each([
  ['an empty program', '', 'no end record'],
  ['text that is not HEX', 'hello', 'Invalid HEX line'],
  ['a wrong checksum', ':0400020034127856E7\n:00000001FF', 'checksum'],
  ['a wrong length', ':0500020034127856E5\n:00000001FF', 'length'],
  ['a program that is too big', ':0400020034127856E6\n:00000001FF', 'does not fit'],
])('parseHex rejects %s', (_, hex, message) => {
  expect(() => parseHex(hex, 4)).toThrow(message);
});

/** Builds HEX from machine code words. */
function program(...words: number[]) {
  const records = words.map((word, i) => {
    const bytes = [2, (i * 2) >> 8, (i * 2) & 0xff, 0, word & 0xff, word >> 8];
    bytes.push(-bytes.reduce((a, b) => a + b, 0) & 0xff);
    return `:${bytes.map((b) => b.toString(16).padStart(2, '0')).join('')}`;
  });
  return [...records, ':00000001FF'].join('\n');
}

const NOP = 0x0000;
const ENABLE_PULL_UP = 0x9a5a; // sbi PORTD, 2

/** Copies input pin 2 to output pin 13 forever. */
const copyPin2 = (setup: number) =>
  createUno(
    program(
      0x9a25, // sbi DDRB, 5
      setup,
      0x994a, // loop: sbic PIND, 2
      0x9a2d, // sbi PORTB, 5
      0x9b4a, // sbis PIND, 2
      0x982d, // cbi PORTB, 5
      0xcffb, // rjmp loop
    ),
  );

test('inputs follow the circuit, and an undriven pin follows its pull-up', () => {
  for (const [setup, undriven] of [
    [ENABLE_PULL_UP, 1],
    [NOP, 0],
  ] as const) {
    const uno = copyPin2(setup);
    const outputWith = (inputs: Record<string, number>) => {
      uno.setInputs(inputs);
      uno.run(100 / CYCLES_PER_MICROSECOND);
      uno.readLevels();
      uno.run(100 / CYCLES_PER_MICROSECOND);
      return uno.readLevels()['13'];
    };
    expect(outputWith({})).toBe(undriven);
    expect(outputWith({ '2': 0 })).toBe(0);
    expect(outputWith({ '2': 1 })).toBe(1);
    expect(outputWith({})).toBe(undriven);
    expect(uno.readPulls()).toEqual(undriven ? { '2': 1 } : {});
  }
});

test('PWM gives a steady level, however the reads line up with its cycles', () => {
  const uno = createUno(
    program(
      0x9a56, // sbi DDRD, 6
      0xe803, // ldi r16, 0x83
      0xbd04, // out TCCR0A, r16   ; fast PWM on pin 6
      0xe30f, // ldi r16, 63
      0xbd07, // out OCR0A, r16    ; high for 64 of 256 steps
      0xe003, // ldi r16, 3
      0xbd05, // out TCCR0B, r16   ; clock / 64
      0xcfff, // rjmp .
    ),
  );
  uno.run(100_000 / CYCLES_PER_MICROSECOND);
  uno.readLevels();
  for (const cycles of [256_000, 250_001, 261_234, 299_999, 40_000]) {
    uno.run(cycles / CYCLES_PER_MICROSECOND);
    expect(uno.readLevels()['6']).toBeCloseTo(0.25, 2);
  }
});

test('serial output is read once', () => {
  const uno = createUno(
    program(
      0xe008, // ldi r16, 8
      ...[0x9300, 0x00c1], // sts UCSR0B, r16   ; enable the transmitter
      0xe408, // ldi r16, 'H'
      ...[0x9300, 0x00c6], // sts UDR0, r16
      ...[0x9110, 0x00c0], // wait: lds r17, UCSR0A
      0xff15, // sbrs r17, 5       ; until the buffer is empty
      0xcffc, // rjmp wait
      0xe609, // ldi r16, 'i'
      ...[0x9300, 0x00c6], // sts UDR0, r16
      0xcfff, // rjmp .
    ),
  );
  uno.run(10_000 / CYCLES_PER_MICROSECOND);
  expect(uno.readSerial()).toBe('Hi');
  expect(uno.readSerial()).toBe('');
});

test('analog inputs are converted against 5V', () => {
  const uno = createUno(
    program(
      0x9a56, // sbi DDRD, 6
      0xe003, // ldi r16, 3
      0xbd05, // out TCCR0B, r16
      0xe803, // ldi r16, 0x83
      0xbd04, // out TCCR0A, r16   ; PWM on pin 6 shows the result
      0xe600, // ldi r16, 0x60     ; AVcc reference, top 8 bits in ADCH, channel 0
      ...[0x9300, 0x007c], // sts ADMUX, r16
      0xec07, // loop: ldi r16, 0xC7
      ...[0x9300, 0x007a], // sts ADCSRA, r16   ; start converting
      ...[0x9110, 0x007a], // wait: lds r17, ADCSRA
      0xfd16, // sbrc r17, 6
      0xcffc, // rjmp wait
      ...[0x9110, 0x0079], // lds r17, ADCH
      0xbd17, // out OCR0A, r17
      0xcff5, // rjmp loop
    ),
  );
  for (const level of [0.75, 0.25, 0.5]) {
    uno.setInputs({ A0: level });
    uno.run(100_000 / CYCLES_PER_MICROSECOND);
    uno.readLevels();
    uno.run(100_000 / CYCLES_PER_MICROSECOND);
    expect(uno.readLevels()['6']).toBeCloseTo(level, 2);
  }
});

test('a program receives all serial text, also what was sent before it opened the port', () => {
  const uno = createUno(
    program(
      0xe100, // ldi r16, 0x10
      ...[0x9300, 0x00c4], // sts UBRR0L, r16
      0xe108, // ldi r16, 0x18
      ...[0x9300, 0x00c1], // sts UCSR0B, r16   ; receive and transmit
      ...[0x9110, 0x00c0], // wait: lds r17, UCSR0A
      0xff17, // sbrs r17, 7
      0xcffc, // rjmp wait
      ...[0x9120, 0x00c6], // lds r18, UDR0
      ...[0x9320, 0x00c6], // sts UDR0, r18    ; send it back
      0xcff7, // rjmp wait
    ),
  );
  uno.sendSerial('Hi ');
  uno.sendSerial('→ there\n');
  // In slices, like the worker: waiting text is handed over at the start of each.
  for (let i = 0; i < 10; i++) uno.run(0.01 * 1e6);
  expect(uno.readSerial()).toBe('Hi → there\n');
});

const PWM_PINS = ['2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12', '13', '44', '45', '46'];

test('a Mega reads its 16 analog inputs, reacts to other pins, and dims 15 of them', () => {
  const mega = createMega(MEGA_HEX);
  mega.run(100_000);
  expect(mega.readSerial()).toBe('ready\r\n');
  const analog = Object.fromEntries(Array.from({ length: 16 }, (_, i) => [`A${i}`, i / 16]));
  const edges = ['2', '3', '18', '19', '20', '21', '15', '53'];
  for (const level of [0, 1]) {
    mega.setInputs({ ...analog, ...Object.fromEntries(edges.map((pin) => [pin, level])) });
    mega.run(1000);
  }
  // A8 has a pin change interrupt, and its level crossed the middle.
  mega.sendSerial('a');
  mega.run(100_000);
  const [readings, interrupts, time] = mega.readSerial().split('\r\n');
  expect(readings?.trim()).toBe(Array.from({ length: 16 }, (_, i) => i * 64).join(' '));
  expect(interrupts).toBe('6 7');
  expect(time).toBe('1');

  mega.readLevels();
  mega.run(100_000);
  const levels = mega.readLevels();
  PWM_PINS.forEach((pin, i) => {
    expect(Math.abs((levels[pin] ?? -1) - (15 * (i + 1)) / 255), `pin ${pin}`).toBeLessThan(0.01);
  });
  for (let pin = 22; pin < 44; pin++) expect(levels[pin], `pin ${pin}`).toBe(pin % 3 ? 0 : 1);
});

test('a Nano has two more analog inputs than the Uno', () => {
  const nano = createNano(NANO_HEX);
  nano.run(100_000);
  nano.setInputs(Object.fromEntries(Array.from({ length: 8 }, (_, i) => [`A${i}`, i / 8])));
  nano.sendSerial('a');
  nano.run(100_000);
  expect(nano.readSerial()).toContain('0 128 256 384 512 640 768 896');
  nano.readLevels();
  nano.run(50_000);
  expect(nano.readLevels()['9']).toBeCloseTo(0.2, 2);
});
