// Prints the program in `src/sim/esp32.fixture.ts`, a very small one that starts in place of the
// usual bootloader. Needs the ESP32 compiler in `.tools`.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const tools = join(
  import.meta.dirname,
  '../.tools/esp32/packages/esp32/tools/esp-x32/2512/bin/xtensa-esp32-elf-',
);
const CODE_AT = 0x40080400;
const OUTPUT_PAD = 0x2800;

/** Registers to set at the start. */
const SETUP = [
  // The watchdogs of the chip's start-up: allow changes, then stop them.
  [0x3ff480a4, 0x50d83aa1],
  [0x3ff4808c, 0],
  [0x3ff5f064, 0x50d83aa1],
  [0x3ff5f048, 0],
  // GPIO 15, 2, 16 and 18 are outputs. GPIO 4 is an input with a pull-up.
  [0x3ff4903c, OUTPUT_PAD],
  [0x3ff49040, OUTPUT_PAD],
  [0x3ff4904c, OUTPUT_PAD],
  [0x3ff49070, OUTPUT_PAD],
  [0x3ff49048, OUTPUT_PAD | 0x200],
  [0x3ff48494, 1 << 27],
  [0x3ff4456c, 256],
  [0x3ff44538, 256],
  [0x3ff44570, 256],
  // GPIO 18 gets a PWM signal of 50 Hz that is high for 614 of 8192 steps.
  [0x3ff44578, 71],
  [0x3ff000c0, 0xf9c1e86f],
  [0x3ff59140, 13 | (625 << 5) | (1 << 24)],
  [0x3ff59140, 13 | (625 << 5)],
  [0x3ff59004, 0],
  [0x3ff59008, 614 << 4],
  [0x3ff59000, 4],
  [0x3ff5900c, 1 << 31],
  [0x3ff44020, (1 << 15) | (1 << 2) | (1 << 16) | (1 << 18)],
].map((pair) => pair.map((value) => value >>> 0));

const label = (value) => `v${value.toString(16)}`;
const source = `
  .text
  .align 4
${[...new Set(SETUP.flat())].map((value) => `${label(value)}: .word ${value}`).join('\n')}
blink: .word 0x8004        // GPIO 15 and 2
copy: .word 0x10000        // GPIO 16
gpio: .word 0x3ff44004
uart: .word 0x3ff40000
  .global start
  .align 4
start:
${SETUP.map(([at, value]) => `  l32r a2, ${label(at)}\n  l32r a3, ${label(value)}\n  memw\n  s32i a3, a2, 0`).join('\n')}
  l32r a4, gpio
  l32r a5, blink
  l32r a6, copy
  l32r a7, uart
loop:
  movi a3, 0
  rsr.ccount a2            // Bit 24 of the 40 MHz clock changes every 0.42 s.
  extui a2, a2, 24, 1
  beqz a2, 1f
  or a3, a3, a5
1:
  memw
  l32i a2, a4, 0x38        // GPIO 16 repeats GPIO 4.
  extui a2, a2, 4, 1
  beqz a2, 2f
  or a3, a3, a6
2:
  memw
  s32i a3, a4, 0
  memw
  l32i a2, a7, 0x1c        // Sends back what the serial port received.
  extui a2, a2, 0, 8
  beqz a2, loop
  memw
  l32i a2, a7, 0
  memw
  s32i a2, a7, 0
  j loop
`;

const dir = mkdtempSync(join(tmpdir(), 'protopad-fixture-'));
try {
  const [asm, elf, bin] = ['f.S', 'f.elf', 'f.bin'].map((name) => join(dir, name));
  writeFileSync(asm, source);
  const place = [`-Wl,-Ttext=0x${CODE_AT.toString(16)}`, '-Wl,-estart'];
  execFileSync(`${tools}gcc`, ['-nostdlib', ...place, '-o', elf, asm]);
  execFileSync(`${tools}objcopy`, ['-O', 'binary', '-j', '.text', elf, bin]);
  const symbols = execFileSync(`${tools}nm`, [elf], { encoding: 'utf8' });
  const entry = Number.parseInt(symbols.match(/(\w+) T start/)[1], 16);

  // The format in which the chip loads programs, which ends with a checksum.
  const code = readFileSync(bin);
  const size = Math.ceil(code.length / 4) * 4;
  const image = Buffer.alloc(Math.ceil((32 + size + 1) / 16) * 16);
  image.set([0xe9, 1, 2, 0x20]);
  image.writeUInt32LE(entry, 4);
  image[8] = 0xee;
  image.writeUInt32LE(CODE_AT, 24);
  image.writeUInt32LE(size, 28);
  image.set(code, 32);
  image[image.length - 1] = code.reduce((sum, byte) => sum ^ byte, 0xef);
  console.log(image.toString('base64'));
} finally {
  rmSync(dir, { recursive: true });
}
