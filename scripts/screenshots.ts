/**
 * Takes the pictures for `README.md` and puts them into `docs/images/`. Look at them before a commit.
 *
 *   npm run dev            in another terminal
 *   npm run screenshots
 *
 * It uses the installed Microsoft Edge, and compiles the examples for real.
 */
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { type Browser, chromium, type Page } from '@playwright/test';

const ADDRESS = 'http://localhost:5173/';
const FOLDER = join(import.meta.dirname, '..', 'docs', 'images');
const SIZE = { width: 1440, height: 810 };
/** The first sketch after a restart takes long to compile. */
const COMPILE_TIMEOUT = 180_000;

const save = (page: Page, name: string, options = {}) =>
  page.screenshot({ path: join(FOLDER, `${name}.png`), ...options });

const run = async (page: Page) => {
  await page.getByRole('button', { name: 'Run', exact: true }).click();
  await page.getByText(/^Running at/).waitFor({ timeout: COMPILE_TIMEOUT });
};

/** Waits until the start, which is slower, is over. On a slow computer the picture shows its real speed. */
const settle = (page: Page) =>
  page
    .getByText(/^Running at (9\d|100)% speed/)
    .waitFor({ timeout: 15_000 })
    .catch(() => console.warn('The simulation does not reach full speed'));

/** Opens a page with an example whose name starts like this. */
async function openExample(browser: Browser, name: string) {
  const page = await browser.newPage({ viewport: SIZE, colorScheme: 'dark' });
  await page.goto(ADDRESS);
  const examples = page.locator('header select');
  const label = (await examples.locator('option').allInnerTexts()).find((o) => o.startsWith(name));
  if (!label) throw new Error(`There is no example "${name}"`);
  await examples.selectOption({ label });
  await page.locator('main [data-pin]').first().waitFor({ state: 'attached' });
  return page;
}

const PICTURES: Record<string, (browser: Browser) => Promise<void>> = {
  scale: async (browser) => {
    const page = await openExample(browser, 'Scale with');
    await run(page);
    await page.locator('main wokwi-hx711').click({ position: { x: 50, y: 30 } });
    await page.getByRole('slider', { name: 'Weight' }).fill('1230');
    await page.waitForTimeout(3000);
    await settle(page);
    await save(page, 'scale');
  },
  motor: async (browser) => {
    const page = await openExample(browser, 'Motor with');
    await run(page);
    await page.locator('main wokwi-potentiometer').evaluate((el) => {
      Reflect.set(el, 'value', 850);
      el.dispatchEvent(new InputEvent('input'));
    });
    await settle(page);
    await page.waitForTimeout(500);
    await save(page, 'motor');
  },
  shift: async (browser) => {
    const page = await openExample(browser, 'Running light');
    await run(page);
    await settle(page);
    await save(page, 'shift');
  },
  ring: async (browser) => {
    const page = await openExample(browser, 'Colour ring');
    await run(page);
    await settle(page);
    await save(page, 'ring');
  },
  python: async (browser) => {
    const page = await openExample(browser, 'Blink: Raspberry Pi 4');
    await run(page);
    await settle(page);
    const led = await page.locator('main protopad-led-5mm').elementHandle();
    await page.waitForFunction((el) => el && Reflect.get(el, 'brightness') === 1, led);
    await save(page, 'python', { clip: { x: 0, y: 0, width: 1240, height: 640 } });
  },
  lock: async (browser) => {
    const page = await openExample(browser, 'Keypad lock');
    await run(page);
    await settle(page);
    const keypad = page.locator('main wokwi-membrane-keypad');
    for (const key of '1234') {
      await keypad.getByText(key, { exact: true }).click({ delay: 150, force: true });
      await page.waitForTimeout(150);
    }
    await page.getByText('Open', { exact: false }).last().waitFor();
    // Clears the selection.
    await page.mouse.click(1220, 600);
    await page.waitForTimeout(1500);
    await save(page, 'lock', { clip: { x: 480, y: 50, width: 760, height: 760 } });
  },
  logger: async (browser) => {
    const page = await openExample(browser, 'Data logger');
    await run(page);
    await page.getByTestId('card').click();
    await page.getByRole('button', { name: 'LOG.CSV' }).click({ timeout: 15_000 });
    await page.waitForTimeout(9000);
    await page.mouse.move(1220, 100);
    await save(page, 'logger', { clip: { x: 480, y: 50, width: 760, height: 760 } });
  },
  heart: async (browser) => {
    const page = await openExample(browser, 'Heart monitor');
    await run(page);
    await settle(page);
    await page.waitForTimeout(8000);
    await save(page, 'heart', { clip: { x: 480, y: 50, width: 760, height: 760 } });
  },
  multimeter: async (browser) => {
    const page = await openExample(browser, 'Button and LED');
    await run(page);
    await settle(page);
    const button = await page.getByTestId('button').boundingBox();
    if (!button) throw new Error('The button is not visible');
    await page.getByRole('button', { name: 'Multimeter' }).click();
    const meter = page.getByRole('region', { name: 'Multimeter' });
    await page.locator('[data-pin="led:A"]').click();
    await meter.getByRole('button', { name: /black probe/ }).click();
    await page.locator('[data-pin="led:C"]').click();
    await page.mouse.move(button.x + button.width / 2, button.y + button.height / 2);
    await page.mouse.down();
    await page.waitForTimeout(800);
    await save(page, 'multimeter', { clip: { x: 480, y: 50, width: 960, height: 620 } });
  },
  graph: async (browser) => {
    const page = await openExample(browser, 'Sensor graph');
    await page.getByRole('button', { name: 'Graph' }).click();
    await run(page);
    await settle(page);
    await page.waitForTimeout(3000);
    await page.getByTestId('sound').click({ position: { x: 100, y: 25 } });
    for (const length of [300, 150]) {
      await page.getByRole('button', { name: 'Clap' }).click({ delay: length });
      await page.waitForTimeout(700);
    }
    await save(page, 'graph', { clip: { x: 0, y: 0, width: 1240, height: 810 } });
  },
  telephone: async (browser) => {
    const page = await openExample(browser, 'Telephone dial');
    await run(page);
    await page.locator('main wokwi-rotary-dialer').getByText('5', { exact: true }).click();
    // Halfway, so that the picture shows it turning.
    await page.waitForTimeout(700);
    await save(page, 'telephone', { clip: { x: 480, y: 50, width: 760, height: 760 } });
  },
  card: async (browser) => {
    const page = await openExample(browser, 'Thermometer');
    await page.locator('main wokwi-dht22').hover();
    await page.waitForTimeout(1500);
    await save(page, 'card', { clip: { x: 480, y: 50, width: 960, height: 540 } });
  },
  warnings: async (browser) => {
    const page = await browser.newPage({ viewport: SIZE, colorScheme: 'dark' });
    await page.addInitScript(
      (json) => localStorage.setItem('protopad.circuit', json),
      JSON.stringify(MISTAKES),
    );
    await page.goto(ADDRESS);
    await page.getByRole('button', { name: /wiring warnings/ }).click();
    await page.mouse.move(1200, 700);
    await save(page, 'warnings', { clip: { x: 480, y: 50, width: 760, height: 570 } });
  },
  resistors: async (browser) => {
    const page = await browser.newPage({ viewport: SIZE, colorScheme: 'dark' });
    await page.addInitScript(
      (json) => localStorage.setItem('protopad.circuit', json),
      JSON.stringify(THREE_RESISTORS),
    );
    await page.goto(ADDRESS);
    await run(page);
    await page.getByTestId('resistor-1').click();
    await page.mouse.move(1200, 700);
    await settle(page);
    await save(page, 'resistors', { clip: { x: 480, y: 50, width: 760, height: 760 } });
  },
  error: async (browser) => {
    const page = await openExample(browser, 'Blink: Arduino Uno');
    const editor = page.locator('.cm-content');
    const sketch = await editor.innerText();
    await editor.fill(sketch.replace(/delay\((\d+)\);/, 'delay($1)'));
    await page.getByRole('button', { name: 'Run', exact: true }).click();
    await page.getByText('The sketch has errors').waitFor({ timeout: COMPILE_TIMEOUT });
    await page.waitForTimeout(500);
    await save(page, 'error', { clip: { x: 0, y: 0, width: 960, height: 810 } });
  },
};

