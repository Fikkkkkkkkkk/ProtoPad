import type { Device, DeviceIo } from './devices';

const OUTPUTS = 8;

/**
 * A 74HC595, which turns bits that arrive one by one into eight outputs. Several in a row pass on what
 * they receive: here all follow the first one's data pin, and `skip` says how many outputs come before.
 * shortcut: chips in a row share the clock of each one's own pins, so they must be wired to the same clock.
 */
export function createShiftRegister({ setting, isPowered, isGrounded }: DeviceIo): Device {
  /** The latest bit first. */
  let shifted: number[] = [];
  let outputs: number[] = [];
  let wasClock = false;
  let wasLatch = false;
  let isOff = false;
  const isOn = () => isPowered('VCC', 'GND');
  const shift = (bit: number) => {
    shifted = [bit, ...shifted].slice(0, setting('skip') + OUTPUTS);
  };

  return {
    spi: {
      sck: 'SHCP',
      mosi: 'DS',
      miso: '',
      isBitwise: true,
      isOn,
      transfer: (byte) => {
        for (let bit = 7; bit >= 0; bit--) shift((byte >> bit) & 1);
        return 0xff;
      },
    },
    update: (isHigh) => {
      const [clock, latch] = [isHigh('SHCP'), isHigh('STCP')];
      if (!isOn()) {
        shifted = [];
        outputs = [];
      } else {
        // Both can rise at once, and then the outputs show what was there before.
        if (latch && !wasLatch) outputs = shifted.slice(setting('skip'));
        if (isGrounded('MR')) shifted = [];
        else if (clock && !wasClock) shift(Number(isHigh('DS')));
      }
      wasClock = clock;
      wasLatch = latch;
      isOff = isHigh('OE');
    },
    read: () => {
      const switches: Record<string, number> = { on: Number(isOn() && !isOff) };
      for (let i = 0; i < OUTPUTS; i++) switches[`Q${i}`] = outputs[i] ?? 0;
      return { kind: 'shiftRegister', switches };
    },
  };
}
