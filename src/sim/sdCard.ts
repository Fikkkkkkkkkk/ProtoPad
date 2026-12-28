import type { Device, DeviceIo } from './devices';
import {
  CARD_SECTORS,
  decodeSector,
  encodeSector,
  formatCard,
  SECTOR_SIZE,
  type Sectors,
} from './fat';

const COMMAND_LENGTH = 6;
/** Before a block of data, from either side. */
const START_BLOCK = 0xfe;
/** Before each of several blocks that the program writes, and after the last one. */
const START_NEXT = 0xfc;
const STOP_WRITING = 0xfd;
const ACCEPTED = 0x05;
const BUSY = 0x00;
const NOTHING = 0xff;

/** Bits of the answer to every command. */
const IDLE = 0x01;
const ILLEGAL = 0x04;
const BAD_ADDRESS = 0x20;
const BAD_PARAMETER = 0x40;

/** Voltages from 2.7V to 3.6V. The highest bit tells that it has started. */
const VOLTAGES = 0x00ff8000;
const HAS_STARTED = 0x80000000;

const EMPTY = new Uint8Array(SECTOR_SIZE);

function crc16(bytes: ArrayLike<number>) {
  let crc = 0;
  for (let i = 0; i < bytes.length; i++) {
    crc ^= (bytes[i] ?? 0) << 8;
    for (let bit = 0; bit < 8; bit++) crc = crc & 0x8000 ? (crc << 1) ^ 0x1021 : crc << 1;
  }
  return crc & 0xffff;
}

/** Fills a register of 128 bits from its fields, each with its lowest bit, and adds the checksum. */
function register(fields: [lowest: number, value: number][]) {
  const value = fields.reduce(
    (sum, [lowest, field]) => sum | (BigInt(field) << BigInt(lowest)),
    0n,
  );
  const bytes = Array.from({ length: 16 }, (_, i) =>
    Number((value >> BigInt(120 - 8 * i)) & 0xffn),
  );
  let crc = 0;
  for (const byte of bytes.slice(0, 15)) {
    for (let bit = 7; bit >= 0; bit--) {
      const isSet = ((crc >> 6) ^ (byte >> bit)) & 1;
      crc = ((crc << 1) & 0x7f) ^ (isSet ? 0x09 : 0);
    }
  }
  bytes[15] = (crc << 1) | 1;
  return bytes;
}

/** What the card can do, and its size: 2048 times 32 blocks of 512 bytes. */
const CARD_DATA = register([
  [112, 0x26],
  [96, 0x32],
  [84, 0x5b5],
  [80, 9],
  [62, CARD_SECTORS / 32 - 1],
  [47, 3],
  [46, 1],
  [39, 0x7f],
  [22, 9],
]);
/** Who made it. The name is "PROTO". */
const CARD_ID = register([
  [120, 0x7f],
  ...[...'PROTO'].map((c, i): [number, number] => [96 - 8 * i, c.charCodeAt(0)]),
  [24, 1],
]);

