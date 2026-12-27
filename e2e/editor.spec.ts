import { expect, type Page, test } from '@playwright/test';

const editor = (page: Page) => page.getByRole('textbox', { name: 'Arduino sketch' });
const run = (page: Page) => page.getByRole('button', { name: 'Run', exact: true });

/** Starts compiling with arduino-cli, which takes several seconds. */
const COMPILE = { timeout: 45_000 };

test.beforeEach(({ page }) => page.goto('/'));

test('editing the delay changes how fast a wired LED blinks', async ({ page }) => {
  test.setTimeout(60_000);
  for (const pins of [
    ['uno-1:13', 'led-1:A'],
    ['led-1:C', 'uno-1:GND.1'],
  ]) {
    for (const pin of pins) await page.locator(`[data-pin="${pin}"]`).click();
  }
  await editor(page).fill(
    'void setup() { pinMode(13, OUTPUT); }\nvoid loop() { digitalWrite(13, !digitalRead(13)); delay(300); }',
  );
  await run(page).click();
  await expect(page.getByRole('button', { name: 'Stop' })).toBeVisible(COMPILE);

  const interval = await page.locator('main protopad-led-5mm').evaluate(async (el) => {
    const led = el as HTMLElement & { value: boolean };
    const nextChange = async () => {
      const before = led.value;
      while (led.value === before) await new Promise(requestAnimationFrame);
      return performance.now();
    };
    await nextChange();
    const first = await nextChange();
    for (let i = 0; i < 3; i++) await nextChange();
    return ((await nextChange()) - first) / 4;
  });
  expect(interval).toBeGreaterThan(260);
  expect(interval).toBeLessThan(340);
});

test('an error is listed, and leads to its line', async ({ page }) => {
  test.setTimeout(60_000);
  await editor(page).fill('void setup() {}\nvoid loop() {\n  foo();\n}');
  await run(page).click();
  const problem = page.getByRole('button', { name: /^Line 3: 'foo' was not declared/ });
  await expect(problem).toBeVisible(COMPILE);
  await expect(page.locator('.cm-lintRange-error')).toHaveText('foo();');
  await expect(run(page)).toBeEnabled();

  await problem.click();
  await page.keyboard.type('// ');
  await expect(editor(page)).toContainText('// foo();');
});

test('a missing library and a missing loop() are explained', async ({ page }) => {
  test.setTimeout(90_000);
  await editor(page).fill('#include <Nope.h>\nvoid setup() {}\nvoid loop() {}');
  await run(page).click();
  await expect(page.getByRole('button', { name: /^Line 1: Nope\.h was not found/ })).toBeVisible(
    COMPILE,
  );
  await editor(page).fill('void setup() {}');
  await run(page).click();
  await expect(page.getByText('The sketch has no loop() function')).toBeVisible(COMPILE);
});

test('the sketch survives a reload, and typing does not edit the circuit', async ({ page }) => {
  await page.getByTestId('led-1').click({ position: { x: 20, y: 15 } });
  await editor(page).fill('// hello');
  await page.keyboard.press('Backspace');
  await page.keyboard.press('Control+z');
  await expect(page.getByTestId('led-1')).toBeVisible();
  await editor(page).fill('// saved');
  await page.reload();
  await expect(editor(page)).toHaveText('// saved');
});

test('compiling can be cancelled, and a failing service is reported', async ({ page }) => {
  let respond = () => {};
  await page.route('/api/compile', async (route) => {
    await new Promise<void>((resolve) => {
      respond = resolve;
    });
    await route.fulfill({ status: 500, json: { error: 'No compiler here' } }).catch(() => {});
  });
  await run(page).click();
  await expect(page.getByText('Compiling…')).toBeVisible();
  await page.getByRole('button', { name: 'Cancel' }).click();
  respond();
  await expect(run(page)).toBeVisible();
  await expect(page.getByText('No compiler here')).not.toBeVisible();

  await run(page).click();
  await expect(page.getByText('Compiling…')).toBeVisible();
  respond();
  await expect(page.getByText('No compiler here')).toBeVisible();
});
