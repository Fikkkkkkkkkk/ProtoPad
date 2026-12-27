import { expect, type Page, test } from '@playwright/test';

// These sketches send the signals themselves, so that the tests need no extra Arduino libraries.
const SERVO_AND_BUZZER = `
void setup() { pinMode(9, OUTPUT); tone(8, 440); }
void loop() {
  digitalWrite(9, HIGH); delayMicroseconds(1472); digitalWrite(9, LOW); delay(18);
}`;

const DISPLAY = `
const int RS = 12, E = 11, DATA[] = {5, 4, 3, 2};
void nibble(int v) {
  for (int i = 0; i < 4; i++) digitalWrite(DATA[i], (v >> i) & 1);
  digitalWrite(E, HIGH); delayMicroseconds(1); digitalWrite(E, LOW); delayMicroseconds(100);
}
void send(int rs, int v) { digitalWrite(RS, rs); nibble(v >> 4); nibble(v & 15); }
void setup() {
  pinMode(RS, OUTPUT); pinMode(E, OUTPUT);
  for (int pin : DATA) pinMode(pin, OUTPUT);
  nibble(3); nibble(3); nibble(3); nibble(2);
  send(0, 0x28); send(0, 0x0C); send(0, 0x01); send(0, 0x06);
  for (const char *c = "Hello"; *c; c++) send(1, *c);
  send(0, 0xC0);
  for (const char *c = "ProtoPad"; *c; c++) send(1, *c);
}
void loop() {}`;

async function add(page: Page, name: string, tag: string) {
  await page.getByRole('button', { name: `Add ${name}`, exact: true }).click();
  const part = page.locator('main .part', { has: page.locator(tag) });
  return (await part.getAttribute('data-testid')) ?? '';
}

/** Clicks pins without the mouse, because parts can cover each other's pins here. */
async function connect(page: Page, pairs: string[][]) {
  for (const ref of pairs.flat()) await page.locator(`[data-pin="${ref}"]`).dispatchEvent('click');
  await expect(page.getByTestId('wire')).toHaveCount(pairs.length);
}

async function run(page: Page, sketch: string) {
  await page.getByRole('textbox', { name: 'Arduino sketch' }).fill(sketch);
  await page.getByRole('button', { name: 'Run', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Stop' })).toBeVisible({ timeout: 45_000 });
}

const read = (page: Page, tag: string, property: string) => () =>
  page.locator(`main ${tag}`).evaluate((el, name) => Reflect.get(el, name), property);

test.beforeEach(async ({ page }) => {
  test.setTimeout(60_000);
  await page.goto('/');
});

test('a servo turns and a buzzer sounds until stopped', async ({ page }) => {
  // Records the pitch, as a test cannot listen.
  await page.evaluate(() => {
    const start = OscillatorNode.prototype.start;
    OscillatorNode.prototype.start = function (...args) {
      document.body.dataset.pitch = String(Math.round(this.frequency.value));
      start.apply(this, args);
    };
  });
  const servo = await add(page, 'Servo', 'wokwi-servo');
  const buzzer = await add(page, 'Buzzer', 'wokwi-buzzer');
  await connect(page, [
    [`${servo}:PWM`, 'uno-1:9'],
    [`${servo}:V+`, 'uno-1:5V'],
    [`${servo}:GND`, 'uno-1:GND.2'],
    [`${buzzer}:1`, 'uno-1:8'],
    [`${buzzer}:2`, 'uno-1:GND.1'],
  ]);
  await run(page, SERVO_AND_BUZZER);
  await expect.poll(read(page, 'wokwi-buzzer', 'hasSignal')).toBe(true);
  await expect.poll(read(page, 'wokwi-servo', 'angle')).toBeGreaterThan(87);
  // The buzzer's interrupts lengthen this hand-timed pulse, as on a real Uno: 91 becomes 92 or 93.
  expect(await read(page, 'wokwi-servo', 'angle')()).toBeLessThan(95);
  const pitch = Number(await page.locator('body').getAttribute('data-pitch'));
  expect(pitch).toBeGreaterThan(430);
  expect(pitch).toBeLessThan(450);

  await page.getByRole('button', { name: 'Stop' }).click();
  await expect.poll(read(page, 'wokwi-buzzer', 'hasSignal')).toBe(false);
});

test('a display shows what a sketch prints', async ({ page }) => {
  const lcd = await add(page, 'LCD 16×2', 'wokwi-lcd1602');
  await connect(page, [
    [`${lcd}:VSS`, 'uno-1:GND.1'],
    [`${lcd}:VDD`, 'uno-1:5V'],
    [`${lcd}:RS`, 'uno-1:12'],
    [`${lcd}:RW`, 'uno-1:GND.2'],
    [`${lcd}:E`, 'uno-1:11'],
    [`${lcd}:D4`, 'uno-1:5'],
    [`${lcd}:D5`, 'uno-1:4'],
    [`${lcd}:D6`, 'uno-1:3'],
    [`${lcd}:D7`, 'uno-1:2'],
    [`${lcd}:A`, 'uno-1:5V'],
    [`${lcd}:K`, 'uno-1:GND.3'],
  ]);
  await run(page, DISPLAY);
  await expect
    .poll(read(page, 'wokwi-lcd1602', 'text'))
    .toBe('Hello'.padEnd(16) + 'ProtoPad'.padEnd(16));
  expect(await read(page, 'wokwi-lcd1602', 'backlight')()).toBe(true);

  // Drawing fails silently in the element, which would leave the text on the screen.
  const errors: Error[] = [];
  page.on('pageerror', (error) => errors.push(error));
  await page.getByRole('button', { name: 'Stop' }).click();
  await expect.poll(read(page, 'wokwi-lcd1602', 'text')).toBe(' '.repeat(32));
  await page.locator('main wokwi-lcd1602').evaluate((el) => Reflect.get(el, 'updateComplete'));
  expect(errors).toEqual([]);
});
