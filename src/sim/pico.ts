import { GPIOPinState, I2CMode, Simulator, USBCDC } from 'rp2040js';
import type { Board, I2cBus, PinInputs, PinLevels, PinSignals, SpiTransfer } from './board';
import { BOOTROM, callBootrom } from './bootrom';
import { createMeter } from './meter';
import { FEATHER_RP2040_GPIOS, NANO_RP2040_GPIOS, PICO_GPIOS, picoPin } from './pins';
import { pacePio } from './pioPacer';

/**
 * A real Pico executes 200 million instructions a second, more than a browser can keep up with. Only
 * the processor is slower here: timers, PWM and signals keep their real speed.
 */
const CPU_HZ = 12_000_000;
const NANOS_PER_CYCLE = 1e9 / CPU_HZ;
/** Where the program starts, after the part that sets up the flash chip. */
const VECTOR_TABLE = 0x100;
const FLASH_START = 0x10000000;
const FLASH_BYTES = 2 * 1024 * 1024;
const HIGH_THRESHOLD = 0.5;
const FIRST_ANALOG_GPIO = 26;
const ANALOG_MAX = 4095;
/** What the sensor inside the chip gives at 27 degrees. */
const TEMPERATURE_READING = Math.round((0.706 / 3.3) * ANALOG_MAX);
/** Keeps text back until the program has read what came before. */
const RECEIVE_LIMIT = 256;

/** The function of a pin that is connected to I2C. */
const I2C_FUNCTION = 3;
const I2C_BYTE_BEATS = 9;
/** The function of a pin that is connected to SPI. */
const SPI_FUNCTION = 1;

const isHigh = (state: GPIOPinState) => state === GPIOPinState.High;
const isOutput = (state: GPIOPinState) => isHigh(state) || state === GPIOPinState.Low;

export const createPico = (program: string) =>
  createRp2040(new Map(PICO_GPIOS.map((gpio) => [gpio, picoPin(gpio)])), program);
const createNamed = (gpios: Record<string, number>) => (program: string) =>
  createRp2040(new Map(Object.entries(gpios).map(([name, gpio]) => [gpio, name])), program);
export const createNanoRp2040 = createNamed(NANO_RP2040_GPIOS);
export const createFeatherRp2040 = createNamed(FEATHER_RP2040_GPIOS);

