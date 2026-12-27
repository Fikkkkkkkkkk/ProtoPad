import type { ElementPin } from '@wokwi/elements';
import { PITCH } from './breadboard';

/** The header from left to right: the row nearest to the edge of the board, and the one below it. */
const OUTER = [
  ...['5V.1', '5V.2', 'GND.1', 'GPIO14', 'GPIO15', 'GPIO18', 'GND.2', 'GPIO23', 'GPIO24', 'GND.3'],
  ...[
    'GPIO25',
    'GPIO8',
    'GPIO7',
    'GPIO1',
    'GND.4',
    'GPIO12',
    'GND.5',
    'GPIO16',
    'GPIO20',
    'GPIO21',
  ],
];
const INNER = [
  ...['3V3.1', 'GPIO2', 'GPIO3', 'GPIO4', 'GND.6', 'GPIO17', 'GPIO27', 'GPIO22', '3V3.2', 'GPIO10'],
  ...['GPIO9', 'GPIO11', 'GND.7', 'GPIO0', 'GPIO5', 'GPIO6', 'GPIO13', 'GPIO19', 'GPIO26', 'GND.8'],
];
/** A real one is 85 by 56 mm. Ours is a little higher, to fit the names of the pins above the header. */
const WIDTH = 321;
const HEIGHT = 226;
const LEFT_X = 27;
const OUTER_Y = 33;
const INNER_Y = OUTER_Y + PITCH;

const pinsAt = (y: number, names: string[]): ElementPin[] =>
  names.map((name, i) => ({ name, x: LEFT_X + i * PITCH, y, signals: [] }));

const PINS = [...pinsAt(OUTER_Y, OUTER), ...pinsAt(INNER_Y, INNER)];
const POWER_OFF = '#5c1a1a';
const POWER_ON = '#ff3b30';

const labelOf = (name: string) => name.replace(/\.\d+$/, '').replace(/^GPIO/, '');
const colorOf = (name: string) =>
  name.startsWith('GND')
    ? '#24292f'
    : name.startsWith('5V')
      ? '#d1242f'
      : name.startsWith('3V3')
        ? '#e8710a'
        : '#d9b44a';

function draw() {
  const pins = PINS.map(({ name, x, y }) => {
    const isOuter = y === OUTER_Y;
    const labelY = isOuter ? y - 8 : y + 8;
    return `
      <rect x="${x - 2.4}" y="${y - 2.4}" width="4.8" height="4.8" rx="0.8" fill="${colorOf(name)}" stroke="#f0e2b0" stroke-width="0.6" />
      <text transform="translate(${x} ${labelY}) rotate(-90)" text-anchor="${isOuter ? 'start' : 'end'}">${labelOf(name)}</text>`;
  });
  const socket = (x: number, y: number, width: number, height: number) =>
    `<rect x="${x}" y="${y}" width="${width}" height="${height}" rx="2" fill="#c9ced4" stroke="#8b949e" />`;
  return `
    <svg width="${WIDTH}" height="${HEIGHT}" viewBox="0 0 ${WIDTH} ${HEIGHT}" style="display: block; overflow: visible">
      <rect width="${WIDTH}" height="${HEIGHT}" rx="11" fill="#13794a" stroke="#0a5c35" />
      <g fill="#fff" stroke="#d9b44a" stroke-width="2">
        ${[
          [13, 13],
          [232, 13],
          [13, HEIGHT - 13],
          [232, HEIGHT - 13],
        ]
          .map(([x, y]) => `<circle cx="${x}" cy="${y}" r="5" />`)
          .join('')}
      </g>
      <rect x="${LEFT_X - 6}" y="${OUTER_Y - 5}" width="${19 * PITCH + 12}" height="${PITCH + 10}" fill="#1c2128" />
      ${socket(256, 62, 71, 44)}${socket(256, 113, 71, 44)}${socket(247, 165, 80, 50)}
      ${socket(27, HEIGHT - 26, 32, 28)}${socket(82, HEIGHT - 22, 26, 24)}${socket(130, HEIGHT - 22, 26, 24)}
      <circle cx="196" cy="${HEIGHT - 12}" r="11" fill="#1c2128" />
      <rect x="78" y="92" width="56" height="56" rx="3" fill="#b7bdc4" stroke="#8b949e" />
      <rect x="152" y="88" width="44" height="62" rx="2" fill="#1c2128" />
      <rect x="216" y="112" width="26" height="26" rx="2" fill="#1c2128" />
      <g fill="#e8f5ec" font-family="sans-serif" font-size="6.5" dominant-baseline="central">
        ${pins.join('')}
        <text x="106" y="120" text-anchor="middle" fill="#57606a" font-size="8">BCM2711</text>
        <text x="60" y="176" font-size="13" font-weight="bold">Raspberry Pi 4</text>
        <text x="21" y="190" font-size="5.5">PWR</text>
      </g>
      <rect id="power" x="9" y="187" width="8" height="5" rx="1" fill="${POWER_OFF}" />
    </svg>`;
}

/** Wokwi's elements do not include a Raspberry Pi, so this follows their shape. */
class RaspberryPiElement extends HTMLElement {
  readonly pinInfo = PINS;
  #isOn = false;

  constructor() {
    super();
    this.attachShadow({ mode: 'open' }).innerHTML = draw();
  }

  /** Whether the power light on the board shines. */
  get power() {
    return this.#isOn;
  }

  set power(isOn: boolean) {
    this.#isOn = isOn;
    const light = this.shadowRoot?.getElementById('power');
    light?.setAttribute('fill', isOn ? POWER_ON : POWER_OFF);
    light?.setAttribute('style', isOn ? `filter: drop-shadow(0 0 3px ${POWER_ON})` : '');
  }
}

customElements.define('protopad-raspberry-pi', RaspberryPiElement);
