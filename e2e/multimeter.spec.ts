import { expect, test } from '@playwright/test';

test('the multimeter reads the voltage between two pins', async ({ page }) => {
  // Compiles wait for each other, and the one for the ESP32 Feather takes over a minute.
  test.setTimeout(180_000);
  await page.goto('/');
  await page
    .getByRole('combobox', { name: 'Examples' })
    .selectOption('Button and LED: Arduino Uno');
  const wires = page.getByTestId('wire');
  const count = await wires.count();
  const pin = (ref: string) => page.locator(`[data-pin="${ref}"]`);
  const meter = page.getByRole('region', { name: 'Multimeter' });
  const volts = meter.locator('output');

  await meter.getByRole('button', { name: 'Multimeter' }).click();
  // Black starts at ground.
  await expect(
    meter.getByRole('button', { name: /black probe, now at Arduino Uno GND/ }),
  ).toBeVisible();
  await pin('board:2').click();
  await expect(meter).toContainText('Run the program to measure');

  await page.getByRole('button', { name: 'Run', exact: true }).click();
  await expect(volts).toHaveText('5.00 V', { timeout: 120_000 });

  // The other parts still work while measuring.
  const button = await page.getByTestId('button').boundingBox();
  if (!button) throw new Error('The button is not visible');
  await page.mouse.move(button.x + button.width / 2, button.y + button.height / 2);
  await page.mouse.down();
  await expect(volts).toHaveText('0.00 V');
  await pin('led:A').dispatchEvent('click');
  await expect(volts).toHaveText('2.01 V');
  await meter.getByRole('button', { name: /black probe/ }).dispatchEvent('click');
  await pin('board:13').dispatchEvent('click');
  await expect(volts).toHaveText('-2.99 V');
  await page.mouse.up();
  await expect(volts).toHaveText('0.00 V');

  // Clicks on pins draw no wires until it is closed.
  await expect(wires).toHaveCount(count);
  await expect(page.locator('.world .probe')).toHaveCount(2);
  await page.keyboard.press('Escape');
  await expect(page.locator('.world .probe')).toHaveCount(0);
  await pin('board:7').click();
  await expect(page.getByText('Click a pin to connect')).toBeVisible();
});
