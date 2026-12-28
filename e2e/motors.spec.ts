import { expect, type Page, test } from '@playwright/test';

// Compiles wait for each other, and the one for the ESP32 Feather takes over a minute.
test.beforeEach(() => test.setTimeout(180_000));
const COMPILE = { timeout: 120_000 };

const speed = (page: Page) => async () => {
  const value = await page
    .locator('main protopad-dc-motor')
    .evaluate((el) => Number(Reflect.get(el, 'speed')));
  // Adding 0 turns -0 into 0, which toBe tells apart.
  return Math.round(value * 10) / 10 + 0;
};

const wire = (id: string) => {
  const [from, to] = id.split(' ').map((ref) => {
    const [partId, pin] = ref.split(':');
    return { partId, pin };
  });
  return { id, from, to, points: [], color: 'green' };
};

async function openSaved(page: Page, saved: object) {
  await page.addInitScript(
    (text) => localStorage.setItem('protopad.circuit', text),
    JSON.stringify(saved),
  );
  await page.goto('/');
}

test('a knob turns a motor both ways through an L293D', async ({ page }) => {
  await page.goto('/');
  await page
    .getByRole('combobox', { name: 'Examples' })
    .selectOption('Motor with a knob: Arduino Uno');
  await page.getByRole('button', { name: 'Run', exact: true }).click();
  const turn = (value: number) =>
    page.locator('main wokwi-potentiometer').evaluate((el, to) => {
      Reflect.set(el, 'value', to);
      el.dispatchEvent(new InputEvent('input'));
    }, value);
  await expect.poll(speed(page), COMPILE).toBe(-1);
  await turn(512);
  await expect.poll(speed(page)).toBe(0);
  await expect(page.locator('main protopad-dc-motor .speed')).toBeHidden();
  await turn(767);
  await expect.poll(speed(page)).toBe(0.5);
  await expect(page.locator('main protopad-dc-motor .speed')).toHaveText(/^↻ (49|50|51) %$/);
});

test('a transistor sets the speed of a motor with PWM', async ({ page }) => {
  const saved = {
    version: 4,
    parts: [
      { id: 'board', type: 'uno', x: 100, y: 250 },
      { id: 'motor', type: 'dcMotor', x: 100, y: 60 },
      { id: 'transistor', type: 'transistor', x: 340, y: 60 },
      { id: 'resistor', type: 'resistor', x: 340, y: 160, ohms: 1000 },
    ],
    wires: [
      ...['board:5V motor:1', 'motor:2 transistor:C', 'transistor:E board:GND.1'],
      ...['board:9 resistor:1', 'resistor:2 transistor:B'],
    ].map(wire),
    sketch: 'void setup() { analogWrite(9, 77); }\nvoid loop() {}',
    python: '',
  };
  await openSaved(page, saved);
  await page.getByRole('button', { name: 'Run', exact: true }).click();
  await expect.poll(speed(page), COMPILE).toBe(0.3);
});

/**
 * A motor behind a transistor, one behind an L293D, and a stepper motor behind another.
 * The stepper's first pin that goes high moves it by half a step, so its angles are not exact.
 */
const DRIVEN = [
  { id: 'transistor', type: 'transistor', x: 60, y: 60 },
  { id: 'resistor', type: 'resistor', x: 60, y: 140, ohms: 1000 },
  { id: 'diode', type: 'diode', x: 60, y: 170 },
  { id: 'switched', type: 'dcMotor', x: 140, y: 60 },
  { id: 'driver', type: 'motorDriver', x: 340, y: 20 },
  { id: 'reversible', type: 'dcMotor', x: 340, y: 80 },
  { id: 'coils', type: 'motorDriver', x: 540, y: 20 },
  { id: 'stepper', type: 'stepper', x: 540, y: 80 },
];

interface Board {
  name: string;
  type: string;
  plus: string;
  ground: string;
  /** For the transistor, EN1, IN1 and IN2, and the four coils. */
  pins: string[];
  sketch?: string;
  python?: string;
}

/** Turns the first motor at 30 %, the second back at 50 %, and the stepper motor by 50 steps. */
const sketch = `
const int COILS[] = {C0, C1, C2, C3};
const byte PATTERNS[4][4] = {{1, 0, 1, 0}, {0, 1, 1, 0}, {0, 1, 0, 1}, {1, 0, 0, 1}};
void setup() {
  pinMode(IN1, OUTPUT);
  pinMode(IN2, OUTPUT);
  analogWrite(BASE, 77);
  analogWrite(EN1, 128);
  digitalWrite(IN2, HIGH);
  for (int pin : COILS) pinMode(pin, OUTPUT);
  for (int step = 0; step <= 50; step++) {
    for (int i = 0; i < 4; i++) digitalWrite(COILS[i], PATTERNS[step % 4][i]);
    delay(5);
  }
}
void loop() { delay(10); }`;
const defines = (pins: string[]) =>
  ['BASE', 'EN1', 'IN1', 'IN2', 'C0', 'C1', 'C2', 'C3']
    .map((name, i) => `#define ${name} ${pins[i]?.replace(/\D/g, '')}`)
    .join('\n') + sketch;

