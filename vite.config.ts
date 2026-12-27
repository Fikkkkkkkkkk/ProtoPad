import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';
import { compilePlugin } from './server/compilePlugin.ts';

export default defineConfig({
  plugins: [react(), compilePlugin()],
  test: { include: ['{src,server}/**/*.test.ts'] },
});
