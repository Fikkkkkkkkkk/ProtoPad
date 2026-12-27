import type { Device, DeviceIo, LcdState } from './devices';

export interface LcdSize {
  columns: number;
  rows: number;
}
export const LCD_1602: LcdSize = { columns: 16, rows: 2 };
export const LCD_2004: LcdSize = { columns: 20, rows: 4 };

/** The controller has two lines in memory. Displays with four rows show the rest of each further down. */
const LCD_LINES = 2;
/** The memory holds more characters per line than are visible, for scrolling. */
const LCD_LINE = 40;
const LCD_SECOND_LINE = 0x40;
const SPACE = 0x20;
const DATA_PINS = ['D0', 'D1', 'D2', 'D3', 'D4', 'D5', 'D6', 'D7'];

/** The HD44780 controller of character displays. It is always ready, unlike a real one. */
export function createLcd({ columns, rows } = LCD_1602) {
  const text = new Uint8Array(0x80).fill(SPACE);
  const custom = new Uint8Array(64);
  let address = 0;
  let writesCustom = false;
  let isFourBit = false;
  let firstHalf: number | null = null;
  let step = 1;
  let shiftsOnWrite = false;
  let shift = 0;
  let on = false;
  let cursor = false;
  let blink = false;
  let wasEnabled = false;

  const scroll = (by: number) => {
    shift = (shift + by + LCD_LINE) % LCD_LINE;
  };
  const advance = (by: number) => {
    if (writesCustom) {
      address = (address + by) & 0x3f;
      return;
    }
    const line = address >= LCD_SECOND_LINE ? 1 : 0;
    const total = LCD_LINE * LCD_LINES;
    const position = (line * LCD_LINE + (address % LCD_SECOND_LINE) + by + total) % total;
    address = Math.floor(position / LCD_LINE) * LCD_SECOND_LINE + (position % LCD_LINE);
  };

  const write = (value: number) => {
    if (writesCustom) custom[address] = value & 0x1f;
    else text[address] = value;
    advance(step);
    if (shiftsOnWrite && !writesCustom) scroll(step);
  };

  // The highest bit that is set says which command it is.
  const command = (value: number) => {
    if (value & 0x80) {
      address = value & 0x7f;
      writesCustom = false;
    } else if (value & 0x40) {
      address = value & 0x3f;
      writesCustom = true;
    } else if (value & 0x20) {
      isFourBit = (value & 0x10) === 0;
    } else if (value & 0x10) {
      const by = value & 0x04 ? 1 : -1;
      if (value & 0x08) scroll(-by);
      else advance(by);
    } else if (value & 0x08) {
      on = (value & 0x04) !== 0;
      cursor = (value & 0x02) !== 0;
      blink = (value & 0x01) !== 0;
    } else if (value & 0x04) {
      step = value & 0x02 ? 1 : -1;
      shiftsOnWrite = (value & 0x01) !== 0;
    } else if (value !== 0) {
      if (value === 1) {
        text.fill(SPACE);
        step = 1;
      }
      address = 0;
      shift = 0;
      writesCustom = false;
    }
  };

  return {
    update: (isHigh: (pin: string) => boolean) => {
      const enabled = isHigh('E');
      const latches = wasEnabled && !enabled;
      wasEnabled = enabled;
      if (!latches || isHigh('RW')) return;
      const data = DATA_PINS.reduce((sum, pin, bit) => sum + (isHigh(pin) ? 1 << bit : 0), 0);
      let value = data;
      if (isFourBit) {
        if (firstHalf === null) {
          firstHalf = data & 0xf0;
          return;
        }
        value = firstHalf | (data >> 4);
        firstHalf = null;
      }
      if (isHigh('RS')) write(value);
      else command(value);
    },
    read: (isPowered: DeviceIo['isPowered']): LcdState => {
      const characters: number[] = [];
      for (let row = 0; row < rows; row++) {
        const from = row < LCD_LINES ? 0 : columns;
        for (let column = 0; column < columns; column++) {
          const at = (row % LCD_LINES) * LCD_SECOND_LINE + ((from + column + shift) % LCD_LINE);
          characters.push(text[at] ?? SPACE);
        }
      }
      const position = writesCustom ? 0 : address;
      const line = position >= LCD_SECOND_LINE ? 1 : 0;
      const inLine = ((position % LCD_SECOND_LINE) - shift + LCD_LINE) % LCD_LINE;
      const isBelow = rows > LCD_LINES && inLine >= columns;
      return {
        kind: 'lcd1602',
        on: on && isPowered('VDD', 'VSS'),
        characters,
        custom: [...custom],
        cursor,
        blink,
        cursorX: isBelow ? inLine - columns : inLine,
        cursorY: isBelow ? line + LCD_LINES : line,
      };
    },
  };
}