/** A microSD card in a socket, which programs read and write in blocks of 512 bytes over SPI. */
export function createSdCard({ isPowered, memory }: DeviceIo): Device {
  const sectors = memory
    ? new Map(Object.entries(memory).map(([at, text]) => [Number(at), decodeSector(text)]))
    : formatCard();
  /** Sectors that the app does not know yet. */
  const changed = new Set(memory ? [] : sectors.keys());

  let isIdle = true;
  let isForApp = false;
  let command: number[] = [];
  let answers: number[] = [];
  let sent = 0;
  /** The next sector to send, while the program reads one after the other. */
  let reading: number | null = null;
  let writing: { sector: number; isMany: boolean; block: number[] | null } | null = null;
  let eraseFrom = 0;
  let eraseTo = 0;
  let wasSelected = false;

  const reply = (...bytes: number[]) => {
    answers = bytes;
    sent = 0;
  };
  const blockOf = (bytes: ArrayLike<number>) => {
    const crc = crc16(bytes);
    return [NOTHING, START_BLOCK, ...Array.from(bytes), crc >> 8, crc & 0xff];
  };
  const reset = () => {
    isIdle = true;
    isForApp = false;
    command = [];
    reading = null;
    writing = null;
    reply();
  };

  /** Answers a command about a block, or tells what is wrong with its address, which is in bytes. */
  const withSector = (address: number, use: (sector: number) => number[]) => {
    if (address % SECTOR_SIZE !== 0) return [BAD_ADDRESS];
    const sector = address / SECTOR_SIZE;
    return sector < CARD_SECTORS ? use(sector) : [BAD_PARAMETER];
  };

  /** Follows a command for which the program first said that it is one of memory cards. */
  const runForApp = (index: number, state: number): number[] | null => {
    if (index === 41) {
      isIdle = false;
      return [0];
    }
    if (index === 13) return [state, 0, ...blockOf(new Uint8Array(64))];
    if (index === 22) return [state, ...blockOf([0, 0, 0, 1])];
    if (index === 23 || index === 42) return [state];
    if (index === 51) return [state, ...blockOf([0x02, 0x35, 0x80, 0, 0, 0, 0, 0])];
    return null;
  };

  const run = (index: number, argument: number): number[] => {
    const state = isIdle ? IDLE : 0;
    const wasForApp = isForApp;
    isForApp = false;
    if (index !== 13) {
      reading = null;
      writing = null;
    }
    const special = wasForApp ? runForApp(index, state) : null;
    if (special) return special;
    switch (index) {
      case 0:
        reset();
        return [IDLE];
      case 1:
        isIdle = false;
        return [0];
      case 8:
        return [state, 0, 0, (argument >> 8) & 0x0f, argument & 0xff];
      case 9:
        return [state, ...blockOf(CARD_DATA)];
      case 10:
        return [state, ...blockOf(CARD_ID)];
      case 12:
        // The first byte after it still belongs to the block that it interrupts.
        return [state, BUSY];
      case 13:
        return [state, 0];
      case 16:
        return [argument === SECTOR_SIZE ? state : BAD_PARAMETER];
      case 17:
        return withSector(argument, (sector) => [state, ...blockOf(sectors.get(sector) ?? EMPTY)]);
      case 18:
        return withSector(argument, (sector) => {
          reading = sector;
          return [state];
        });
      case 24:
      case 25:
        return withSector(argument, (sector) => {
          writing = { sector, isMany: index === 25, block: null };
          return [state];
        });
      case 32:
      case 33:
        return withSector(argument, (sector) => {
          if (index === 32) eraseFrom = sector;
          else eraseTo = sector;
          return [state];
        });
      case 38:
        for (const sector of [...sectors.keys()]) {
          if (sector < eraseFrom || sector > eraseTo) continue;
          sectors.set(sector, EMPTY.slice());
          changed.add(sector);
        }
        return [state, BUSY];
      case 55:
        isForApp = true;
        return [state];
      case 58: {
        const conditions = isIdle ? VOLTAGES : VOLTAGES | HAS_STARTED;
        return [state, ...[24, 16, 8, 0].map((shift) => (conditions >>> shift) & 0xff)];
      }
      case 59:
        return [state];
      default:
        return [state | ILLEGAL];
    }
  };

  /** Takes a byte of a block that the program writes. Returns whether it was one. */
  const receiveBlock = (byte: number) => {
    if (!writing) return false;
    const { block, isMany } = writing;
    if (!block) {
      if (byte === (isMany ? START_NEXT : START_BLOCK)) writing.block = [];
      else if (isMany && byte === STOP_WRITING) {
        writing = null;
        reply(NOTHING, BUSY);
      } else return byte === NOTHING;
      return true;
    }
    block.push(byte);
    // Two bytes of checksum follow, which cards do not look at over SPI.
    if (block.length < SECTOR_SIZE + 2) return true;
    const { sector } = writing;
    const isInside = sector < CARD_SECTORS;
    if (isInside) {
      sectors.set(sector, Uint8Array.from(block.slice(0, SECTOR_SIZE)));
      changed.add(sector);
    }
    writing = isMany ? { sector: sector + 1, isMany, block: null } : null;
    reply(isInside ? ACCEPTED : 0x0d, BUSY);
    return true;
  };

  return {
    spi: {
      sck: 'SCK',
      mosi: 'DI',
      miso: 'DO',
      cs: 'CS',
      isOn: () => isPowered('VCC', 'GND'),
      transfer: (byte) => {
        if (sent >= answers.length && reading !== null) {
          reply(...blockOf(sectors.get(reading) ?? EMPTY));
          reading = reading + 1 < CARD_SECTORS ? reading + 1 : null;
        }
        const answer = answers[sent] ?? NOTHING;
        sent++;
        if (command.length === 0) {
          if (receiveBlock(byte)) return answer;
          // Every command starts with the bits 01.
          if (byte >> 6 !== 1) return answer;
        }
        command.push(byte);
        if (command.length < COMMAND_LENGTH) return answer;
        const [index = 0, a = 0, b = 0, c = 0, d = 0] = command;
        command = [];
        reply(NOTHING, ...run(index & 0x3f, ((a << 24) | (b << 16) | (c << 8) | d) >>> 0));
        return answer;
      },
    },
    update: (isHigh) => {
      const isSelected = !isHigh('CS');
      if (wasSelected && !isSelected) {
        command = [];
        reply();
      }
      wasSelected = isSelected;
    },
    onRewire: () => {
      if (!isPowered('VCC', 'GND')) reset();
    },
    read: () => null,
    takeChanges: () => {
      if (changed.size === 0) return null;
      const changes: Sectors = {};
      for (const at of changed) changes[at] = encodeSector(sectors.get(at) ?? EMPTY);
      changed.clear();
      return changes;
    },
  };
}
