import {
  type ADCConfig,
  ADCMuxInputType,
  ADCReference,
  type AVRPortConfig,
  type AVRTimerConfig,
  adcConfig,
  portAConfig,
  portBConfig,
  portCConfig,
  portDConfig,
  portEConfig,
  portFConfig,
  portGConfig,
  portHConfig,
  portJConfig,
  portKConfig,
  portLConfig,
  spiConfig,
  timer0Config,
  timer1Config,
  timer2Config,
  twiConfig,
  usart0Config,
} from 'avr8js';
import type { SpiWires } from './board';
import { MEGA_PORTS, UNO_PORTS } from './pins';

export interface AvrPort {
  config: AVRPortConfig;
  /** Pins from bit 0. Those that the board does not connect are empty. */
  names: string[];
  /** The analog input of bit 0, if the port has any. */
  analogFrom?: number;
}

/** A board with an AVR chip: what it connects, and where the chip keeps its registers. */
export interface AvrBoard {
  flashBytes: number;
  ramBytes: number;
  ports: AvrPort[];
  /** Analog inputs that are not also digital pins, by name. */
  analogOnly: Record<string, number>;
  timers: AVRTimerConfig[];
  adc: ADCConfig;
  usart: typeof usart0Config;
  twi: typeof twiConfig;
  sda: string;
  scl: string;
  spi: typeof spiConfig;
  spiWires: SpiWires;
}

const KB = 1024;

export const UNO: AvrBoard = {
  flashBytes: 32 * KB,
  ramBytes: 2 * KB,
  ports: [
    { config: portDConfig, names: UNO_PORTS.D },
    { config: portBConfig, names: UNO_PORTS.B },
    { config: portCConfig, names: UNO_PORTS.C, analogFrom: 0 },
  ],
  analogOnly: {},
  timers: [timer0Config, timer1Config, timer2Config],
  adc: adcConfig,
  usart: usart0Config,
  twi: twiConfig,
  sda: 'A4',
  scl: 'A5',
  spi: spiConfig,
  spiWires: { sck: '13', mosi: '11', miso: '12' },
};

/** The same chip as the Uno's, in a package with two more analog inputs. */
export const NANO: AvrBoard = { ...UNO, analogOnly: { A6: 6, A7: 7 } };

/** Where an interrupt starts, by its number in avr-libc's `iomxx0_1.h`. The addresses below come from there too. */
const vector = (number: number) => number * 2;

const outsideInterrupt = (index: number) => ({
  EICR: index < 4 ? 0x69 : 0x6a,
  EIMSK: 0x3d,
  EIFR: 0x3c,
  index,
  iscOffset: (index % 4) * 2,
  interrupt: vector(1 + index),
});

const pinChange = (group: number, mask = 0xff, offset = 0) => ({
  PCIE: group,
  PCICR: 0x68,
  PCIFR: 0x3b,
  PCMSK: 0x6b + group,
  pinChangeInterrupt: vector(9 + group),
  mask,
  offset,
});

/** Interrupts of a timer from its first one: A, B and C, and overflow. */
const interrupts = (first: number) => ({
  compAInterrupt: vector(first),
  compBInterrupt: vector(first + 1),
  compCInterrupt: vector(first + 2),
  ovfInterrupt: vector(first + 3),
  captureInterrupt: vector(first - 1),
});

/** Timers 1, 3, 4 and 5 are alike, with three outputs each. */
const wideTimer = (
  base: number,
  number: number,
  firstInterrupt: number,
  outputs: [port: AVRPortConfig, a: number, b: number, c: number],
  [compPortC, compPinC] = [outputs[0], outputs[3]] as [AVRPortConfig, number],
): AVRTimerConfig => ({
  ...timer1Config,
  ...interrupts(firstInterrupt),
  TCCRA: base,
  TCCRB: base + 1,
  TCCRC: base + 2,
  TCNT: base + 4,
  ICR: base + 6,
  OCRA: base + 8,
  OCRB: base + 10,
  OCRC: base + 12,
  TIFR: 0x35 + number,
  TIMSK: 0x6e + number,
  OCFC: 1 << 3,
  OCIEC: 1 << 3,
  compPortA: outputs[0].PORT,
  compPinA: outputs[1],
  compPortB: outputs[0].PORT,
  compPinB: outputs[2],
  compPortC: compPortC.PORT,
  compPinC,
  // Counting pulses from outside is not wired up on this board.
  externalClockPort: 0,
  externalClockPin: 0,
});

