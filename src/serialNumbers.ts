/** One printed line: the numbers in it by name. */
export type Reading = Record<string, number>;

export interface SerialNumbers {
  /** In the order in which they first appeared. */
  names: string[];
  readings: Reading[];
}

/** How many of the last lines the graph shows. */
export const MOST_READINGS = 300;

/** A number, with the name before it if there is one: `512`, `light: 512` or `light=512`. */
const NUMBER =
  /(?:([a-z_][\w ]{0,30}?)\s*[:=]\s*)?(?<![\w.])(?!0x)([-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?)/gi;

function readLine(line: string): Reading {
  const reading: Reading = {};
  let unnamed = 0;
  for (const [, name, digits] of line.matchAll(NUMBER)) {
    const label = name ?? `Value ${++unnamed}`;
    const value = Number(digits);
    if (Number.isFinite(value)) reading[label] = value;
  }
  return reading;
}

/** Finds the numbers in what a program has printed. The last line only counts once it is complete. */
export function readNumbers(text: string): SerialNumbers {
  const readings = text
    .split('\n')
    .slice(0, -1)
    .map(readLine)
    .filter((reading) => Object.keys(reading).length > 0);
  return {
    // From all lines, so that a line keeps its colour when others leave the graph.
    names: [...new Set(readings.flatMap(Object.keys))],
    readings: readings.slice(-MOST_READINGS),
  };
}

/** The value at a reading, or the last one before it if that line did not have this number. */
export function valueAt(readings: Reading[], name: string, index: number) {
  return readings.slice(0, index + 1).findLast((reading) => name in reading)?.[name];
}

/** Round numbers that surround all values, for the lines behind a graph. */
export function ticksFor(values: number[], count = 6): number[] {
  let low = Infinity;
  let high = -Infinity;
  for (const value of values) {
    low = Math.min(low, value);
    high = Math.max(high, value);
  }
  if (low > high) return [];
  if (low === high) {
    const room = Math.abs(low) / 10 || 1;
    low -= room;
    high += room;
  }
  const rough = (high - low) / count;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = power * ([1, 2, 5].find((n) => n * power >= rough) ?? 10);
  const first = Math.floor(low / step);
  const last = Math.ceil(high / step);
  // Rounds away what adding fractions leaves, such as 0.30000000000000004.
  return Array.from({ length: last - first + 1 }, (_, i) =>
    Number(((first + i) * step).toPrecision(12)),
  );
}

/** Keeps the end of a text, and starts with a whole line, so that no number is cut in two. */
export function keepEnd(text: string, limit: number) {
  if (text.length <= limit) return text;
  const end = text.slice(-limit);
  return text.at(-limit - 1) === '\n' ? end : end.slice(end.indexOf('\n') + 1);
}
