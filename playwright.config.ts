import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'e2e',
  // It has its own build: see `playwright.demo.config.ts`.
  testIgnore: '**/demo/**',
  fullyParallel: true,
  workers: 2,
  // Edge ships with Windows, so no browser download is needed.
  use: { baseURL: 'http://localhost:5199', channel: 'msedge' },
  webServer: {
    // Vite allows one dev server per project, so test the build and leave `npm run dev` alone.
    command: 'npm run build && npx vite preview --port 5199 --strictPort',
    url: 'http://localhost:5199',
  },
});
