import {
  AVRADC,
  AVRIOPort,
  type AVRPortConfig,
  AVRTimer,
  AVRUSART,
  adcConfig,
  avrInstruction,
  CPU,
  PinState,
  portBConfig,
  portCConfig,
  portDConfig,
  timer0Config,
  timer1Config,
  timer2Config,
  usart0Config,
} from 'avr8js';
import { parseHex } from './hex';
import { UNO_PORTS } from './pins';

export const CLOCK_HZ = 16_000_000;
const FLASH_BYTES = 32 * 1024;
const SUPPLY_VOLTS = 5;
/** Share of the supply from which a digital input reads high. */
const HIGH_THRESHOLD = 0.5;

/** Share of the time each output pin was high, 0 to 1. Input pins are left out. */
export type PinLevels = Record<string, number>;

/** What the circuit applies to input pins, where 1 is 5V. Pins that nothing drives are left out. */
export type PinInputs = Record<string, number>;

export interface Uno {
  /** Runs for at least this many clock cycles and returns how many it ran. */
  run: (cycles: number) => number;
  /** Pin levels, averaged over the time since the previous call. */
  readLevels: () => PinLevels;
  /** Text sent over the serial port since the previous call. */
  readSerial: () => string;
  /** Sends text to the serial port, at the speed that the program has set. */
  sendSerial: (text: string) => void;
  /** Replaces everything that the circuit applies to the input pins. */
  setInputs: (inputs: PinInputs) => void;
  /** Whether the program drives a pin high at this moment. */
  isHigh: (pin: string) => boolean;
  /** Calls back whenever output pins may have changed. */
  onPinChange: (listener: () => void) => void;
  /** Clock cycles since the start. */
  cycles: () => number;
}

export function createUno(hex: string): Uno {
  const cpu = new CPU(parseHex(hex, FLASH_BYTES));
  for (const config of [timer0Config, timer1Config, timer2Config]) new AVRTimer(cpu, config);
  const adc = new AVRADC(cpu, adcConfig);

  let sent: number[] = [];
  const decoder = new TextDecoder();
  const usart = new AVRUSART(cpu, usart0Config, CLOCK_HZ);
  usart.onByteTransmit = (byte) => sent.push(byte);
  /** Waits here until the program opens the port and has received what came before. */
  let toReceive: number[] = [];
  const receiveNext = () => {
    const [byte] = toReceive;
    if (byte !== undefined && usart.writeByte(byte)) toReceive = toReceive.slice(1);
  };
  usart.onRxComplete = receiveNext;

  const listeners: (() => void)[] = [];
  const onChange = () => {
    for (const listener of listeners) listener();
  };
  const ports = [
    createPort(cpu, portDConfig, UNO_PORTS.D, onChange),
    createPort(cpu, portBConfig, UNO_PORTS.B, onChange),
    createPort(cpu, portCConfig, UNO_PORTS.C, onChange, (bit, level) => {
      adc.channelValues[bit] = level * SUPPLY_VOLTS;
    }),
  ];

  return {
    run: (cycles) => {
      receiveNext();
      const start = cpu.cycles;
      const end = start + cycles;
      while (cpu.cycles < end) {
        avrInstruction(cpu);
        cpu.tick();
      }
      return cpu.cycles - start;
    },
    readLevels: () => Object.assign({}, ...ports.map((port) => port.readLevels())),
    readSerial: () => {
      // Streaming keeps a character whole when its bytes fall into two reads.
      const text = decoder.decode(Uint8Array.from(sent), { stream: true });
      sent = [];
      return text;
    },
    sendSerial: (text) => {
      toReceive = [...toReceive, ...new TextEncoder().encode(text)];
    },
    setInputs: (inputs) => {
      for (const port of ports) port.setInputs(inputs);
    },
    isHigh: (pin) => ports.some((port) => port.isHigh(pin)),
    onPinChange: (listener) => listeners.push(listener),
    cycles: () => cpu.cycles,
  };
}

function createPort(
  cpu: CPU,
  config: AVRPortConfig,
  names: string[],
  onChange: () => void,
  onInput?: (bit: number, level: number) => void,
) {
  const port = new AVRIOPort(cpu, config);
  const meters = names.map((name, bit) => ({ name, ...createMeter(cpu, port, bit) }));
  port.addListener(() => {
    for (const meter of meters) meter.update();
    onChange();
  });

  // avr8js has no pull-up resistors: a pin that nothing drives must read high if its pull-up is on.
  let inputs: PinInputs = {};
  let pullUps = 0;
  const applyInputs = () => {
    names.forEach((name, bit) => {
      const level = inputs[name] ?? (pullUps & (1 << bit) ? 1 : 0);
      port.setPin(bit, level >= HIGH_THRESHOLD);
      onInput?.(bit, level);
    });
  };
  for (const register of [config.DDR, config.PORT, config.PIN]) {
    const write = cpu.writeHooks[register];
    if (!write) throw new Error('avr8js did not install its port registers');
    cpu.writeHooks[register] = (...args) => {
      const handled = write(...args);
      const enabled = (cpu.data[config.PORT] ?? 0) & ~(cpu.data[config.DDR] ?? 0);
      if (enabled !== pullUps) {
        pullUps = enabled;
        applyInputs();
      }
      return handled;
    };
  }

  return {
    readLevels: () => {
      const levels: PinLevels = {};
      for (const { name, read } of meters) {
        const level = read();
        if (level !== null) levels[name] = level;
      }
      return levels;
    },
    setInputs: (next: PinInputs) => {
      inputs = next;
      applyInputs();
    },
    isHigh: (name: string) => {
      const bit = names.indexOf(name);
      return bit !== -1 && port.pinState(bit) === PinState.High;
    },
  };
}

/** Measures how much of the time an output pin is high. */
function createMeter(cpu: CPU, port: AVRIOPort, bit: number) {
  let state = port.pinState(bit);
  let since = 0;
  let readAt = 0;
  let high = 0;
  /** Time of a rising edge, and the high time counted up to it. */
  let firstRise: { at: number; high: number } | null = null;
  let lastRise: { at: number; high: number } | null = null;

  const update = () => {
    const next = port.pinState(bit);
    if (state === PinState.High) high += cpu.cycles - since;
    since = cpu.cycles;
    if (state === PinState.Low && next === PinState.High) {
      lastRise = { at: cpu.cycles, high };
      firstRise ??= lastRise;
    }
    state = next;
  };

  /** Returns the duty cycle since the previous read, or null for an input. */
  const read = (): number | null => {
    update();
    const elapsed = cpu.cycles - readAt;
    let level = elapsed > 0 ? high / elapsed : 0;
    if (firstRise && lastRise && lastRise.at > firstRise.at) {
      // Whole PWM cycles only: a partial one at either end would make a dimmed LED flicker.
      level = (lastRise.high - firstRise.high) / (lastRise.at - firstRise.at);
    }
    readAt = cpu.cycles;
    high = 0;
    firstRise = null;
    lastRise = null;
    const isOutput = state === PinState.High || state === PinState.Low;
    // Rounding hides differences of a few clock cycles, which would cause needless updates.
    return isOutput ? Math.round(level * 1000) / 1000 : null;
  };
  return { update, read };
}
