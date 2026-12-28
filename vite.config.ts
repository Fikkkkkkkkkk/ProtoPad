import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';
import { compilePlugin } from './server/compilePlugin.ts';
import { demoPlugin } from './server/demoPlugin.ts';
import { pyodidePlugin } from './server/pyodidePlugin.ts';
import { DEMO_MODE } from './src/compiler/compiler.ts';

export default defineConfig(({ mode }) => ({
  plugins: [
    react(),
    pyodidePlugin(),
    // Previews of the demo have no compile service either, as on a website.
    mode === DEMO_MODE ? demoPlugin() : compilePlugin(),
  ],
  build:
    mode === DEMO_MODE ? { outDir: 'dist-demo', license: { fileName: 'licenses.md' } } : undefined,
  // Watching the 100,000 files of the compilers would slow everything down.
  server: { watch: { ignored: ['**/.tools/**'] } },
  // Python loads its own files by address, which bundling in advance would break.
  optimizeDeps: { exclude: ['pyodide'] },
  // Lets the simulator load Python only for the Raspberry Pi.
  worker: { format: 'es' },
  test: {
    include: ['{src,server}/**/*.test.ts'],
    // Browsers have this feature, with which Python can wait. Node.js still hides it.
    execArgv: ['--experimental-wasm-jspi'],
  },
}));
