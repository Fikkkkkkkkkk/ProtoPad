import { expect, test } from 'vitest';
import {
  certainErrors,
  directives,
  place,
  readPrototypes,
  splitCommand,
  wrongHeaders,
} from './fastCli';

const FILE = 'C:\\t\\sketch.ino';
const SOURCE = 'int led = 25;\nvoid setup() {}\nvoid loop() { blink(); }\nvoid blink() {}';
const line = (n: number) => `#line ${n} "C:\\\\t\\\\sketch.ino"`;
const CPP = [
  '#include <Arduino.h>',
  line(1),
  line(1),
  'int led = 25;',
  line(2),
  'void setup();',
  line(3),
  'void loop();',
  line(4),
  'void blink();',
  line(2),
  ...SOURCE.split('\n').slice(1),
].join('\n');
const prototypes = {
  code: 'void setup();\nvoid loop();\nvoid blink();',
  before: 'void setup(',
};

test('only library choices count, unless they are conditional', () => {
  expect(directives('#include <A.h>\n#define X 1\nint a;')).toBe('#include <A.h>');
  expect(directives('#define X 1\n#if X\n  #include <A.h>\n#endif')).toBe(
    '#define X 1\n#if X\n#include <A.h>\n#endif',
  );
});

test('splits a printed command into its arguments', () => {
  expect(splitCommand('"C:\\\\a b\\\\g++" -c "-DN=\\"Pi Pico\\"" -Os')).toEqual([
    'C:\\a b\\g++',
    '-c',
    '-DN="Pi Pico"',
    '-Os',
  ]);
});

test('finds the declarations, also when the sketch starts with a function', () => {
  expect(readPrototypes(SOURCE, CPP)).toEqual(prototypes);
  const cpp = [
    '#include <Arduino.h>',
    line(1),
    line(1),
    'void setup();',
    line(1),
    'void setup() {}',
  ];
  expect(readPrototypes('void setup() {}', cpp.join('\n'))).toEqual({
    code: 'void setup();',
    before: 'void setup(',
  });
});

test('keeps line numbers when the sketch grows, and gives up when the place is unclear', () => {
  const placed = place(`int more;\n${SOURCE}`, { prototypes }, FILE)?.split('\n') ?? [];
  expect(placed[placed.indexOf('void setup() {}') - 1]).toBe(line(3));
  expect(place('void setup() { led = 1; }', { prototypes }, FILE)).not.toBeNull();
  expect(place('void start() {}', { prototypes }, FILE)).toBeNull();
  expect(place(`${SOURCE}\nvoid setup() {}`, { prototypes }, FILE)).toBeNull();
});

test('reports only errors that the declarations cannot have caused', () => {
  const error = (message: string, file = FILE) => `${file}:3:5: error: ${message}\r\n  3 | x\r\n`;
  expect(certainErrors(error("expected ';' before 'x'"), SOURCE, FILE)).toEqual([
    { message: "expected ';' before 'x'", line: 3, column: 5 },
  ]);
  expect(certainErrors(error("'lde' was not declared in this scope"), SOURCE, FILE)).toHaveLength(
    1,
  );
  expect(certainErrors(error("'blink' was not declared in this scope"), SOURCE, FILE)).toBeNull();
  expect(certainErrors(error('expected x', 'prototypes'), SOURCE, FILE)).toBeNull();
  expect(certainErrors('', SOURCE, FILE)).toBeNull();
});

test('suggests the library that works on the board', () => {
  const replacements = { 'Servo.h': 'ESP32Servo.h' };
  const source = '// #include <Servo.h>\n#include <ESP32Servo.h>\n#include <Servo.h>';
  expect(wrongHeaders(source, replacements)).toEqual([
    {
      message: 'Servo.h does not work on this board. Use ESP32Servo.h instead.',
      line: 3,
      column: 10,
    },
  ]);
  expect(wrongHeaders(source, {})).toEqual([]);
});
