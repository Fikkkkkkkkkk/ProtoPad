import featherEsp32Art from '../../components/adafruit-feather-esp32-v2/visual.svg?raw';
import featherRp2040Art from '../../components/adafruit-feather-rp2040/visual.svg?raw';
import metroMiniArt from '../../components/adafruit-metro-mini/visual.svg?raw';
import unoArt from '../../components/arduino-uno/visual.svg?raw';
import dcMotorArt from '../../components/dc-motor/visual.svg?raw';
import breadboardArt from '../../components/half-breadboard/visual.svg?raw';
import ledArt from '../../components/led-5mm/visual.svg?raw';
import motorDriverArt from '../../components/motor-driver-l293d/visual.svg?raw';
import transistorArt from '../../components/npn-transistor/visual.svg?raw';
import raspberryPiArt from '../../components/raspberry-pi-4b/visual.svg?raw';
import picoArt from '../../components/raspberry-pi-pico/visual.svg?raw';
import raspberryPiZeroArt from '../../components/raspberry-pi-zero/visual.svg?raw';
import diodeArt from '../../components/rectifier-diode/visual.svg?raw';
import reedSwitchArt from '../../components/reed-switch/visual.svg?raw';
import shiftRegisterArt from '../../components/shift-register-74hc595/visual.svg?raw';
import soilSensorArt from '../../components/soil-moisture-sensor/visual.svg?raw';
import pushbuttonArt from '../../components/tactile-pushbutton/visual.svg?raw';
import tmp36Art from '../../components/tmp36/visual.svg?raw';
import { COMPONENTS, type ComponentDefinition, type ComponentId, tagOf } from './components';
import { GRID } from './grid';

const ART: Record<ComponentId, string> = {
  'rectifier-diode': diodeArt,
  'dc-motor': dcMotorArt,
  'motor-driver-l293d': motorDriverArt,
  'npn-transistor': transistorArt,
  'adafruit-feather-esp32-v2': featherEsp32Art,
  'adafruit-feather-rp2040': featherRp2040Art,
  'adafruit-metro-mini': metroMiniArt,
  'raspberry-pi-zero': raspberryPiZeroArt,
  'reed-switch': reedSwitchArt,
  'shift-register-74hc595': shiftRegisterArt,
  'soil-moisture-sensor': soilSensorArt,
  tmp36: tmp36Art,
  'arduino-uno': unoArt,
  'half-breadboard': breadboardArt,
  'led-5mm': ledArt,
  'raspberry-pi-4b': raspberryPiArt,
  'raspberry-pi-pico': picoArt,
  'tactile-pushbutton': pushbuttonArt,
};

const STYLE = `
  :host { display: block }
  svg { display: block; overflow: visible }
  text { user-select: none }
  .lamp { opacity: 0 }
  .halo { opacity: 0; filter: blur(5px); pointer-events: none }
  .glint, .speed { display: none }
  :host([data-turning]) :is(.glint, .speed) { display: inline }
  .glint { fill: #fff; opacity: 0.85; animation: turn linear infinite }
  .speed { fill: var(--text); font: 10px 'JetBrains Mono', monospace; text-anchor: middle }
  @keyframes turn { to { transform: translateY(var(--travel)) } }
  @media (prefers-reduced-motion: reduce) { .glint { animation: none } }
  [data-part="cap"] { cursor: pointer; transform-box: fill-box; transform-origin: center }
  :host([data-pressed]) [data-part="cap"] { transform: scale(0.9); filter: brightness(0.75) }
`;

/** Height of the light that moves over a turning shaft, in steps of the grid. */
const GLINT = 0.14;
/** Seconds between two of them at full speed, which is slower than a real motor, so that eyes can follow. */
const FASTEST_TURN = 0.4;

/** The changing lights, on top of the drawing. */
function lightsOf({ lamps = [], light, shaft, size }: ComponentDefinition) {
  const drawn = lamps.map(
    ({ pin, x, y, width, height, color }) =>
      `<rect class="lamp" data-pin-lamp="${pin}" x="${x * GRID}" y="${y * GRID}" width="${width * GRID}" height="${height * GRID}" fill="${color}" style="filter: drop-shadow(0 0 2px ${color})" />`,
  );
  if (shaft) {
    const { x, y, width, height } = shaft;
    const travel = (height - GLINT) * GRID;
    drawn.push(
      `<rect class="glint" x="${x * GRID}" y="${y * GRID}" width="${width * GRID}" height="${GLINT * GRID}" style="--travel: ${travel}px" />`,
      `<text class="speed" x="${(size.width / 2) * GRID}" y="${size.height * GRID + 10}" />`,
    );
  }
  if (light) {
    drawn.push(
      `<circle class="halo" cx="${light.x * GRID}" cy="${light.y * GRID}" r="${light.radius * GRID}" fill="var(--tint)" />`,
    );
  }
  return drawn.join('');
}

