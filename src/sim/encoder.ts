import type { Device, DeviceIo } from './devices';

/** Notches in a full turn of the drawing's knob. */
const NOTCHES = 20;
const DEGREES = 360 / NOTCHES;
/** How long each part of a notch takes, in microseconds, as when turning it quickly by hand. */
const PHASE = 2000;
/** Whether CLK and DT are low, in the four parts of a notch to the right. */
const PHASES = [
  [true, false],
  [true, true],
  [false, true],
  [false, false],
] as const;

/** A KY-040 knob. Its two outputs go low one after the other, and the first one tells the direction. */
export function createEncoder({ setting, drive, now, at }: DeviceIo): Device {
  let angle = setting('angle');
  /** Notches that still have to be sent. Left is negative. */
  let waiting = 0;
  let isTurning = false;

  const turn = () => {
    isTurning = waiting !== 0;
    if (!isTurning) return;
    const isRight = waiting > 0;
    waiting -= Math.sign(waiting);
    const start = now();
    PHASES.forEach(([first, second], i) => {
      at(start + i * PHASE, () => {
        drive(isRight ? 'CLK' : 'DT', !first);
        drive(isRight ? 'DT' : 'CLK', !second);
      });
    });
    at(start + PHASES.length * PHASE, turn);
  };

  drive('CLK', true);
  drive('DT', true);
  return {
    update: () => {},
    onRewire: () => {
      const steps = Math.round((setting('angle') - angle) / DEGREES);
      angle = setting('angle');
      // The angle starts again after a full turn, so take the shorter way.
      waiting += ((((steps + NOTCHES / 2) % NOTCHES) + NOTCHES) % NOTCHES) - NOTCHES / 2;
      if (!isTurning) turn();
      // The module has no pull-up for its button.
      drive('SW', setting('pressed') ? false : null);
    },
    read: () => null,
  };
}
