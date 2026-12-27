import type { ColorScreenState, Device, DeviceIo } from './devices';

export const SCREEN_WIDTH = 240;
export const SCREEN_HEIGHT = 320;
const PIXELS = SCREEN_WIDTH * SCREEN_HEIGHT;

const RESET = 0x01;
const SLEEP = 0x10;
const WAKE = 0x11;
const NOT_INVERTED = 0x20;
const INVERTED = 0x21;
const OFF = 0x28;
const ON = 0x29;
const COLUMNS = 0x2a;
const ROWS = 0x2b;
const WRITE = 0x2c;
const SCROLL_AREA = 0x33;
const ORIENTATION = 0x36;
const SCROLL_START = 0x37;
const PIXEL_FORMAT = 0x3a;
const WRITE_ON = 0x3c;
const READ_POWER = 0x0a;
const READ_ORIENTATION = 0x0b;
const READ_FORMAT = 0x0c;
const READ_SELF_TEST = 0x0f;

/** Bits of the orientation. */
const FLIP_Y = 0x80;
const FLIP_X = 0x40;
const SWAP = 0x20;
const BLUE_FIRST = 0x08;
const BITS_18 = 0x66;
const BITS_16 = 0x55;

/** How often to send the picture at most, in microseconds. */
const FRAME = 50_000;
/** The backlight counts as on for this long after it was high, so that dimming it does not flicker. */
const AFTERGLOW = 25_000;
/** `String.fromCharCode` takes a limited number of arguments. */
const CHUNK = 8192;

