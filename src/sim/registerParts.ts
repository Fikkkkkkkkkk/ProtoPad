import type { Device, DeviceIo, I2cPart } from './devices';

interface Registers {
  /** How many there are. The next one after the last is the first. */
  count: number;
  /** Called at the start of a transfer, after which all values belong to the same moment. */
  latch: () => void;
  read: (register: number) => number;
  write: (register: number, value: number) => void;
}

/** The usual way to use a chip over I2C: the first byte chooses a register, and each byte moves to the next. */
function registerProtocol({ count, latch, read, write }: Registers) {
  let register = 0;
  let isChoosing = true;
  const next = () => {
    const current = register;
    register = (register + 1) % count;
    return current;
  };
  return {
    start: () => {
      isChoosing = true;
      latch();
    },
    write: (byte) => {
      if (isChoosing) register = byte % count;
      else write(next(), byte);
      isChoosing = false;
    },
    read: () => read(next()),
  } satisfies Partial<I2cPart>;
}

const SECOND = 1_000_000;
const DAY_MS = 86_400_000;

const toBcd = (value: number) => (Math.floor(value / 10) << 4) | (value % 10);
const fromBcd = (value: number) => (value >> 4) * 10 + (value & 0x0f);

const CLOCK_HALTED = 0x80;
const CLOCK_12_HOURS = 0x40;
const CLOCK_PM = 0x20;
const CLOCK_CONTROL = 7;

/**
 * The DS1307 keeps the date and time. Its battery has kept it running, so it starts at the computer's time,
 * and goes on with the time of the simulation. Of its square waves, only the one of 1 Hz is simulated.
 */
export function createClock({ isPowered, now, drive, at }: DeviceIo): Device {
  /** Seconds, minutes, hours, weekday, day, month, year and control, and then free memory. */
  const memory = new Uint8Array(64);
  /** When the current second began. */
  let since = now();
  let isTicking = false;

  /** Takes the time as if it were UTC, so that no hour is skipped or repeated. */
  const setTime = (time: Date) => {
    memory[0] = toBcd(time.getUTCSeconds());
    memory[1] = toBcd(time.getUTCMinutes());
    const hour = time.getUTCHours();
    memory[2] =
      (memory[2] ?? 0) & CLOCK_12_HOURS
        ? CLOCK_12_HOURS | (hour >= 12 ? CLOCK_PM : 0) | toBcd(hour % 12 || 12)
        : toBcd(hour);
    memory[4] = toBcd(time.getUTCDate());
    memory[5] = toBcd(time.getUTCMonth() + 1);
    memory[6] = toBcd(time.getUTCFullYear() % 100);
  };
  const getTime = () => {
    const [seconds = 0, minutes = 0, hours = 0, , day = 0, month = 0, year = 0] = memory;
    const hour =
      hours & CLOCK_12_HOURS
        ? (fromBcd(hours & 0x1f) % 12) + (hours & CLOCK_PM ? 12 : 0)
        : fromBcd(hours & 0x3f);
    const date = [2000 + fromBcd(year), fromBcd(month & 0x1f) - 1, fromBcd(day & 0x3f)] as const;
    return Date.UTC(...date, hour, fromBcd(minutes & 0x7f), fromBcd(seconds & 0x7f));
  };

  const isHalted = () => ((memory[0] ?? 0) & CLOCK_HALTED) !== 0;
  const advance = () => {
    const seconds = Math.floor((now() - since) / SECOND);
    if (isHalted() || seconds <= 0) return;
    since += seconds * SECOND;
    const before = getTime();
    const after = before + seconds * 1000;
    setTime(new Date(after));
    // The chip only counts weekdays from 1 to 7. Which day is the first is up to the program.
    const days = Math.floor(after / DAY_MS) - Math.floor(before / DAY_MS);
    memory[3] = ((((memory[3] ?? 1) & 7) - 1 + days) % 7) + 1;
  };

  /** The output only pulls its wire low, so it needs a pull-up. It falls when a new second begins. */
  const tick = () => {
    const control = memory[CLOCK_CONTROL] ?? 0;
    const isWave = (control & 0x13) === 0x10;
    if (!isWave || isHalted()) {
      isTicking = false;
      drive('SQW', (control & 0x90) === 0 ? false : null);
      return;
    }
    isTicking = true;
    const time = now();
    const half = Math.floor((time - since) / (SECOND / 2));
    drive('SQW', half % 2 === 0 ? false : null);
    at(since + (half + 1) * (SECOND / 2), tick);
  };

  const computer = new Date();
  setTime(new Date(computer.getTime() - computer.getTimezoneOffset() * 60_000));
  // Monday is the first day in Adafruit's library.
  memory[3] = computer.getDay() || 7;
  memory[CLOCK_CONTROL] = 0x03;

  return {
    i2c: {
      address: 0x68,
      sda: 'SDA',
      scl: 'SCL',
      isOn: () => isPowered('5V', 'GND'),
      ...registerProtocol({
        count: memory.length,
        latch: advance,
        read: (register) => memory[register] ?? 0,
        write: (register, value) => {
          const wasHalted = isHalted();
          memory[register] = value;
          if (register === 0 || wasHalted) since = now();
          if ((register === 0 || register === CLOCK_CONTROL) && !isTicking) tick();
        },
      }),
    },
    update: () => {},
    read: () => null,
  };
}

