import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { beforeEach, expect, test } from 'vitest';
import type { Board, PinInputs } from './board';
import { createDevices } from './devices';
import { type PiFiles, preparePi } from './pi';

const read = (name: string): ArrayBuffer =>
  new Uint8Array(readFileSync(new URL(`./pi/${name}`, import.meta.url))).buffer;

const FILES: PiFiles = {
  python: fileURLToPath(new URL('../../node_modules/pyodide/', import.meta.url)),
  libraries: [
    read('colorzero-2.0-py2.py3-none-any.whl'),
    read('gpiozero-2.0.1.post3-py3-none-any.whl'),
  ],
};

let start: (program: string) => Board;
beforeEach(async () => {
  start = await preparePi(FILES);
}, 30_000);

/** Runs for a number of milliseconds, in slices like the worker's. */
async function run(pi: Board, milliseconds: number) {
  for (let at = 0; at < milliseconds; at += 10) await pi.run(10_000);
}

/** Records when a pin changes, in milliseconds. */
function changesOf(pi: Board, pin: string) {
  const changes: number[] = [];
  let was = false;
  pi.onPinChange(() => {
    if (pi.isHigh(pin) !== was) changes.push(Math.round(pi.time() / 1000));
    was = pi.isHigh(pin);
  });
  return changes;
}

const PRESSED: PinInputs = { GPIO2: 0 };

test('gpiozero blinks and reacts to a button, while the program does something else', async () => {
  const pi = start(`
from gpiozero import LED, Button
from time import sleep
red, green, button = LED(17), LED(27), Button(2)
red.blink(0.25, 0.25)
button.when_pressed = green.on
button.when_released = green.off
while True:
    print(button.is_pressed)
    sleep(0.5)
`);
  const red = changesOf(pi, 'GPIO17');
  const green = changesOf(pi, 'GPIO27');
  await run(pi, 600);
  pi.setInputs(PRESSED);
  await run(pi, 300);
  pi.setInputs({});
  await run(pi, 300);
  expect(red).toEqual([0, 250, 500, 750, 1000]);
  expect(green).toEqual([600, 900]);
  expect(pi.readSerial()).toBe('False\nFalse\nFalse\n');
});

test('a loop that never waits lets time pass, and others run', async () => {
  const pi = start(`
from gpiozero import LED
led = LED(17)
led.blink(0.1, 0.1)
while True:
    pass
`);
  const changes = changesOf(pi, 'GPIO17');
  await run(pi, 350);
  expect(changes).toEqual([0, 100, 200, 300]);
});

test('PWM dims an LED and turns a servo', async () => {
  const pi = start(`
from gpiozero import PWMLED, Servo
from signal import pause
led, servo = PWMLED(17), Servo(18)
led.value = 0.25
servo.max()
pause()
`);
  const devices = createDevices(pi);
  devices.setWiring([{ id: 's', kind: 'servo', pins: { PWM: 'GPIO18', 'V+': 1, GND: 0 } }]);
  await run(pi, 100);
  pi.readLevels();
  await run(pi, 100);
  expect(pi.readLevels()).toMatchObject({ GPIO17: 0.25, GPIO18: 0.1 });
  const servo = devices.read().s;
  expect(servo?.kind === 'servo' && servo.angle).toBeGreaterThan(135);
});

test('threads, timers and waiting follow simulated time', async () => {
  const pi = start(`
from gpiozero import Button
from threading import Thread, Timer
from time import monotonic, sleep
import queue
button = Button(2)
say = lambda *words: print(*words, round(monotonic(), 1))
say(button.wait_for_press(timeout=0.2))
button.wait_for_press()
say("pressed")
Timer(0.2, say, ["timer"]).start()
numbers = queue.Queue()
worker = Thread(target=lambda: (sleep(0.1), numbers.put(5)))
worker.start()
say(numbers.get())
worker.join()
sleep(0.2)
say("end")
`);
  await run(pi, 500);
  pi.setInputs(PRESSED);
  // Before ending, gpiozero waits up to a second for the button's timer.
  await run(pi, 1500);
  expect(pi.readSerial()).toBe('False 0.2\npressed 0.5\n5 0.6\ntimer 0.7\nend 0.8\n');
  expect(pi.end?.()).toEqual({ message: null, line: null, column: null });
});

test('reads what the user types', async () => {
  const pi = start('name = input("Name? ")\nprint("Hello", name)');
  await run(pi, 50);
  expect(pi.readSerial()).toBe('Name? ');
  pi.sendSerial('Ada\n');
  await run(pi, 50);
  expect(pi.readSerial()).toBe('Hello Ada\n');
});

test('an error ends the program, tells its line, and releases the pins', async () => {
  const pi = start(`from gpiozero import LED
led = LED(17)
led.on()
def fail():
    return led.missing
fail()`);
  await run(pi, 20);
  const end = pi.end?.();
  expect(end?.message).toContain("'LED' object has no attribute 'missing'");
  expect(end?.line).toBe(5);
  const text = pi.readSerial();
  expect(text).toMatch(/^Traceback \(most recent call last\):\n {2}File "main.py", line 6/);
  expect(text).toContain('return led.missing');
  expect(pi.isHigh('GPIO17')).toBe(false);
});

