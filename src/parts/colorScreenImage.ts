import { SCREEN_HEIGHT, SCREEN_WIDTH } from '../sim/colorScreen';
import type { DeviceState } from '../sim/devices';

const OPAQUE = 0xff;
/** The canvas is drawn for every signal, so a picture that is already there stays. */
const drawn = new WeakMap<HTMLCanvasElement, string>();

/** The picture of a color screen: rows of RGB565, with the lower byte of each pixel first. */
function toImage(pixels: string) {
  const image = new ImageData(SCREEN_WIDTH, SCREEN_HEIGHT);
  const bytes = atob(pixels);
  const { data } = image;
  for (let i = 0; i < SCREEN_WIDTH * SCREEN_HEIGHT; i++) {
    const color = bytes.charCodeAt(2 * i) | (bytes.charCodeAt(2 * i + 1) << 8);
    data[4 * i] = ((color >> 11) * 255) / 31;
    data[4 * i + 1] = (((color >> 5) & 0x3f) * 255) / 63;
    data[4 * i + 2] = ((color & 0x1f) * 255) / 31;
    data[4 * i + 3] = OPAQUE;
  }
  return image;
}

/** Shows on Wokwi's screen what the program has drawn. */
export async function drawColorScreen(element: HTMLElement, device?: DeviceState) {
  // Its canvas does not exist before it has drawn itself for the first time.
  await Reflect.get(element, 'updateComplete');
  const canvas: unknown = Reflect.get(element, 'canvas');
  if (!(canvas instanceof HTMLCanvasElement)) return;
  const state = device?.kind === 'ili9341' ? device : null;
  // Like the real one, it is white while its light is on but no program uses it.
  const picture = state?.isLit ? (state.pixels ?? 'white') : 'dark';
  if (drawn.get(canvas) === picture) return;
  drawn.set(canvas, picture);
  const context = canvas.getContext('2d');
  if (!context) return;
  if (state?.isLit && state.pixels !== null) {
    context.putImageData(toImage(state.pixels), 0, 0);
    return;
  }
  context.clearRect(0, 0, SCREEN_WIDTH, SCREEN_HEIGHT);
  if (!state?.isLit) return;
  context.fillStyle = '#e8eef2';
  context.fillRect(0, 0, SCREEN_WIDTH, SCREEN_HEIGHT);
}
