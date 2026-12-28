import type { Device, DeviceIo } from './devices';

/** Times of a telephone's dial, in microseconds: ten pulses a second. */
const OPEN = 60_000;
const CLOSED = 40_000;

/**
 * The dial of an old telephone. DIAL is joined to GND while the dial turns. PULSE is always joined to it,
 * except for a moment for every step on the way back: once for 1, and ten times for 0.
 */
export function createDialer({ setting, drive, isGrounded, now, at }: DeviceIo): Device {
  /** The pulses that are left, and whether the contact is open at the moment. */
  let left = 0;
  let isOpen = false;
  let wasReturning = false;

  /** An open contact lets go of the pin, so the program needs a pull-up. */
  const show = () => {
    const isClosed = isGrounded('GND');
    drive('PULSE', isClosed && !isOpen ? false : null);
    drive('DIAL', isClosed && (setting('turned') || left > 0 || isOpen) ? false : null);
  };
  const pulse = () => {
    if (left === 0) return;
    left--;
    isOpen = true;
    show();
    at(now() + OPEN, () => {
      isOpen = false;
      show();
    });
    at(now() + OPEN + CLOSED, pulse);
  };

  return {
    isPassive: true,
    update: () => {},
    onRewire: () => {
      const steps = setting('returning');
      const isReturning = steps > 0;
      if (isReturning && !wasReturning && left === 0 && !isOpen) {
        left = steps;
        // The dial moves for a moment before the first pulse.
        at(now() + CLOSED, pulse);
      }
      wasReturning = isReturning;
      show();
    },
    read: () => null,
  };
}
