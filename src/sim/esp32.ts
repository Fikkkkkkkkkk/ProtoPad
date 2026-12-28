import type { Board, I2cBus, PinInputs, PinSignals, SpiTransfer } from './board';
import { createOutputs } from './outputs';
import { ESP32_GPIOS, FEATHER_ESP32_GPIOS } from './pins';
import { createTimers } from './timers';

/** What the emulator needs besides the program. */
export interface Esp32Files {
  /** Built from `emulator/`. */
  emulator: WebAssembly.Module;
  /** The code that every ESP32 starts with, which programs also call. */
  rom: Uint8Array;
}

/** What `emulator/src/lib.rs` offers. */
interface Emulator {
  memory: WebAssembly.Memory;
  __indirect_function_table: WebAssembly.Table;
  alloc: (length: number) => number;
  result: () => number;
  message: () => number;
  message_length: () => number;
  start: (
    rom: number,
    romLength: number,
    flash: number,
    flashLength: number,
    cpi: number,
  ) => number;
  run: (cycles: number) => number;
  cycles: () => number;
  drive: (pin: number, level: number) => void;
  pins: () => number;
  messages: () => number;
  set_input: (pin: number, level: number) => void;
  read_serial: () => number;
  serial_room: () => number;
  send_serial: (text: number, length: number) => void;
}

/** What `emulator/src/lib.rs` calls while the program runs. Pins are GPIO numbers. */
interface PinImports {
  [name: string]: WebAssembly.ImportValue;
  host_i2c_start: (sda: number, scl: number, address: number, isRead: number) => number;
  host_i2c_write: (byte: number) => number;
  host_i2c_read: () => number;
  host_i2c_stop: () => void;
  host_output: (pin: number, isOutput: number) => void;
  host_level: (cycle: number, pin: number, level: number) => void;
  host_pins_changed: () => void;
  host_spi: (sck: number, mosi: number, miso: number, byte: number) => number;
}

/** The emulator counts time in these cycles, also for programs that run the chip at a lower speed. */
const CYCLES_PER_MICROSECOND = 240;
/**
 * A real ESP32 executes about one instruction per cycle, more than a browser can keep up with. Only
 * the processor is slower here: timers, PWM and signals keep their real speed. With 8, IRremote leaves no
 * time for the rest of a program, as it interrupts that every 50 microseconds.
 */
const CYCLES_PER_INSTRUCTION = 5;
/** Changing a pin's mode takes over 100 microseconds at this speed. */
const SLACK = 220;
const FLASH_BYTES = 4 * 1024 * 1024;
/**
 * How often to look at the pins: at PWM signals, which the emulator describes but does not carry out,
 * and for sensors, which have to answer in time.
 */
const STEP_MICROSECONDS = 200;
/** Shorter steps would not end where they should, as the emulator only stops between groups of instructions. */
const SHORTEST_STEP = 1;
/** The chip's own report about starting up, which ends with this line. */
const START_REPORT = /^[\s\S]*?\nentry 0x[0-9a-f]+\r?\n/;
const LONGEST_START_REPORT = 4096;

export const loadEsp32 = (program: string) => load(program, ESP32_GPIOS);
export const loadFeatherEsp32 = (program: string) => load(program, FEATHER_ESP32_GPIOS);

/** Loads the emulator's files and starts it. */
async function load(program: string, gpios: Record<string, number>): Promise<Board> {
  const [emulator, rom] = await Promise.all([
    WebAssembly.compileStreaming(fetch(new URL('./esp32/emulator.wasm', import.meta.url))),
    fetch(new URL('./esp32/rom.elf', import.meta.url)).then((response) => response.arrayBuffer()),
  ]);
  return createEsp32(program, { emulator, rom: new Uint8Array(rom) }, gpios);
}

