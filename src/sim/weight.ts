import type { Device, DeviceIo } from './devices';

const BITS = 24;
/** A 5 kg cell gives 1 mV per volt at full load, and the chip counts to 2^23 at 4 mV per volt. */
const COUNTS_PER_GRAM = 2 ** 23 / 4 / 5000;
/** Times in microseconds. */
const CONVERSION = 100_000;
const FIRST_CONVERSION = 400_000;
/** The chip switches itself off when its clock stays high for this long. */
const OFF_AFTER = 60;

/** How much of the cell's signal counts, by the number of clock pulses of the reading before. */
const GAINS: Record<number, number> = {
  25: 1,
  // The second input, which has no cell.
  26: 0,
  27: 0.5,
};

/** An HX711, which measures a load cell. Its data line goes low when a new reading is ready. */
export function createWeightSensor({ setting, drive, now, at, slack }: DeviceIo): Device {
  let isReady = false;
  let isOff = false;
  let wasHigh = false;
  /** Clock pulses since the reading was ready. */
  let pulses = 0;
  let gain = 1;
  let value = 0;
  /** Changes when a conversion or pulse is no longer the current one. */
  let conversion = 0;
  let pulse = 0;

  const convert = (duration: number) => {
    const current = ++conversion;
    at(now() + duration, () => {
      if (current !== conversion) return;
      isReady = true;
      gain = GAINS[pulses] ?? gain;
      pulses = 0;
      drive('DT', false);
    });
  };

  const rise = () => {
    const current = ++pulse;
    at(now() + OFF_AFTER + slack, () => {
      if (current !== pulse || !wasHigh) return;
      isOff = true;
      isReady = false;
      conversion++;
      drive('DT', true);
    });
    if (!isReady && pulses === 0) return;
    if (pulses === 0) value = Math.round(setting('weight') * COUNTS_PER_GRAM * gain);
    pulses++;
    if (pulses <= BITS) drive('DT', ((value >> (BITS - pulses)) & 1) === 1);
    else if (pulses === BITS + 1) {
      isReady = false;
      drive('DT', true);
      convert(CONVERSION);
    }
  };

  drive('DT', true);
  convert(FIRST_CONVERSION);
  return {
    update: (isHigh) => {
      const high = isHigh('SCK');
      if (high === wasHigh) return;
      wasHigh = high;
      if (high) rise();
      else if (isOff) {
        isOff = false;
        pulses = 0;
        gain = 1;
        convert(FIRST_CONVERSION);
      }
    },
    read: () => null,
  };
}
