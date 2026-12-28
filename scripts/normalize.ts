/**
 * Turns an SVG from the Fritzing parts library into a component's `visual.svg`, and writes where its
 * pins are into `definition.json`. What to do comes from the component's `source.json`.
 *
 *   npm run normalize                 every component
 *   npm run normalize -- led-5mm      only this one
 *
 * It uses the installed Microsoft Edge, because only a browser knows where every shape ends up.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { chromium, type Page } from '@playwright/test';

/** Canvas pixels per 2.54 mm. The same as `GRID` in `src/parts/grid.ts`. */
const GRID = 10;
/** How far a pin may be off the grid, in steps of the grid. Drawings are not exact to the last digit. */
const TOLERANCE = 0.03;

const ROOT = join(import.meta.dirname, '..');
const COMPONENTS = join(ROOT, 'components');
const CACHE = join(ROOT, '.tools', 'fritzing');
const FONT = join(ROOT, 'src', 'fonts', 'JetBrainsMono-Regular.woff2');

/** Lengths and positions are in steps of the grid, measured in the original drawing. */
interface Source {
  /** On GitHub. Without it, the file is in the component's own folder. */
  repository?: string;
  commit?: string;
  file: string;
  /** How many units of the drawing are 2.54 mm. */
  unitsPerPitch: number;
  /** Quarter turns clockwise. */
  turns?: number;
  /** Where to end legs that Fritzing lets the user stretch. */
  legsEndAt?: number;
  /** Where legs begin, by connector, if Fritzing draws them from the outside in. */
  legEnds?: Record<string, [x: number, y: number]>;
  /** Moves everything that lies inside an area, for pins that are not on the grid in reality either. */
  shifts?: { area: [left: number, top: number, right: number, bottom: number]; by: number }[];
  /** Colours to put behind the drawing, where moving something uncovered a hole. */
  patches?: { area: [left: number, top: number, right: number, bottom: number]; color: string }[];
  /** Our name for each of Fritzing's connectors. Others are left out. */
  connectors: Record<string, string>;
}

type Job = Omit<Source, 'repository' | 'commit' | 'file'> & {
  svg: string;
  grid: number;
  tolerance: number;
};

async function originalOf({ repository, commit, file }: Source, folder: string) {
  if (!repository || !commit) return readFileSync(join(folder, file), 'utf8');
  const cached = join(CACHE, `${commit.slice(0, 10)}-${basename(file)}`);
  if (!existsSync(cached)) {
    const url = `https://raw.githubusercontent.com/${repository}/${commit}/${encodeURI(file)}`;
    const response = await fetch(url);
    if (!response.ok) throw new Error(`Could not download ${url}: ${response.status}`);
    mkdirSync(CACHE, { recursive: true });
    writeFileSync(cached, await response.text());
  }
  return readFileSync(cached, 'utf8');
}

