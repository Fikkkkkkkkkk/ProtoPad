import { expect, test } from 'vitest';
import { decodeSector, encodeSector, readFiles, SECTOR_SIZE, type Sectors, writeFile } from './fat';
import { createSdCard } from './sdCard';

function setUp(memory?: Sectors) {
  const power = { isOn: true };
  const card = createSdCard({
    isPowered: () => power.isOn,
    isLow: () => false,
    isGrounded: () => true,
    setting: () => 0,
    drive: () => {},
    memory,
    slack: 0,
    now: () => 0,
    at: () => {},
  });
  const { spi } = card;
  if (!spi) throw new Error('The card has no SPI');
  const send = (...bytes: number[]) => bytes.map((byte) => spi.transfer(byte));
  const read = (count: number) => send(...Array<number>(count).fill(0xff));
  /** Sends a command and gives the answer after the byte that the card needs to think. */
  const command = (index: number, argument = 0, count = 1) => {
    send(0x40 | index, ...[24, 16, 8, 0].map((shift) => (argument >>> shift) & 0xff), 0x95);
    return read(count + 1).slice(1);
  };
  const start = () => {
    command(0);
    command(55);
    return command(41);
  };
  return { card, power, send, read, command, start };
}

const block = (value: number) => Array<number>(SECTOR_SIZE).fill(value);

test('a card starts the way that libraries expect', () => {
  const { command } = setUp();
  expect(command(0)).toEqual([0x01]);
  expect(command(8, 0x1aa, 5)).toEqual([0x01, 0, 0, 0x01, 0xaa]);
  expect(command(58, 0, 5)).toEqual([0x01, 0x00, 0xff, 0x80, 0x00]);
  expect(command(55)).toEqual([0x01]);
  expect(command(41, 0x40000000)).toEqual([0x00]);
  expect(command(58, 0, 5)).toEqual([0x00, 0x80, 0xff, 0x80, 0x00]);
  expect(command(5)).toEqual([0x04]);
});

test('a card tells its size', () => {
  const { start, command } = setUp();
  start();
  const data = command(9, 0, 1 + 2 + 16).slice(3);
  const bits = data.reduce((sum, byte) => (sum << 8n) | BigInt(byte), 0n);
  const field = (lowest: number, size: number) =>
    Number((bits >> BigInt(lowest)) & ((1n << BigInt(size)) - 1n));
  const bytes = (field(62, 12) + 1) * 2 ** (field(47, 3) + 2) * 2 ** field(80, 4);
  expect(bytes).toBe(32 * 1024 * 1024);
});

test('a block that was written can be read, and is kept for the next program', () => {
  const { start, command, send, read, card } = setUp();
  start();
  card.takeChanges?.();
  expect(command(24, 1000 * SECTOR_SIZE)).toEqual([0]);
  send(0xff, 0xfe, ...block(7), 0, 0);
  expect(read(3)).toEqual([0x05, 0x00, 0xff]);
  expect(command(13, 0, 2)).toEqual([0, 0]);
  const answer = command(17, 1000 * SECTOR_SIZE, 1 + 2 + SECTOR_SIZE);
  expect(answer.slice(0, 3)).toEqual([0, 0xff, 0xfe]);
  expect(answer.slice(3)).toEqual(block(7));

  const changes = card.takeChanges?.() ?? {};
  expect(Object.keys(changes)).toEqual(['1000']);
  expect(card.takeChanges?.()).toBeNull();
  const next = setUp(changes);
  next.start();
  expect(next.command(17, 1000 * SECTOR_SIZE, 1 + 2 + SECTOR_SIZE).slice(3)).toEqual(block(7));
});

test('several blocks can follow one command', () => {
  const { start, command, send, read } = setUp();
  start();
  command(25, 500 * SECTOR_SIZE);
  for (const value of [1, 2]) {
    send(0xfc, ...block(value), 0, 0);
    expect(read(2)).toEqual([0x05, 0x00]);
  }
  send(0xfd);
  read(3);
  expect(command(18, 500 * SECTOR_SIZE)).toEqual([0]);
  const blocks = read(2 * (2 + SECTOR_SIZE + 2));
  expect([blocks[2], blocks[2 + SECTOR_SIZE + 4]]).toEqual([1, 2]);
  expect(command(12, 0, 2)).toEqual([0, 0]);
  expect(read(2)).toEqual([0xff, 0xff]);
});

test('a card refuses wrong addresses, and forgets that it started when it loses power', () => {
  const { start, command, card, power } = setUp();
  start();
  expect(command(17, 100)).toEqual([0x20]);
  expect(command(17, 32 * 1024 * 1024)).toEqual([0x40]);
  power.isOn = false;
  card.onRewire?.();
  expect(command(13, 0, 2)).toEqual([0x01, 0]);
});

/** Puts entries of a folder into a sector, as programs do. */
function folder(entries: { name: string; attributes?: number; start: number; size: number }[]) {
  const bytes = new Uint8Array(SECTOR_SIZE);
  const view = new DataView(bytes.buffer);
  entries.forEach(({ name, attributes = 0x20, start, size }, i) => {
    bytes.set(new TextEncoder().encode(name), i * 32);
    bytes[i * 32 + 11] = attributes;
    view.setUint16(i * 32 + 26, start, true);
    view.setUint32(i * 32 + 28, size, true);
  });
  return bytes;
}

