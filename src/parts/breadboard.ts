import type { ElementPin } from '@wokwi/elements';

/** Distance between holes: 2.54 mm, at the 96 pixels per inch that Wokwi draws its parts in. */
export const PITCH = 9.6;

const COLUMNS = 30;
const WIDTH = COLUMNS + 1;
const HEIGHT = 19;
/** Rows in units of the pitch. The gutter between e and f is three wide, as on a real board. */
const STRIPS = [
  { group: 't', rows: { a: 4, b: 5, c: 6, d: 7, e: 8 } },
  { group: 'b', rows: { f: 11, g: 12, h: 13, i: 14, j: 15 } },
];
const RAILS = [
  { name: 'tp', y: 1, color: '#d1242f' },
  { name: 'tn', y: 2, color: '#24292f' },
  { name: 'bp', y: 17, color: '#d1242f' },
  { name: 'bn', y: 18, color: '#24292f' },
];

/** Holes with the same name before the dot are joined, like the metal strips inside the board. */
function layOutHoles(): ElementPin[] {
  const hole = (name: string, column: number, row: number): ElementPin => ({
    name,
    x: column * PITCH,
    y: row * PITCH,
    signals: [],
  });
  const holes: ElementPin[] = [];
  for (let column = 1; column <= COLUMNS; column++) {
    for (const { group, rows } of STRIPS) {
      for (const [letter, row] of Object.entries(rows)) {
        holes.push(hole(`${column}${group}.${letter}`, column, row));
      }
    }
  }
  for (const { name, y } of RAILS) {
    // Rails come in groups of five.
    const columns = Array.from({ length: COLUMNS }, (_, i) => i + 1).filter((c) => c % 6 !== 0);
    columns.forEach((column, i) => {
      holes.push(hole(`${name}.${i + 1}`, column, y));
    });
  }
  return holes;
}

const HOLES = layOutHoles();

function draw() {
  const [width, height] = [WIDTH * PITCH, HEIGHT * PITCH];
  const text = (x: number, y: number, label: string | number) =>
    `<text x="${x * PITCH}" y="${y * PITCH}">${label}</text>`;
  const holes = HOLES.map(
    ({ x, y }) => `<rect x="${x - 2}" y="${y - 2}" width="4" height="4" rx="1" />`,
  );
  const rails = RAILS.map(({ y, color }) => {
    const at = (y + (y % 2 === 1 ? -0.55 : 0.55)) * PITCH;
    return `<path d="M ${PITCH / 2} ${at} H ${width - PITCH / 2}" stroke="${color}" />`;
  });
  const numbers = [1, 5, 10, 15, 20, 25, 30].flatMap((n) => [text(n, 3.2, n), text(n, 15.9, n)]);
  const letters = STRIPS.flatMap(({ rows }) =>
    Object.entries(rows).map(([letter, y]) => text(0.35, y, letter)),
  );
  return `
    <svg width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" style="display: block">
      <rect width="${width}" height="${height}" rx="4" fill="#f2efe6" stroke="#cfcabb" />
      <rect y="${9 * PITCH}" width="${width}" height="${PITCH}" fill="#dedacc" />
      <g fill="#4b4b4b">${holes.join('')}</g>
      <g stroke-width="1">${rails.join('')}</g>
      <g fill="#7d7868" font-family="sans-serif" font-size="6" text-anchor="middle"
        dominant-baseline="middle">${numbers.join('')}${letters.join('')}</g>
    </svg>`;
}

/** Wokwi has no breadboard, so this follows the shape of its elements. */
class BreadboardElement extends HTMLElement {
  readonly pinInfo = HOLES;

  constructor() {
    super();
    this.attachShadow({ mode: 'open' }).innerHTML = draw();
  }
}

customElements.define('protopad-breadboard', BreadboardElement);