/** Emulates a board with an RP2040, given its pins by GPIO number. The program is its flash, in base64. */
function createRp2040(names: Map<number, string>, program: string): Board {
  const { rp2040: mcu, clock } = new Simulator();
  // Reports every use of hardware that is not emulated, which says nothing to the user.
  mcu.logger = { debug: () => {}, info: () => {}, warn: () => {}, error: () => {} };
  mcu.loadBootrom(BOOTROM);
  mcu.onBreak = () => callBootrom(mcu);
  const flash = Uint8Array.from(atob(program), (character) => character.charCodeAt(0));
  if (flash.length <= VECTOR_TABLE + 8) throw new Error('The program for the board is empty');
  if (flash.length > FLASH_BYTES) throw new Error('The program does not fit on the board');
  mcu.flash.set(flash);
  const { core } = mcu;
  core.VTOR = FLASH_START + VECTOR_TABLE;
  core.SP = mcu.flashView.getUint32(VECTOR_TABLE, true);
  core.PC = mcu.flashView.getUint32(VECTOR_TABLE + 4, true) & ~1;
  mcu.adc.channelValues[4] = TEMPERATURE_READING;
  const wakePio = pacePio(mcu);

  let sent: number[] = [];
  let toReceive: number[] = [];
  const decoder = new TextDecoder();
  const usb = new USBCDC(mcu.usbCtrl);
  usb.onSerialData = (bytes) => sent.push(...bytes);

  let i2c: I2cBus | null = null;
  mcu.i2c.forEach((controller, index) => {
    /** Pins come in fours: data and clock of the first controller, then of the second. */
    const pinOf = (isClock: boolean) => {
      const role = index * 2 + Number(isClock);
      const used = [...names].find(
        ([gpio]) => gpio % 4 === role && mcu.gpio[gpio]?.functionSelect === I2C_FUNCTION,
      );
      return used?.[1] ?? '';
    };
    /** A byte and its acknowledgement take nine beats of the clock that the program has set. */
    const afterByte = (callback: () => void) => {
      const beat = (controller.sclLowPeriod + controller.sclHighPeriod) / mcu.clkSys;
      clock.createAlarm(callback).schedule(I2C_BYTE_BEATS * beat * 1e9);
    };
    controller.onStart = () => controller.completeStart();
    controller.onConnect = (address, mode) =>
      afterByte(() => {
        const isRead = mode === I2CMode.Read;
        const answers = i2c?.start(pinOf(false), pinOf(true), address, isRead);
        controller.completeConnect(answers ?? false);
      });
    controller.onWriteByte = (byte) =>
      afterByte(() => controller.completeWrite(i2c?.write(byte) ?? false));
    controller.onReadByte = () => afterByte(() => controller.completeRead(i2c?.read() ?? 0xff));
    controller.onStop = () => {
      i2c?.stop();
      controller.completeStop();
    };
  });

  let transfer: SpiTransfer | null = null;
  mcu.spi.forEach((controller, index) => {
    /** Pins come in fours: input, select, clock and output. Every second group of eight is the other controller's. */
    const pinOf = (role: number) => {
      const used = [...names].find(
        ([gpio]) =>
          gpio % 4 === role &&
          (gpio >> 3) % 2 === index &&
          mcu.gpio[gpio]?.functionSelect === SPI_FUNCTION,
      );
      return used?.[1] ?? '';
    };
    let answer = 0;
    const done = clock.createAlarm(() => controller.completeTransmit(answer));
    controller.onTransmit = (value) => {
      const { dataBits, clockFrequency } = controller;
      const wires = { miso: pinOf(0), sck: pinOf(2), mosi: pinOf(3) };
      // Some programs send two bytes at once.
      answer = dataBits > 8 ? (transfer?.(wires, value >> 8) ?? 0xff) << 8 : 0;
      answer |= transfer?.(wires, value & 0xff) ?? 0xff;
      done.schedule(clockFrequency > 0 ? (dataBits * 1e9) / clockFrequency : 0);
    };
  });

  const listeners: (() => void)[] = [];
  let inputs: PinInputs = {};
  let signals: PinSignals = {};
  const pins = [...names].flatMap(([index, name]) => {
    const gpio = mcu.gpio[index];
    if (!gpio) return [];
    const meter = createMeter(
      () => clock.nanos,
      () => (isOutput(gpio.value) ? isHigh(gpio.value) : null),
    );
    let applied = false;
    /** Gives the program what the pin reads: its own output, the circuit, or a pull-up or pull-down. */
    const apply = () => {
      const state = gpio.value;
      const signal = signals[name];
      const level =
        (signal === undefined ? inputs[name] : Number(signal)) ??
        (state === GPIOPinState.InputPullUp ? 1 : 0);
      if (index >= FIRST_ANALOG_GPIO) {
        mcu.adc.channelValues[index - FIRST_ANALOG_GPIO] = Math.round(level * ANALOG_MAX);
      }
      const value = isOutput(state) ? isHigh(state) : level >= HIGH_THRESHOLD;
      // Each call counts as an edge for interrupts, even if nothing changes.
      if (value !== applied) gpio.setInputValue(value);
      applied = value;
    };
    gpio.addListener(() => {
      meter.update();
      apply();
      for (const listener of listeners) listener();
    });
    return { name, gpio, meter, apply };
  });
  const applyAll = () => {
    for (const { apply } of pins) apply();
    wakePio();
  };
  const gpios = new Map(pins.map(({ name, gpio }) => [name, gpio]));

  return {
    run: (microseconds) => {
      while (toReceive.length > 0 && usb.txFIFO.itemCount < RECEIVE_LIMIT) {
        usb.sendSerialByte(toReceive.shift() ?? 0);
      }
      const start = clock.nanos;
      const end = start + microseconds * 1000;
      while (clock.nanos < end) {
        // rp2040js only wakes for a new interrupt, and would miss one from just before it fell asleep.
        if (core.waiting && core.pendingInterrupts & core.enabledInterrupts) core.waiting = false;
        if (core.waiting) {
          // Asleep until something happens, which is at the next alarm of a timer or other hardware.
          // First those due at this very moment, which the clock cannot tell from having none.
          clock.tick(0);
          if (!core.waiting) continue;
          const next = clock.nanosToNextAlarm;
          const left = end - clock.nanos;
          clock.tick(next > 0 ? Math.min(next, left) : left);
        } else {
          clock.tick(core.executeInstruction() * NANOS_PER_CYCLE);
        }
      }
      return (clock.nanos - start) / 1000;
    },
    readLevels: () => {
      const levels: PinLevels = {};
      for (const { name, meter } of pins) {
        const level = meter.read();
        if (level !== null) levels[name] = level;
      }
      return levels;
    },
    readPulls: () =>
      Object.fromEntries(
        pins.flatMap(({ name, gpio: { value } }) => {
          if (value === GPIOPinState.InputPullUp) return [[name, 1]];
          return value === GPIOPinState.InputPullDown ? [[name, 0]] : [];
        }),
      ),
    readSerial: () => {
      const text = decoder.decode(Uint8Array.from(sent), { stream: true });
      sent = [];
      return text;
    },
    sendSerial: (text) => {
      toReceive = [...toReceive, ...new TextEncoder().encode(text)];
    },
    setInputs: (next) => {
      inputs = next;
      applyAll();
    },
    setSignals: (next) => {
      signals = next;
      applyAll();
    },
    setI2c: (bus) => {
      i2c = bus;
    },
    setSpi: (next) => {
      transfer = next;
    },
    at: (time, callback) => {
      clock.createAlarm(callback).schedule(Math.max(0, time * 1000 - clock.nanos));
    },
    isHigh: (pin) => {
      const gpio = gpios.get(pin);
      return gpio !== undefined && isHigh(gpio.value);
    },
    isLow: (pin) => gpios.get(pin)?.value === GPIOPinState.Low,
    onPinChange: (listener) => listeners.push(listener),
    time: () => clock.nanos / 1000,
  };
}
