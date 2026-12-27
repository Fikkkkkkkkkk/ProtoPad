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
  const led = page.locator('wokwi-led');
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
