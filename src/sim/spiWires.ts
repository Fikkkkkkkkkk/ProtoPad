import type { SpiPart } from './devices';

const BITS = 8;

/**
 * Lets a part follow the signals on its wires, for programs that set the pins themselves instead of using
 * the chip's SPI hardware. It only listens, as such programs hardly ever read.
 */
export function createSpiWires(part: SpiPart) {
  let wasHigh = false;
  let bits = 0;
  let byte = 0;
  return {
    /** Forgets a byte that has only begun. */
    reset: () => {
      bits = 0;
    },
    /** Call it after a pin changed. */
    update: (isHigh: (pin: string) => boolean) => {
      const high = isHigh(part.sck);
      if (high === wasHigh) return;
      wasHigh = high;
      if (!high) return;
      byte = ((byte << 1) | Number(isHigh(part.mosi))) & 0xff;
      bits++;
      if (bits < BITS) return;
      bits = 0;
      part.transfer(byte);
    },
  };
}
