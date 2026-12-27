/**
 * Takes the pictures for `README.md` and puts them into `docs/images/`. Look at them before a commit.
 *
 *   npm run dev            in another terminal
 *   npm run screenshots
 *
 * It uses the installed Microsoft Edge, and compiles the examples for real.
 */
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { type Browser, chromium, type Page } from '@playwright/test';

const ADDRESS = 'http://localhost:5173/';
const FOLDER = join(import.meta.dirname, '..', 'docs', 'images');
const SIZE = { width: 1440, height: 810 };
/** The first sketch after a restart takes long to compile. */
const COMPILE_TIMEOUT = 180_000;

const save = (page: Page, name: string, options = {}) =>
  page.screenshot({ path: join(FOLDER, `${name}.png`), ...options });

const run = async (page: Page) => {
  await page.getByRole('button', { name: 'Run', exact: true }).click();
  await page.getByText(/^Running at/).waitFor({ timeout: COMPILE_TIMEOUT });
};

/** Waits until the start, which is slower, is over. On a slow computer the picture shows its real speed. */
const settle = (page: Page) =>
  page
    .getByText(/^Running at (9\d|100)% speed/)
    .waitFor({ timeout: 15_000 })
    .catch(() => console.warn('The simulation does not reach full speed'));

/** Opens a page with an example whose name starts like this. */
async function openExample(browser: Browser, name: string) {
  const page = await browser.newPage({ viewport: SIZE, colorScheme: 'dark' });
  await page.goto(ADDRESS);
  const examples = page.locator('header select');
  const label = (await examples.locator('option').allInnerTexts()).find((o) => o.startsWith(name));
  if (!label) throw new Error(`There is no example "${name}"`);
  await examples.selectOption({ label });
  await page.locator('main [data-pin]').first().waitFor({ state: 'attached' });
  return page;
}

const PICTURES: Record<string, (browser: Browser) => Promise<void>> = {
  scale: async (browser) => {
    const page = await openExample(browser, 'Scale with');
    await run(page);
    await page.locator('main wokwi-hx711').click({ position: { x: 50, y: 30 } });
    await page.getByRole('slider', { name: 'Weight' }).fill('1230');
    await page.waitForTimeout(3000);
    await settle(page);
    await save(page, 'scale');
  },
  ring: async (browser) => {
    const page = await openExample(browser, 'Colour ring');
    await run(page);
    await settle(page);
    await save(page, 'ring');
  },
  python: async (browser) => {
    const page = await openExample(browser, 'Blink: Raspberry Pi 4');
    await run(page);
    await settle(page);
    const led = await page.locator('main protopad-led-5mm').elementHandle();
    await page.waitForFunction((el) => el && Reflect.get(el, 'brightness') === 1, led);
    await save(page, 'python', { clip: { x: 0, y: 0, width: 1240, height: 640 } });
  },
  card: async (browser) => {
    const page = await openExample(browser, 'Thermometer');
    await page.locator('main wokwi-dht22').hover();
    await page.waitForTimeout(1500);
    await save(page, 'card', { clip: { x: 480, y: 50, width: 960, height: 540 } });
  },
  error: async (browser) => {
    const page = await openExample(browser, 'Blink: Arduino Uno');
    const editor = page.locator('.cm-content');
    const sketch = await editor.innerText();
    await editor.fill(sketch.replace(/delay\((\d+)\);/, 'delay($1)'));
    await page.getByRole('button', { name: 'Run', exact: true }).click();
    await page.getByText('The sketch has errors').waitFor({ timeout: COMPILE_TIMEOUT });
    await page.waitForTimeout(500);
    await save(page, 'error', { clip: { x: 0, y: 0, width: 960, height: 810 } });
  },
};

mkdirSync(FOLDER, { recursive: true });
const wanted = process.argv.slice(2);
const browser = await chromium.launch({ channel: 'msedge' });
try {
  // One after the other, as programs that share the processor would run slowly in the pictures.
  for (const [name, take] of Object.entries(PICTURES)) {
    if (wanted.length > 0 && !wanted.includes(name)) continue;
    await take(browser);
    console.log(`docs/images/${name}.png`);
  }
} finally {
  await browser.close();
}