test('explains a syntax error at its place', async () => {
  const pi = start('x = 1\nif x\n    print(x)');
  await run(pi, 20);
  expect(pi.end?.()).toEqual({ message: "SyntaxError: expected ':'", line: 2, column: 5 });
});

test('runs programs that use RPi.GPIO', async () => {
  const pi = start(`
import RPi.GPIO as GPIO
import time
GPIO.setmode(GPIO.BOARD)
GPIO.setup([11, 13], GPIO.OUT, initial=GPIO.LOW)
GPIO.setup(3, GPIO.IN, pull_up_down=GPIO.PUD_UP)
GPIO.setup(12, GPIO.OUT)
pwm = GPIO.PWM(12, 50)
pwm.start(7.5)
GPIO.add_event_detect(3, GPIO.FALLING, callback=lambda pin: print("pressed", pin), bouncetime=200)
try:
    for i in range(4):
        GPIO.output(11, not GPIO.input(11))
        GPIO.output(13, GPIO.input(3))
        time.sleep(0.1)
    print(GPIO.wait_for_edge(5, GPIO.RISING))
finally:
    GPIO.cleanup()
`);
  const changes = changesOf(pi, 'GPIO17');
  await run(pi, 150);
  expect(pi.readLevels()).toMatchObject({ GPIO18: 0.075 });
  expect(pi.isHigh('GPIO27')).toBe(true);
  expect(pi.readPulls()).toEqual({ GPIO2: 1 });
  pi.setInputs(PRESSED);
  await run(pi, 100);
  expect(pi.isHigh('GPIO27')).toBe(false);
  await run(pi, 300);
  expect(changes).toEqual([0, 100, 200, 300]);
  expect(pi.end?.()?.message).toBe(
    'RuntimeError: You must setup() the GPIO channel as an input first',
  );
  expect(pi.readSerial()).toMatch(/^pressed 3\nTraceback/);
  expect(pi.readLevels()).toEqual({});
});

test('reads a distance sensor, with gpiozero and by timing its pin', async () => {
  const pi = start(`
from gpiozero import DistanceSensor
import RPi.GPIO as GPIO, time
with DistanceSensor(echo=24, trigger=23, max_distance=4) as sensor:
    time.sleep(0.5)
    print(round(sensor.distance * 100))
GPIO.setmode(GPIO.BCM)
GPIO.setup(23, GPIO.OUT)
GPIO.setup(24, GPIO.IN)
GPIO.output(23, True)
time.sleep(0.00001)
GPIO.output(23, False)
while GPIO.input(24) == 0: begin = time.time()
while GPIO.input(24) == 1: end = time.time()
print(round((end - begin) * 17150))
`);
  const pins = { VCC: 1, GND: 0, TRIG: 'GPIO23', ECHO: 'GPIO24' };
  createDevices(pi).setWiring([{ id: 's', kind: 'hcsr04', pins, settings: { distance: 120 } }]);
  await run(pi, 1000);
  expect(pi.readSerial()).toMatch(/\n120\n(119|120|121)\n$/);
});

test('reads a DHT22, and reports one that is not connected', async () => {
  const pi = start(`
import adafruit_dht, board
print(adafruit_dht.DHT22(board.D17).temperature, adafruit_dht.DHT22(board.D17).humidity)
adafruit_dht.DHT22(board.D4).measure()
`);
  const pins = { VCC: 1, GND: 0, SDA: 'GPIO17' };
  const settings = { temperature: -7.5, humidity: 83 };
  createDevices(pi).setWiring([{ id: 's', kind: 'dht22', pins, settings }]);
  await run(pi, 500);
  expect(pi.readSerial()).toMatch(/^-7.5 83.0\n/);
  expect(pi.end?.()?.message).toContain('DHT sensor not found');
});

test('reaches parts over I2C, and reports an address without one', async () => {
  const pi = start(`
from smbus2 import SMBus, i2c_msg
with SMBus(1) as bus:
    bus.write_byte(0x27, 0x05)
    print(bus.read_byte(0x27))
    bus.i2c_rdwr(i2c_msg.write(0x27, [0x08, 0x0B]))
    bus.write_byte(0x30, 0)
`);
  const pins = { VCC: 1, GND: 0, SDA: 'GPIO2', SCL: 'GPIO3' };
  const devices = createDevices(pi);
  devices.setWiring([{ id: 'lcd', kind: 'lcd1602i2c', pins }]);
  await run(pi, 200);
  expect(pi.readSerial()).toMatch(/^5\n/);
  expect(pi.end?.()?.message).toContain('Remote I/O error');
  expect(devices.read().lcd).toMatchObject({ backlight: true });
});
