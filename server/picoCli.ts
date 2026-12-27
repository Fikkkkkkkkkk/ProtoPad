import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import type { CompileResult } from '../src/compiler/compiler.ts';
import { type CliReport, runCli, toDiagnostics } from './arduinoCli.ts';

const BOARD = 'rp2040:rp2040:rpipico';
/**
 * The Pico package is installed apart from Arduino's own, because arduino-cli reads every installed
 * board list on each run, and this one is so long that it made Uno builds three times slower.
 */
const PACKAGE_DIR = join(homedir(), '.protopad', 'pico');
/** The first build also compiles the whole Pico core, which takes about two minutes. */
const FULL_TIMEOUT_MS = 5 * 60_000;
const STEP_TIMEOUT_MS = 60_000;
const MAX_OUTPUT_BYTES = 10 * 1024 * 1024;

/** The function declarations arduino-cli added, and how the function after them starts. */
export interface Prototypes {
  code: string;
  before: string;
}

/** How the last successful full build was done, so that its last steps can be repeated. */
interface Recipe {
  directives: string;
  prototypes: Prototypes;
  compile: string[];
  link: string[];
  extract: string[];
}

/**
 * Compiles sketches for the Pico, one at a time: calls must not overlap.
 *
 * arduino-cli spends half a minute reading the Pico package before it compiles anything. So it does
 * the first build, and while the sketch keeps the same includes, later builds repeat only its final
 * compiler commands. Whenever that might not give arduino-cli's result, arduino-cli builds again.
 */
export function createPicoCompiler() {
  let folder: Promise<string> | null = null;
  let recipe: Recipe | null = null;

  return async (source: string): Promise<CompileResult & { fast: boolean }> => {
    if (!existsSync(PACKAGE_DIR)) {
      throw new Error('Support for the Pico is not installed. See "Setup" in README.md.');
    }
    folder ??= claimFolder();
    const dir = await folder;
    const sketch = join(dir, 'sketch', 'sketch.ino');
    const build = join(dir, 'build');
    const cpp = join(build, 'sketch', 'sketch.ino.cpp');
    const bin = join(build, 'sketch.ino.bin');

    const code = recipe?.directives === directives(source) && place(source, recipe, sketch);
    if (recipe && code) {
      await writeFile(cpp, code);
      const compiled = await step(recipe.compile);
      if (compiled.ok) {
        if ((await step(recipe.link)).ok && (await step(recipe.extract)).ok) {
          return { ok: true, program: await readFile(bin, 'base64'), fast: true };
        }
      } else {
        const diagnostics = certainErrors(compiled.stderr, source, sketch);
        if (diagnostics) return { ok: false, diagnostics, fast: true };
      }
    }

    // With the same includes, a failed build leaves the libraries as they were.
    if (recipe?.directives !== directives(source)) recipe = null;
    await mkdir(join(dir, 'sketch'), { recursive: true });
    await writeFile(sketch, source);
    const report = await runCli(
      [
        'compile',
        '--fqbn',
        BOARD,
        '--json',
        '--verbose',
        '--build-path',
        build,
        join(dir, 'sketch'),
      ],
      { timeout: FULL_TIMEOUT_MS, env: { ARDUINO_DIRECTORIES_DATA: PACKAGE_DIR } },
    );
    if (!report.success)
      return { ok: false, diagnostics: toDiagnostics(report, sketch), fast: false };
    recipe = readRecipe(source, report, await readFile(cpp, 'utf8'));
    return { ok: true, program: await readFile(bin, 'base64'), fast: false };
  };
}