const MOTION = {
  gyroRange: 0x1b,
  accelerationRange: 0x1c,
  interruptStatus: 0x3a,
  data: 0x3b,
  power: 0x6b,
  identity: 0x75,
} as const;
const MOTION_ASLEEP = 0x40;
const MOTION_RESET = 0x80;
/** Steps per g and per degree a second in the most sensitive range. Each next range halves them. */
const STEPS_PER_G = 16_384;
const STEPS_PER_DEGREE = 131;
const CHIP_TEMPERATURE = 25;

/** The MPU6050 measures acceleration, here from gravity only, and rotation. Without its FIFO and motion processor. */
export function createMotionSensor({ isPowered, setting }: DeviceIo): Device {
  const memory = new Uint8Array(128);
  const reset = () => {
    memory.fill(0);
    memory[MOTION.power] = MOTION_ASLEEP;
    memory[MOTION.identity] = 0x68;
  };
  reset();

  const measure = () => {
    if ((memory[MOTION.power] ?? 0) & MOTION_ASLEEP) return;
    const range = (register: number) => 2 ** (((memory[register] ?? 0) >> 3) & 3);
    const roll = (setting('roll') * Math.PI) / 180;
    const pitch = (setting('pitch') * Math.PI) / 180;
    const perG = STEPS_PER_G / range(MOTION.accelerationRange);
    const perDegree = STEPS_PER_DEGREE / range(MOTION.gyroRange);
    const values = [
      -Math.sin(pitch) * perG,
      Math.cos(pitch) * Math.sin(roll) * perG,
      Math.cos(pitch) * Math.cos(roll) * perG,
      (CHIP_TEMPERATURE - 36.53) * 340,
      setting('turnX') * perDegree,
      setting('turnY') * perDegree,
      setting('turnZ') * perDegree,
    ];
    const view = new DataView(memory.buffer);
    values.forEach((value, i) => {
      const limited = Math.min(32_767, Math.max(-32_768, Math.round(value)));
      view.setInt16(MOTION.data + i * 2, limited);
    });
    memory[MOTION.interruptStatus] = 1;
  };

  return {
    i2c: {
      get address() {
        return isPowered('AD0', 'GND') ? 0x69 : 0x68;
      },
      sda: 'SDA',
      scl: 'SCL',
      isOn: () => isPowered('VCC', 'GND'),
      ...registerProtocol({
        count: memory.length,
        latch: measure,
        read: (register) => memory[register] ?? 0,
        write: (register, value) => {
          if (register === MOTION.power && value & MOTION_RESET) reset();
          else if (register !== MOTION.identity) memory[register] = value;
        },
      }),
    },
    update: () => {},
    read: () => null,
  };
}