/** Bits of the PCF8574 on an LCD's I2C adapter, which holds the pins of the display. */
const ADAPTER_PINS: Record<string, number> = {
  RS: 0x01,
  RW: 0x02,
  E: 0x04,
  D4: 0x10,
  D5: 0x20,
  D6: 0x40,
  D7: 0x80,
};
const ADAPTER_BACKLIGHT = 0x08;

/** The same display behind an adapter, which sets its pins to each byte that it receives. */
export function createI2cLcd({ isPowered }: DeviceIo, size?: LcdSize): Device {
  const lcd = createLcd(size);
  let pins = 0;
  let backlight = true;
  return {
    i2c: {
      address: 0x27,
      sda: 'SDA',
      scl: 'SCL',
      isOn: () => isPowered('VCC', 'GND'),
      start: () => {},
      write: (byte) => {
        pins = byte;
        backlight = (byte & ADAPTER_BACKLIGHT) !== 0;
        lcd.update((pin) => (pins & (ADAPTER_PINS[pin] ?? 0)) !== 0);
      },
      // The data pins stay low, which says that the display is ready.
      read: () => pins & 0x0f,
    },
    update: () => {},
    read: () => {
      const hasPower = isPowered('VCC', 'GND');
      return { ...lcd.read(() => hasPower), backlight: hasPower && backlight };
    },
  };
}

const OLED_WIDTH = 128;
const OLED_HEIGHT = 64;
const OLED_PAGES = OLED_HEIGHT / 8;

/** How many bytes follow a command of the SSD1306. The others have none. */
const OLED_ARGUMENTS: Record<number, number> = {
  32: 1,
  33: 2,
  34: 2,
  38: 6,
  39: 6,
  41: 5,
  42: 5,
  129: 1,
  141: 1,
  163: 2,
  168: 1,
  211: 1,
  213: 1,
  217: 1,
  218: 1,
  219: 1,
};

