import { readdirSync, readFileSync } from 'node:fs';
import { expect, type Page, test } from '@playwright/test';

const run = (page: Page) => page.getByRole('button', { name: 'Run', exact: true });
const status = (page: Page) => page.locator('header output');
const running = (page: Page) => expect(status(page)).toHaveText(/^Running at/, { timeout: 40_000 });

const EXAMPLES = readdirSync('examples').map(
  (file): string => JSON.parse(readFileSync(`examples/${file}`, 'utf8')).name,
);

/** Fails the test if the page asks for something that a website with only files does not have. */
test.beforeEach(async ({ page }) => {
  test.setTimeout(60_000);
  page.on('request', (request) => {
    expect(request.method()).toBe('GET');
    if (request.url().startsWith('http')) {
      expect(request.url()).toContain('http://localhost:5198/ProtoPad/');
    }
  });
  await page.goto('./');
});

for (const name of EXAMPLES) {
  test(`${name} runs`, async ({ page }) => {
    await page.getByRole('combobox', { name: 'Examples' }).selectOption(name);
    await run(page).click();
    await running(page);
  });
}

const BOARDS = [
  ...['uno', 'nano', 'mega', 'metroMini', 'pico', 'nanoRp2040', 'featherRp2040', 'esp32'],
  'featherEsp32',
];
for (const type of BOARDS) {
  test(`the first sketch runs on the board ${type}`, async ({ page }) => {
    const saved = JSON.stringify({ version: 4, parts: [{ id: 'b', type, x: 0, y: 0 }], wires: [] });
    await page.evaluate((text) => localStorage.setItem('protopad.circuit', text), saved);
    // A reload would save the open project over it.
    await page.addInitScript((text) => localStorage.setItem('protopad.circuit', text), saved);
    await page.reload();
    await run(page).click();
    await running(page);
  });
}

test('changed Arduino code is refused, and works again once restored', async ({ page }) => {
  const editor = page.getByRole('textbox', { name: 'Arduino sketch' });
  await editor.click();
  await page.keyboard.type(' ');
  await run(page).click();
  await expect(status(page)).toHaveText(/cannot compile changed Arduino code/);
  await editor.click();
  await page.keyboard.press('Control+z');
  await run(page).click();
  await running(page);
});

test('changed Python code runs', async ({ page }) => {
  await page
    .getByRole('combobox', { name: 'Examples' })
    .selectOption(EXAMPLES.find((name) => name.includes('Raspberry Pi 4')) ?? '');
  await page.getByRole('textbox', { name: 'Python program' }).fill('print(6 * 7)');
  await run(page).click();
  await expect(page.getByRole('region', { name: 'Serial monitor' })).toContainText('42', {
    timeout: 40_000,
  });
});

test('the credits and licences come with it', async ({ page }) => {
  const credits = await page.getByRole('link', { name: 'Credits' }).getAttribute('href');
  for (const path of [credits ?? '', 'licenses.md', 'licence-esp32sim.txt']) {
    const response = await page.request.get(path);
    expect(response.headers()['content-type']).not.toContain('html');
    expect((await response.text()).length).toBeGreaterThan(500);
  }
});
