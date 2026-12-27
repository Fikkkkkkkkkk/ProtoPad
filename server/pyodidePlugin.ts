import { createReadStream } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Plugin } from 'vite';

const FOLDER = join(import.meta.dirname, '..', 'node_modules', 'pyodide');
/** What Python in the browser loads by name, so these cannot get the usual hashed names. */
const FILES: Record<string, string> = {
  'pyodide.asm.mjs': 'text/javascript',
  'pyodide.asm.wasm': 'application/wasm',
  'python_stdlib.zip': 'application/zip',
  'pyodide-lock.json': 'application/json',
};

/** Offers Python's files at `/pyodide/`, which `src/sim/pi.ts` expects. */
export function pyodidePlugin(): Plugin {
  return {
    name: 'protopad-pyodide',
    configureServer: ({ middlewares }) => {
      middlewares.use('/pyodide', (req, res, next) => {
        const name = (req.url ?? '').split('?')[0]?.slice(1) ?? '';
        const type = Object.hasOwn(FILES, name) && FILES[name];
        if (!type) return next();
        res.setHeader('Content-Type', type);
        createReadStream(join(FOLDER, name)).pipe(res);
      });
    },
    async generateBundle() {
      for (const name of Object.keys(FILES)) {
        const source = await readFile(join(FOLDER, name));
        this.emitFile({ type: 'asset', fileName: `pyodide/${name}`, source });
      }
    },
  };
}
