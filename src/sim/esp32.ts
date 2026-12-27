import type { Board, PinInputs, PinLevels } from './board';
import { createMeter } from './meter';
import { ESP32_GPIOS } from './pins';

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
  changes: () => number;
  pins: () => number;
  set_input: (pin: number, level: number) => void;
  read_serial: () => number;
  serial_room: () => number;
  send_serial: (text: number, length: number) => void;
}

/** The emulator counts time in these cycles, also for programs that run the chip at a lower speed. */
const CYCLES_PER_MICROSECOND = 240;
/**
 * A real ESP32 executes about one instruction per cycle, more than a browser can keep up with. Only
 * the processor is slower here: timers, PWM and signals keep their real speed.
 */
const CYCLES_PER_INSTRUCTION = 8;
const FLASH_BYTES = 4 * 1024 * 1024;
/** How often to look at PWM signals, which the emulator describes but does not carry out. */
const STEP_MICROSECONDS = 1000;
/** Parts cannot tell anything about faster signals than how long they are high. */
const SHORTEST_PERIOD = 40;
/** The chip's own report about starting up, which ends with this line. */
const START_REPORT = /^[\s\S]*?\nentry 0x[0-9a-f]+\r?\n/;
const LONGEST_START_REPORT = 4096;

/** A PWM signal, with times in microseconds. */
interface Pwm {
  period: number;
  /** Share of the time that it is high. */
  duty: number;
  /** When its current period began. */
  start: number;
  /** When it goes low in this period. */
  fall: number;
}

/** Loads the emulator's files and starts it. */
export async function loadEsp32(program: string): Promise<Board> {
  const [emulator, rom] = await Promise.all([
    WebAssembly.compileStreaming(fetch(new URL('./esp32/emulator.wasm', import.meta.url))),
    fetch(new URL('./esp32/rom.elf', import.meta.url)).then((response) => response.arrayBuffer()),
  ]);
  return createEsp32(program, { emulator, rom: new Uint8Array(rom) });
}

/** Emulates an ESP32. The program is the contents of its flash, in base64. */
export function createEsp32(program: string, files: Esp32Files): Board {
  const emulator = instantiate(files.emulator);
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

  let now = 0;
  const listeners: (() => void)[] = [];
  const pins = Object.entries(ESP32_GPIOS).map(([name, gpio]) => {
    const pin = {
      gpio,
      name,
      isOutput: false,
      isHigh: false,
      pwm: null as Pwm | null,
    };
    const meter = createMeter(
      () => now,
      () => (pin.isOutput ? pin.isHigh : null),
    );
    return Object.assign(pin, { meter });
  });
  type Pin = (typeof pins)[number];
  const byGpio = new Map(pins.map((pin) => [pin.gpio, pin]));
  const byName = new Map(pins.map((pin) => [pin.name, pin]));

  const setLevel = (pin: Pin, isHigh: boolean) => {
    if (pin.isHigh === isHigh) return;
    pin.isHigh = isHigh;
    pin.meter.update();
    for (const listener of listeners) listener();
  };

  /** Learns which pins are outputs, and which of them have a PWM signal. */
  const readPins = () => {
    const state = list(emulator.pins());
    for (const pin of pins) {
      const [isOutput = 0, frequency = 0, duty = 0] = state.subarray(pin.gpio * 3);
      if (pin.isOutput !== (isOutput === 1)) {
        pin.isOutput = isOutput === 1;
        pin.meter.update();
      }
      const period = 1e6 / frequency;
      if (frequency === 0) {
        if (pin.pwm) setLevel(pin, false);
        pin.pwm = null;
      } else if (pin.pwm?.period === period) {
        // Like on the chip, a new duty cycle counts from the next period.
        pin.pwm.duty = duty;
      } else {
        pin.pwm = { period, duty, start: now, fall: now + duty * period };
        setLevel(pin, duty > 0);
      }
    }
  };

  /** When a PWM signal changes next. */
  const nextEdge = ({ isHigh, pwm }: Pin) => {
    if (!pwm || pwm.period < SHORTEST_PERIOD) return Number.POSITIVE_INFINITY;
    const end = pwm.start + pwm.period;
    return isHigh && pwm.fall < end ? pwm.fall : end;
  };

  /** Carries out PWM signals up to a moment. */
  const advanceTo = (time: number) => {
    const signals = pins.filter(({ pwm }) => pwm);
    for (;;) {
      let first: Pin | null = null;
      let at = time;
      for (const pin of signals) {
        const edge = nextEdge(pin);
        if (edge < at) [first, at] = [pin, edge];
      }
      now = Math.max(now, at);
      if (!first?.pwm) return;
      const { pwm } = first;
      if (at < pwm.start + pwm.period) {
        setLevel(first, false);
      } else {
        pwm.start = at;
        pwm.fall = at + pwm.duty * pwm.period;
        setLevel(first, pwm.duty > 0);
      }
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
    try {
      failed = emulator.run(Math.ceil(microseconds * CYCLES_PER_MICROSECOND));
    } catch {
      throw fail();
    }
    if (failed) throw fail();

    const end = emulator.cycles() / CYCLES_PER_MICROSECOND;
    // A copy, because the result is only valid until the next call.
    const changes = list(emulator.changes()).slice();
    readPins();
    for (let i = 0; i < changes.length; i += 3) {
      const [cycle = 0, gpio = 0, level = 0] = changes.subarray(i);
      advanceTo(cycle / CYCLES_PER_MICROSECOND);
      const pin = byGpio.get(gpio);
      if (pin && !pin.pwm) setLevel(pin, level === 1);
    }
    advanceTo(end);
    sent += decoder.decode(Uint8Array.from(list(emulator.read_serial())), { stream: true });
  };

  return {
    run: (microseconds) => {
      const from = now;
      while (now - from < microseconds) {
        step(Math.min(STEP_MICROSECONDS, microseconds - (now - from)));
      }
      return now - from;
    },
    readLevels: () => {
      const levels: PinLevels = {};
      for (const { name, pwm, meter } of pins) {
        const level = meter.read();
        if (level === null) continue;
        const isTooFast = pwm !== null && pwm.period < SHORTEST_PERIOD;
        levels[name] = isTooFast ? Math.round(pwm.duty * 1000) / 1000 : level;
      }
      return levels;
    },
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
    setInputs: (inputs: PinInputs) => {
      for (const { gpio, name } of pins) emulator.set_input(gpio, inputs[name] ?? -1);
    },
    isHigh: (name) => {
      const pin = byName.get(name);
      return pin?.isOutput === true && pin.isHigh;
    },
    onPinChange: (listener) => listeners.push(listener),
    time: () => now,
  };
}

/**
 * Prepares the emulator. It turns busy parts of a program into small WebAssembly modules, which it
 * asks JavaScript to add to its table of functions.
 */
function instantiate(module: WebAssembly.Module): Emulator {
  const free: number[] = [];
  const imports = {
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
