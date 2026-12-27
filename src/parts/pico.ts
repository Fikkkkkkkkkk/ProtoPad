import type { ElementPin } from '@wokwi/elements';
import { PITCH } from './breadboard';

/** Pin names from the USB socket down, as printed on the board. */
const LEFT = [
  ...['GP0', 'GP1', 'GND.1', 'GP2', 'GP3', 'GP4', 'GP5', 'GND.2', 'GP6', 'GP7'],
  ...['GP8', 'GP9', 'GND.3', 'GP10', 'GP11', 'GP12', 'GP13', 'GND.4', 'GP14', 'GP15'],
];
const RIGHT = [
  ...['VBUS', 'VSYS', 'GND.5', '3V3_EN', '3V3', 'ADC_VREF', 'GP28', 'AGND', 'GP27', 'GP26'],
  ...['RUN', 'GP22', 'GND.6', 'GP21', 'GP20', 'GP19', 'GP18', 'GND.7', 'GP17', 'GP16'],
];
/** The rows are 7 holes apart, so that the board fits across the middle of a breadboard. */
const ROW_DISTANCE = 7 * PITCH;
/** A real Pico is 21 by 51 mm. */
const WIDTH = 79.4;
const HEIGHT = 192.8;
const LEFT_X = (WIDTH - ROW_DISTANCE) / 2;
const TOP_Y = (HEIGHT - (LEFT.length - 1) * PITCH) / 2;

const pinsAt = (x: number, names: string[]): ElementPin[] =>
  names.map((name, i) => ({ name, x, y: TOP_Y + i * PITCH, signals: [] }));

const PINS = [...pinsAt(LEFT_X, LEFT), ...pinsAt(LEFT_X + ROW_DISTANCE, RIGHT)];
const LED_OFF = '#dfe8dc';
const LED_ON = '#4bff4b';

/** Short enough to fit beside the pin. */
const labelOf = (name: string) =>
  name
    .replace(/\.\d+$/, '')
    .replace(/^GP/, '')
    .replace('3V3_EN', 'EN')
    .replace('ADC_', '');

function draw() {
  const pads = PINS.map(({ name, x, y }) => {
    const isLeft = x < WIDTH / 2;
    const isGround = name.startsWith('GND') || name === 'AGND';
    const edge = isLeft ? 0 : x;
    return `
      <rect x="${edge}" y="${y - 3}" width="${LEFT_X}" height="6" fill="#d9b44a" />
      <circle cx="${x}" cy="${y}" r="3.6" fill="#d9b44a" stroke="${isGround ? '#24292f' : '#a8842a'}" />
      <circle cx="${x}" cy="${y}" r="1.8" fill="#3a3a2a" />
      <text x="${isLeft ? x + 5.5 : x - 5.5}" y="${y}" text-anchor="${isLeft ? 'start' : 'end'}">${labelOf(name)}</text>`;
  });
  return `
    <svg width="${WIDTH}" height="${HEIGHT}" viewBox="0 0 ${WIDTH} ${HEIGHT}" style="display: block; overflow: visible">
      <rect width="${WIDTH}" height="${HEIGHT}" rx="4" fill="#0f7a3d" stroke="#0a5c2d" />
      <rect x="${WIDTH / 2 - 10}" y="-5" width="20" height="21" rx="2" fill="#c9ced4" stroke="#8b949e" />
      <rect x="${WIDTH / 2 - 7}" y="42" width="14" height="19" rx="3" fill="#e6e9ec" stroke="#8b949e" />
      <circle cx="${WIDTH / 2}" cy="51.5" r="4.5" fill="#fff" stroke="#b1bac4" />
      <rect x="${WIDTH / 2 - 13}" y="82" width="26" height="26" rx="1" fill="#24292f" />
      <g fill="#e8f5ec" font-family="sans-serif" font-size="6" dominant-baseline="middle">
        ${pads.join('')}
        <text x="${WIDTH / 2}" y="95" text-anchor="middle" fill="#b1bac4" font-size="5.5">RP2040</text>
        <text x="${WIDTH / 2}" y="145" text-anchor="middle" font-size="8" font-weight="bold"
          transform="rotate(90 ${WIDTH / 2} 145)">Raspberry Pi Pico</text>
      </g>
      <rect id="led" x="36" y="25" width="7" height="4.5" rx="1" fill="${LED_OFF}" stroke="#7d8f7d" stroke-width="0.5" />
    </svg>`;
}

/** Wokwi's elements do not include a Pico, so this follows their shape. */
class PicoElement extends HTMLElement {
  readonly pinInfo = PINS;
  #isLit = false;

  constructor() {
    super();
    this.attachShadow({ mode: 'open' }).innerHTML = draw();
  }

  /** Whether the LED on the board shines. */
  get led() {
    return this.#isLit;
  }

  set led(isLit: boolean) {
    this.#isLit = isLit;
    const led = this.shadowRoot?.getElementById('led');
    led?.setAttribute('fill', isLit ? LED_ON : LED_OFF);
    led?.setAttribute('style', isLit ? `filter: drop-shadow(0 0 3px ${LED_ON})` : '');
  }
}

customElements.define('protopad-pico', PicoElement);
