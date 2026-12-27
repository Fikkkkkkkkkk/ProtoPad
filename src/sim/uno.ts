import {
  AVRIOPort,
  AVRTimer,
  avrInstruction,
  CPU,
  PinState,
  portBConfig,
  portCConfig,
  portDConfig,
  timer0Config,
  timer1Config,
  timer2Config,
} from 'avr8js';
import { parseHex } from './hex';

export const CLOCK_HZ = 16_000_000;
const FLASH_BYTES = 32 * 1024;

/** Share of the time each output pin was high, 0 to 1. Input pins are left out. */
export type PinLevels = Record<string, number>;

/** Uno pin names in port order, starting at bit 0. */
const PORTS = [
  { config: portDConfig, pins: ['0', '1', '2', '3', '4', '5', '6', '7'] },
  { config: portBConfig, pins: ['8', '9', '10', '11', '12', '13'] },
  { config: portCConfig, pins: ['A0', 'A1', 'A2', 'A3', 'A4', 'A5'] },
];

export interface Uno {
  /** Runs for at least this many clock cycles and returns how many it ran. */
  run: (cycles: number) => number;
  /** Pin levels, averaged over the time since the previous call. */
  readLevels: () => PinLevels;
}

export function createUno(hex: string): Uno {
  const cpu = new CPU(parseHex(hex, FLASH_BYTES));
  for (const config of [timer0Config, timer1Config, timer2Config]) new AVRTimer(cpu, config);

  const pins = PORTS.flatMap(({ config, pins: names }) => {
    const port = new AVRIOPort(cpu, config);
    const tracked = names.map((name, bit) => trackPin(cpu, port, name, bit));
    port.addListener(() => {
      for (const pin of tracked) pin.update();
    });
    return tracked;
  });

  let readAt = 0;
  return {
    run: (cycles) => {
      const start = cpu.cycles;
      const end = start + cycles;
      while (cpu.cycles < end) {
        avrInstruction(cpu);
        cpu.tick();
      }
      return cpu.cycles - start;
    },
    readLevels: () => {
      const elapsed = cpu.cycles - readAt;
      readAt = cpu.cycles;
      const levels: PinLevels = {};
      for (const pin of pins) {
        const { isOutput, highCycles } = pin.read();
        if (isOutput) levels[pin.name] = elapsed > 0 ? highCycles / elapsed : 0;
      }
      return levels;
    },
  };
}

function trackPin(cpu: CPU, port: AVRIOPort, name: string, bit: number) {
  let state = port.pinState(bit);
  let since = 0;
  let highCycles = 0;

  const update = () => {
    if (state === PinState.High) highCycles += cpu.cycles - since;
    since = cpu.cycles;
    state = port.pinState(bit);
  };
  const read = () => {
    update();
    const result = { isOutput: state === PinState.High || state === PinState.Low, highCycles };
    highCycles = 0;
    return result;
  };
  return { name, update, read };
}
