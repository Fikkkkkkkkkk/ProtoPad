import { expect, type Page, test } from '@playwright/test';

const python = (page: Page) => page.getByRole('textbox', { name: 'Python program' });
const run = (page: Page) => page.getByRole('button', { name: 'Run', exact: true });
const status = (page: Page) => page.locator('header output');
const serial = (page: Page) => page.getByRole('region', { name: 'Serial monitor' });

/** Python takes a few seconds to load. */
const START = { timeout: 30_000 };

const PARTS = [
  { id: 'pi', type: 'raspberryPi', x: 300, y: 250 },
  { id: 'led', type: 'led', x: 120, y: 60 },
  { id: 'button', type: 'button', x: 100, y: 300 },
];
const wire = (from: string, to: string) => {
  const [a, b] = [from, to].map((ref) => {
    const [partId, pin] = ref.split(':');
    return { partId, pin };
  });
  return { id: `${from} ${to}`, from: a, to: b, points: [] };
};
const WIRES = [
  wire('pi:GPIO17', 'led:A'),
  wire('led:C', 'pi:GND.1'),
  wire('pi:GPIO2', 'button:1.r'),
  wire('button:2.r', 'pi:GND.6'),
];

async function open(page: Page, program?: string) {
  await page.addInitScript(
    (saved) => {
      if (!localStorage.getItem('protopad.circuit'))
        localStorage.setItem('protopad.circuit', saved);
    },
    JSON.stringify({ version: 1, parts: PARTS, wires: WIRES, sketch: 'int x;', python: program }),
  );
  await page.goto('/');
}

const isLit = (page: Page) => () =>
  page.locator('main protopad-led-5mm').evaluate((el) => Reflect.get(el, 'value'));

test('a Python program reacts to a button, prints, and reads what is typed', async ({ page }) => {
  await open(
    page,
    `from gpiozero import LED, Button
led, button = LED(17), Button(2)
button.when_pressed = led.on
button.when_released = led.off
while True:
    print("Hello", input("Name? "))`,
  );
  await run(page).click();
  await expect(serial(page)).toContainText('Name?', START);

  const button = await page.getByTestId('button').boundingBox();
  if (!button) throw new Error('The button is not visible');
  await page.mouse.move(button.x + button.width / 2, button.y + button.height / 2);
  await page.mouse.down();
  await expect.poll(isLit(page)).toBe(true);
  await page.mouse.up();
  await expect.poll(isLit(page)).toBe(false);

  await page.getByRole('textbox', { name: 'Text to send' }).fill('Ada');
  await page.keyboard.press('Enter');
  await expect(serial(page)).toContainText('Hello Ada');
  await page.getByRole('button', { name: 'Stop' }).click();
  await expect(run(page)).toBeEnabled();
});

test('an error stops the program, and leads to its line', async ({ page }) => {
  await open(page, 'print("one")\nprint(two)\n');
  await run(page).click();
  await expect(status(page)).toHaveText('The program stopped at an error', START);
  await expect(serial(page)).toContainText('Traceback');
  await page.getByRole('button', { name: "Line 2: NameError: name 'two' is not defined" }).click();
  await expect(python(page)).toBeFocused();

  await python(page).fill('print("done")');
  await run(page).click();
  await expect(status(page)).toHaveText('The program has ended', START);
  await expect(serial(page)).toContainText('done');
});

test('the editor keeps a program for each language', async ({ page }) => {
  await open(page);
  await expect(python(page)).toContainText('from gpiozero import LED');
  await python(page).fill('print("mine")');

  await page.getByTestId('pi').click({ position: { x: 60, y: 176 } });
  await page.keyboard.press('Delete');
  await expect(page.getByRole('textbox', { name: 'Arduino sketch' })).toHaveText('int x;');

  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(python(page)).toHaveText('print("mine")');
  await page.reload();
  await expect(python(page)).toHaveText('print("mine")');
});
