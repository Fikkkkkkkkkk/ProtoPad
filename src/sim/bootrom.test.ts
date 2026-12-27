import { RP2040 } from 'rp2040js';
import { expect, test } from 'vitest';
import { BOOTROM, callBootrom } from './bootrom';

const mcu = new RP2040();
mcu.loadBootrom(BOOTROM);
mcu.onBreak = () => callBootrom(mcu);
const { registers } = mcu.core;

/** Calls a function in the ROM like a program does, and returns the first two registers. */
function call(address: number, ...args: number[]) {
  registers.set(args);
  mcu.core.PC = address & ~1;
  mcu.core.executeInstruction();
  return [registers[0] ?? 0, registers[1] ?? 0] as const;
}
const find = (code: string) => {
  const [address] = call(mcu.readUint16(0x18), 0, code.charCodeAt(0) | (code.charCodeAt(1) << 8));
  return address;
};
const maths = (table: string, offset: number) => mcu.readUint32(find(table) + offset);

const view = new DataView(new ArrayBuffer(8));
const floatBits = (value: number) => {
  view.setFloat32(0, value);
  return view.getUint32(0);
};
const doubleBits = (value: number): [number, number] => {
  view.setFloat64(0, value);
  return [view.getUint32(4), view.getUint32(0)];
};
const toFloat = ([bits]: readonly number[]) => {
  view.setUint32(0, bits ?? 0);
  return view.getFloat32(0);
};
const toDouble = ([low, high]: readonly number[]) => {
  view.setUint32(0, high ?? 0);
  view.setUint32(4, low ?? 0);
  return view.getFloat64(0);
};

test('has the marks that programs check, and gives 0 for unknown functions', () => {
  expect([0x10, 0x11, 0x12, 0x13].map((at) => mcu.readUint8(at))).toEqual([0x4d, 0x75, 1, 3]);
  expect(find('??')).toBe(0);
  expect(mcu.readUint8(find('SF') - 2)).toBe(32);
});

test.each([
  ['adds', 0x00, 1.5, -2.25, -0.75],
  ['subtracts', 0x04, 1.5, -2.25, 3.75],
  ['multiplies', 0x08, 1.5, -2.25, -3.375],
  ['divides', 0x0c, 1, 3, 1 / 3],
  ['divides by zero', 0x0c, 1, 0, Number.POSITIVE_INFINITY],
  ['takes a square root', 0x18, 2, 0, Math.SQRT2],
  ['takes an angle', 0x58, 1, -1, (3 * Math.PI) / 4],
])('%s', (_, offset, a, b, expected) => {
  const single = call(maths('SF', offset), floatBits(a), floatBits(b));
  expect(toFloat(single)).toBe(Math.fround(expected));
  const double = call(maths('SD', offset), ...doubleBits(a), ...doubleBits(b));
  expect(toDouble(double)).toBe(expected);
});

test('converts to integers, rounding down and staying in range', () => {
  const toInt = maths('SF', 0x1c);
  expect(call(toInt, floatBits(-2.5))[0] | 0).toBe(-3);
  expect(call(toInt, floatBits(1e20))[0] | 0).toBe(2 ** 31 - 1);
  expect(call(maths('SF', 0x24), floatBits(-5))[0]).toBe(0);
  expect(call(maths('SF', 0x20), floatBits(1.75), 4)[0]).toBe(28);
  expect(call(maths('SD', 0x6c), ...doubleBits(-1))).toEqual([0xffffffff, 0xffffffff]);
  expect(call(maths('SD', 0x74), ...doubleBits(2 ** 40 + 7))).toEqual([7, 256]);
});

test('converts from integers and between formats', () => {
  expect(toFloat(call(maths('SF', 0x2c), -7 >>> 0))).toBe(-7);
  expect(toDouble(call(maths('SD', 0x34), 4_000_000_000))).toBe(4e9);
  expect(toDouble(call(maths('SD', 0x5c), 0xffffffff, 0xffffffff))).toBe(-1);
  expect(toDouble(call(maths('SF', 0x7c), floatBits(0.5)))).toBe(0.5);
  expect(toFloat(call(maths('SD', 0x7c), ...doubleBits(0.1)))).toBe(Math.fround(0.1));
});

test('counts and reverses bits', () => {
  expect(call(find('L3'), 1)[0]).toBe(31);
  expect(call(find('T3'), 0x80000000)[0]).toBe(31);
  expect(call(find('T3'), 0)[0]).toBe(32);
  expect(call(find('P3'), 0xf000000f)[0]).toBe(8);
  expect(call(find('R3'), 1)[0]).toBe(0x80000000);
});

test('fills and copies memory, and gives back where it wrote', () => {
  const [a, b] = [0x20000000, 0x20000100];
  expect(call(find('MS'), a, 0x1ab, 3)[0]).toBe(a);
  expect(call(find('MC'), b, a, 4)[0]).toBe(b);
  expect(mcu.readUint32(b)).toBe(0x00ababab);
});
