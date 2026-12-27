import type { OledState } from '../sim/devices';

const WIDTH = 128;
const HEIGHT = 64;
/** How bright the display is at its lowest contrast. */
const DIMMEST = 0.35;

/** The canvas is drawn for every signal, so an image is made only once. */
const images = new WeakMap<OledState, ImageData>();
let dark: ImageData | null = null;

/** The picture on an OLED display. Pixels that are off are transparent. */
export function oledImage(state: OledState | null): ImageData {
  if (state === null || state.pixels === null) {
    dark ??= new ImageData(WIDTH, HEIGHT);
    return dark;
  }
  const known = images.get(state);
  if (known) return known;
  const image = new ImageData(WIDTH, HEIGHT);
  const columns = atob(state.pixels);
  const alpha = Math.round(255 * (DIMMEST + ((1 - DIMMEST) * state.contrast) / 255));
  for (let y = 0; y < HEIGHT; y++) {
    for (let x = 0; x < WIDTH; x++) {
      const isLit = (columns.charCodeAt((y >> 3) * WIDTH + x) >> (y & 7)) & 1;
      if (isLit) image.data.set([255, 255, 255, alpha], (y * WIDTH + x) * 4);
    }
  }
  images.set(state, image);
  return image;
}
