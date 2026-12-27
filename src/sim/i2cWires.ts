import type { DeviceIo, I2cPart } from './devices';

const ACKNOWLEDGE = 8;

/**
 * Lets a part follow the signals on its two wires, for programs that set the pins themselves instead of
 * using the chip's I2C hardware. Returns what to call after a pin changed.
 */
export function createI2cWires(part: I2cPart, { isLow, drive }: Pick<DeviceIo, 'isLow' | 'drive'>) {
  let mode: 'idle' | 'address' | 'write' | 'read' = 'idle';
  let clockWas = true;
  let dataWas = true;
  /** How many bits of the current byte have passed. After eight comes its acknowledgement. */
  let bits = 0;
  let byte = 0;
  let isWanted = false;

  const sendBit = () => drive(part.sda, (byte >> (7 - bits)) & 1 ? null : false);

  /** The clock went high, so the program's bit is valid. */
  const sample = (data: boolean) => {
    if (bits === ACKNOWLEDGE) isWanted = !data;
    else if (mode !== 'read') byte = ((byte << 1) | Number(data)) & 0xff;
    bits++;
  };

  /** The clock went low, so the part may change its bit. */
  const change = () => {
    if (bits < ACKNOWLEDGE) {
      if (mode === 'read' && bits > 0) sendBit();
      return;
    }
    if (bits === ACKNOWLEDGE) {
      if (mode === 'read') {
        drive(part.sda, null);
        return;
      }
      if (mode === 'address') {
        if (byte >> 1 !== part.address || !part.isOn()) {
          mode = 'idle';
          return;
        }
        part.start();
      } else part.write(byte);
      drive(part.sda, false);
      return;
    }
    bits = 0;
    drive(part.sda, null);
    if (mode === 'address') {
      mode = byte & 1 ? 'read' : 'write';
      isWanted = true;
    }
    if (mode !== 'read') return;
    if (isWanted) {
      byte = part.read();
      sendBit();
    } else mode = 'idle';
  };

  return () => {
    const clock = !isLow(part.scl);
    const data = !isLow(part.sda);
    if (clock && clockWas && data !== dataWas) {
      // Data only changes during a high clock to begin or end a transfer.
      if (mode !== 'idle') drive(part.sda, null);
      mode = data ? 'idle' : 'address';
      bits = 0;
      byte = 0;
    } else if (clock !== clockWas && mode !== 'idle') {
      if (clock) sample(data);
      else change();
    }
    clockWas = clock;
    dataWas = data;
  };
}
