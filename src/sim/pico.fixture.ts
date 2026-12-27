interface Assembler {
  code: number[];
  /** Loads a 32-bit number, which is stored behind the code. */
  load: (register: number, value: number) => void;
  store: (from: number, base: number, offset?: number) => void;
  read: (to: number, base: number, offset: number) => void;
  shift: (kind: 'left' | 'right' | 'signed', register: number, by: number) => void;
  /** Puts up to 8 bits at an address. */
  set: (address: number, value: number) => void;
  jumpTo: (index: number) => void;
}

/** Hand-assembles a program for the Pico, so that tests do not need its large compiler. */
function assemble(write: (assembler: Assembler) => void): string {
  const code: number[] = [];
  const literals: { at: number; value: number }[] = [];
  const load = (register: number, value: number) => {
    literals.push({ at: code.length, value });
    code.push(0x4800 | (register << 8));
  };
  const store = (from: number, base: number, offset = 0) => {
    code.push(0x6000 | ((offset / 4) << 6) | (base << 3) | from);
  };
  const read = (to: number, base: number, offset: number) => {
    code.push(0x6800 | ((offset / 4) << 6) | (base << 3) | to);
  };
  const shift = (kind: 'left' | 'right' | 'signed', register: number, by: number) => {
    code.push(
      { left: 0, right: 0x0800, signed: 0x1000 }[kind] | (by << 6) | (register << 3) | register,
    );
  };
  const set = (address: number, value: number) => {
    load(0, address);
    code.push(0x2100 | value);
    store(1, 0);
  };

  const jumpTo = (index: number) => {
    code.push(0xe000 | ((index - code.length - 2) & 0x7ff));
  };
  write({ code, load, store, read, shift, set, jumpTo });

  const codeAt = 0x200;
  if (code.length % 2) code.push(0);
  const flash = new DataView(new ArrayBuffer(codeAt + code.length * 2 + literals.length * 4));
  flash.setUint32(0x100, 0x20040000, true);
  flash.setUint32(0x104, 0x10000000 + codeAt + 1, true);
  literals.forEach(({ at, value }, i) => {
    const words = code.length / 2 + i - Math.floor((at + 2) / 2);
    code[at] = (code[at] ?? 0) | words;
    flash.setUint32(codeAt + code.length * 2 + i * 4, value, true);
  });
  code.forEach((instruction, i) => {
    flash.setUint16(codeAt + i * 2, instruction, true);
  });
  return btoa(String.fromCharCode(...new Uint8Array(flash.buffer)));
}

const controlOf = (gpio: number) => 0x40014004 + gpio * 8;
const padOf = (gpio: number) => 0x4001c004 + gpio * 4;

/**
 * GP15 and the LED on the board (GP25) change every 0.52 s, starting low. GP16 repeats GP14, which has
 * a pull-up.
 */
export const PICO_PROGRAM = assemble(({ code, load, store, read, shift, set, jumpTo }) => {
  for (const gpio of [15, 16, 25]) set(controlOf(gpio), 5);
  set(padOf(14), 0x5a);
  const blinking = (1 << 15) | (1 << 25);
  load(2, 0xd0000000);
  load(3, blinking | (1 << 16));
  store(3, 2, 0x24);
  load(3, blinking);
  load(4, 0x40054000);

  const loop = code.length;
  read(0, 4, 0x28);
  // Bit 19 of the time in microseconds, copied to all bits.
  shift('right', 0, 19);
  shift('left', 0, 31);
  shift('signed', 0, 31);
  code.push(0x4000 | (3 << 3));
  read(1, 2, 0x04);
  shift('right', 1, 14);
  shift('left', 1, 31);
  shift('right', 1, 15);
  code.push(0x4300 | (1 << 3));
  store(0, 2, 0x10);
  jumpTo(loop);
});

/** Sleeps, and changes GP15 each time that GP14 goes low. */
export const PICO_SLEEPER = assemble(({ code, load, store, set, jumpTo }) => {
  // Interrupts only wake it: `cpsid i`.
  code.push(0xb672);
  set(padOf(14), 0x5a);
  set(controlOf(15), 5);
  load(2, 0xd0000000);
  load(3, 1 << 15);
  store(3, 2, 0x24);
  const fallOfGp14 = 1 << 26;
  const pinInterrupt = 1 << 13;
  load(5, fallOfGp14);
  load(0, 0x40014104);
  store(5, 0);
  load(7, pinInterrupt);
  load(0, 0xe000e100);
  store(7, 0);
  load(4, 0x400140f4);
  load(6, 0xe000e280);
  const loop = code.length;
  store(5, 4);
  store(7, 6);
  // `wfi`
  code.push(0xbf30);
  store(3, 2, 0x1c);
  jumpTo(loop);
});
