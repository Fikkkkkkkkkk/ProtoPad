/** Contents of a memory card, as base64 by sector number. Sectors that are left out are all zeros. */
export type Sectors = Record<number, string>;

export const SECTOR_SIZE = 512;
/** 32 MB, the smallest size that cards were commonly sold in. */
export const CARD_SECTORS = 65_536;

const PARTITION_START = 64;
const PARTITION_SECTORS = CARD_SECTORS - PARTITION_START;
const SECTORS_PER_CLUSTER = 4;
const FAT_SECTORS = 64;
const ROOT_ENTRIES = 512;

const ENTRY_SIZE = 32;

const FAT_START = PARTITION_START + 1;
const ROOT_START = FAT_START + 2 * FAT_SECTORS;
const ROOT_SECTORS = (ROOT_ENTRIES * ENTRY_SIZE) / SECTOR_SIZE;
const DATA_START = ROOT_START + ROOT_SECTORS;
const CLUSTER_SIZE = SECTORS_PER_CLUSTER * SECTOR_SIZE;
/** The first two numbers of clusters are not used. */
const END_OF_CLUSTERS = 2 + Math.floor((CARD_SECTORS - DATA_START) / SECTORS_PER_CLUSTER);
const sectorOf = (cluster: number) => DATA_START + (cluster - 2) * SECTORS_PER_CLUSTER;

/** Entries of a folder. */
const DELETED = 0xe5;
const LONG_NAME = 0x0f;
const IS_LABEL = 0x08;
const IS_FOLDER = 0x10;
/** Where the characters of a long name are in its entries. */
const LONG_NAME_OFFSETS = [1, 3, 5, 7, 9, 14, 16, 18, 20, 22, 24, 28, 30];
const IS_ARCHIVE = 0x20;
const END_OF_FILE = 0xfff8;
const MAX_DEPTH = 8;

export interface CardFile {
  /** With the folders that it is in, as in `LOGS/DATA.CSV`. */
  path: string;
  content: Uint8Array;
}

export const encodeSector = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));

export const decodeSector = (text: string) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

/** Gives an empty card with a FAT16 file system, which is how small cards are sold. */
export function formatCard(): Map<number, Uint8Array> {
  const sector = (fill: (view: DataView, bytes: Uint8Array) => void) => {
    const bytes = new Uint8Array(SECTOR_SIZE);
    fill(new DataView(bytes.buffer), bytes);
    return bytes;
  };
  const text = (bytes: Uint8Array, at: number, value: string) =>
    bytes.set(new TextEncoder().encode(value), at);

  const partitions = sector((view) => {
    view.setUint8(446 + 4, 0x06);
    view.setUint32(446 + 8, PARTITION_START, true);
    view.setUint32(446 + 12, PARTITION_SECTORS, true);
    view.setUint16(510, 0xaa55, true);
  });
  const boot = sector((view, bytes) => {
    bytes.set([0xeb, 0x3c, 0x90]);
    text(bytes, 3, 'MSDOS5.0');
    view.setUint16(11, SECTOR_SIZE, true);
    view.setUint8(13, SECTORS_PER_CLUSTER);
    view.setUint16(14, 1, true);
    view.setUint8(16, 2);
    view.setUint16(17, ROOT_ENTRIES, true);
    view.setUint16(19, PARTITION_SECTORS, true);
    view.setUint8(21, 0xf8);
    view.setUint16(22, FAT_SECTORS, true);
    view.setUint16(24, 63, true);
    view.setUint16(26, 255, true);
    view.setUint32(28, PARTITION_START, true);
    view.setUint8(36, 0x80);
    view.setUint8(38, 0x29);
    view.setUint32(39, 0x50726f74, true);
    text(bytes, 43, 'PROTOPAD   ');
    text(bytes, 54, 'FAT16   ');
    view.setUint16(510, 0xaa55, true);
  });
  const fat = sector((view) => view.setUint32(0, 0xfffffff8, true));
  return new Map([
    [0, partitions],
    [PARTITION_START, boot],
    [PARTITION_START + 1, fat],
    [PARTITION_START + 1 + FAT_SECTORS, fat.slice()],
  ]);
}

