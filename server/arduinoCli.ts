import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { CompileResult, Diagnostic } from '../src/compiler/compiler.ts';
import type { BoardKind } from '../src/sim/board.ts';
import { cliEnv, packageDir, TOOLS_DIR } from './tools.ts';

const TIMEOUT_MS = 60_000;
const MAX_OUTPUT_BYTES = 10 * 1024 * 1024;

/** Tried in order. */
const COMMANDS = [
  ...(process.env.ARDUINO_CLI ? [process.env.ARDUINO_CLI] : []),
  join(TOOLS_DIR, 'bin', 'arduino-cli'),
  'arduino-cli',
];

/** The parts of `arduino-cli compile --json` that we use. */
export interface CliReport {
  success: boolean;
  compiler_err?: string;
  error?: string;
  compiler_out?: string;
  builder_result?: {
    diagnostics?: {
      severity: string;
      message: string;
      file?: string;
      line?: number;
      column?: number;
    }[];
  };
}

let previous: Promise<unknown> = Promise.resolve();

/**
 * Runs tasks one after another. Simultaneous first compiles overwrite each other's copy of the Arduino
 * core in arduino-cli's shared cache, and then fail without saying why.
 */
export function inTurn<T>(task: () => Promise<T>): Promise<T> {
  const result = previous.then(task);
  previous = result.catch(() => {});
  return result;
}

/** Compiles a sketch for a board of the package `arduino:avr` in its own temporary directory. */
export async function compileSketch(source: string, board = 'uno'): Promise<CompileResult> {
  const dir = await mkdtemp(join(tmpdir(), 'protopad-'));
  try {
    const sketchDir = join(dir, 'sketch');
    const sketch = join(sketchDir, 'sketch.ino');
    const out = join(dir, 'out');
    await mkdir(sketchDir);
    await writeFile(sketch, source);
    // The Uno's folder has the package.
    const report = await runCli('uno', [
      'compile',
      '--fqbn',
      `arduino:avr:${board}`,
      '--json',
      '--output-dir',
      out,
      // The default is a folder per sketch in the user's profile, which would pile up.
      '--build-path',
      join(dir, 'build'),
      sketchDir,
    ]);
    if (!report.success) return { ok: false, diagnostics: toDiagnostics(report, sketch) };
    return { ok: true, program: await readFile(join(out, 'sketch.ino.hex'), 'utf8') };
  } finally {
    // Virus scanners can briefly lock fresh files on Windows, hence the retries.
    await rm(dir, { recursive: true, force: true, maxRetries: 5 });
  }
}

export function toDiagnostics(report: CliReport, sketch: string): Diagnostic[] {
  const errors = (report.builder_result?.diagnostics ?? [])
    .filter((d) => d.severity === 'ERROR' || d.severity === 'FATAL')
    .map(({ message, file, line, column }) => {
      const inSketch = file === sketch;
      return {
        // The lines after the first repeat the source code, which the editor already shows.
        message: explain(message.split('\n')[0] ?? message),
        line: (inSketch && line) || null,
        column: (inSketch && column) || null,
      };
    });
  if (errors.length > 0) return errors;

  // Problems that only show when the program is put together, such as a missing setup().
  const missing = new Set(
    [...(report.compiler_err ?? '').matchAll(/undefined reference to `(.+?)'/g)].map(
      ([, name = '']) =>
        name === 'setup' || name === 'loop'
          ? `The sketch has no ${name}() function. Add: void ${name}() { }`
          : `${name} is declared, but its code is missing`,
    ),
  );
  if (missing.size > 0) {
    return [...missing].map((message) => ({ message, line: null, column: null }));
  }

  // Some failures, such as a program that is too big, have neither.
  const message = report.compiler_err?.trim() || report.error || 'Compiling failed';
  return [{ message: message.replaceAll(sketch, 'sketch.ino'), line: null, column: null }];
}

/** Says what to do about the most common message that does not explain itself. */
function explain(message: string) {
  const header = message.match(/^(.+)\.h(?:pp)?: No such file or directory$/)?.[1];
  if (header === undefined) return message;
  const found = message.slice(0, message.indexOf(':'));
  return `${found} was not found. Its library may not be installed. To look for it, run: arduino-cli lib search ${header}`;
}

export async function runCli(
  board: BoardKind,
  args: string[],
  timeout = TIMEOUT_MS,
): Promise<CliReport> {
  if (!existsSync(packageDir(board))) {
    throw new Error('The compiler for this board is not installed. See "Setup" in README.md.');
  }
  for (const command of COMMANDS) {
    const stdout = await run(command, args, timeout, cliEnv(board));
    if (stdout !== null) return JSON.parse(stdout) as CliReport;
  }
  throw new Error('arduino-cli is not installed. See "Setup" in README.md.');
}

/** Resolves to the command's output, even if it reports failure, or null if it does not exist. */
function run(
  command: string,
  args: string[],
  timeout: number,
  env: Record<string, string>,
): Promise<string | null> {
  return new Promise((resolve, reject) => {
    execFile(
      command,
      args,
      { timeout, env: { ...process.env, ...env }, maxBuffer: MAX_OUTPUT_BYTES, windowsHide: true },
      (error, stdout) => {
        if (error?.code === 'ENOENT') resolve(null);
        else if (error?.killed) reject(new Error('Compiling took too long and was stopped'));
        else if (stdout) resolve(stdout);
        else reject(error ?? new Error('arduino-cli gave no output'));
      },
    );
  });
}
