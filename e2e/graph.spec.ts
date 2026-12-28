import { expect, test } from '@playwright/test';

test('the serial monitor draws printed numbers as lines', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('combobox', { name: 'Examples' }).selectOption('Sensor graph: Arduino Uno');
  const monitor = page.getByRole('region', { name: 'Serial monitor' });
  await monitor.getByRole('button', { name: 'Graph' }).click();
  await expect(monitor.getByText(/appear here as lines/)).toBeVisible();

  await page.getByRole('button', { name: 'Run', exact: true }).click();
  const lines = monitor.locator('polyline');
  await expect(lines).toHaveCount(2, { timeout: 60_000 });
  const heart = monitor.getByRole('button', { name: /^heart/ });
  const sound = monitor.getByRole('button', { name: /^sound/ });
  await expect(sound).toContainText(/sound\s*0/);

  await page.getByTestId('sound').click({ position: { x: 100, y: 25 } });
  await page.getByRole('slider', { name: 'Loudness' }).fill('50');
  await expect(sound).toContainText(/5\d\d/);

  // Hiding a line leaves the colour of the other.
  const color = await lines.last().getAttribute('stroke');
  await heart.click();
  await expect(lines).toHaveCount(1);
  await expect(lines).toHaveAttribute('stroke', color ?? '');
  await heart.click();
  await expect(lines).toHaveCount(2);

  // The pointer shows older values: from before the sound.
  await page.getByRole('button', { name: 'Stop' }).click();
  const area = await monitor.locator('.graph-area').boundingBox();
  if (!area) throw new Error('The graph is not visible');
  await page.mouse.move(area.x + 1, area.y + 20);
  await expect(sound).toContainText(/sound\s*0/);

  await monitor.getByRole('button', { name: 'Text' }).click();
  await expect(monitor.locator('pre')).toContainText(/heart:\d+,sound:\d+/);
  await monitor.getByRole('button', { name: 'Graph' }).click();
  await monitor.getByRole('button', { name: 'Clear' }).click();
  await expect(lines).toHaveCount(0);
});