/** The SSD1306 controller of OLED displays, without its scrolling effects. */
export function createOled({ isPowered }: DeviceIo): Device {
  /** Each byte is a column of eight pixels, with the top one in the lowest bit. */
  const memory = new Uint8Array(OLED_WIDTH * OLED_PAGES);
  let isOn = false;
  let hasCharge = false;
  let isInverted = false;
  let isAllLit = false;
  let contrast = 0x7f;
  let mode = 2;
  let columns: [number, number] = [0, OLED_WIDTH - 1];
  let pages: [number, number] = [0, OLED_PAGES - 1];
  let column = 0;
  let page = 0;
  let startLine = 0;
  let offset = 0;
  let lastRow = OLED_HEIGHT - 1;
  let isMirroredX = false;
  let isMirroredY = false;

  let expectsControl = true;
  let isSingle = false;
  let isData = false;
  /** A command that still waits for its other bytes, also in a next transfer. */
  let command: number[] = [];

  const run = ([code = 0, first = 0, second = 0]: number[]) => {
    if (code < 0x10) column = (column & 0xf0) | code;
    else if (code < 0x20) column = (column & 0x0f) | ((code & 0x07) << 4);
    else if (code === 0x20) mode = first & 3;
    else if (code === 0x21) {
      columns = [first & 0x7f, second & 0x7f];
      column = columns[0];
    } else if (code === 0x22) {
      pages = [first & 7, second & 7];
      page = pages[0];
    } else if (code >= 0x40 && code < 0x80) startLine = code & 0x3f;
    else if (code === 0x81) contrast = first;
    else if (code === 0x8d) hasCharge = (first & 0x04) !== 0;
    else if (code === 0xa0 || code === 0xa1) isMirroredX = code === 0xa1;
    else if (code === 0xa4 || code === 0xa5) isAllLit = code === 0xa5;
    else if (code === 0xa6 || code === 0xa7) isInverted = code === 0xa7;
    else if (code === 0xa8) lastRow = first & 0x3f;
    else if (code === 0xae || code === 0xaf) isOn = code === 0xaf;
    else if (code >= 0xb0 && code < 0xb8) page = code & 7;
    else if (code >= 0xc0 && code < 0xd0) isMirroredY = (code & 0x08) !== 0;
    else if (code === 0xd3) offset = first & 0x3f;
  };

  const nextColumn = () => {
    const isLast = column === columns[1];
    column = isLast ? columns[0] : (column + 1) % OLED_WIDTH;
    return isLast;
  };
  const nextPage = () => {
    const isLast = page === pages[1];
    page = isLast ? pages[0] : (page + 1) % OLED_PAGES;
    return isLast;
  };
  const draw = (byte: number) => {
    memory[page * OLED_WIDTH + column] = byte;
    if (mode === 0) {
      if (nextColumn()) nextPage();
    } else if (mode === 1) {
      if (nextPage()) nextColumn();
    } else column = (column + 1) % OLED_WIDTH;
  };

  /** What the glass shows, in the layout of the memory. Modules are mounted with both axes mirrored. */
  const picture = () => {
    const shown = new Uint8Array(memory.length);
    for (let y = 0; y < OLED_HEIGHT; y++) {
      const row = isMirroredY ? y : OLED_HEIGHT - 1 - y;
      if (row > lastRow) continue;
      const line = (row + startLine + offset) % OLED_HEIGHT;
      for (let x = 0; x < OLED_WIDTH; x++) {
        const from = (line >> 3) * OLED_WIDTH + (isMirroredX ? x : OLED_WIDTH - 1 - x);
        const isStored = (((memory[from] ?? 0) >> (line & 7)) & 1) === 1;
        const to = (y >> 3) * OLED_WIDTH + x;
        if ((isStored || isAllLit) !== isInverted) shown[to] = (shown[to] ?? 0) | (1 << (y & 7));
      }
    }
    return btoa(String.fromCharCode(...shown));
  };

  const hasPower = () => isPowered('VIN', 'GND') || isPowered('3V3', 'GND');
  let drawn: string | null = null;
  return {
    i2c: {
      address: 0x3c,
      sda: 'DATA',
      scl: 'CLK',
      isOn: hasPower,
      start: () => {
        expectsControl = true;
      },
      write: (byte) => {
        if (expectsControl) {
          isSingle = (byte & 0x80) !== 0;
          isData = (byte & 0x40) !== 0;
          expectsControl = false;
          return;
        }
        expectsControl = isSingle;
        drawn = null;
        if (isData) {
          draw(byte);
          return;
        }
        command.push(byte);
        const [code = 0] = command;
        if (command.length <= (OLED_ARGUMENTS[code] ?? 0)) return;
        run(command);
        command = [];
      },
      read: () => (isOn ? 0 : 0x40),
    },
    update: () => {},
    read: () => {
      if (!isOn || !hasCharge || !hasPower()) return { kind: 'ssd1306', pixels: null, contrast };
      drawn ??= picture();
      return { kind: 'ssd1306', pixels: drawn, contrast };
    },
  };
}
