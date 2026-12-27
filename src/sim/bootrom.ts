import type { RP2040 } from 'rp2040js';

/**
 * Our own version of the functions in the Pico's boot ROM, which programs call for floating-point
 * maths, copying memory and more. Raspberry Pi's ROM cannot be used here: the licence of its maths
 * functions only allows real chips. In this one every function is a breakpoint, at which
 * `callBootrom` does the work, followed by a return instruction.
 */

const ROM_BYTES = 16 * 1024;
const TRAPS_AT = 0x100;
const TRAP_BYTES = 4;
const BREAKPOINT = 0xbe00;
const RETURN = 0x4770;
/** Version 3 is the first with every function that we offer. */
const VERSION = 3;

type Registers = Uint32Array;
type RomFunction = (registers: Registers, mcu: RP2040) => void;

/** Reads and writes numbers that take one register (float) or two (double). */
interface Format {
  words: 1 | 2;
  read: (r: Registers, at: number) => number;
  write: (r: Registers, at: number, value: number) => void;
}

const bits = new DataView(new ArrayBuffer(8));
/** The ROM treats numbers that are too small for full precision as zero. */
const flush = (value: number, smallest: number) => (Math.abs(value) < smallest ? value * 0 : value);
const MIN_FLOAT = 2 ** -126;
const MIN_DOUBLE = 2 ** -1022;

const float: Format = {
  words: 1,
  read: (r, at) => {
    bits.setUint32(0, r[at] ?? 0);
    return flush(bits.getFloat32(0), MIN_FLOAT);
  },
  write: (r, at, value) => {
    bits.setFloat32(0, flush(Math.fround(value), MIN_FLOAT));
    r[at] = bits.getUint32(0);
  },
};

const double: Format = {
  words: 2,
  read: (r, at) => {
    bits.setUint32(0, r[at + 1] ?? 0);
    bits.setUint32(4, r[at] ?? 0);
    return flush(bits.getFloat64(0), MIN_DOUBLE);
  },
  write: (r, at, value) => {
    bits.setFloat64(0, flush(value, MIN_DOUBLE));
    r[at + 1] = bits.getUint32(0);
    r[at] = bits.getUint32(4);
  },
};

const readInt64 = (r: Registers, signed: boolean) => {
  const value = (BigInt(r[1] ?? 0) << 32n) | BigInt(r[0] ?? 0);
  return Number(signed ? BigInt.asIntN(64, value) : value);
};

/** Rounds down and limits to the range of the integer type, like the ROM. */
function writeInteger(r: Registers, value: number, size: 32 | 64, signed: boolean) {
  const steps = 2n ** BigInt(size - (signed ? 1 : 0));
  const [min, max] = [signed ? -steps : 0n, steps - 1n];
  const down = Math.floor(value);
  let whole = 0n;
  if (down >= Number(max)) whole = max;
  else if (down <= Number(min)) whole = min;
  else if (!Number.isNaN(down)) whole = BigInt(down);
  r[0] = Number(BigInt.asUintN(32, whole));
  if (size === 64) r[1] = Number(BigInt.asUintN(32, whole >> 32n));
}

/** The table of maths functions for one number format, by position. Raspberry Pi's SDK names them. */
function mathTable(format: Format, other: Format): (RomFunction | null)[] {
  const { words, read, write } = format;
  const unary =
    (f: (a: number) => number): RomFunction =>
    (r) =>
      write(r, 0, f(read(r, 0)));
  const binary =
    (f: (a: number, b: number) => number): RomFunction =>
    (r) =>
      write(r, 0, f(read(r, 0), read(r, words)));
  const compare: RomFunction = (r) => {
    r[0] = Math.sign(read(r, 0) - read(r, words));
  };
  const sinCos: RomFunction = (r) => {
    const angle = read(r, 0);
    write(r, 0, Math.sin(angle));
    write(r, words, Math.cos(angle));
  };
  /** Fixed-point numbers have some of their bits after the point, and come with that count. */
  const scale = (r: Registers, at: number | null) => (at === null ? 1 : 2 ** ((r[at] ?? 0) | 0));
  const toInteger =
    (size: 32 | 64, signed: boolean, fraction: number | null): RomFunction =>
    (r) =>
      writeInteger(r, read(r, 0) * scale(r, fraction), size, signed);
  const from32 =
    (signed: boolean, fraction: number | null): RomFunction =>
    (r) => {
      const value = r[0] ?? 0;
      write(r, 0, (signed ? value | 0 : value) / scale(r, fraction));
    };
  const from64 =
    (signed: boolean, fraction: number | null): RomFunction =>
    (r) =>
      write(r, 0, readInt64(r, signed) / scale(r, fraction));

  return [
    binary((a, b) => a + b),
    binary((a, b) => a - b),
    binary((a, b) => a * b),
    binary((a, b) => a / b),
    compare,
    null, // Compares into the processor's flags. The SDK does not use it.
    unary(Math.sqrt),
    toInteger(32, true, null),
    toInteger(32, true, words),
    toInteger(32, false, null),
    toInteger(32, false, words),
    from32(true, null),
    from32(true, 1),
    from32(false, null),
    from32(false, 1),
    unary(Math.cos),
    sinCos,
    unary(Math.tan),
    sinCos,
    unary(Math.exp),
    unary(Math.log),
    compare,
    binary(Math.atan2),
    from64(true, null),
    from64(true, 2),
    from64(false, null),
    from64(false, 2),
    toInteger(64, true, null),
    toInteger(64, true, words),
    toInteger(64, false, null),
    toInteger(64, false, words),
    (r) => other.write(r, 0, read(r, 0)),
  ];
}

