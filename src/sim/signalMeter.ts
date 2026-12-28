import type { PinSignals } from './board';

/** Averages what sensors put on pins over the time in which they did so. Times are in microseconds. */
export function createSignalMeter(now: () => number) {
  let current: PinSignals = {};
  let since = now();
  let sums = new Map<string, { total: number; time: number }>();

  const add = () => {
    const at = now();
    const time = at - since;
    since = at;
    if (time <= 0) return;
    for (const [pin, level] of Object.entries(current)) {
      const sum = sums.get(pin) ?? { total: 0, time: 0 };
      sums.set(pin, { total: sum.total + Number(level) * time, time: sum.time + time });
    }
  };
  return {
    update: (signals: PinSignals) => {
      add();
      current = signals;
    },
    /** The averages since the previous call. */
    read: (): Record<string, number> => {
      add();
      const averages = [...sums].map(([pin, { total, time }]) => [
        pin,
        Number((total / time).toFixed(4)),
      ]);
      sums = new Map();
      return Object.fromEntries(averages);
    },
  };
}