const PICO = ['GP2', 'GP3', 'GP4', 'GP5', 'GP10', 'GP11', 'GP12', 'GP13'];
const ESP32 = ['D4', 'D5', 'D18', 'D19', 'D25', 'D26', 'D27', 'D32'];
const PI = ['GPIO17', 'GPIO18', 'GPIO22', 'GPIO23', 'GPIO5', 'GPIO6', 'GPIO13', 'GPIO19'];
const BOARDS: Board[] = [
  { name: 'Pico', type: 'pico', plus: 'VBUS', ground: 'GND.1', pins: PICO, sketch: defines(PICO) },
  {
    name: 'ESP32',
    type: 'esp32',
    plus: 'VIN',
    ground: 'GND.1',
    pins: ESP32,
    sketch: defines(ESP32),
  },
  {
    ...{ name: 'Raspberry Pi 4', type: 'raspberryPi', plus: '5V.1', ground: 'GND.1', pins: PI },
    python: `
from time import sleep
from signal import pause
from gpiozero import LED, PWMLED
base, enable, back = PWMLED(17), PWMLED(18), LED(23)
forward = LED(22)
base.value, enable.value = 0.3, 0.5
back.on()
coils = [LED(pin) for pin in (5, 6, 13, 19)]
patterns = [(1, 0, 1, 0), (0, 1, 1, 0), (0, 1, 0, 1), (1, 0, 0, 1)]
for step in range(51):
    for coil, value in zip(coils, patterns[step % 4]):
        coil.value = value
    sleep(0.01)
pause()`,
  },
];

for (const { name, type, plus, ground, pins, sketch = '', python = '' } of BOARDS) {
  test(`the ${name} drives motors through a transistor and L293Ds`, async ({ page }) => {
    test.setTimeout(300_000);
    const [base, enable, in1, in2, ...coils] = pins;
    const chip = (id: string) => [
      ...[`${id}:VCC board:${plus}`, `${id}:VMOT board:${plus}`, `${id}:GND.1 board:${ground}`],
    ];
    const wires = [
      ...[`board:${plus} switched:1`, 'switched:2 transistor:C', `transistor:E board:${ground}`],
      ...[`board:${base} resistor:1`, 'resistor:2 transistor:B'],
      ...['diode:A switched:2', 'diode:C switched:1'],
      ...chip('driver'),
      ...[`driver:EN1 board:${enable}`, `driver:IN1 board:${in1}`, `driver:IN2 board:${in2}`],
      ...['driver:OUT1 reversible:1', 'driver:OUT2 reversible:2'],
      ...chip('coils'),
      ...[`coils:EN1 board:${plus}`, `coils:EN2 board:${plus}`],
      ...coils.map((pin, i) => `coils:IN${i + 1} board:${pin}`),
      ...['A+', 'A-', 'B+', 'B-'].map((pin, i) => `coils:OUT${i + 1} stepper:${pin}`),
    ].map(wire);
    const parts = [{ id: 'board', type, x: 100, y: 380 }, ...DRIVEN];
    await openSaved(page, { version: 4, parts, wires, sketch, python });
    await page.getByRole('button', { name: 'Run', exact: true }).click();
    const read = (id: string, tag: string, property: string) => () =>
      page
        .getByTestId(id)
        .locator(tag)
        .evaluate((el, name) => Number(Reflect.get(el, name)), property);
    // The first program for these boards takes minutes.
    await expect
      .poll(read('switched', 'protopad-dc-motor', 'speed'), { timeout: 200_000 })
      .toBeCloseTo(0.3, 1);
    await expect.poll(read('reversible', 'protopad-dc-motor', 'speed')).toBeCloseTo(-0.5, 1);
    await expect
      .poll(read('stepper', 'wokwi-stepper-motor', 'angle'), { timeout: 20_000 })
      .toBeCloseTo(90, -1);
  });
}

test('a stepper motor follows a knob through an L293D', async ({ page }) => {
  await page.goto('/');
  await page
    .getByRole('combobox', { name: 'Examples' })
    .selectOption('Stepper motor with a knob: Arduino Uno');
  await page.getByRole('button', { name: 'Run', exact: true }).click();
  await expect(page.getByText(/^Running at/)).toBeVisible(COMPILE);
  const turn = (value: number) =>
    page.locator('main wokwi-potentiometer').evaluate((el, to) => {
      Reflect.set(el, 'value', to);
      el.dispatchEvent(new InputEvent('input'));
    }, value);
  const angle = () =>
    page.locator('main wokwi-stepper-motor').evaluate((el) => Number(Reflect.get(el, 'angle')));
  await turn(512);
  await expect.poll(angle, { timeout: 15_000 }).toBeCloseTo(180, -1);
  await turn(256);
  await expect.poll(angle, { timeout: 15_000 }).toBeCloseTo(90, -1);
});
