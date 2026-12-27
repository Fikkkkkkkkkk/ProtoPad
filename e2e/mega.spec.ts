import { expect, type Page, test } from '@playwright/test';

/** Prints the gas sensor's two outputs, and the keys that are held. */
const SKETCH = `
const byte ROWS[] = {22, 24, 26, 28};
const byte COLUMNS[] = {30, 32, 34, 36};
void setup() {
  Serial.begin(115200);
  for (byte pin : COLUMNS) pinMode(pin, INPUT_PULLUP);
}
void loop() {
  Serial.print(analogRead(A15));
  Serial.print(digitalRead(53) ? " clean " : " gas ");
  for (byte row = 0; row < 4; row++) {
    pinMode(ROWS[row], OUTPUT);
    digitalWrite(ROWS[row], LOW);
    for (byte column = 0; column < 4; column++) {
      if (!digitalRead(COLUMNS[column])) Serial.print("123A456B789C*0#D"[row * 4 + column]);
    }
    pinMode(ROWS[row], INPUT_PULLUP);
  }
  Serial.println(".");
  delay(100);
}
`;

const PINS = {
  'gas:VCC': '5V',
  'gas:GND': 'GND.1',
  'gas:AOUT': 'A15',
  'gas:DOUT': '53',
  'keypad:R1': '22',
  'keypad:R2': '24',
  'keypad:R3': '26',
  'keypad:R4': '28',
  'keypad:C1': '30',
  'keypad:C2': '32',
  'keypad:C3': '34',
  'keypad:C4': '36',
};

const lastLine = async (page: Page) =>
  (await page.getByRole('region', { name: 'Serial monitor' }).locator('pre').innerText())
    .trim()
    .split('\n')
    .at(-1);

test('a Mega reads a gas sensor and scans a keypad', async ({ page }) => {
  test.slow();
  const parts = [
    { id: 'board', type: 'mega', x: 20, y: 400 },
    { id: 'gas', type: 'gasSensor', x: 20, y: 200 },
    { id: 'keypad', type: 'keypad', x: 350, y: 20 },
  ];
  const wires = Object.entries(PINS).map(([end, pin]) => {
    const [partId = '', partPin = ''] = end.split(':');
    const from = { partId: 'board', pin };
    return { id: end, from, to: { partId, pin: partPin }, points: [], color: 'green' };
  });
  await page.addInitScript(
    (json) => localStorage.setItem('protopad.circuit', json),
    JSON.stringify({ version: 4, parts, wires, sketch: SKETCH, python: '' }),
  );
  await page.goto('/');
  await page.getByRole('button', { name: 'Run', exact: true }).click();
  await expect.poll(() => lastLine(page), { timeout: 60_000 }).toBe('102 clean .');

  await page.getByTestId('gas').click();
  await page.getByRole('slider', { name: 'Gas', exact: true }).fill('75');
  await expect.poll(() => lastLine(page)).toBe('768 gas .');

  const key = page.locator('main wokwi-membrane-keypad').getByText('8', { exact: true });
  await key.hover();
  await page.mouse.down();
  await expect.poll(() => lastLine(page)).toBe('768 gas 8.');
  await page.mouse.up();
  await expect.poll(() => lastLine(page)).toBe('768 gas .');
});
