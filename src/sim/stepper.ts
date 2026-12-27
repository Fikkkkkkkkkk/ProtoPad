import type { Device } from './devices';

/** Positions of the magnetic field that this tells apart. The shaft moves half a step, 0.9 degrees, for each. */
const POSITIONS = 8;
const HALF_STEPS = 400;
const DEGREES = 0.9;

/**
 * A stepper motor with two coils. The current through them turns a field, which the shaft follows.
 * It takes its power straight from the pins, while a real one needs a driver between.
 */
export function createStepper(): Device {
  let field: number | null = null;
  let steps = 0;
  return {
    update: (isHigh) => {
      const a = Number(isHigh('A+')) - Number(isHigh('A-'));
      const b = Number(isHigh('B+')) - Number(isHigh('B-'));
      if (a === 0 && b === 0) return;
      const next = Math.round((Math.atan2(b, a) / (2 * Math.PI)) * POSITIONS);
      const before = field ?? next;
      field = next;
      const turned = (((next - before) % POSITIONS) + POSITIONS) % POSITIONS;
      // Half a turn of the field pulls equally both ways, so the shaft stays.
      if (turned === POSITIONS / 2) return;
      steps += turned > POSITIONS / 2 ? turned - POSITIONS : turned;
    },
    read: () => ({
      kind: 'stepper',
      angle: (((steps % HALF_STEPS) + HALF_STEPS) % HALF_STEPS) * DEGREES,
    }),
  };
}