/** Draws a component from its files. It has the shape of Wokwi's elements, so both work the same. */
function createElementClass(id: ComponentId) {
  const definition: ComponentDefinition = COMPONENTS[id];
  const { pins, electrical, tints = {} } = definition;

  return class extends HTMLElement {
    static observedAttributes = ['color'];

    readonly pinInfo = pins.map(({ name, x, y }) => ({
      name,
      x: x * GRID,
      y: y * GRID,
      signals: [],
    }));
    readonly #root = this.attachShadow({ mode: 'open' });
    #brightness = 0;
    #lamps: Record<string, number> = {};
    #pressed = false;
    #speed = 0;

    constructor() {
      super();
      const art = ART[id].replace('</svg>', `${lightsOf(definition)}</svg>`);
      this.#root.innerHTML = `<style>${STYLE}</style>${art}`;
      this.#root.querySelector('[data-part="cap"]')?.addEventListener('mousedown', this.#press);
      this.brightness = 0;
    }

    attributeChangedCallback(_: string, __: string | null, color: string | null) {
      const tint = color === null ? undefined : tints[color];
      if (tint) this.#root.querySelector('svg')?.style.setProperty('--tint', tint);
    }

    get color() {
      return this.getAttribute('color');
    }

    set color(color: string | null) {
      if (color === null) this.removeAttribute('color');
      else this.setAttribute('color', color);
    }

    /** How strongly an LED shines, 0 to 1. */
    get brightness() {
      return this.#brightness;
    }

    set brightness(brightness: number) {
      this.#brightness = brightness;
      if (electrical.model !== 'led') return;
      // Even a dim LED is clearly on.
      const shown = brightness > 0 ? 0.35 + 0.65 * brightness : 0;
      const art = this.#root.querySelector<SVGElement>('svg > g');
      const halo = this.#root.querySelector<SVGElement>('.halo');
      if (art)
        art.style.filter = `brightness(${0.7 + 0.65 * shown}) saturate(${0.75 + 0.5 * shown})`;
      if (halo) halo.style.opacity = String(0.6 * shown);
    }

    /** How fast a motor turns, from -1 to 1. */
    get speed() {
      return this.#speed;
    }

    set speed(speed: number) {
      const percent = Math.round(speed * 100);
      if (percent === Math.round(this.#speed * 100)) return;
      this.#speed = speed;
      this.toggleAttribute('data-turning', percent !== 0);
      const label = this.#root.querySelector('.speed');
      if (label) label.textContent = `${percent > 0 ? '↻' : '↺'} ${Math.abs(percent)} %`;
      const glint = this.#root.querySelector<SVGElement>('.glint');
      if (!glint || percent === 0) return;
      glint.style.animationDuration = `${FASTEST_TURN / Math.abs(speed)}s`;
      glint.style.animationDirection = speed > 0 ? 'normal' : 'reverse';
    }

    get value() {
      return this.#brightness > 0;
    }

    /** The level at the pin of each lamp, by pin. */
    get lamps() {
      return this.#lamps;
    }

    set lamps(levels: Record<string, number>) {
      this.#lamps = levels;
      for (const [pin, level] of Object.entries(levels)) {
        const lamp = this.#root.querySelector<SVGElement>(`[data-pin-lamp="${pin}"]`);
        if (lamp) lamp.style.opacity = String(level);
      }
    }

    get pressed() {
      return this.#pressed;
    }

    #press = (e: Event) => {
      if (e instanceof MouseEvent && e.button !== 0) return;
      this.#setPressed(true);
      window.addEventListener('mouseup', () => this.#setPressed(false), { once: true });
    };

    #setPressed(pressed: boolean) {
      this.#pressed = pressed;
      this.toggleAttribute('data-pressed', pressed);
      this.dispatchEvent(new Event(pressed ? 'button-press' : 'button-release'));
    }
  };
}

for (const id of Object.keys(COMPONENTS) as ComponentId[]) {
  customElements.define(tagOf(id), createElementClass(id));
}