test('files are listed with their folders, across clusters', () => {
  const memory = setUp().card.takeChanges?.() ?? {};
  expect(readFiles(memory)).toEqual([]);

  const [fat, root, data] = [65, 193, 225];
  const table = decodeSector(memory[fat] ?? '');
  const links = new DataView(table.buffer);
  // The file goes on from cluster 2 to 5. The folder is cluster 3, and points at itself, as if damaged.
  for (const [from, to] of [
    [2, 5],
    [5, 0xffff],
    [3, 3],
    [4, 0xffff],
  ] as const) {
    links.setUint16(from * 2, to, true);
  }
  const text = (value: string) => {
    const bytes = new Uint8Array(SECTOR_SIZE);
    bytes.set(new TextEncoder().encode(value));
    return encodeSector(bytes);
  };
  const files = readFiles({
    ...memory,
    [fat]: encodeSector(table),
    [root]: encodeSector(
      folder([
        { name: 'PROTOPAD   ', attributes: 0x08, start: 0, size: 0 },
        { name: 'LOG     TXT', start: 2, size: 2050 },
        { name: '\u0000'.padEnd(11), start: 9, size: 9 },
      ]).map((byte, i) => (i === 64 ? 0xe5 : byte)),
    ),
    [data]: text('begin'),
    [data + 3 * 4]: text('end'),
  });
  expect(files.map((f) => [f.path, f.content.length])).toEqual([['LOG.TXT', 2050]]);
  const content = new TextDecoder().decode(files[0]?.content);
  expect([content.slice(0, 5), content.slice(2048)]).toEqual(['begin', 'en']);

  const nested = readFiles({
    ...memory,
    [fat]: encodeSector(table),
    [root]: encodeSector(folder([{ name: 'DATA       ', attributes: 0x10, start: 3, size: 0 }])),
    [data + 4]: encodeSector(
      folder([
        { name: '.          ', attributes: 0x10, start: 3, size: 0 },
        { name: 'A       CSV', start: 4, size: 3 },
      ]),
    ),
    [data + 8]: text('1,2'),
  });
  expect(nested.map((f) => f.path)).toEqual(['DATA/A.CSV']);
});

const DATE = new Date(2026, 11, 28, 12, 30);
const bytesOf = (length: number, seed = 0) =>
  Uint8Array.from({ length }, (_, i) => (i * 7 + seed) & 0xff);

/** Adds files to a new card, one after the other. */
function cardWith(files: [name: string, content: Uint8Array][]) {
  let card = setUp().card.takeChanges?.() ?? {};
  const paths = files.map(([name, content]) => {
    const { path, changes } = writeFile(card, name, content, DATE);
    card = { ...card, ...changes };
    return path;
  });
  return { card, paths };
}

test('files that the user adds can be read back', () => {
  const [small, large] = [bytesOf(3), bytesOf(10_000, 5)];
  const { card } = cardWith([
    ['a.txt', small],
    ['picture.bmp', large],
    ['empty', new Uint8Array()],
  ]);
  expect(readFiles(card)).toEqual([
    { path: 'A.TXT', content: small },
    { path: 'PICTURE.BMP', content: large },
    { path: 'EMPTY', content: new Uint8Array() },
  ]);
  // Both copies of the table say the same.
  for (let i = 0; i < 64; i++) expect(card[65 + i]).toBe(card[129 + i]);
});

test('a file replaces the one of the same name, and frees its room', () => {
  const [before, other, after] = [bytesOf(9000), bytesOf(3000, 1), bytesOf(12_000, 2)];
  const { card } = cardWith([
    ['log.csv', before],
    ['other.csv', other],
    ['LOG.CSV', after],
  ]);
  expect(readFiles(card)).toEqual([
    { path: 'LOG.CSV', content: after },
    { path: 'OTHER.CSV', content: other },
  ]);
  const { card: again } = cardWith([
    ['log.csv', before],
    ['log.csv', bytesOf(1)],
  ]);
  const used = new DataView(decodeSector(again[65] ?? '').buffer);
  expect([2, 3, 4, 5, 6].map((n) => used.getUint16(n * 2, true))).toEqual([0xffff, 0, 0, 0, 0]);
});

test('names are cut to what the SD library can open, and stay different', () => {
  const names = [
    'holiday photo 1.jpeg',
    'holiday photo 2.jpeg',
    'my.data.txt',
    'été.txt',
    '日.txt',
  ];
  const { card, paths } = cardWith(names.map((name) => [name, bytesOf(1)]));
  expect(paths).toEqual(['HOLIDAYP.JPE', 'HOLIDAY2.JPE', 'MYDATA.TXT', 'T.TXT', 'FILE.TXT']);
  expect(readFiles(card).map((f) => f.path)).toEqual(paths);
});

test('a file that is too large, or one too many, is refused', () => {
  expect(() => cardWith([['big.bin', new Uint8Array(34_000_000)]])).toThrow(/does not fit/);
  // All 512 places of the top folder are taken.
  const { card } = cardWith([]);
  const names = Array.from({ length: 16 }, (_, i) => ({
    name: `F${i}`.padEnd(11),
    start: 0,
    size: 0,
  }));
  const full = encodeSector(folder(names));
  for (let i = 0; i < 32; i++) card[193 + i] = full;
  expect(() => writeFile(card, 'more.txt', bytesOf(1), DATE)).toThrow(/no room/);
});
