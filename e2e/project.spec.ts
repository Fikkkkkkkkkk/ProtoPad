import { readFile } from 'node:fs/promises';
import { expect, type Page, test } from '@playwright/test';

const button = (page: Page, name: string) =>
  page.getByRole('banner').getByRole('button', { name, exact: true });
const nameOf = (page: Page) => page.getByRole('textbox', { name: 'Project name' });
const examples = (page: Page) => page.getByRole('combobox', { name: 'Examples' });
const dialog = (page: Page) => page.getByRole('dialog');
const parts = (page: Page) => page.locator('main .part');
const sketch = (page: Page) => page.getByRole('textbox', { name: 'Arduino sketch' });

const upload = (page: Page, name: string, text: string) =>
  page
    .getByLabel('Project file')
    .setInputFiles({ name, mimeType: 'application/json', buffer: Buffer.from(text) });

/** Clicks a button that saves the project, and returns the file. */
async function saved(page: Page, save: () => Promise<void>) {
  const [download] = await Promise.all([page.waitForEvent('download'), save()]);
  return {
    name: download.suggestedFilename(),
    text: await readFile(await download.path(), 'utf8'),
  };
}

test.beforeEach(({ page }) => page.goto('/'));

test('a project can be saved, cleared and opened again', async ({ page }) => {
  await nameOf(page).fill('My lamp');
  await page.locator('[data-pin="uno-1:13"]').click();
  await page.locator('[data-pin="led-1:A"]').click();
  await sketch(page).fill('// mine');
  const file = await saved(page, () => button(page, 'Save').click());
  expect(file.name).toBe('My lamp.protopad.json');

  // Everything is in the file, so there is nothing to ask.
  await button(page, 'New').click();
  await expect(dialog(page)).not.toBeVisible();
  await expect(parts(page)).toHaveCount(0);
  await expect(nameOf(page)).toHaveValue('');
  await expect(sketch(page)).not.toContainText('mine');
  await expect(button(page, 'Undo')).toBeDisabled();

  await upload(page, file.name, file.text);
  await expect(parts(page)).toHaveCount(3);
  await expect(page.getByTestId('wire')).toHaveCount(1);
  await expect(nameOf(page)).toHaveValue('My lamp');
  await expect(sketch(page)).toHaveText('// mine');

  await page.reload();
  await expect(nameOf(page)).toHaveValue('My lamp');
  await button(page, 'New').click();
  await expect(parts(page)).toHaveCount(0);
});

test('unsaved changes are not lost without asking', async ({ page }) => {
  await button(page, 'New').click();
  await expect(parts(page)).toHaveCount(0);
  await page.getByRole('button', { name: 'Add Red LED' }).click();

  await button(page, 'New').click();
  await expect(dialog(page)).toContainText('Save “Untitled project” first?');
  await page.keyboard.press('Escape');
  await expect(dialog(page)).not.toBeVisible();
  await expect(parts(page)).toHaveCount(1);

  await button(page, 'New').click();
  await dialog(page).getByRole('button', { name: 'Cancel' }).click();
  await expect(parts(page)).toHaveCount(1);

  await button(page, 'New').click();
  const file = await saved(page, () =>
    dialog(page).getByRole('button', { name: 'Save', exact: true }).click(),
  );
  expect(JSON.parse(file.text).parts).toHaveLength(1);
  await expect(parts(page)).toHaveCount(0);

  await page.getByRole('button', { name: 'Add Red LED' }).click();
  await button(page, 'New').click();
  await dialog(page).getByRole('button', { name: 'Don’t save' }).click();
  await expect(parts(page)).toHaveCount(0);
});

test('a file that is no project changes nothing', async ({ page }) => {
  await upload(page, 'notes.json', '{"hello": 1}');
  await expect(page.getByRole('alert')).toHaveText(
    'notes.json is not a project that ProtoPad can open',
  );
  await expect(parts(page)).toHaveCount(3);
});

test('Ctrl+S saves the project', async ({ page }) => {
  await sketch(page).click();
  const file = await saved(page, () => page.keyboard.press('Control+s'));
  expect(file.name).toBe('Untitled project.protopad.json');
});

test('every example opens in view, with all of its wires', async ({ page }) => {
  const names = await examples(page).locator('option:not([disabled])').allTextContents();
  expect(names.length).toBeGreaterThan(4);
  const canvas = await page.getByRole('main').boundingBox();
  if (!canvas) throw new Error('Canvas is not visible');
  for (const name of names) {
    await examples(page).selectOption({ label: name });
    await expect(nameOf(page)).toHaveValue(name);
    await expect(button(page, 'Run')).toBeEnabled();
    const wires = await page.evaluate(
      () => JSON.parse(localStorage.getItem('protopad.circuit') ?? '{}').wires.length,
    );
    // A wire to a pin that does not exist would not be drawn.
    await expect(page.getByTestId('wire')).toHaveCount(wires);
    for (const part of await parts(page).all()) {
      const box = await part.boundingBox();
      if (!box) throw new Error('A part is not visible');
      expect(box.x).toBeGreaterThan(canvas.x);
      expect(box.y).toBeGreaterThan(canvas.y);
      expect(box.x + box.width).toBeLessThan(canvas.x + canvas.width);
      expect(box.y + box.height).toBeLessThan(canvas.y + canvas.height);
    }
  }
});

test('opening another project stops the program that runs', async ({ page }) => {
  await examples(page).selectOption('Blink: Raspberry Pi 4');
  await button(page, 'Run').click();
  const led = page.locator('main protopad-led-5mm');
  await expect
    .poll(() => led.evaluate((el) => Reflect.get(el, 'value')), { timeout: 30_000 })
    .toBe(true);
  await button(page, 'New').click();
  await expect(button(page, 'Stop')).toHaveCount(0);
  await expect(parts(page)).toHaveCount(0);
});
