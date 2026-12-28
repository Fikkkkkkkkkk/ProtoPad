/**
 * Measures how much of the time an output pin is high. The level is null for an input. Call `update`
 * whenever the pin may have changed.
 */
export function createMeter(now: () => number, readPin: () => boolean | null) {
  let state = readPin();
  let since = now();
  let readAt = since;
  /** How long it has been high since the start, and until the previous read. */
  let high = 0;
  let highBefore = 0;
  /** Time of a rising edge, and the high time counted up to it. */
  let firstRise: { at: number; high: number } | null = null;
  let lastRise: { at: number; high: number } | null = null;

  const update = () => {
    const next = readPin();
    const at = now();
    if (state) high += at - since;
    since = at;
    if (state === false && next) {
      lastRise = { at, high };
      firstRise ??= lastRise;
    }
    state = next;
  };

  /** Returns the duty cycle since the previous read, or null for an input. */
  const read = (): number | null => {
    update();
    const at = now();
    const elapsed = at - readAt;
    let level = elapsed > 0 ? (high - highBefore) / elapsed : 0;
    if (firstRise && lastRise && lastRise.at > firstRise.at) {
      // Whole PWM cycles only: a partial one at either end would make a dimmed LED flicker.
      level = (lastRise.high - firstRise.high) / (lastRise.at - firstRise.at);
    }
    readAt = at;
    highBefore = high;
    // A slow signal, such as the 100 Hz of a Raspberry Pi, may rise only once between two reads. Its
    // cycle then began before this one.
    firstRise = lastRise;
    lastRise = null;
    // Rounding hides differences of a few clock cycles, which would cause needless updates.
    return state === null ? null : Math.round(level * 1000) / 1000;
  };
  return { update, read };
}
