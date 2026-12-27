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
