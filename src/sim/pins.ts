/** Uno pins that a program can control, by port, starting at bit 0. */
export const UNO_PORTS = {
  D: ['0', '1', '2', '3', '4', '5', '6', '7'],
  B: ['8', '9', '10', '11', '12', '13'],
  C: ['A0', 'A1', 'A2', 'A3', 'A4', 'A5'],
};

export const UNO_PINS = Object.values(UNO_PORTS).flat();