function readSectors(sectors: Sectors, first: number, count: number) {
  const bytes = new Uint8Array(count * SECTOR_SIZE);
  for (let i = 0; i < count; i++) {
    const sector = sectors[first + i];
    if (sector !== undefined) bytes.set(decodeSector(sector), i * SECTOR_SIZE);
  }
  return bytes;
}

/** Lists the files on a card that `formatCard` made. */
export function readFiles(sectors: Sectors): CardFile[] {
  const read = (first: number, count: number) => readSectors(sectors, first, count);
  const fat = new DataView(read(FAT_START, FAT_SECTORS).buffer);

  /** Follows a chain of clusters. A damaged one ends early instead of going round forever. */
  const readChain = (start: number) => {
    const chunks: Uint8Array[] = [];
    const seen = new Set<number>();
    let cluster = start;
    while (cluster >= 2 && cluster < END_OF_FILE && !seen.has(cluster)) {
      if (cluster * 2 >= fat.byteLength) break;
      seen.add(cluster);
      chunks.push(read(sectorOf(cluster), SECTORS_PER_CLUSTER));
      cluster = fat.getUint16(cluster * 2, true);
    }
    const bytes = new Uint8Array(chunks.length * SECTORS_PER_CLUSTER * SECTOR_SIZE);
    chunks.forEach((chunk, i) => {
      bytes.set(chunk, i * chunk.length);
    });
    return bytes;
  };

  const readFolder = (bytes: Uint8Array, folder: string, depth: number): CardFile[] => {
    const files: CardFile[] = [];
    const view = new DataView(bytes.buffer);
    let longName = '';
    for (let at = 0; at < bytes.length; at += ENTRY_SIZE) {
      const first = bytes[at] ?? 0;
      if (first === 0) break;
      const attributes = bytes[at + 11] ?? 0;
      if (first !== DELETED && attributes === LONG_NAME) {
        // The last part of the name comes first.
        const characters = LONG_NAME_OFFSETS.map((offset) => view.getUint16(at + offset, true));
        const end = characters.indexOf(0);
        const part = String.fromCharCode(...characters.slice(0, end < 0 ? undefined : end));
        longName = part + longName;
        continue;
      }
      const name = longName || shortName(bytes.subarray(at, at + 11));
      longName = '';
      if (first === DELETED || attributes & IS_LABEL || name === '.' || name === '..') continue;
      const start = view.getUint16(at + 26, true);
      const path = folder + name;
      if (attributes & IS_FOLDER) {
        if (depth < MAX_DEPTH) files.push(...readFolder(readChain(start), `${path}/`, depth + 1));
      } else
        files.push({ path, content: readChain(start).slice(0, view.getUint32(at + 28, true)) });
    }
    return files;
  };
  return readFolder(read(ROOT_START, ROOT_SECTORS), '', 0);
}

function shortName(bytes: Uint8Array) {
  const text = String.fromCharCode(...bytes);
  const [name, extension] = [text.slice(0, 8).trimEnd(), text.slice(8).trimEnd()];
  return extension ? `${name}.${extension}` : name;
}

/** Name and extension the way that a card stores them, without anything that Arduino's library cannot open. */
function shorten(name: string): [name: string, extension: string] {
  const clean = (text: string) => text.toUpperCase().replace(/[^A-Z0-9_-]/g, '');
  const dot = name.lastIndexOf('.');
  const [base, extension] = dot > 0 ? [name.slice(0, dot), name.slice(dot + 1)] : [name, ''];
  return [clean(base) || 'FILE', clean(extension).slice(0, 3)];
}

/**
 * Puts a file into the top folder of a card, and gives the sectors that change. It replaces a file of the
 * same name. Longer names are cut to 8 letters, with a number if another file has the result already.
 */
