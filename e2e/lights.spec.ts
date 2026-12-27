import { expect, type Page, test } from '@playwright/test';

/** Colors nine lights, and lets the knob turn the motor and its button switch the relay. */
const SKETCH = `
#include <Adafruit_NeoPixel.h>
Adafruit_NeoPixel lights(9, 6, NEO_GRB + NEO_KHZ800);
const byte COILS[] = {8, 9, 10, 11};
const byte STEPS[] = {0b1010, 0b0110, 0b0101, 0b1001};
volatile int turns = 0;
int position = 0;
void onTurn() { turns += digitalRead(3) ? 1 : -1; }
void hold() {
  for (byte i = 0; i < 4; i++) digitalWrite(COILS[i], STEPS[position & 3] >> (3 - i) & 1);
}
void setup() {
  Serial.begin(115200);
  for (byte pin : COILS) pinMode(pin, OUTPUT);
  pinMode(12, OUTPUT);
  pinMode(4, INPUT_PULLUP);
  attachInterrupt(digitalPinToInterrupt(2), onTurn, FALLING);
  lights.begin();
  lights.setPixelColor(1, 255, 0, 0);
  lights.setPixelColor(8, 0, 0, 255);
  lights.show();
  hold();
  Serial.println("ready");
}
void loop() {
  while (position < turns * 10) { position++; hold(); delay(3); }
  while (position > turns * 10) { position--; hold(); delay(3); }
  digitalWrite(12, !digitalRead(4));
}
`;

const PARTS = {
  uno: ['uno', 20, 400],
  strip: ['pixelStrip', 20, 20],
  light: ['pixel', 300, 20],
  knob: ['encoder', 20, 120],
  motor: ['stepper', 220, 100],
  relay: ['relay', 460, 20],
  resistor: ['resistor', 460, 120],
  led: ['led', 560, 120],
} as const;

const WIRES = [
  ...['uno:6 strip:DIN', 'strip:DOUT light:DIN', 'uno:5V strip:VCC', 'uno:GND.1 strip:GND'],
  ...['uno:5V light:VDD', 'uno:GND.1 light:VSS', 'uno:2 knob:CLK', 'uno:3 knob:DT'],
  ...['uno:4 knob:SW', 'uno:5V knob:VCC', 'uno:GND.1 knob:GND', 'uno:8 motor:A+'],
  ...['uno:9 motor:A-', 'uno:10 motor:B+', 'uno:11 motor:B-', 'uno:12 relay:COIL1'],
  ...['uno:GND.1 relay:COIL2', 'uno:5V relay:P1', 'relay:NO1 resistor:1'],
  ...['resistor:2 led:A', 'uno:GND.1 led:C'],
];

const pinOf = (text = '') => {
  const [partId = '', pin = ''] = text.split(':');
  return { partId, pin };
};

const property = (page: Page, tag: string, name: string) =>
  page.locator(`main ${tag}`).evaluate((el, key) => Reflect.get(el, key), name);

test('chained lights get their own colors, a knob turns a motor and presses a relay', async ({
  page,
}) => {
  test.slow();
  const parts = Object.entries(PARTS).map(([id, [type, x, y]]) => ({ id, type, x, y }));
  const wires = WIRES.map((id) => {
    const [from, to] = id.split(' ');
    return { id, from: pinOf(from), to: pinOf(to), points: [], color: 'green' };
  });
  await page.addInitScript(
    (json) => localStorage.setItem('protopad.circuit', json),
    JSON.stringify({ version: 4, parts, wires, sketch: SKETCH, python: '' }),
  );
  await page.goto('/');
  await page.getByRole('button', { name: 'Run', exact: true }).click();
  const serial = page.getByRole('region', { name: 'Serial monitor' }).locator('pre');
  await expect(serial).toContainText('ready', { timeout: 60_000 });

  await expect.poll(() => property(page, 'wokwi-neopixel', 'b')).toBe(1);
  expect(await property(page, 'wokwi-neopixel', 'r')).toBe(0);

  const angle = () => property(page, 'wokwi-stepper-motor', 'angle');
  const start = Number(await angle());
  const knob = page.locator('main wokwi-ky-040');
  const turn = (step: 'clockwiseStep' | 'counterClockwiseStep') =>
    knob.evaluate((el, name) => Reflect.get(el, name).call(el), step);
  await turn('clockwiseStep');
  await expect.poll(async () => Math.round(Number(await angle()) - start)).toBe(18);
  await turn('counterClockwiseStep');
  await turn('counterClockwiseStep');
  await expect.poll(async () => Math.round(Number(await angle()) - start - 360) % 360).toBe(-18);

  const brightness = () => property(page, 'protopad-led-5mm', 'brightness');
  expect(await brightness()).toBe(0);
  await knob.evaluate((el) => Reflect.get(el, 'press').call(el));
  await expect.poll(brightness).toBe(1);
  await knob.evaluate((el) => Reflect.get(el, 'release').call(el));
  await expect.poll(brightness).toBe(0);
});