/** Emulates an ESP32. The program is the contents of its flash, in base64. */
export function createEsp32(program: string, files: Esp32Files, gpios = ESP32_GPIOS): Board {
  const pins = Object.entries(gpios);
  const names = new Map(pins.map(([name, gpio]) => [gpio, name]));
  let i2c: I2cBus | null = null;
  let transfer: SpiTransfer | null = null;
  const outputs = createOutputs(Object.keys(gpios));
  const pinOf = (gpio: number) => names.get(gpio) ?? '';
  const emulator = instantiate(files.emulator, {
    host_i2c_start: (sda, scl, address, isRead) =>
      Number(i2c?.start(pinOf(sda), pinOf(scl), address, isRead === 1) ?? false),
    host_i2c_write: (byte) => Number(i2c?.write(byte) ?? false),
    host_i2c_read: () => i2c?.read() ?? 0xff,
    host_i2c_stop: () => i2c?.stop(),
    host_output: (gpio, isOutput) => {
      const name = pinOf(gpio);
      // Pins with a PWM signal are outputs anyway.
      if (isOutput || !outputs.isPwm(name)) outputs.setOutput(name, isOutput === 1);
    },
    host_level: (cycle, gpio, level) => {
      outputs.advanceTo(cycle / CYCLES_PER_MICROSECOND);
      outputs.setLevel(pinOf(gpio), level === 1);
    },
    host_pins_changed: outputs.reportTurned,
    host_spi: (sck, mosi, miso, byte) =>
      transfer?.({ sck: pinOf(sck), mosi: pinOf(mosi), miso: pinOf(miso) }, byte) ?? 0xff,
  });
  const { memory } = emulator;
  /** Copies data into the emulator's memory, which it frees after use. */
  const put = (data: Uint8Array) => {
    const at = emulator.alloc(data.length);
    new Uint8Array(memory.buffer, at, data.length).set(data);
    return [at, data.length] as const;
  };
  const list = (length: number) => new Float64Array(memory.buffer, emulator.result(), length);
  const fail = () => {
    const text = new Uint8Array(memory.buffer, emulator.message(), emulator.message_length());
    return new Error(`The ESP32 cannot continue: ${new TextDecoder().decode(text)}`);
  };

  const flash = Uint8Array.from(atob(program), (character) => character.charCodeAt(0));
  if (flash.length === 0) throw new Error('The program for the ESP32 is empty');
  if (flash.length > FLASH_BYTES) throw new Error('The program does not fit on the ESP32');
  if (emulator.start(...put(files.rom), ...put(flash), CYCLES_PER_INSTRUCTION)) throw fail();

  /** Learns which pins are outputs, which of them have a PWM signal, and which inputs have a pull. */
  let pulls: Record<string, number> = {};
  const readPins = () => {
    const state = list(emulator.pins());
    pulls = {};
    for (const [name, gpio] of pins) {
      const [isOutput = 0, frequency = 0, duty = 0, pull = -1] = state.subarray(gpio * 4);
      outputs.setOutput(name, isOutput === 1);
      outputs.setPwm(name, frequency, duty);
      if (!isOutput && pull >= 0) pulls[name] = pull;
    }
  };

  const listeners: ((pin: string, bits: boolean[]) => void)[] = [];
  const readMessages = () => {
    const messages = list(emulator.messages()).slice();
    for (let i = 0; i < messages.length; ) {
      const [gpio = 0, length = 0] = messages.subarray(i, i + 2);
      const from = i + 2;
      const bits = Array.from(messages.subarray(from, from + length), (bit) => bit === 1);
      for (const listener of listeners) listener(pinOf(gpio), bits);
      i = from + length;
    }
  };

  const timers = createTimers();
  let inputs: PinInputs = {};
  let signals: PinSignals = {};
  /**
   * While it runs, the emulator only accepts calls of `drive`. Parts set pins then in answer to the
   * program. Those that do so by themselves wait for the end of a step.
   */
  let isRunning = false;
  let isWaiting = false;
  const applyInputs = () => {
    isWaiting = isRunning;
    if (isRunning) return;
    for (const [name, gpio] of pins) {
      const signal = signals[name];
      emulator.set_input(gpio, (signal === undefined ? inputs[name] : Number(signal)) ?? -1);
    }
  };

  const decoder = new TextDecoder();
  let sent = '';
  let isStarting = true;
  let toReceive: Uint8Array = new Uint8Array();

  const step = (microseconds: number) => {
    const room = Math.min(emulator.serial_room(), toReceive.length);
    if (room > 0) {
      emulator.send_serial(...put(toReceive.subarray(0, room)));
      toReceive = toReceive.subarray(room);
    }
    let failed: number;
    isRunning = true;
    try {
      failed = emulator.run(Math.ceil(microseconds * CYCLES_PER_MICROSECOND));
    } catch {
      throw fail();
    } finally {
      isRunning = false;
    }
    if (failed) throw fail();
    if (isWaiting) applyInputs();

    const end = emulator.cycles() / CYCLES_PER_MICROSECOND;
    readPins();
    outputs.reportTurned();
    outputs.advanceTo(end);
    readMessages();
    sent += decoder.decode(Uint8Array.from(list(emulator.read_serial())), { stream: true });
  };

  return {
    run: (microseconds) => {
      const from = outputs.time();
      const ran = () => outputs.time() - from;
      while (ran() < microseconds) {
        const untilTimer = Math.max(SHORTEST_STEP, timers.next() - outputs.time());
        step(Math.min(STEP_MICROSECONDS, microseconds - ran(), untilTimer));
        for (;;) {
          const timer = timers.take(outputs.time());
          if (!timer) break;
          timer.callback();
        }
      }
      return ran();
    },
    readLevels: outputs.readLevels,
    readPulls: () => pulls,
    readSerial: () => {
      if (isStarting) {
        const report = sent.match(START_REPORT)?.[0];
        if (report === undefined && sent.length < LONGEST_START_REPORT) return '';
        sent = sent.slice(report?.length ?? 0);
        isStarting = false;
      }
      const text = sent;
      sent = '';
      return text;
    },
    sendSerial: (text) => {
      toReceive = Uint8Array.of(...toReceive, ...new TextEncoder().encode(text));
    },
    setInputs: (next) => {
      inputs = next;
      applyInputs();
    },
    setSignals: (next) => {
      const before = signals;
      signals = next;
      if (isRunning) {
        for (const [name, gpio] of pins) {
          if (next[name] === before[name]) continue;
          emulator.drive(gpio, Number(next[name] ?? inputs[name] ?? -1));
        }
      }
      applyInputs();
    },
    setI2c: (bus) => {
      i2c = bus;
    },
    setSpi: (next) => {
      transfer = next;
    },
    at: timers.add,
    slack: SLACK,
    isHigh: outputs.isHigh,
    isLow: outputs.isLow,
    onPinChange: outputs.onPinChange,
    onMessage: (listener) => listeners.push(listener),
    time: outputs.time,
  };
}

/**
 * Prepares the emulator. It turns busy parts of a program into small WebAssembly modules, which it
 * asks JavaScript to add to its table of functions.
 */
function instantiate(module: WebAssembly.Module, pins: PinImports): Emulator {
  const free: number[] = [];
  const imports = {
    ...pins,
    host_jit_compile: (at: number, length: number) => {
      const code = new Uint8Array(emulator.memory.buffer, at, length).slice();
      const table = emulator.__indirect_function_table;
      try {
        const env = { memory: emulator.memory, table };
        const part = new WebAssembly.Instance(new WebAssembly.Module(code), { env });
        const slot = free.pop() ?? table.grow(1);
        table.set(slot, part.exports.run);
        return slot;
      } catch {
        // Without it, the emulator interprets this part, which is only slower.
        return 0;
      }
    },
    host_jit_release: (slot: number) => {
      emulator.__indirect_function_table.set(slot, null);
      free.push(slot);
    },
  };
  const { exports } = new WebAssembly.Instance(module, { env: imports });
  const emulator = exports as unknown as Emulator;
  return emulator;
}