/** Mistakes that `warnings` shows: an LED without a resistor, and a servo without ground. */
const MISTAKES = {
  version: 4,
  parts: [
    { id: 'uno', type: 'uno', x: 60, y: 330 },
    { id: 'led', type: 'led', x: 190, y: 200 },
    { id: 'servo', type: 'servo', x: 430, y: 200 },
  ],
  wires: [
    ['uno', '13', 'led', 'A', 'green'],
    ['led', 'C', 'uno', 'GND.1', 'black'],
    ['uno', '9', 'servo', 'PWM', 'orange'],
    ['uno', '5V', 'servo', 'V+', 'red'],
  ].map(([partId, pin, toPart, toPin, color], i) => ({
    id: `wire-${i}`,
    from: { partId, pin },
    to: { partId: toPart, pin: toPin },
    points: [],
    color,
  })),
  sketch: '',
  python: '',
};

/** The same LED behind three resistors, for `resistors`. */
const THREE_RESISTORS = {
  version: 4,
  parts: [
    { id: 'uno', type: 'uno', x: 60, y: 400 },
    ...[220, 2200, 47_000].flatMap((ohms, i) => [
      { id: `led-${i}`, type: 'led', x: 120 + i * 150, y: 60 },
      { id: `resistor-${i}`, type: 'resistor', x: 150 + i * 150, y: 210, ohms },
    ]),
  ],
  wires: [0, 1, 2].flatMap((i) => [
    ...[
      [`uno`, `${13 - i}`, `resistor-${i}`, '1', 'green'],
      [`resistor-${i}`, '2', `led-${i}`, 'A', 'green'],
      [`led-${i}`, 'C', 'uno', 'GND.1', 'black'],
    ].map(([partId, pin, toPart, toPin, color], n) => ({
      id: `wire-${i}-${n}`,
      from: { partId, pin },
      to: { partId: toPart, pin: toPin },
      points: [],
      color,
    })),
  ]),
  sketch: `void setup() {
  for (int pin = 11; pin <= 13; pin++) {
    pinMode(pin, OUTPUT);
    digitalWrite(pin, HIGH);
  }
}

void loop() {}
`,
  python: '',
};

mkdirSync(FOLDER, { recursive: true });
const wanted = process.argv.slice(2);
const browser = await chromium.launch({ channel: 'msedge' });
try {
  // One after the other, as programs that share the processor would run slowly in the pictures.
  for (const [name, take] of Object.entries(PICTURES)) {
    if (wanted.length > 0 && !wanted.includes(name)) continue;
    await take(browser);
    console.log(`docs/images/${name}.png`);
  }
} finally {
  await browser.close();
}