export function writeFile(
  sectors: Sectors,
  name: string,
  content: Uint8Array,
  date: Date,
): { path: string; changes: Sectors } {
  const fatBytes = readSectors(sectors, FAT_START, FAT_SECTORS);
  const fat = new DataView(fatBytes.buffer);
  const root = readSectors(sectors, ROOT_START, ROOT_SECTORS);
  const entries = new DataView(root.buffer);

  const taken = new Map<string, number>();
  let free = -1;
  for (let at = 0; at < root.length; at += ENTRY_SIZE) {
    const first = root[at] ?? 0;
    if (first === 0 || first === DELETED) {
      if (free < 0) free = at;
      if (first === 0) break;
    } else if (root[at + 11] !== LONG_NAME) {
      taken.set(String.fromCharCode(...root.subarray(at, at + 11)), at);
    }
  }

  const [base, extension] = shorten(name);
  const stored = (short: string) => short.padEnd(8) + extension.padEnd(3);
  let short = base.slice(0, 8);
  if (base.length > 8) {
    for (let n = 2; taken.has(stored(short)); n++) short = base.slice(0, 8 - `${n}`.length) + n;
  }
  const path = extension ? `${short}.${extension}` : short;
  const existing = taken.get(stored(short));
  if (existing !== undefined && (root[existing + 11] ?? 0) & (IS_FOLDER | IS_LABEL)) {
    throw new Error(`The card has a folder with the name ${path}.`);
  }
  const at = existing ?? free;
  if (at < 0) throw new Error('The card has no room for more files.');

  if (existing !== undefined) {
    let cluster = entries.getUint16(existing + 26, true);
    while (cluster >= 2 && cluster < END_OF_CLUSTERS) {
      const next = fat.getUint16(cluster * 2, true);
      fat.setUint16(cluster * 2, 0, true);
      cluster = next;
    }
  }
  const clusters: number[] = [];
  const needed = Math.ceil(content.length / CLUSTER_SIZE);
  for (let cluster = 2; cluster < END_OF_CLUSTERS && clusters.length < needed; cluster++) {
    if (fat.getUint16(cluster * 2, true) === 0) clusters.push(cluster);
  }
  if (clusters.length < needed) throw new Error(`${name} does not fit on the card.`);

  const changes: Sectors = {};
  const write = (first: number, bytes: Uint8Array) => {
    for (let i = 0; i * SECTOR_SIZE < bytes.length; i++) {
      const sector = new Uint8Array(SECTOR_SIZE);
      sector.set(bytes.subarray(i * SECTOR_SIZE, (i + 1) * SECTOR_SIZE));
      const text = encodeSector(sector);
      if (sectors[first + i] !== text) changes[first + i] = text;
    }
  };
  clusters.forEach((cluster, i) => {
    fat.setUint16(cluster * 2, clusters[i + 1] ?? 0xffff, true);
    const part = new Uint8Array(CLUSTER_SIZE);
    part.set(content.subarray(i * CLUSTER_SIZE, (i + 1) * CLUSTER_SIZE));
    write(sectorOf(cluster), part);
  });

  root.fill(0, at, at + ENTRY_SIZE);
  root.set(new TextEncoder().encode(stored(short)), at);
  root[at + 11] = IS_ARCHIVE;
  const time = (date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1);
  const day = ((date.getFullYear() - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate();
  for (const [offset, value] of [
    [14, time],
    [16, day],
    [18, day],
    [22, time],
    [24, day],
    [26, clusters[0] ?? 0],
  ] as const) {
    entries.setUint16(at + offset, value, true);
  }
  entries.setUint32(at + 28, content.length, true);

  write(ROOT_START, root);
  // There are two copies of the table, in case one gets damaged.
  write(FAT_START, fatBytes);
  write(FAT_START + FAT_SECTORS, fatBytes);
  return { path, changes };
}