const single = (channel: number) => ({ type: ADCMuxInputType.SingleEnded as const, channel });

/** The ATmega2560. Of its four serial ports, only the one to the computer is connected. */
export const MEGA: AvrBoard = {
  flashBytes: 256 * KB,
  // Its registers take 256 bytes more than the emulator sets aside.
  ramBytes: 8 * KB + 256,
  ports: [
    { config: portAConfig, names: MEGA_PORTS.A },
    { config: { ...portBConfig, pinChange: pinChange(0) }, names: MEGA_PORTS.B },
    { config: { ...portCConfig, pinChange: undefined }, names: MEGA_PORTS.C },
    {
      config: {
        ...portDConfig,
        pinChange: undefined,
        externalInterrupts: [0, 1, 2, 3].map(outsideInterrupt),
      },
      names: MEGA_PORTS.D,
    },
    {
      config: {
        ...portEConfig,
        externalInterrupts: [null, null, null, null, ...[4, 5, 6, 7].map(outsideInterrupt)],
      },
      names: MEGA_PORTS.E,
    },
    { config: portFConfig, names: MEGA_PORTS.F, analogFrom: 0 },
    { config: portGConfig, names: MEGA_PORTS.G },
    { config: portHConfig, names: MEGA_PORTS.H },
    { config: { ...portJConfig, pinChange: pinChange(1, 0x7f, 1) }, names: MEGA_PORTS.J },
    { config: { ...portKConfig, pinChange: pinChange(2) }, names: MEGA_PORTS.K, analogFrom: 8 },
    { config: portLConfig, names: MEGA_PORTS.L },
  ],
  analogOnly: {},
  timers: [
    {
      ...timer0Config,
      compAInterrupt: vector(21),
      compBInterrupt: vector(22),
      ovfInterrupt: vector(23),
      compPortA: portBConfig.PORT,
      compPinA: 7,
      compPortB: portGConfig.PORT,
      compPinB: 5,
      externalClockPort: 0,
      externalClockPin: 0,
    },
    wideTimer(0x80, 1, 17, [portBConfig, 5, 6, 7]),
    {
      ...timer2Config,
      compAInterrupt: vector(13),
      compBInterrupt: vector(14),
      ovfInterrupt: vector(15),
      compPortA: portBConfig.PORT,
      compPinA: 4,
      compPortB: portHConfig.PORT,
      compPinB: 6,
    },
    wideTimer(0x90, 3, 32, [portEConfig, 3, 4, 5]),
    wideTimer(0xa0, 4, 42, [portHConfig, 3, 4, 5]),
    wideTimer(0x120, 5, 47, [portLConfig, 3, 4, 5]),
  ],
  adc: {
    ...adcConfig,
    adcInterrupt: vector(29),
    numChannels: 16,
    muxInputMask: 0x3f,
    muxChannels: {
      ...Object.fromEntries([0, 1, 2, 3, 4, 5, 6, 7].map((n) => [n, single(n)])),
      ...Object.fromEntries([0, 1, 2, 3, 4, 5, 6, 7].map((n) => [0x20 + n, single(8 + n)])),
      30: { type: ADCMuxInputType.Constant, voltage: 1.1 },
      31: { type: ADCMuxInputType.Constant, voltage: 0 },
    },
    adcReferences: [
      ADCReference.AREF,
      ADCReference.AVCC,
      ADCReference.Internal1V1,
      ADCReference.Internal2V56,
    ],
  },
  usart: {
    ...usart0Config,
    rxCompleteInterrupt: vector(25),
    dataRegisterEmptyInterrupt: vector(26),
    txCompleteInterrupt: vector(27),
  },
  twi: { ...twiConfig, twiInterrupt: vector(39) },
  sda: '20',
  scl: '21',
  spi: { ...spiConfig, spiInterrupt: vector(24) },
  spiWires: { sck: '52', mosi: '51', miso: '50' },
};
