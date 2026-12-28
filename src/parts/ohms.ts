const MIN_OHMS = 1;
const MAX_OHMS = 10_000_000;

const FACTORS: Record<string, number> = { '': 1, r: 1, k: 1000, m: 1_000_000 };

export const isOhms = (value: unknown): value is number =>
  typeof value === 'number' && value >= MIN_OHMS && value <= MAX_OHMS;

/** Reads a resistance as people write it: 220, 4.7k, 4k7, 1M or 10 kΩ. Null if it is none, or out of range. */
export function parseOhms(text: string): number | null {
  const [, whole, unit = '', rest] =
    /^(\d+(?:\.\d+)?)([rkm]?)(\d*)$/.exec(
      text
        .toLowerCase()
        .replace(/\s|ohms?|[Ωω]/g, '')
        .replace(',', '.'),
    ) ?? [];
  if (whole === undefined || (rest && whole.includes('.'))) return null;
  // Without rounding, 4.7k would be 4700.000000000001 or so.
  const ohms = Number(
    (Number(rest ? `${whole}.${rest}` : whole) * (FACTORS[unit] ?? 1)).toFixed(3),
  );
  return isOhms(ohms) ? ohms : null;
}

export function formatOhms(ohms: number): string {
  if (ohms >= 1_000_000) return `${Number((ohms / 1_000_000).toFixed(3))} MΩ`;
  if (ohms >= 1000) return `${Number((ohms / 1000).toFixed(3))} kΩ`;
  return `${ohms} Ω`;
}