/** The lines that decide which libraries a sketch uses. Conditions can depend on any other one. */
export function directives(source: string): string {
  const all = source.match(/^[ \t]*#.*$/gm) ?? [];
  const conditional = all.some((line) => /^\s*#\s*(if|el)/.test(line));
  return all
    .map((line) => line.trim())
    .filter((line) => conditional || /^#\s*include/.test(line))
    .join('\n');
}

/** Splits a command as arduino-cli prints it: quoted arguments escape `\` and `"`. */
export function splitCommand(line: string): string[] {
  return [...line.matchAll(/"((?:[^"\\]|\\.)*)"|(\S+)/g)].map(([, quoted, plain]) =>
    quoted === undefined ? (plain ?? '') : quoted.replace(/\\(.)/g, '$1'),
  );
}

/** Finds what arduino-cli added to the sketch: declarations, each after a `#line`. */
export function readPrototypes(source: string, cpp: string): Prototypes | null {
  const lines = cpp.split(/\r?\n/);
  const marker = /^#line (\d+) "/;
  const isMarker = (i: number) => marker.test(lines[i] ?? '');
  // The last marker says where the sketch goes on after the declarations.
  let at = lines.findLastIndex((_, i) => isMarker(i));
  const line = Number(lines[at]?.match(marker)?.[1]);
  const before = source.split(/\r?\n/)[line - 1]?.match(/^\s*([^(]*\w\s*\()/)?.[1];
  if (!before) return null;

  // Ahead of the declarations are Arduino.h and the sketch's lines up to that place.
  const code: string[] = [];
  let ahead = lines.slice(1, at).filter((_, i) => !isMarker(i + 1)).length;
  while (ahead >= line && isMarker(at - 2) && !isMarker(at - 1)) {
    code.unshift(lines[at - 1] ?? '');
    at -= 2;
    ahead--;
  }
  return ahead === line - 1 ? { code: code.join('\n'), before } : null;
}

/** Adds the declarations to an edited sketch, or gives null if their place is no longer clear. */
export function place(source: string, { prototypes }: Pick<Recipe, 'prototypes'>, file: string) {
  const lines = source.split(/\r?\n/);
  const isPlace = (line: string) => line.trimStart().startsWith(prototypes.before);
  const at = lines.findIndex(isPlace);
  if (at < 0 || lines.findLastIndex(isPlace) !== at) return null;
  const name = JSON.stringify(file);
  return [
    '#include <Arduino.h>',
    `#line 1 ${name}`,
    ...lines.slice(0, at),
    '#line 1 "prototypes"',
    prototypes.code,
    `#line ${at + 1} ${name}`,
    ...lines.slice(at),
    '',
  ].join('\n');
}

/**
 * Reads the compiler's errors, or gives null if outdated declarations may have caused any of them.
 * Syntax errors and unknown names that are not functions are the sketch's own.
 */
export function certainErrors(stderr: string, source: string, sketch: string) {
  const found = [...stderr.matchAll(/^(.+?):(\d+):(\d+): (?:fatal )?error: (.+?)\r?$/gm)];
  const certain = found.every(([, file, , , message = '']) => {
    if (file !== sketch) return false;
    const unknown = message.match(/^['‘](\w+)['’] was not declared in this scope/)?.[1];
    return unknown
      ? !new RegExp(`\\b${unknown}\\s*\\(`).test(source)
      : message.startsWith('expected ');
  });
  if (found.length === 0 || !certain) return null;
  const diagnostics = found.map(([, file = '', line, column, message = '']) => {
    return { severity: 'ERROR', message, file, line: Number(line), column: Number(column) };
  });
  return toDiagnostics({ success: false, builder_result: { diagnostics } }, sketch);
}

function readRecipe(source: string, report: CliReport, cpp: string): Recipe | null {
  const commands = (report.compiler_out ?? '')
    .split(/\r?\n/)
    .filter((line) => line.startsWith('"'))
    .map(splitCommand);
  const writes = (name: string) =>
    commands.find((command) => command[command.indexOf('-o') + 1]?.endsWith(name));
  const compile = writes('sketch.ino.cpp.o');
  const link = writes('sketch.ino.elf');
  const extract = commands.find((c) => c[1] === '-Obinary' && c.at(-1)?.endsWith('sketch.ino.bin'));
  const prototypes = readPrototypes(source, cpp);
  if (!compile || !link || !extract || !prototypes) return null;
  return { directives: directives(source), prototypes, compile, link, extract };
}

function step([command = '', ...args]: string[]): Promise<{ ok: boolean; stderr: string }> {
  const options = { timeout: STEP_TIMEOUT_MS, maxBuffer: MAX_OUTPUT_BYTES, windowsHide: true };
  return new Promise((resolve) => {
    execFile(command, args, options, (error, _, stderr) => resolve({ ok: !error, stderr }));
  });
}

/**
 * Finds a build folder that no other running ProtoPad uses. Folders are kept, because building the
 * Pico core again takes minutes.
 */
async function claimFolder(): Promise<string> {
  for (let n = 1; n <= 20; n++) {
    const dir = join(tmpdir(), `protopad-pico-${n}`);
    const owner = join(dir, 'owner');
    await mkdir(dir, { recursive: true });
    const pid = Number(await readFile(owner, 'utf8').catch(() => ''));
    if (pid && pid !== process.pid && isRunning(pid)) continue;
    await rm(owner, { force: true });
    try {
      // Fails if another ProtoPad claims the folder at the same moment.
      await writeFile(owner, String(process.pid), { flag: 'wx' });
      return dir;
    } catch {}
  }
  throw new Error('Too many copies of ProtoPad are compiling for the Pico');
}

function isRunning(pid: number) {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}
