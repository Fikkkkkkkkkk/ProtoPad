/** Canvas pixels per 2.54 mm (0.1 inch), the distance between the pins of most parts. */
export const GRID = 10;

/** Drawings that are not in `components/` yet have CSS's 96 pixels per inch, so they must grow a little. */
export const ART_SCALE = GRID / 9.6;

export const toGrid = (value: number) => Math.round(value / GRID) * GRID;
