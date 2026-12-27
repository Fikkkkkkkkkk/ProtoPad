import type { PinLevels } from './board';
import { createMeter } from './meter';

/** Parts cannot tell anything about faster signals than how long they are high. */
const SHORTEST_PERIOD = 40;

/** A PWM signal, with times in microseconds. */
interface Pwm {
  period: number;
  /** Share of the time that it is high. */
  duty: number;
  /** When its current period began. */
  start: number;
  /** When it goes low in this period. */
  fall: number;
}

/**
 * Pins of a board whose emulator tells which PWM signals there are, but does not carry them out. This
 * does so on simulated time, for parts that react to each pulse.
 */
export function createOutputs(names: string[]) {
  let now = 0;
  let isTurned = false;
  const listeners: (() => void)[] = [];
  const pins = names.map((name) => {
    const pin = { name, isOutput: false, isHigh: false, pwm: null as Pwm | null };
    const meter = createMeter(
      () => now,
      () => (pin.isOutput ? pin.isHigh : null),
    );
    return Object.assign(pin, { meter });
  });
  type Pin = (typeof pins)[number];
  const byName = new Map(pins.map((pin) => [pin.name, pin]));

  const change = (pin: Pin, isHigh: boolean) => {
    if (pin.isHigh === isHigh) return;
    pin.isHigh = isHigh;
    pin.meter.update();
    for (const listener of listeners) listener();
  };

  /** When a PWM signal changes next. */
  const nextEdge = ({ isHigh, pwm }: Pin) => {
    if (!pwm || pwm.period < SHORTEST_PERIOD) return Number.POSITIVE_INFINITY;
    const end = pwm.start + pwm.period;
    return isHigh && pwm.fall < end ? pwm.fall : end;
  };

  return {
    /** Makes a pin an output or an input. */
    setOutput: (name: string, isOutput: boolean) => {
      const pin = byName.get(name);
      if (!pin || pin.isOutput === isOutput) return;
      pin.isOutput = isOutput;
      pin.meter.update();
      isTurned = true;
    },
    /**
     * Tells about pins that became outputs or inputs. Call it once their levels are set too, or a pin
     * would seem to have its old level for a moment.
     */
    reportTurned: () => {
      if (!isTurned) return;
      isTurned = false;
      for (const listener of listeners) listener();
    },
    /** Sets a pin high or low, unless it has a PWM signal. */
    setLevel: (name: string, isHigh: boolean) => {
      const pin = byName.get(name);
      if (pin && !pin.pwm) change(pin, isHigh);
    },
    /** Gives a pin a PWM signal, or ends it with a frequency of 0. */
    setPwm: (name: string, frequency: number, duty: number) => {
      const pin = byName.get(name);
      if (!pin) return;
      const period = 1e6 / frequency;
      if (frequency === 0) {
        if (pin.pwm) change(pin, false);
        pin.pwm = null;
      } else if (pin.pwm?.period === period) {
        // Like on a chip, a new duty cycle counts from the next period.
        pin.pwm.duty = duty;
      } else {
        pin.pwm = { period, duty, start: now, fall: now + duty * period };
        change(pin, duty > 0);
      }
    },
    /** Carries out PWM signals up to a moment, in microseconds. */
    advanceTo: (time: number) => {
      const signals = pins.filter(({ pwm }) => pwm);
      for (;;) {
        let first: Pin | null = null;
        let at = time;
        for (const pin of signals) {
          const edge = nextEdge(pin);
          if (edge < at) [first, at] = [pin, edge];
        }
        now = Math.max(now, at);
        if (!first?.pwm) return;
        const { pwm } = first;
        if (at < pwm.start + pwm.period) {
          change(first, false);
        } else {
          pwm.start = at;
          pwm.fall = at + pwm.duty * pwm.period;
          change(first, pwm.duty > 0);
        }
      }
    },
    /** These are the board's own: see `Board`. */
    readLevels: () => {
      const levels: PinLevels = {};
      for (const { name, pwm, meter } of pins) {
        const level = meter.read();
        if (level === null) continue;
        const isTooFast = pwm !== null && pwm.period < SHORTEST_PERIOD;
        levels[name] = isTooFast ? Math.round(pwm.duty * 1000) / 1000 : level;
      }
      return levels;
    },
    isPwm: (name: string) => Boolean(byName.get(name)?.pwm),
    isOutput: (name: string) => byName.get(name)?.isOutput === true,
    isHigh: (name: string) => {
      const pin = byName.get(name);
      return pin?.isOutput === true && pin.isHigh;
    },
    isLow: (name: string) => {
      const pin = byName.get(name);
      return pin?.isOutput === true && !pin.isHigh;
    },
    onPinChange: (listener: () => void) => {
      listeners.push(listener);
    },
    time: () => now,
  };
}
