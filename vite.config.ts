import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';
import { compilePlugin } from './server/compilePlugin.ts';
import { pyodidePlugin } from './server/pyodidePlugin.ts';

export default defineConfig({
  plugins: [react(), compilePlugin(), pyodidePlugin()],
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
});
