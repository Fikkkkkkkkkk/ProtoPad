interface Timer {
  at: number;
  callback: () => void;
}

/** Calls to make at moments in simulated time, for boards whose emulator has no such list itself. */
export function createTimers() {
  let timers: Timer[] = [];
  return {
    add: (at: number, callback: () => void) => {
      const later = timers.findIndex((timer) => timer.at > at);
      timers = timers.toSpliced(later === -1 ? timers.length : later, 0, { at, callback });
    },
    /** When the first one is due. */
    next: () => timers[0]?.at ?? Number.POSITIVE_INFINITY,
    /** Removes and returns the first one, if it is due by then. */
    take: (until: number): Timer | null => {
      const [first, ...others] = timers;
      if (!first || first.at > until) return null;
      timers = others;
      return first;
    },
  };
}
