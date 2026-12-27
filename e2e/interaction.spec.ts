import { expect, test } from '@playwright/test';

const SKETCH = `
bool wasPressed = false;
void setup() {
  Serial.begin(9600);
  pinMode(2, INPUT_PULLUP);
  Serial.println("ready");
}
void loop() {
  bool pressed = digitalRead(2) == LOW;
  analogWrite(9, pressed ? 64 : 0);
  if (pressed != wasPressed) Serial.println(pressed ? "pressed" : "released");
  wasPressed = pressed;
  delay(20);
}`;

test('a button dims an LED and prints, through user code', async ({ page }) => {
  test.setTimeout(60_000);
  await page.goto('/');
  for (const pin of [
    ...['uno-1:9', 'led-1:A'],
    ...['led-1:C', 'uno-1:GND.1'],
    ...['uno-1:2', 'button-1:1.l'],
    ...['button-1:2.l', 'uno-1:GND.2'],
  ]) {
    await page.locator(`[data-pin="${pin}"]`).click();
  }
  await page.getByRole('textbox', { name: 'Arduino sketch' }).fill(SKETCH);
  await page.getByRole('button', { name: 'Run', exact: true }).click();

  const serial = page.getByRole('region', { name: 'Serial monitor' }).locator('pre');
  await expect(serial).toHaveText('ready\n', { timeout: 45_000 });
  const led = page.locator('main protopad-led-5mm');
  const brightness = () =>
    led.evaluate((el) => (el as HTMLElement & { brightness: number }).brightness);
  expect(await brightness()).toBe(0);

  const box = await page.getByTestId('button-1').boundingBox();
  if (!box) throw new Error('Button is not visible');
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await expect(serial).toHaveText('ready\npressed\n');
  await expect.poll(brightness).toBeCloseTo(0.25, 2);
  // Sample for half a second: the level must not flicker.
  const [min, max] = await led.evaluate(async (el) => {
    const values: number[] = [];
    for (let i = 0; i < 30; i++) {
      await new Promise(requestAnimationFrame);
      values.push((el as HTMLElement & { brightness: number }).brightness);
    }
    return [Math.min(...values), Math.max(...values)] as const;
  });
  expect(max - min).toBeLessThan(0.01);

  await page.mouse.up();
  await expect(serial).toHaveText('ready\npressed\nreleased\n');
  await expect.poll(brightness).toBe(0);

  // Output stays readable after stopping, until it is cleared.
  await page.getByRole('button', { name: 'Stop' }).click();
  await expect(serial).toContainText('released');
  await page.getByRole('button', { name: 'Clear' }).click();
  await expect(serial).toHaveText('Text from Serial.print() appears here');
});

const ANALOG_SKETCH = `
int last = -1;
void setup() { Serial.begin(115200); }
void loop() {
  int value = analogRead(A0);
  if (value != last) Serial.println(value);
  last = value;
  delay(20);
}`;

test('a sketch reads a potentiometer, whose knob turns and whose edge moves it', async ({
  page,
}) => {
  test.setTimeout(60_000);
  await page.goto('/');
  await page.getByRole('button', { name: 'Add Potentiometer' }).click();
  const pot = page.locator('main wokwi-potentiometer');
  const id = await page
    .locator('.part', { has: page.locator('wokwi-potentiometer') })
    .getAttribute('data-testid');
  for (const pin of [
    ...[`${id}:GND`, 'uno-1:GND.1'],
    ...[`${id}:VCC`, 'uno-1:5V'],
    ...[`${id}:SIG`, 'uno-1:A0'],
  ]) {
    await page.locator(`[data-pin="${pin}"]`).click();
  }
  await page.getByRole('textbox', { name: 'Arduino sketch' }).fill(ANALOG_SKETCH);
  await page.getByRole('button', { name: 'Run', exact: true }).click();
  const serial = page.getByRole('region', { name: 'Serial monitor' }).locator('pre');
  await expect(serial).toHaveText('0\n', { timeout: 45_000 });

  const place = async () => {
    const box = await pot.boundingBox();
    if (!box) throw new Error('Potentiometer is not visible');
    return box;
  };
  const value = () => pot.evaluate((el) => (el as HTMLElement & { value: number }).value);
  const lastPrinted = async () => Number((await serial.textContent())?.trim().split('\n').at(-1));

  // Turn the knob to point right, then let go outside the part.
  const start = await place();
  const knob = { x: start.x + 38, y: start.y + 30 };
  await page.mouse.move(knob.x, knob.y - 15);
  await page.mouse.down();
  await page.mouse.move(knob.x + 20, knob.y, { steps: 5 });
  await page.mouse.move(knob.x + 300, knob.y);
  await page.mouse.up();
  const turned = await value();
  expect(turned).toBeGreaterThan(750);
  expect(turned).toBeLessThan(950);
  await expect.poll(lastPrinted).toBe(turned);
  expect(await place()).toEqual(start);

  // It must not keep following the mouse.
  await page.mouse.move(knob.x - 20, knob.y, { steps: 5 });
  expect(await value()).toBe(turned);

  await pot.locator('input').press('ArrowLeft');
  await expect.poll(lastPrinted).toBe(turned - 1);

  await page.mouse.move(start.x + 4, start.y + 70);
  await page.mouse.down();
  await page.mouse.move(start.x + 254, start.y + 90, { steps: 5 });
  await page.mouse.up();
  expect((await place()).x - start.x).toBeCloseTo(250, 0);
  expect(await value()).toBe(turned - 1);
});

const ECHO_SKETCH = `
void setup() { Serial.begin(9600); Serial.println("ready"); }
void loop() {
  if (Serial.available()) {
    String line = Serial.readStringUntil('\\n');
    Serial.println("[" + line + "]");
  }
}`;

test('text typed into the serial monitor reaches the sketch', async ({ page }) => {
  test.setTimeout(60_000);
  await page.goto('/');
  const monitor = page.getByRole('region', { name: 'Serial monitor' });
  const send = monitor.getByRole('button', { name: 'Send' });
  await expect(send).toBeDisabled();
  await page.getByRole('textbox', { name: 'Arduino sketch' }).fill(ECHO_SKETCH);
  await page.getByRole('button', { name: 'Run', exact: true }).click();
  await expect(monitor.locator('pre')).toHaveText('ready\n', { timeout: 45_000 });

  const input = monitor.getByRole('textbox', { name: 'Text to send' });
  await input.fill('hello there');
  await input.press('Enter');
  await expect(input).toHaveValue('');
  await expect(monitor.locator('pre')).toHaveText('ready\n[hello there]\n');
  await input.fill('42');
  await send.click();
  await expect(monitor.locator('pre')).toHaveText('ready\n[hello there]\n[42]\n');
});