function toBase64(pixels: Uint16Array) {
  const bytes = new Uint8Array(pixels.buffer);
  let text = '';
  for (let i = 0; i < bytes.length; i += CHUNK) {
    text += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return btoa(text);
}

/** An ILI9341, a color screen of 240 by 320 pixels that takes commands and pixels over SPI. */
export function createColorScreen({ isLow, isPowered }: DeviceIo): Device {
  /** As the panel shows it with its connector at the bottom, in RGB565. */
  const memory = new Uint16Array(PIXELS);
  let isAwake = false;
  let isOn = false;
  let isInverted = false;
  let orientation = 0;
  let format = BITS_18;
  let left = 0;
  let right = SCREEN_WIDTH - 1;
  let top = 0;
  let bottom = SCREEN_HEIGHT - 1;
  let scrollTop = 0;
  let scrollHeight = SCREEN_HEIGHT;
  let scrollStart = 0;

  let command = 0;
  let data: number[] = [];
  let column = 0;
  let row = 0;
  /** The bytes of a pixel that have arrived. */
  let pixel = 0;
  let pixelBytes = 0;

  let isData = false;
  let isChanged = true;
  let sent: ColorScreenState = { kind: 'ili9341', isLit: false, pixels: null };
  let sentAt = Number.NEGATIVE_INFINITY;
  let isBacklit = false;
  let litAt = Number.NEGATIVE_INFINITY;

  const reset = () => {
    isAwake = false;
    isOn = false;
    isInverted = false;
    orientation = 0;
    format = BITS_18;
    left = 0;
    right = SCREEN_WIDTH - 1;
    top = 0;
    bottom = SCREEN_HEIGHT - 1;
    scrollTop = 0;
    scrollHeight = SCREEN_HEIGHT;
    scrollStart = 0;
    command = 0;
    isChanged = true;
  };

  /** Stores a pixel and moves on to the next one in the window that the program has set. */
  const store = (color: number) => {
    let x = orientation & SWAP ? row : column;
    let y = orientation & SWAP ? column : row;
    // The panel's own first column is on the right.
    if (!(orientation & FLIP_X)) x = SCREEN_WIDTH - 1 - x;
    if (orientation & FLIP_Y) y = SCREEN_HEIGHT - 1 - y;
    if (x >= 0 && x < SCREEN_WIDTH && y >= 0 && y < SCREEN_HEIGHT) {
      memory[y * SCREEN_WIDTH + x] =
        orientation & BLUE_FIRST
          ? color
          : ((color & 0x1f) << 11) | (color & 0x07e0) | ((color >> 11) & 0x1f);
      isChanged = true;
    }
    if (column < right) column++;
    else {
      column = left;
      row = row < bottom ? row + 1 : top;
    }
  };

  const receivePixel = (byte: number) => {
    pixel = (pixel << 8) | byte;
    pixelBytes++;
    if (pixelBytes < (format === BITS_16 ? 2 : 3)) return;
    store(
      format === BITS_16
        ? pixel & 0xffff
        : ((pixel >> 8) & 0xf800) | ((pixel >> 5) & 0x07e0) | ((pixel >> 3) & 0x1f),
    );
    pixel = 0;
    pixelBytes = 0;
  };

  const receiveCommand = (byte: number) => {
    command = byte;
    data = [];
    pixel = 0;
    pixelBytes = 0;
    if (byte === WRITE) {
      column = left;
      row = top;
    } else if (byte === RESET) reset();
    else if (byte === WAKE || byte === SLEEP) isAwake = byte === WAKE;
    else if (byte === ON || byte === OFF) isOn = byte === ON;
    else if (byte === INVERTED || byte === NOT_INVERTED) isInverted = byte === INVERTED;
    else return;
    isChanged = true;
  };

  const receiveData = (byte: number) => {
    data.push(byte);
    const [a = 0, b = 0, c = 0, d = 0] = data;
    if (command === ORIENTATION && data.length === 1) orientation = a;
    else if (command === PIXEL_FORMAT && data.length === 1) format = a;
    else if (command === SCROLL_START && data.length === 2) {
      scrollStart = (a << 8) | b;
      isChanged = true;
    } else if (data.length !== 4) return;
    else if (command === COLUMNS) {
      left = (a << 8) | b;
      right = (c << 8) | d;
    } else if (command === ROWS) {
      top = (a << 8) | b;
      bottom = (c << 8) | d;
    } else if (command === SCROLL_AREA) {
      scrollTop = (a << 8) | b;
      scrollHeight = (c << 8) | d;
      isChanged = true;
    }
  };

  /** What the program reads after a command that asks for something. */
  const answer = () => {
    if (command === READ_POWER) return 0x08 | (isAwake ? 0x90 : 0) | (isOn ? 0x04 : 0);
    if (command === READ_ORIENTATION) return orientation;
    if (command === READ_FORMAT) return format & 0x07;
    return command === READ_SELF_TEST ? 0xc0 : 0;
  };

  const picture = () => {
    const isScrolled = scrollStart !== scrollTop && scrollHeight > 0;
    if (!isScrolled && !isInverted) return toBase64(memory);
    const shown = new Uint16Array(memory);
    if (isScrolled) {
      const end = Math.min(SCREEN_HEIGHT, scrollTop + scrollHeight);
      for (let y = scrollTop; y < end; y++) {
        const offset = y - scrollTop + scrollStart - scrollTop;
        const from = scrollTop + (((offset % scrollHeight) + scrollHeight) % scrollHeight);
        const line = memory.subarray(from * SCREEN_WIDTH, (from + 1) * SCREEN_WIDTH);
        shown.set(line, y * SCREEN_WIDTH);
      }
    }
    if (isInverted) for (let i = 0; i < PIXELS; i++) shown[i] = ~(shown[i] ?? 0);
    return toBase64(shown);
  };

  return {
    spi: {
      sck: 'SCK',
      mosi: 'MOSI',
      miso: 'MISO',
      cs: 'CS',
      isOn: () => isPowered('VCC', 'GND'),
      transfer: (byte) => {
        if (!isData) {
          receiveCommand(byte);
          return 0;
        }
        if (command === WRITE || command === WRITE_ON) receivePixel(byte);
        else receiveData(byte);
        return answer();
      },
    },
    update: (isHigh, at) => {
      isData = isHigh('D/C');
      if (isLow('RST')) reset();
      const backlit = isHigh('LED');
      if (isBacklit && !backlit) litAt = at;
      isBacklit = backlit;
    },
    onRewire: () => {
      if (!isPowered('VCC', 'GND')) reset();
    },
    read: (isPowered, at) => {
      const isLit = isPowered('LED', 'GND') || at - litAt < AFTERGLOW;
      const canSend = isChanged && at - sentAt >= FRAME;
      if (!canSend && isLit === sent.isLit) return sent;
      const pixels = canSend ? (isAwake && isOn ? picture() : null) : sent.pixels;
      if (canSend) {
        isChanged = false;
        sentAt = at;
      }
      sent = { kind: 'ili9341', isLit, pixels };
      return sent;
    },
  };
}
