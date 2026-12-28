import { expect, type Page, test } from '@playwright/test';

// Compiles wait for each other, and the one for the ESP32 Feather takes over a minute.
test.beforeEach(() => test.setTimeout(180_000));
const COMPILE = { timeout: 120_000 };

const speed = (page: Page) => async () => {
  const value = await page
    .locator('main protopad-dc-motor')
    .evaluate((el) => Number(Reflect.get(el, 'speed')));
  // Adding 0 turns -0 into 0, which toBe tells apart.
  return Math.round(value * 10) / 10 + 0;
};

test('a knob turns a motor both ways through an L293D', async ({ page }) => {
  await page.goto('/');
  await page
    .getByRole('combobox', { name: 'Examples' })
    .selectOption('Motor with a knob: Arduino Uno');
  await page.getByRole('button', { name: 'Run', exact: true }).click();
  const turn = (value: number) =>
    page.locator('main wokwi-potentiometer').evaluate((el, to) => {
      Reflect.set(el, 'value', to);
      el.dispatchEvent(new InputEvent('input'));
    }, value);
  await expect.poll(speed(page), COMPILE).toBe(-1);
  await turn(512);
  await expect.poll(speed(page)).toBe(0);
  await expect(page.locator('main protopad-dc-motor .speed')).toBeHidden();
  await turn(767);
  await expect.poll(speed(page)).toBe(0.5);
  await expect(page.locator('main protopad-dc-motor .speed')).toHaveText(/^↻ (49|50|51) %$/);
});

test('a transistor sets the speed of a motor with PWM', async ({ page }) => {
  const wire = (id: string) => {
    const [from, to] = id.split(' ').map((ref) => {
      const [partId, pin] = ref.split(':');
      return { partId, pin };
    });
    return { id, from, to, points: [], color: 'green' };
  };
  const saved = {
    version: 4,
    parts: [
      { id: 'board', type: 'uno', x: 100, y: 250 },
      { id: 'motor', type: 'dcMotor', x: 100, y: 60 },
      { id: 'transistor', type: 'transistor', x: 340, y: 60 },
      { id: 'resistor', type: 'resistor', x: 340, y: 160, ohms: 1000 },
    ],
    wires: [
      ...['board:5V motor:1', 'motor:2 transistor:C', 'transistor:E board:GND.1'],
      ...['board:9 resistor:1', 'resistor:2 transistor:B'],
    ].map(wire),
    sketch: 'void setup() { analogWrite(9, 77); }\nvoid loop() {}',
    python: '',
  };
  await page.addInitScript(
    (text) => localStorage.setItem('protopad.circuit', text),
    JSON.stringify(saved),
  );
  await page.goto('/');
  await page.getByRole('button', { name: 'Run', exact: true }).click();
  await expect.poll(speed(page), COMPILE).toBe(0.3);
});
