import { expect, test } from '@playwright/test';

/** Draws on the screen over SPI, and prints weights and the remote's buttons. */
const SKETCH = `
#include <Adafruit_ILI9341.h>
#include <HX711.h>
#include <IRremote.hpp>
Adafruit_ILI9341 screen(10, 9, 8);
HX711 scale;
void setup() {
  Serial.begin(115200);
  IrReceiver.begin(2, DISABLE_LED_FEEDBACK);
  scale.begin(3, 4);
  scale.set_scale(419.43);
  screen.begin();
  screen.fillRect(0, 0, 100, 50, ILI9341_RED);
  screen.setRotation(1);
  screen.fillRect(0, 0, 10, 10, ILI9341_BLUE);
  Serial.println("ready");
}
void loop() {
  if (IrReceiver.decode()) {
    Serial.print("key ");
    Serial.println(IrReceiver.decodedIRData.command, HEX);
    IrReceiver.resume();
  }
  static unsigned long last = 0;
  if (millis() - last < 300 || !IrReceiver.isIdle() || !scale.is_ready()) return;
  last = millis();
  Serial.print(lround(scale.get_units()));
  Serial.println(" g");
}
`;

const PARTS = {
  uno: ['uno', 240, 420],
  remote: ['irRemote', 20, 20],
  receiver: ['irReceiver', 240, 20],
  scale: ['weightSensor', 320, 20],
  screen: ['colorScreen', 560, 20],
} as const;

const WIRES = [
  ...['uno:5V receiver:VCC', 'uno:GND.1 receiver:GND', 'uno:2 receiver:DAT'],
  ...['uno:5V scale:VCC', 'uno:GND.1 scale:GND', 'uno:3 scale:DT', 'uno:4 scale:SCK'],
  ...['uno:5V screen:VCC', 'uno:GND.1 screen:GND', 'uno:5V screen:LED', 'uno:10 screen:CS'],
  ...['uno:9 screen:D/C', 'uno:8 screen:RST', 'uno:11 screen:MOSI', 'uno:13 screen:SCK'],
];

const pinOf = (text = '') => {
  const [partId = '', pin = ''] = text.split(':');
  return { partId, pin };
};

test('a screen shows what the sketch draws, and a remote and a scale reach it', async ({
  page,
}) => {
  test.slow();
  const parts = Object.entries(PARTS).map(([id, [type, x, y]]) => ({ id, type, x, y }));
  const wires = WIRES.map((id) => {
    const [from, to] = id.split(' ');
    return { id, from: pinOf(from), to: pinOf(to), points: [], color: 'green' };
  });
  await page.setViewportSize({ width: 1500, height: 800 });
  await page.addInitScript(
    (json) => localStorage.setItem('protopad.circuit', json),
    JSON.stringify({ version: 4, parts, wires, sketch: SKETCH, python: '' }),
  );
  await page.goto('/');
  await page.getByRole('button', { name: 'Run', exact: true }).click();
  const serial = page.getByRole('region', { name: 'Serial monitor' }).locator('pre');
  await expect(serial).toContainText('ready', { timeout: 90_000 });

  const colorAt = (x: number, y: number) =>
    page.locator('main wokwi-ili9341').evaluate(
      (el, [left = 0, top = 0]) => {
        const canvas: HTMLCanvasElement = Reflect.get(el, 'canvas');
        const color = canvas.getContext('2d')?.getImageData(left, top, 1, 1).data;
        return Array.from(color ?? []).join();
      },
      [x, y],
    );
  await expect.poll(() => colorAt(50, 25)).toBe('255,0,0,255');
  // Turned to the right, the top left corner is at the top right of the drawing.
  await expect.poll(() => colorAt(235, 5)).toBe('0,0,255,255');
  expect(await colorAt(120, 200)).toBe('0,0,0,255');

  const button = await page.locator('main wokwi-ir-remote [data-btn="power"]').boundingBox();
  if (!button) throw new Error('The remote has no power button');
  await page.mouse.move(button.x + button.width / 2, button.y + button.height / 2);
  await page.mouse.down();
  // Letting go elsewhere must not leave the button pressed.
  await page.mouse.move(button.x + 700, button.y + 500);
  await page.mouse.up();
  await expect(serial).toContainText('key 45');
  await expect(page.locator('main wokwi-ir-remote .active')).toHaveCount(0);

  await page.locator('main wokwi-hx711').click({ position: { x: 50, y: 30 } });
  await page.getByRole('slider', { name: 'Weight' }).fill('1230');
  await expect(serial).toContainText('1230 g');
});
