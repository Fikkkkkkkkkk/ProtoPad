import { expect, type Page, test } from '@playwright/test';
import { PICO_PROGRAM } from '../src/sim/pico.fixture';

/** Starts with only the given parts, and a ready-made program instead of a compiler. */
async function open(page: Page, parts: object[]) {
  await page.route('/api/compile', (route) => {
    expect(route.request().postDataJSON()).toMatchObject({ board: 'pico' });
    return route.fulfill({ json: { ok: true, program: PICO_PROGRAM } });
  });
  await page.addInitScript(
    (saved) => localStorage.setItem('protopad.circuit', saved),
    JSON.stringify({ version: 1, parts, wires: [], sketch: '' }),
  );
  await page.goto('/');
}

const read = (page: Page, tag: string, property: string) => () =>
  page.locator(`main ${tag}`).evaluate((el, name) => Reflect.get(el, name), property);

async function connect(page: Page, pairs: string[][]) {
  for (const ref of pairs.flat()) await page.locator(`[data-pin="${ref}"]`).dispatchEvent('click');
  await expect(page.getByTestId('wire')).toHaveCount(pairs.length);
}

test('a Pico blinks its own LED, and lights another when a button is released', async ({
  page,
}) => {
  await open(page, [
    { id: 'pico-1', type: 'pico', x: 300, y: 200 },
    { id: 'led-1', type: 'led', x: 100, y: 80 },
    { id: 'button-1', type: 'button', x: 100, y: 300 },
  ]);
  // From the right of the button, as a wire across it would catch the click.
  await connect(page, [
    ['pico-1:GP16', 'led-1:A'],
    ['led-1:C', 'pico-1:GND.1'],
    ['pico-1:GP14', 'button-1:1.r'],
    ['button-1:2.r', 'pico-1:GND.4'],
  ]);
  await page.getByRole('button', { name: 'Run', exact: true }).click();
  await expect.poll(read(page, 'protopad-pico', 'led')).toBe(true);
  await expect.poll(read(page, 'protopad-pico', 'led')).toBe(false);

  await expect.poll(read(page, 'wokwi-led', 'value')).toBe(true);
  const button = await page.getByTestId('button-1').boundingBox();
  if (!button) throw new Error('The button is not visible');
  await page.mouse.move(button.x + button.width / 2, button.y + button.height / 2);
  await page.mouse.down();
  await expect.poll(read(page, 'wokwi-led', 'value')).toBe(false);
  await page.mouse.up();
  await expect.poll(read(page, 'wokwi-led', 'value')).toBe(true);
});

test('a Pico from the tray fits across the middle of a breadboard', async ({ page }) => {
  await open(page, [
    { id: 'board-1', type: 'breadboard', x: 100, y: 250 },
    { id: 'led-1', type: 'led', x: 100, y: 80 },
    // Turned a quarter, with every pin a few pixels off its hole.
    { id: 'pico-1', type: 'pico', x: 325, y: 296, rotation: 90 },
  ]);
  const pin = (ref: string) => page.locator(`[data-pin="${ref}"]`).boundingBox();
  const pico = await page.getByTestId('pico-1').boundingBox();
  if (!pico) throw new Error('The Pico is not visible');
  const at = { x: pico.x + pico.width * 0.3, y: pico.y + pico.height / 2 };
  await page.mouse.move(at.x, at.y);
  await page.mouse.down();
  await page.mouse.move(at.x + 12, at.y, { steps: 3 });
  await page.mouse.up();

  const holes = await page.locator('[data-pin^="board-1:"]').evaluateAll((all) =>
    all.map((el) => {
      const { x, y, width, height } = el.getBoundingClientRect();
      return { x: x + width / 2, y: y + height / 2 };
    }),
  );
  for (const name of ['GP0', 'GP15', 'VBUS', 'GP16']) {
    const box = await pin(`pico-1:${name}`);
    if (!box) throw new Error(`Pin ${name} is not visible`);
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
    expect(Math.min(...holes.map((hole) => Math.hypot(hole.x - x, hole.y - y)))).toBeLessThan(1.5);
  }
});
