import { execFile } from 'node:child_process';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { CompileResult, Diagnostic } from '../src/compiler/compiler.ts';
import type { BoardKind } from '../src/sim/board.ts';
import { type CliReport, runCli, toDiagnostics } from './arduinoCli.ts';
import { TOOLS_DIR } from './tools.ts';

/** A board whose package is so large that arduino-cli takes half a minute for every build. */
export interface LargeBoard {
  kind: BoardKind;
  /** The board's name for arduino-cli. */
  fqbn: string;
  /** Settings of the board to change, as `name=value`. */
  properties?: string[];
  /** Headers that do not work on this board, and those of the libraries to use instead. */
  replacements?: Record<string, string>;
  /** Recognizes the command that turns the linked program into `sketch.ino.bin`. */
  isExtract: (command: string[]) => boolean;
  /** Gives what the emulator loads, from the folder with the finished build. */
  readProgram: (build: string) => Promise<Buffer>;
}

export const PICO: LargeBoard = {
  kind: 'pico',
  fqbn: 'rp2040:rp2040:rpipico',
  isExtract: (command) =>
    command[1] === '-Obinary' && command.at(-1)?.endsWith('sketch.ino.bin') === true,
  readProgram: (build) => readFile(join(build, 'sketch.ino.bin')),
};

export const NANO_RP2040: LargeBoard = {
  ...PICO,
  kind: 'nanoRp2040',
  fqbn: 'rp2040:rp2040:arduino_nano_connect',
};

export const FEATHER_RP2040: LargeBoard = {
  ...PICO,
  kind: 'featherRp2040',
  fqbn: 'rp2040:rp2040:adafruit_feather',
};

/** Keeps the name of the user's folder out of programs, which others may get with the demo. */
const PATHLESS = `"-fmacro-prefix-map=${TOOLS_DIR}=.tools"`;

/** The parts of the ESP32's flash, by address. The first finds and starts the last. */
const ESP32_FLASH = [
  [0x1000, 'sketch.ino.bootloader.bin'],
  [0x8000, 'sketch.ino.partitions.bin'],
  [0xe000, 'boot_app0.bin'],
  [0x10000, 'sketch.ino.bin'],
] as const;

export const ESP32: LargeBoard = {
  kind: 'esp32',
  // The board in the drawing. The generic one does not define LED_BUILTIN.
  fqbn: 'esp32:esp32:esp32doit-devkit-v1',
  // The slowest of its normal speeds, because the emulator has to keep up.
  properties: [
    'build.f_cpu=80000000L',
    `compiler.c.extra_flags=${PATHLESS}`,
    `compiler.cpp.extra_flags=${PATHLESS}`,
  ],
  replacements: { 'Servo.h': 'ESP32Servo.h' },
  isExtract: (command) => command.includes('elf2image'),
  readProgram: async (build) => {
    const parts = await Promise.all(
      ESP32_FLASH.map(async ([at, name]) => ({ at, data: await readFile(join(build, name)) })),
    );
    // Empty flash reads as ones.
    const flash = Buffer.alloc(Math.max(...parts.map(({ at, data }) => at + data.length)), 0xff);
    for (const { at, data } of parts) data.copy(flash, at);
    return flash;
  },
};

export const FEATHER_ESP32: LargeBoard = {
  ...ESP32,
  kind: 'featherEsp32',
  fqbn: 'esp32:esp32:adafruit_feather_esp32_v2',
  // The emulated chip has 4 MB of flash, not 8, and no extra memory.
  properties: [
    ...(ESP32.properties ?? []),
    'build.flash_size=4MB',
    'build.partitions=default',
    'build.defines=',
  ],
};

/** The first build also compiles the board's whole core, which takes minutes. */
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
 * Compiles sketches for one board, one at a time: calls must not overlap.
 *
 * arduino-cli spends half a minute reading the board's package before it compiles anything. So it does
 * the first build, and while the sketch keeps the same includes, later builds repeat only its final
 * compiler commands. Whenever that might not give arduino-cli's result, arduino-cli builds again.
 */
export function createFastCompiler({
  kind,
  fqbn,
  properties = [],
  replacements = {},
  isExtract,
  readProgram,
}: LargeBoard) {
  let folder: Promise<string> | null = null;
  let recipe: Recipe | null = null;

  return async (source: string): Promise<CompileResult & { fast: boolean }> => {
    folder ??= claimFolder(kind);
    const dir = await folder;
    const sketch = join(dir, 'sketch', 'sketch.ino');
    const build = join(dir, 'build');
    const cpp = join(build, 'sketch', 'sketch.ino.cpp');
    const program = async () => (await readProgram(build)).toString('base64');

    const code = recipe?.directives === directives(source) && place(source, recipe, sketch);
    if (recipe && code) {
      await writeFile(cpp, code);
      const compiled = await step(recipe.compile);
      if (compiled.ok) {
        if ((await step(recipe.link)).ok && (await step(recipe.extract)).ok) {
          return { ok: true, program: await program(), fast: true };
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
      kind,
      [
        'compile',
        '--fqbn',
        fqbn,
        ...properties.flatMap((property) => ['--build-property', property]),
        '--json',
        '--verbose',
        '--build-path',
        build,
        join(dir, 'sketch'),
      ],
      FULL_TIMEOUT_MS,
    );
    if (!report.success) {
      const diagnostics = toDiagnostics(report, sketch);
      const wrong = wrongHeaders(source, replacements);
      // The errors inside such a library only distract.
      const others = wrong.length > 0 ? diagnostics.filter(({ line }) => line) : diagnostics;
      return { ok: false, diagnostics: [...wrong, ...others], fast: false };
    }
    recipe = readRecipe(source, report, isExtract, await readFile(cpp, 'utf8'));
    return { ok: true, program: await program(), fast: false };
  };
}

/** Points out the lines that include a header that does not work on the board. */
export function wrongHeaders(source: string, replacements: Record<string, string>): Diagnostic[] {
  return source.split('\n').flatMap((text, i) => {
    const [, start = '', header = ''] = text.match(/^(\s*#\s*include\s*)[<"]([^>"]+)[>"]/) ?? [];
    const instead = replacements[header];
    if (!instead) return [];
    const message = `${header} does not work on this board. Use ${instead} instead.`;
    return [{ message, line: i + 1, column: start.length + 1 }];
  });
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

function readRecipe(
  source: string,
  report: CliReport,
  isExtract: LargeBoard['isExtract'],
  cpp: string,
): Recipe | null {
  const commands = (report.compiler_out ?? '')
    .split(/\r?\n/)
    .filter((line) => line.startsWith('"'))
    .map(splitCommand);
  const writes = (name: string) =>
    commands.find((command) => command[command.indexOf('-o') + 1]?.endsWith(name));
  const compile = writes('sketch.ino.cpp.o');
  const link = writes('sketch.ino.elf');
  const extract = commands.find(isExtract);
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
 * Finds a build folder that no other running ProtoPad uses. Folders are kept, because building a
 * board's core again takes minutes.
 */
async function claimFolder(kind: BoardKind): Promise<string> {
  for (let n = 1; n <= 20; n++) {
    const dir = join(TOOLS_DIR, 'build', `${kind}-${n}`);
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
  throw new Error('Too many copies of ProtoPad are compiling');
}

function isRunning(pid: number) {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}
