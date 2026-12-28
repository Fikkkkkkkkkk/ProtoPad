import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';

test('a memory card shows the files of a sketch, keeps them after Stop, and can be erased', async ({
  page,
}) => {
  test.slow();
  await page.goto('/');
  await page.getByRole('combobox', { name: 'Examples' }).selectOption('Data logger: Arduino Uno');
  const run = page.getByRole('button', { name: 'Run', exact: true });
  const serial = page.getByRole('region', { name: 'Serial monitor' }).locator('pre');
  const card = page.getByTestId('card');
  await card.click();
  await expect(page.getByText('The card is empty')).toBeVisible();

  await run.click();
  await expect(serial).toContainText(/^\d+,24\.0,\d+\.0/, { timeout: 60_000 });
  const files = page.getByRole('region', { name: 'Files on the card' });
  await files.getByRole('button', { name: 'LOG.CSV' }).click();
  await expect(files.locator('pre')).toHaveText(/^seconds,temperature,humidity\s+\d+,24\.0,/);
  const erase = files.getByRole('button', { name: 'Erase card' });
  await expect(erase).toBeDisabled();

  await page.getByRole('button', { name: 'Stop' }).click();
  const before = (await files.locator('pre').innerText()).trim();
  await run.click();
  await expect(serial).toContainText(/^\d+,/, { timeout: 60_000 });
  await expect
    .poll(async () => (await files.locator('pre').innerText()).trim().length)
    .toBeGreaterThan(before.length);
  const after = await files.locator('pre').innerText();
  expect(after.startsWith(before)).toBe(true);
  expect(after.match(/seconds/g)).toHaveLength(1);

  await page.getByRole('button', { name: 'Stop' }).click();
  await erase.click();
  await expect(page.getByText('The card is empty')).toBeVisible();
});

/** Prints a file that the user put on the card, and writes another one. */
const COPY = `#include <SD.h>
void setup() {
  Serial.begin(115200);
  SD.begin(10);
  File from = SD.open("greeting.txt");
  File to = SD.open("copy.txt", FILE_WRITE);
  while (from.available()) {
    char c = from.read();
    Serial.print(c);
    to.print((char)toupper(c));
  }
  from.close();
  to.close();
  Serial.println(" done");
}
void loop() {}
`;

test('files go from the computer to the card, through a sketch, and back', async ({ page }) => {
  test.slow();
  await page.goto('/');
  await page.getByRole('combobox', { name: 'Examples' }).selectOption('Data logger: Arduino Uno');
  await page.locator('.cm-content').fill(COPY);
  await page.getByTestId('card').click();
  const files = page.getByRole('region', { name: 'Files on the card' });
  const add = files.getByRole('button', { name: 'Add files…' });

  const chooser = page.waitForEvent('filechooser');
  await add.click();
  await (await chooser).setFiles([
    { name: 'picture.bmp', mimeType: 'image/bmp', buffer: Buffer.alloc(5000) },
    { name: 'greeting.txt', mimeType: 'text/plain', buffer: Buffer.from('hello from my computer') },
  ]);
  await expect(files.getByRole('button', { name: 'PICTURE.BMP 5.0 kB' })).toBeVisible();
  await expect(files.locator('pre')).toHaveText('hello from my computer');

  await page.getByRole('button', { name: 'Run', exact: true }).click();
  const serial = page.getByRole('region', { name: 'Serial monitor' }).locator('pre');
  await expect(serial).toContainText('hello from my computer done', { timeout: 60_000 });
  await expect(add).toBeDisabled();
  await files.getByRole('button', { name: 'COPY.TXT', exact: false }).first().click();
  await expect(files.locator('pre')).toHaveText('HELLO FROM MY COMPUTER');

  const download = page.waitForEvent('download');
  await files.getByRole('button', { name: 'Download COPY.TXT' }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe('COPY.TXT');
  expect(await readFile(await file.path(), 'utf8')).toBe('HELLO FROM MY COMPUTER');
});

test('files that are too large for the card are refused', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('combobox', { name: 'Examples' }).selectOption('Data logger: Arduino Uno');
  await page.getByTestId('card').click();
  await page.getByLabel('Files for the card').setInputFiles({
    name: 'film.mp4',
    mimeType: 'video/mp4',
    buffer: Buffer.alloc(4_100_000),
  });
  await expect(page.getByRole('alert')).toHaveText('Add at most 4.0 MB at a time.');
  await expect(page.getByText('The card is empty')).toBeVisible();
});
