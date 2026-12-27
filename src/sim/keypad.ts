import type { Device, DeviceIo } from './devices';

/** Keys of a keypad with four rows and columns, row by row. */
export const KEYPAD_KEYS = [...'123A456B789C*0#D'];
export const KEYPAD_PINS = ['R1', 'R2', 'R3', 'R4', 'C1', 'C2', 'C3', 'C4'];

/**
 * Each key joins its row and its column. Programs pull one of them low and read the others right after,
 * which is too fast for the circuit in the app.
 */
export function createKeypad({ isLow, setting, drive }: DeviceIo): Device {
  let driven = new Set<string>();
  const update = () => {
    const joined = KEYPAD_KEYS.flatMap((key, i) =>
      setting(key) ? [[`R${Math.floor(i / 4) + 1}`, `C${(i % 4) + 1}`] as const] : [],
    );
    const programmed = new Set(KEYPAD_PINS.filter(isLow));
    // With several keys, a low level goes on from column to row, which shows keys that nobody pressed.
    const low = new Set(programmed);
    for (let before = -1; before !== low.size; ) {
      before = low.size;
      for (const [row, column] of joined) {
        if (low.has(row)) low.add(column);
        else if (low.has(column)) low.add(row);
      }
    }
    const next = new Set([...low].filter((pin) => !programmed.has(pin)));
    for (const pin of driven) if (!next.has(pin)) drive(pin, null);
    for (const pin of next) if (!driven.has(pin)) drive(pin, false);
    driven = next;
  };
  return { update, isPassive: true, onRewire: update, read: () => null };
}
