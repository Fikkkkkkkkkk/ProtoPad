import { expect, test } from 'vitest';
import { type CliReport, inTurn, toDiagnostics } from './arduinoCli';

const SKETCH = 'C:\\temp\\sketch\\sketch.ino';
const failed = (report: Partial<CliReport>) => toDiagnostics({ success: false, ...report }, SKETCH);

test('keeps errors with their position, and drops warnings and quoted code', () => {
  const diagnostics = [
    { severity: 'WARNING', message: 'unused', file: SKETCH, line: 1, column: 1 },
    { severity: 'ERROR', message: "expected ';'\n }\n ^", file: SKETCH, line: 3, column: 1 },
    { severity: 'FATAL', message: 'in a library', file: 'C:\\lib.h', line: 9, column: 9 },
  ];
  expect(failed({ builder_result: { diagnostics } })).toEqual([
    { message: "expected ';'", line: 3, column: 1 },
    { message: 'in a library', line: null, column: null },
  ]);
});

test('falls back to the compiler text without the temporary path, then to the error', () => {
  const place = { line: null, column: null };
  expect(failed({ compiler_err: `${SKETCH}: too big\n`, error: 'exit 1' })).toEqual([
    { message: 'sketch.ino: too big', ...place },
  ]);
  expect(failed({ error: 'exit 1' })).toEqual([{ message: 'exit 1', ...place }]);
});

test('inTurn never overlaps tasks, and continues after a failure', async () => {
  const log: string[] = [];
  const task = (name: string, fails = false) =>
    inTurn(async () => {
      log.push(`${name} starts`);
      await new Promise((resolve) => setTimeout(resolve, 5));
      log.push(`${name} ends`);
      if (fails) throw new Error(name);
      return name;
    });
  const results = await Promise.allSettled([task('a', true), task('b')]);
  expect(results).toMatchObject([{ status: 'rejected' }, { status: 'fulfilled', value: 'b' }]);
  expect(log).toEqual(['a starts', 'a ends', 'b starts', 'b ends']);
});

test('explains a missing library, at its line', () => {
  const message = 'Foo_Bar.h: No such file or directory\n #include <Foo_Bar.h>\n ^~~';
  const diagnostics = [{ severity: 'FATAL', message, file: SKETCH, line: 1, column: 10 }];
  const [problem] = failed({ builder_result: { diagnostics } });
  expect(problem).toMatchObject({ line: 1, column: 10 });
  expect(problem?.message).toMatch(/^Foo_Bar\.h was not found\..*arduino-cli lib search Foo_Bar$/);
});

test('explains functions that are missing', () => {
  const compiler_err = [
    "C:\\Temp\\x.ltrans0.o: In function `main':",
    "C:\\cores\\arduino/main.cpp:43: undefined reference to `setup'",
    "C:\\cores\\arduino/main.cpp:46: undefined reference to `loop'",
    "sketch.ino:2: undefined reference to `blink(int)'",
    "sketch.ino:3: undefined reference to `blink(int)'",
    'collect2.exe: error: ld returned 1 exit status',
  ].join('\r\n');
  expect(failed({ compiler_err }).map((d) => d.message)).toEqual([
    'The sketch has no setup() function. Add: void setup() { }',
    'The sketch has no loop() function. Add: void loop() { }',
    'blink(int) is declared, but its code is missing',
  ]);
});
