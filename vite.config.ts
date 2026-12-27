import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';
import { compilePlugin } from './server/compilePlugin.ts';

export default defineConfig({
  plugins: [react(), compilePlugin()],
  // Watching the 100,000 files of the compilers would slow everything down.
  server: { watch: { ignored: ['**/.tools/**'] } },
  test: { include: ['{src,server}/**/*.test.ts'] },
});