const copyMemory: RomFunction = (r, mcu) => {
  const [to = 0, from = 0, count = 0] = r;
  for (let i = 0; i < count; i++) mcu.writeUint8(to + i, mcu.readUint8(from + i));
};

const fillMemory: RomFunction = (r, mcu) => {
  const [to = 0, value = 0, count = 0] = r;
  for (let i = 0; i < count; i++) mcu.writeUint8(to + i, value & 0xff);
};

const replaceFirst =
  (f: (value: number) => number): RomFunction =>
  (r) => {
    r[0] = f(r[0] ?? 0);
  };

/** Counts zeros below the lowest bit that is set. */
const trailingZeros = (value: number) => (value ? 31 - Math.clz32(value & -value) : 32);

function reverseBits(value: number) {
  let reversed = 0;
  for (let bit = 0; bit < 32; bit++) if (value & (1 << bit)) reversed |= 1 << (31 - bit);
  return reversed;
}

/** Switches flash between modes, which the emulated flash does not need. */
const nothing: RomFunction = () => {};

const FUNCTIONS: Record<string, RomFunction> = {
  MS: fillMemory,
  S4: fillMemory,
  MC: copyMemory,
  C4: copyMemory,
  L3: replaceFirst(Math.clz32),
  T3: replaceFirst(trailingZeros),
  P3: replaceFirst((value) => value.toString(2).replaceAll('0', '').length),
  R3: replaceFirst(reverseBits),
  IF: nothing,
  EX: nothing,
  FC: nothing,
  CX: nothing,
  RE: ([offset = 0, count = 0], mcu) => mcu.flash.fill(0xff, offset, offset + count),
  RP: ([offset = 0, from = 0, count = 0], mcu) => {
    for (let i = 0; i < count; i++) mcu.flash[offset + i] = mcu.readUint8(from + i);
  },
  UB: () => {
    throw new Error('The sketch restarted the Pico to receive a new program');
  },
};

const unsupported: RomFunction = () => {
  throw new Error('The sketch uses a function of the Pico that ProtoPad does not simulate');
};

const TABLES: Record<string, (RomFunction | null)[]> = {
  SF: mathTable(float, double),
  SD: mathTable(double, float),
};

const lookUp: RomFunction = (r) => {
  // Programs pass the table to search as well, but no code is in both tables.
  const code = r[1] ?? 0;
  r[0] = addresses.get(String.fromCharCode(code & 0xff, code >> 8)) ?? 0;
};

/** What each trap does. A trap's place in the ROM follows from its place in this list. */
const traps: RomFunction[] = [];
/** Where a program finds the functions and tables, by their two-letter code. */
const addresses = new Map<string, number>();

/** Builds the ROM's contents, as 32-bit words. */
function buildRom(): Uint32Array {
  const rom = new DataView(new ArrayBuffer(ROM_BYTES));
  // The lowest bit marks code, as for any pointer to a function on this processor.
  const trap = (f: RomFunction) => TRAPS_AT + TRAP_BYTES * (traps.push(f) - 1) + 1;

  rom.setUint8(0x10, 'M'.charCodeAt(0));
  rom.setUint8(0x11, 'u'.charCodeAt(0));
  rom.setUint8(0x12, 1);
  rom.setUint8(0x13, VERSION);
  rom.setUint16(0x18, trap(lookUp), true);
  for (const [code, f] of Object.entries(FUNCTIONS)) addresses.set(code, trap(f));
  const tables = Object.entries(TABLES).map(([code, table]) => ({
    code,
    pointers: table.map((f) => trap(f ?? unsupported)),
  }));

  let at = TRAPS_AT + TRAP_BYTES * traps.length;
  for (const { code, pointers } of tables) {
    // The number of entries is kept just ahead of a table.
    rom.setUint16(at + 2, pointers.length, true);
    at += 4;
    addresses.set(code, at);
    for (const pointer of pointers) {
      rom.setUint32(at, pointer, true);
      at += 4;
    }
  }
  traps.forEach((_, i) => {
    rom.setUint16(TRAPS_AT + i * TRAP_BYTES, BREAKPOINT, true);
    rom.setUint16(TRAPS_AT + i * TRAP_BYTES + 2, RETURN, true);
  });
  return new Uint32Array(rom.buffer);
}

export const BOOTROM = buildRom();

/** Carries out the ROM function whose breakpoint the processor just reached. */
export function callBootrom(mcu: RP2040) {
  // The processor already points at the instruction after the breakpoint.
  const trap = traps[(mcu.core.PC - 2 - TRAPS_AT) / TRAP_BYTES];
  if (!trap) throw new Error('The sketch crashed: the Pico stopped at an error in the program');
  trap(mcu.core.registers, mcu);
}
