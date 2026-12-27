import type { Device, DeviceIo } from './devices';

/** Times of WS2812 lights, in microseconds: longer pulses are ones, and a pause ends the message. */
const ONE = 0.55;
const PAUSE = 50;
const BITS = 24;

/**
 * Lights with a WS2812 chip each. Every chip keeps the first color that it receives and passes on the rest.
 * Here all follow the same wire, and `skip` says how many lights come before these.
 */
export function createPixels({ setting }: DeviceIo): Device {
  /** By light, as 0xGGRRBB, which is the order of the bits. */
  const received = new Map<number, number>();
  let shown: number[] = [];
  let bit = 0;
  let value = 0;
  let wasHigh = false;
  let rise = 0;
  let fall = Number.NEGATIVE_INFINITY;
  let isNew = false;
  /** Whether the board sends whole messages, so that its pulses mean nothing. */
  let getsMessages = false;

  const show = () => {
    const skip = setting('skip');
    shown = Array.from({ length: setting('count') }, (_, i) => received.get(skip + i) ?? 0);
    isNew = false;
  };

  return {
    message: {
      pin: 'DIN',
      receive: (bits) => {
        getsMessages = true;
        for (let i = 0; i + BITS <= bits.length; i += BITS) {
          const color = bits.slice(i, i + BITS).reduce((sum, one) => (sum << 1) | Number(one), 0);
          received.set(i / BITS, color);
        }
        show();
      },
    },
    update: (isHigh, at) => {
      const high = isHigh('DIN');
      if (high === wasHigh || getsMessages) return;
      wasHigh = high;
      if (high) {
        if (at - fall > PAUSE) {
          if (isNew) show();
          bit = 0;
          value = 0;
        }
        rise = at;
        return;
      }
      fall = at;
      value = (value << 1) | Number(at - rise > ONE);
      bit++;
      if (bit % BITS !== 0) return;
      received.set(bit / BITS - 1, value);
      value = 0;
      isNew = true;
    },
    read: (isPowered, at) => {
      if (isNew && !wasHigh && at - fall > PAUSE) show();
      const isOn = isPowered('VCC', 'GND') || isPowered('VDD', 'VSS');
      const swap = (color: number) =>
        ((color & 0xff00) << 8) | ((color >> 8) & 0xff00) | (color & 0xff);
      return { kind: 'pixels', colors: isOn ? shown.map(swap) : [] };
    },
  };
}
