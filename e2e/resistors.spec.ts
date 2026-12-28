import { expect, test } from '@playwright/test';
import { BLINK_HEX } from '../src/sim/blink.fixture';

const pinOf = (text = '') => {
  const [partId = '', pin = ''] = text.split(':');
  return { partId, pin };
};

test('the value of a resistor can be changed, dims the LED and survives a reload', async ({
  page,
}) => {
  await page.route('/api/compile', (route) =>
    route.fulfill({ json: { ok: true, program: BLINK_HEX } }),
  );
  const parts = [
    { id: 'uno', type: 'uno', x: 200, y: 300 },
    { id: 'led', type: 'led', x: 300, y: 100 },
    { id: 'resistor', type: 'resistor', x: 400, y: 200 },
  ];
  const wires = ['uno:5V resistor:1', 'resistor:2 led:A', 'led:C uno:GND.1'].map((id) => {
    const [from, to] = id.split(' ');
    return { id, from: pinOf(from), to: pinOf(to), points: [], color: 'green' };
  });
  await page.goto('/');
  await page.evaluate(
    (json) => localStorage.setItem('protopad.circuit', json),
    JSON.stringify({ version: 4, parts, wires, sketch: '', python: '' }),
  );
  await page.reload();

  const brightness = () =>
    page.locator('main protopad-led-5mm').evaluate((el) => Reflect.get(el, 'brightness'));
  const resistor = page.locator('main wokwi-resistor');
  const field = page.getByRole('textbox', { name: 'Resistance' });
  await page.getByRole('button', { name: 'Run', exact: true }).click();
  await expect.poll(brightness).toBe(1);

  await resistor.click();
  await expect(field).toHaveValue('220 Ω');
  await field.fill('4.7k');
  await field.press('Enter');
  await expect(field).toHaveValue('4.7 kΩ');
  await expect(resistor).toHaveJSProperty('value', '4700');
  await expect.poll(brightness).toBeLessThan(0.4);

  await field.fill('lots');
  await expect(field).toHaveAttribute('aria-invalid', 'true');
  await field.press('Enter');
  await expect(field).toHaveValue('4.7 kΩ');

  // Leaving the field for the canvas also keeps the value.
  await field.fill('47');
  await page.getByRole('main').click({ position: { x: 30, y: 400 } });
  await expect(field).toBeHidden();
  const warnings = page.getByRole('region', { name: 'Wiring warnings' });
  await expect(warnings).toContainText('Red LED gets too much current');

  await page.reload();
  await resistor.click();
  await expect(field).toHaveValue('47 Ω');
});