/** Runs in the browser, so it cannot use anything outside itself. */
function normalizeInPage(job: Job) {
  const { unitsPerPitch, turns = 0, legsEndAt, legEnds = {}, shifts = [], patches = [] } = job;
  const { connectors, grid, tolerance } = job;
  const parsed = new DOMParser().parseFromString(job.svg, 'image/svg+xml');
  if (parsed.querySelector('parsererror')) throw new Error('Not a valid SVG');
  const original = document.importNode(parsed.documentElement, true);
  const xmlns = 'http://www.w3.org/2000/svg';

  // One pixel per unit of the drawing, so that what is measured on screen needs no conversion.
  const stage = document.createElementNS(xmlns, 'svg');
  const art = document.createElementNS(xmlns, 'g');
  art.append(...original.childNodes);
  stage.append(art);
  stage.style.cssText = 'position: absolute; left: 0; top: 0; overflow: visible';
  document.body.replaceChildren(stage);
  const boxOf = (el: Element) => el.getBoundingClientRect();
  const byId = (id: string) => art.querySelector(`[id="${id}"]`);

  for (const el of art.querySelectorAll('desc, title, metadata')) el.remove();
  // Some drawings have stray characters between their shapes.
  const texts = document.createTreeWalker(art, NodeFilter.SHOW_TEXT);
  const stray: Node[] = [];
  for (let node = texts.nextNode(); node; node = texts.nextNode()) {
    if (!node.parentElement?.closest('text, style')) stray.push(node);
  }
  for (const node of stray) (node as Text).remove();
  for (const text of art.querySelectorAll<SVGElement>('text, tspan')) {
    // It would win over the attribute.
    text.style.removeProperty('font-family');
    if (text.tagName !== 'text') continue;
    text.setAttribute('font-family', 'JetBrains Mono, monospace');
  }
  for (const leg of art.querySelectorAll('line[id$="leg"]')) {
    if (legsEndAt !== undefined) leg.setAttribute('y2', String(legsEndAt * unitsPerPitch));
  }

  for (const [connector, [x, y]] of Object.entries(legEnds)) {
    const leg = byId(`${connector}leg`);
    if (!(leg instanceof SVGLineElement)) throw new Error(`${connector} has no leg`);
    leg.setAttribute('x1', String(x * unitsPerPitch));
    leg.setAttribute('y1', String(y * unitsPerPitch));
  }

  for (const { area, by } of shifts) {
    const [left, top, right, bottom] = area.map((n) => n * unitsPerPitch) as typeof area;
    const isInside = (el: Element) => {
      const box = boxOf(el);
      return box.left >= left && box.right <= right && box.top >= top && box.bottom <= bottom;
    };
    const inside = [...art.querySelectorAll<SVGGraphicsElement>('*')].filter(isInside);
    const outermost = inside.filter((el) => !inside.includes(el.parentElement as never));
    for (const el of outermost) {
      const parent = (el.parentElement as unknown as SVGGraphicsElement).getScreenCTM();
      const own = el.transform.baseVal.consolidate()?.matrix ?? stage.createSVGMatrix();
      if (!parent) throw new Error('Not drawn');
      const move = stage.createSVGMatrix().translate(by * unitsPerPitch, 0);
      const { a, b, c, d, e, f } = parent.inverse().multiply(move).multiply(parent).multiply(own);
      el.setAttribute('transform', `matrix(${[a, b, c, d, e, f].join(' ')})`);
    }
  }

  for (const { area, color } of patches) {
    const [left, top, right, bottom] = area.map((n) => n * unitsPerPitch) as typeof area;
    const patch = document.createElementNS(xmlns, 'rect');
    const shape = { x: left, y: top, width: right - left, height: bottom - top, fill: color };
    for (const [name, value] of Object.entries(shape)) patch.setAttribute(name, String(value));
    art.prepend(patch);
  }

  // From here on, positions are in canvas pixels.
  const scale = grid / unitsPerPitch;
  const place = (x: number, y: number) =>
    art.setAttribute(
      'transform',
      `translate(${+x.toFixed(4)} ${+y.toFixed(4)}) rotate(${turns * 90}) scale(${+scale.toFixed(6)})`,
    );
  place(0, 0);
  const pinCentres = Object.entries(connectors).map(([connector, name]) => {
    const leg = byId(`${connector}leg`);
    // Where a wire attaches is the end of the leg, or else what Fritzing calls the terminal.
    const el = leg ?? byId(`${connector}terminal`) ?? byId(`${connector}pin`) ?? byId(connector);
    if (!el) throw new Error(`The drawing has no ${connector}`);
    const end = legEnds[connector];
    if (end) return { name, x: end[0] * grid, y: end[1] * grid };
    const box = boxOf(el);
    if (leg instanceof SVGLineElement && legsEndAt !== undefined) {
      return { name, x: (box.left + box.right) / 2, y: legsEndAt * grid };
    }
    return { name, x: (box.left + box.right) / 2, y: (box.top + box.bottom) / 2 };
  });
  for (const el of art.querySelectorAll('[id^="connector"]')) {
    if (getComputedStyle(el).fill === 'none' && getComputedStyle(el).stroke === 'none') el.remove();
  }

  // The first pin decides how far to move, and everything must stay inside the drawing.
  const [first] = pinCentres;
  if (!first) throw new Error('No connectors are listed');
  const bounds = boxOf(art);
  const offset = (pin: number, edge: number) =>
    Math.ceil((pin - edge) / grid - tolerance) * grid - pin;
  const [dx, dy] = [offset(first.x, bounds.left), offset(first.y, bounds.top)];
  place(dx, dy);
  const onGrid = (value: number, name: string) => {
    const steps = value / grid;
    if (Math.abs(steps - Math.round(steps)) > tolerance) {
      throw new Error(`Pin ${name} is off the grid, at ${steps.toFixed(3)}`);
    }
    return Math.round(steps);
  };
  const pins = pinCentres.map(({ name, x, y }) => ({
    name,
    x: onGrid(x + dx, name),
    y: onGrid(y + dy, name),
  }));
  const end = boxOf(art);
  const size = {
    width: Math.max(Math.ceil(end.right / grid - tolerance), ...pins.map((p) => p.x)),
    height: Math.max(
      Math.ceil((legsEndAt === undefined ? end.bottom : legsEndAt * grid) / grid - tolerance),
      ...pins.map((p) => p.y),
    ),
  };

  // Parts that change while the simulation runs keep a name. Fritzing marks these itself.
  art.querySelector('[fpush]')?.setAttribute('data-part', 'cap');
  for (const el of art.querySelectorAll('[id^="color_"]')) {
    el.setAttribute('fill', `var(--tint, ${el.getAttribute('fill')})`);
  }
  const used = new Set([...art.innerHTML.matchAll(/url\(#([^)]+)\)/g)].map((m) => m[1]));
  for (const el of art.querySelectorAll('*')) {
    for (const { name, value } of [...el.attributes]) {
      const isUseless =
        /^(gorn|xml:space|enable-background|xmlns:.*|fpush|fdata.*|class)$/.test(name) ||
        (name === 'id' && !used.has(value));
      if (isUseless) el.removeAttribute(name);
    }
  }
  // Groups that hold nothing, or only pass on what is in them.
  for (const group of [...art.querySelectorAll('g')].reverse()) {
    if (group.attributes.length === 0) group.replaceWith(...group.childNodes);
  }
  const markup = new XMLSerializer()
    .serializeToString(art)
    .replace(/<!--.*?-->/gs, '')
    .replace(/\s+/g, ' ')
    .replace(/> </g, '><')
    .replace(/\d+\.\d{4,}/g, (n) => String(Number(Number(n).toFixed(3))))
    .replace(/></g, '>\n<');
  return { markup, pins, size };
}

async function normalize(page: Page, id: string) {
  const folder = join(COMPONENTS, id);
  const read = (file: string) => JSON.parse(readFileSync(join(folder, file), 'utf8'));
  const source: Source = read('source.json');
  const definition = read('definition.json');
  const { markup, pins, size } = await page.evaluate(normalizeInPage, {
    ...source,
    svg: await originalOf(source, folder),
    grid: GRID,
    tolerance: TOLERANCE,
  });

  const [width, height] = [size.width * GRID, size.height * GRID];
  const svg = `<!-- Made from ${source.repository ?? id}/${source.file} by scripts/normalize.ts. See CREDITS.md. -->
<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
${markup}
</svg>
`;
  writeFileSync(join(folder, 'visual.svg'), svg);

  const known = new Map(definition.pins.map((pin: { name: string }) => [pin.name, pin]));
  definition.size = size;
  definition.pins = pins.map((pin) => {
    if (!known.has(pin.name)) throw new Error(`definition.json of ${id} lacks pin ${pin.name}`);
    return { ...(known.get(pin.name) as object), ...pin };
  });
  // One pin per line, as a breadboard has 400.
  const lines = definition.pins.map((pin: Record<string, unknown>) => {
    const fields = Object.entries(pin).map(([key, value]) => `"${key}": ${JSON.stringify(value)}`);
    return `    { ${fields.join(', ')} }`;
  });
  const json = JSON.stringify({ ...definition, pins: [] }, null, 2);
  const text = json.replace('"pins": []', () => `"pins": [\n${lines.join(',\n')}\n  ]`);
  writeFileSync(join(folder, 'definition.json'), `${text}\n`);
  console.log(`${id}: ${size.width} x ${size.height}, ${pins.length} pins, ${svg.length} bytes`);
}

const wanted = process.argv.slice(2);
const ids = wanted.length > 0 ? wanted : readdirSync(COMPONENTS);
const browser = await chromium.launch({ channel: 'msedge' });
try {
  const page = await browser.newPage();
  const font = readFileSync(FONT).toString('base64');
  await page.setContent(
    `<style>@font-face { font-family: 'JetBrains Mono'; src: url(data:font/woff2;base64,${font}) }</style>`,
  );
  await page.evaluate(() => document.fonts.load('10px "JetBrains Mono"'));
  for (const id of ids) await normalize(page, id);
} finally {
  await browser.close();
}
