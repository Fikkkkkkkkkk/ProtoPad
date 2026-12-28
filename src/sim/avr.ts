import {
  AVRADC,
  AVRIOPort,
  type AVRPortConfig,
  AVRSPI,
  AVRTimer,
  AVRTWI,
  AVRUSART,
  avrInstruction,
  CPU,
  PinState,
} from 'avr8js';
import { type AvrBoard, MEGA, NANO, UNO } from './avrChips';
import type { Board, I2cBus, PinInputs, PinLevels, PinSignals, SpiTransfer } from './board';
import { parseHex } from './hex';
import { createMeter } from './meter';

const CLOCK_HZ = 16_000_000;
const CYCLES_PER_MICROSECOND = CLOCK_HZ / 1e6;
const SUPPLY_VOLTS = 5;
/** Share of the supply from which a digital input reads high. */
const HIGH_THRESHOLD = 0.5;

const I2C_BYTE_BEATS = 9;

export const createUno = (hex: string) => createAvr(UNO, hex);
export const createNano = (hex: string) => createAvr(NANO, hex);
export const createMega = (hex: string) => createAvr(MEGA, hex);

/** Emulates an Arduino with an AVR chip. The program is the compiler's HEX file. */
function createAvr(chip: AvrBoard, hex: string): Board {
  const cpu = new CPU(parseHex(hex, chip.flashBytes), chip.ramBytes);
  for (const config of chip.timers) new AVRTimer(cpu, config);
  const adc = new AVRADC(cpu, chip.adc);
  const setAnalog = (channel: number, level: number) => {
    adc.channelValues[channel] = level * SUPPLY_VOLTS;
  };

  let i2c: I2cBus | null = null;
  const twi = new AVRTWI(cpu, chip.twi, CLOCK_HZ);
  /** A byte and its acknowledgement take nine beats of the clock that the program has set. */
  const afterByte = (callback: () => void) =>
    cpu.addClockEvent(callback, Math.round((I2C_BYTE_BEATS * CLOCK_HZ) / twi.sclFrequency));
  twi.eventHandler = {
    start: () => twi.completeStart(),
    stop: () => {
      i2c?.stop();
      twi.completeStop();
    },
    connectToSlave: (address, isWrite) =>
      afterByte(() =>
        twi.completeConnect(i2c?.start(chip.sda, chip.scl, address, !isWrite) ?? false),
      ),
    writeByte: (byte) => afterByte(() => twi.completeWrite(i2c?.write(byte) ?? false)),
    readByte: () => afterByte(() => twi.completeRead(i2c?.read() ?? 0xff)),
  };

  /** Some pins can only measure, and belong to no port. */
  let analogInputs: PinInputs = {};
  let analogSignals: PinSignals = {};
  const applyAnalogOnly = () => {
    for (const [name, channel] of Object.entries(chip.analogOnly)) {
      setAnalog(channel, Number(analogSignals[name] ?? analogInputs[name] ?? 0));
    }
  };

  let transfer: SpiTransfer | null = null;
  const spi = new AVRSPI(cpu, chip.spi, CLOCK_HZ);
  spi.onByte = (byte) => {
    const answer = transfer?.(chip.spiWires, byte) ?? 0xff;
    cpu.addClockEvent(() => spi.completeTransfer(answer), spi.transferCycles);
  };

  let sent: number[] = [];
  const decoder = new TextDecoder();
  const usart = new AVRUSART(cpu, chip.usart, CLOCK_HZ);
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
  const ports = chip.ports.map(({ config, names, analogFrom }) =>
    createPort(
      cpu,
      config,
      names,
      onChange,
      analogFrom === undefined ? undefined : (bit, level) => setAnalog(analogFrom + bit, level),
    ),
  );

  return {
    run: (microseconds) => {
      receiveNext();
      const start = cpu.cycles;
      const end = start + microseconds * CYCLES_PER_MICROSECOND;
      while (cpu.cycles < end) {
        avrInstruction(cpu);
        cpu.tick();
      }
      return (cpu.cycles - start) / CYCLES_PER_MICROSECOND;
    },
    readLevels: () => Object.assign({}, ...ports.map((port) => port.readLevels())),
    readPulls: () => Object.assign({}, ...ports.map((port) => port.readPulls())),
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
      analogInputs = inputs;
      applyAnalogOnly();
    },
    isHigh: (pin) => ports.some((port) => port.isHigh(pin)),
    isLow: (pin) => ports.some((port) => port.isLow(pin)),
    setSignals: (signals) => {
      for (const port of ports) port.setSignals(signals);
      analogSignals = signals;
      applyAnalogOnly();
    },
    setI2c: (bus) => {
      i2c = bus;
    },
    setSpi: (next) => {
      transfer = next;
    },
    at: (time, callback) => {
      cpu.addClockEvent(callback, Math.round(time * CYCLES_PER_MICROSECOND) - cpu.cycles);
    },
    onPinChange: (listener) => listeners.push(listener),
    time: () => cpu.cycles / CYCLES_PER_MICROSECOND,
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
  const readPin = (bit: number) => {
    const state = port.pinState(bit);
    if (state === PinState.High) return true;
    return state === PinState.Low ? false : null;
  };
  const isAt = (name: string, state: PinState) => {
    const bit = names.indexOf(name);
    return bit !== -1 && port.pinState(bit) === state;
  };
  const meters = names.map((name, bit) => ({
    name,
    ...createMeter(
      () => cpu.cycles,
      () => readPin(bit),
    ),
  }));
  port.addListener(() => {
    for (const meter of meters) meter.update();
    onChange();
  });

  // avr8js has no pull-up resistors: a pin that nothing drives must read high if its pull-up is on.
  let inputs: PinInputs = {};
  let signals: PinSignals = {};
  let pullUps = 0;
  const applyInputs = () => {
    names.forEach((name, bit) => {
      const signal = signals[name];
      const level =
        (signal === undefined ? inputs[name] : Number(signal)) ?? (pullUps & (1 << bit) ? 1 : 0);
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
        if (level !== null && name) levels[name] = level;
      }
      return levels;
    },
    readPulls: () =>
      Object.fromEntries(
        names.filter((name, bit) => name && pullUps & (1 << bit)).map((name) => [name, 1]),
      ),
    setInputs: (next: PinInputs) => {
      inputs = next;
      applyInputs();
    },
    setSignals: (next: PinSignals) => {
      signals = next;
      applyInputs();
    },
    isHigh: (name: string) => isAt(name, PinState.High),
    isLow: (name: string) => isAt(name, PinState.Low),
  };
}
