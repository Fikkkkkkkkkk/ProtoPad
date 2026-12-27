import { expect, test } from '@playwright/test';

test('a card explains the part that the pointer rests on', async ({ page }) => {
  await page.goto('/');
  const card = page.getByRole('tooltip');
  const board = page.locator('main protopad-arduino-uno');
  await board.hover();
  await expect(card).toBeHidden();
  await expect(card).toContainText('Arduino Uno');
  await expect(card).toContainText('analogWrite');

  // It is gone while the user works on the part, and does not come back until the pointer does.
  await page.mouse.down();
  await expect(card).toBeHidden();
  await page.mouse.up();
  await page.waitForTimeout(800);
  await expect(card).toBeHidden();

  await page.getByRole('button', { name: 'Add Red LED' }).hover();
  await expect(card).toContainText('220 Ω');
  const box = await card.boundingBox();
  const width = page.viewportSize()?.width ?? 0;
  expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(width);
});

test('no card appears while a wire is drawn', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Arduino Uno pin 13', exact: true }).click();
  await page.locator('main protopad-arduino-uno').hover();
  await page.waitForTimeout(800);
  await expect(page.getByRole('tooltip')).toBeHidden();
});
