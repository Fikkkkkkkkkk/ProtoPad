import type { RP2040, RPPIO, StateMachine } from 'rp2040js';

/** How far a program that only computes may run ahead before it yields. */
const MAX_CYCLES_AHEAD = 2000;
/** How soon to look again at a program that goes round without changing anything. */
const IDLE_NANOS = 10_000;

const JMP = 0b000;
const JMP_PIN = 0b110;
const JMP_OSR = 0b111;
/** `mov y, y`, which does nothing. */
const NOP = 0xa042;

/**
 * Runs the Pico's programmable I/O (PIO) on the simulated clock. rp2040js runs it from a browser timer,
 * unrelated to the rest of the simulation, but Arduino's `tone()` and `Servo` depend on its timing.
 *
 * Those programs mostly count down at 200 MHz, too fast to simulate step by step. So instructions that
 * only count run ahead of time, and whole countdowns are skipped at once.
 *
 * Returns a function to call after input pins changed.
 */
export function pacePio(mcu: RP2040): () => void {
  const wakes = mcu.pio.map((pio) => paceBlock(mcu, pio));
  return () => {
    for (const wake of wakes) wake();
  };
}

function paceBlock(mcu: RP2040, pio: RPPIO) {
  const runners = pio.machines.map((machine) => {
    let isScheduled = false;
    let due = 0;
    const alarm = mcu.clock.createAlarm(() => {
      isScheduled = false;
      if (!machine.enabled) return;
      const before = machine.cycles;
      machine.step();
      pio.checkChangedPins();
      const isIdle = !machine.waiting && runAhead(pio, machine);
      const divider = (machine.clockDivInt || 65_536) + machine.clockDivFrac / 256;
      const cycles = Math.max(1, machine.cycles - before);
      due += isIdle ? IDLE_NANOS : (cycles * divider * 1e9) / mcu.clkSys;
      wake();
    });
    const schedule = () => {
      isScheduled = true;
      alarm.schedule(Math.max(0, due - mcu.clock.nanos));
    };
    return {
      update: () => {
        if (!machine.enabled) {
          if (isScheduled) alarm.cancel();
          isScheduled = false;
        } else if (!isScheduled && !machine.waiting) {
          // It was off or waiting until this moment, unless it only just finished a step.
          due = Math.max(due, mcu.clock.nanos);
          schedule();
        }
      },
    };
  });
  const wake = () => {
    for (const { update } of runners) update();
  };

  pio.run = () => {};
  const { readUint32, writeUint32 } = pio;
  pio.writeUint32 = (offset, value) => {
    writeUint32.call(pio, offset, value);
    pio.checkChangedPins();
    wake();
  };
  // Reading can make room in a queue that a program waits for.
  pio.readUint32 = (offset) => {
    const value = readUint32.call(pio, offset);
    wake();
    return value;
  };
  return wake;
}

/** Whether an instruction depends on nothing but the counters X and Y, and changes nothing else. */
function onlyCounts(machine: StateMachine, opcode: number) {
  const { sidesetCount } = machine;
  const isOptional = (machine.execCtrl & (1 << 30)) !== 0;
  if (sidesetCount > 0 && (!isOptional || opcode & 0x1000)) return false;
  if ((opcode & 0xe0ff) === NOP) return true;
  const condition = (opcode >> 5) & 0b111;
  return opcode >>> 13 === JMP && condition !== JMP_PIN && condition !== JMP_OSR;
}

/** Executes up to the next instruction that matters outside. Returns true if it goes round for ever. */
function runAhead(pio: RPPIO, machine: StateMachine): boolean {
  const start = machine.cycles;
  let loop = null as { pc: number; x: number; y: number; cycles: number } | null;
  let ahead = 0;
  while (ahead < MAX_CYCLES_AHEAD && onlyCounts(machine, pio.instructions[machine.pc] ?? 0)) {
    const from = machine.pc;
    machine.step();
    ahead = machine.cycles - start;
    if (machine.pc > from) continue;

    // Back at an earlier instruction: see what one round changes.
    const { pc, x, y, cycles } = machine;
    if (loop?.pc === pc) {
      const [dx, dy] = [loop.x - x, loop.y - y];
      if (dx === 0 && dy === 0) return true;
      const rounds = dx === 1 && dy === 0 ? spare(x, y) : dx === 0 && dy === 1 ? spare(y, x) : 0;
      if (rounds > 0) {
        machine.cycles += rounds * (cycles - loop.cycles);
        if (dx === 1) machine.x -= rounds;
        else machine.y -= rounds;
        return false;
      }
    }
    loop = { pc, x: machine.x, y: machine.y, cycles: machine.cycles };
  }
  return false;
}

/** Rounds until a counter gets close to zero or to the other one, where a jump may go another way. */
function spare(counter: number, other: number) {
  if (counter === other) return 0;
  return counter - (counter > other ? other : 0) - 2;
}
