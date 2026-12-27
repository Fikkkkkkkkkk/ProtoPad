/** Parses Intel HEX into flash memory, as the 16-bit words that the emulator runs. */
export function parseHex(hex: string, flashBytes: number): Uint16Array {
  const flash = new Uint8Array(flashBytes);
  let ended = false;
  /** Where the addresses of the next lines start, as those have only 16 bits. */
  let base = 0;
  for (const line of hex.split(/\r?\n/).map((l) => l.trim())) {
    if (!line) continue;
    if (ended) throw new Error('HEX has data after its end record');
    if (!/^:([0-9a-f]{2}){5,}$/i.test(line)) throw new Error(`Invalid HEX line: ${line}`);

    const bytes = Uint8Array.from(line.slice(1).match(/../g) ?? [], (b) => Number.parseInt(b, 16));
    const [length = 0, high = 0, low = 0, type] = bytes;
    if (bytes.length !== length + 5) throw new Error(`Wrong HEX line length: ${line}`);
    if (bytes.reduce((sum, b) => (sum + b) & 0xff, 0) !== 0) {
      throw new Error(`Wrong HEX checksum: ${line}`);
    }

    if (type === 0) {
      const address = base + ((high << 8) | low);
      if (address + length > flashBytes) throw new Error('Program does not fit in flash memory');
      flash.set(bytes.subarray(4, 4 + length), address);
    } else if (type === 1) {
      ended = true;
    } else if (type === 2 || type === 4) {
      const value = ((bytes[4] ?? 0) << 8) | (bytes[5] ?? 0);
      base = type === 2 ? value * 16 : value * 0x10000;
    } else if (type !== 3) {
      // Type 3 only names a start address.
      throw new Error(`Unsupported HEX record type: ${type}`);
    }
  }
  if (!ended) throw new Error('HEX has no end record');

  const view = new DataView(flash.buffer);
  return Uint16Array.from({ length: flashBytes / 2 }, (_, i) => view.getUint16(i * 2, true));
}
