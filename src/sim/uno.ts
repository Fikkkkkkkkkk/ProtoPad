import {
  AVRADC,
  AVRIOPort,
  type AVRPortConfig,
  AVRTimer,
  AVRTWI,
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
  twiConfig,
  usart0Config,
} from 'avr8js';
import type { Board, I2cBus, PinInputs, PinLevels } from './board';
import { parseHex } from './hex';
import { createMeter } from './meter';
import { UNO_PORTS } from './pins';

const CLOCK_HZ = 16_000_000;
const CYCLES_PER_MICROSECOND = CLOCK_HZ / 1e6;
const FLASH_BYTES = 32 * 1024;
const SUPPLY_VOLTS = 5;
/** Share of the supply from which a digital input reads high. */
const HIGH_THRESHOLD = 0.5;

const I2C_BYTE_BEATS = 9;
const SDA = 'A4';
const SCL = 'A5';

/** Emulates an Arduino Uno. The program is the compiler's HEX file. */
export function createUno(hex: string): Board {
  const cpu = new CPU(parseHex(hex, FLASH_BYTES));
  for (const config of [timer0Config, timer1Config, timer2Config]) new AVRTimer(cpu, config);
  const adc = new AVRADC(cpu, adcConfig);

  let i2c: I2cBus | null = null;
  const twi = new AVRTWI(cpu, twiConfig, CLOCK_HZ);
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
      afterByte(() => twi.completeConnect(i2c?.start(SDA, SCL, address, !isWrite) ?? false)),
    writeByte: (byte) => afterByte(() => twi.completeWrite(i2c?.write(byte) ?? false)),
    readByte: () => afterByte(() => twi.completeRead(i2c?.read() ?? 0xff)),
  };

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
    isLow: (pin) => ports.some((port) => port.isLow(pin)),
    setSignals: (signals) => {
      for (const port of ports) port.setSignals(signals);
    },
    setI2c: (bus) => {
      i2c = bus;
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
  let signals: Record<string, boolean> = {};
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
        if (level !== null) levels[name] = level;
      }
      return levels;
    },
    setInputs: (next: PinInputs) => {
      inputs = next;
      applyInputs();
    },
    setSignals: (next: Record<string, boolean>) => {
      signals = next;
      applyInputs();
    },
    isHigh: (name: string) => isAt(name, PinState.High),
    isLow: (name: string) => isAt(name, PinState.Low),
  };
}
