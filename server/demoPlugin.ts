import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { type Plugin, runnerImport } from 'vite';
import { programPath } from '../src/compiler/compiler.ts';
import type { BoardKind } from '../src/sim/board.ts';
import { inTurn } from './arduinoCli.ts';
import { COMPILE } from './compilePlugin.ts';

const ROOT = join(import.meta.dirname, '..');
/** Texts that the demo must come with, as it hands out the work of others. */
const LICENCES = {
  'credits.md': 'CREDITS.md',
  'licence-esp32sim.txt': 'src/sim/esp32/LICENSE-esp32sim.txt',
  'licence-espressif.txt': 'src/sim/esp32/LICENSE-espressif.txt',
  'licence-font.txt': 'src/fonts/OFL.txt',
};

/** Compiles the sketches of all examples, and the one that ProtoPad starts with for every board. */
export function demoPlugin(): Plugin {
  return {
    name: 'protopad-demo',
    apply: 'build',
    async generateBundle() {
      for (const [fileName, path] of Object.entries(LICENCES)) {
        this.emitFile({ type: 'asset', fileName, source: await readFile(join(ROOT, path)) });
      }
      for (const { sketch, board } of await readSketches()) {
        const compile = COMPILE[board];
        if (!compile) throw new Error(`There is no compiler for ${board}`);
        const result = await inTurn(() => compile(sketch));
        if (!result.ok) {
          throw new Error(`A sketch for ${board}: ${result.diagnostics[0]?.message}`);
        }
        const { program } = result;
        if (namesUser(program)) throw new Error(`A program for ${board} contains a folder's name`);
        const fileName = await programPath(sketch, board);
        this.emitFile({ type: 'asset', fileName, source: JSON.stringify({ ok: true, program }) });
      }
    },
  };
}

/** Whether a program has the user's folder in it, which compilers put into error messages. */
function namesUser(program: string) {
  // HEX files have a length, an address and a type in front of the bytes of each line.
  const bytes = program.startsWith(':')
    ? Buffer.from(program.replace(/^:.{8}(.*)..\s*$/gm, '$1').replace(/\s/g, ''), 'hex')
    : Buffer.from(program, 'base64');
  const plain = (text: string) => text.toLowerCase().replaceAll('\\', '/');
  return plain(bytes.toString('latin1')).includes(plain(homedir()));
}

/** The app's own modules know the examples and boards, but only Vite can load them. */
async function readSketches(): Promise<{ sketch: string; board: BoardKind }[]> {
  const load = async <T>(path: string) =>
    (await runnerImport<T>(join(ROOT, path), { configFile: false, root: ROOT })).module;
  const { EXAMPLES } =
    await load<typeof import('../src/store/examples.ts')>('src/store/examples.ts');
  const { STARTER_SKETCH } =
    await load<typeof import('../src/store/circuit.ts')>('src/store/circuit.ts');
  const { boardOf, partDef } =
    await load<typeof import('../src/parts/registry.ts')>('src/parts/registry.ts');
  const examples = EXAMPLES.flatMap(({ parts, sketch }) => {
    const part = boardOf(parts);
    const board = part && partDef(part.type).board?.kind;
    return board && board in COMPILE ? [{ sketch, board }] : [];
  });
  const starters = (Object.keys(COMPILE) as BoardKind[]).map((board) => ({
    sketch: STARTER_SKETCH,
    board,
  }));
  return [...starters, ...examples];
}
