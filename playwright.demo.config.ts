import { defineConfig } from '@playwright/test';
import shared from './playwright.config';

const URL = 'http://localhost:5198/ProtoPad/';

/** Tests what `npm run build:demo` made, in a folder of a website as on GitHub Pages. */
export default defineConfig({
  ...shared,
  testDir: 'e2e/demo',
  testIgnore: [],
  use: { ...shared.use, baseURL: URL },
  webServer: {
    command:
      'npm run build:demo -- --base /ProtoPad/ && npx vite preview --mode demo --base /ProtoPad/ --port 5198 --strictPort',
    url: URL,
    // The first build of the larger boards takes minutes.
    timeout: 15 * 60_000,
  },
});
