import { expect, test } from '@playwright/test';

const pinOf = (text = '') => {
  const [partId = '', pin = ''] = text.split(':');
  return { partId, pin };
};

test('wiring mistakes are listed, lead to the part, and go away once they are fixed', async ({
  page,
}) => {
  const parts = [
    { id: 'uno', type: 'uno', x: 200, y: 300 },
    { id: 'led', type: 'led', x: 300, y: 150 },
    { id: 'servo', type: 'servo', x: 3000, y: 100 },
  ];
  const wires = ['uno:13 led:A', 'led:C uno:GND.1', 'uno:9 servo:PWM'].map((id) => {
    const [from, to] = id.split(' ');
    return { id, from: pinOf(from), to: pinOf(to), points: [], color: 'green' };
  });
  await page.addInitScript(
    (json) => localStorage.setItem('protopad.circuit', json),
    JSON.stringify({ version: 4, parts, wires, sketch: '', python: '' }),
  );
  await page.goto('/');
  const list = page.getByRole('region', { name: 'Wiring warnings' });
  await expect(list.getByRole('listitem')).toHaveCount(0);
  await list.getByRole('button', { name: '2 wiring warnings' }).click();
  await expect(list.getByRole('listitem')).toHaveCount(2);
  await expect(list).toContainText('Red LED has no resistor');
  await expect(list).toContainText('Connect its V+ to 5V and its GND to GND on the board.');

  // The servo is far outside the view.
  await list.getByRole('button', { name: 'Servo has no power' }).click();
  await expect(page.getByTestId('servo')).toBeInViewport();
  await page.getByRole('button', { name: 'Delete selected' }).click();
  await expect(list).toContainText('1 wiring warning');

  await list.getByRole('button', { name: 'Red LED has no resistor' }).click();
  await page.getByRole('button', { name: 'Delete selected' }).click();
  await expect(list).toBeHidden();
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(list).toContainText('Red LED has no resistor');
});
