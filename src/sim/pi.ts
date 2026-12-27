import { loadPyodide } from 'pyodide';
import type { Board, PinInputs, ProgramEnd } from './board';
import { createOutputs } from './outputs';
import kernel from './pi/kernel.py?raw';
import rpiGpio from './pi/rpi_gpio.py?raw';
import { PI_GPIOS, piPin } from './pins';

/** What the emulator needs besides the program. */
export interface PiFiles {
  /** Where Python itself is: a folder with the files of the `pyodide` package. */
  python: string;
  /** Python libraries, as wheels. */
  libraries: ArrayBuffer[];
}

/** Something that a Python thread waits for. */
interface Token {
  resolve: ((wasWoken: boolean) => void) | null;
  wasWoken: boolean;
  deadline: number;
}

/** A Python function that can wait, which `callPromising` allows. */
interface Task {
  callPromising: () => Promise<unknown>;
  destroy: () => void;
}

/** Where `server/pyodidePlugin.ts` puts Python. */
const PYTHON_PATH = '/pyodide/';
/** Where Raspberry Pi OS keeps Python libraries, which shows in error messages. */
const LIBRARIES = '/usr/lib/python3/dist-packages';

/** Gets Python ready. This takes seconds, so it is worth doing before the user wants to run. */
export async function loadPi(): Promise<(program: string) => Board> {
  const urls = [
    new URL('./pi/colorzero-2.0-py2.py3-none-any.whl', import.meta.url),
    new URL('./pi/gpiozero-2.0.1.post3-py3-none-any.whl', import.meta.url),
  ];
  const libraries = await Promise.all(
    urls.map(async (url) => {
      const response = await fetch(url);
      if (!response.ok) throw new Error('A Python library could not be loaded');
      return response.arrayBuffer();
    }),
  );
  return preparePi({ python: new URL(PYTHON_PATH, self.location.origin).href, libraries });
}

/**
 * Prepares a Raspberry Pi. There is no emulated processor: the browser runs Python, and the pins and
 * the clock are ours. The result starts a program, once.
 */
export async function preparePi(files: PiFiles): Promise<(program: string) => Board> {
  if (!('Suspending' in WebAssembly)) {
    throw new Error('This browser cannot run Python programs. Update it to the latest version.');
  }
  const outputs = createOutputs(PI_GPIOS.map(piPin));
  /** What the circuit applies to each pin, by GPIO number. */
  let inputs = new Map<number, boolean>();
  const pullUps = new Set<number>();
  const readInput = (gpio: number) => inputs.get(gpio) ?? pullUps.has(gpio);
  const read = (gpio: number) =>
    outputs.isOutput(piPin(gpio)) ? outputs.isHigh(piPin(gpio)) : readInput(gpio);

  let now = 0;
  let printed = '';
  let end: ProgramEnd | null = null;
  /** Threads that can continue, and those that wait. */
  const ready: (() => void)[] = [];
  const waiting = new Set<Token>();
  /** Tells `run` that the current thread waits or has finished. */
  let pause = () => {};

  const host = {
    now: () => now,
    token: (): Token => ({ resolve: null, wasWoken: false, deadline: Number.POSITIVE_INFINITY }),
    block: (token: Token, deadline: number) =>
      new Promise<boolean>((resolve) => {
        token.resolve = resolve;
        if (deadline >= 0) token.deadline = deadline;
        if (token.wasWoken) ready.push(() => resolve(true));
        else waiting.add(token);
        pause();
      }),
    wake: (token: Token) => {
      if (token.wasWoken) return;
      token.wasWoken = true;
      if (waiting.delete(token)) ready.push(() => token.resolve?.(true));
    },
    spawn: (task: Task) => {
      ready.push(() => {
        const finish = () => {
          task.destroy();
          pause();
        };
        task.callPromising().then(finish, (error: unknown) => {
          end ??= { message: String(error), line: null, column: null };
          finish();
        });
      });
    },
    setInput: (gpio: number, hasPullUp: boolean, at: number) => {
      outputs.advanceTo(at);
      outputs.setPwm(piPin(gpio), 0, 0);
      outputs.setLevel(piPin(gpio), false);
      outputs.setOutput(piPin(gpio), false);
      if (hasPullUp) pullUps.add(gpio);
      else pullUps.delete(gpio);
    },
    setOutput: (gpio: number, isHigh: boolean, at: number) => {
      outputs.advanceTo(at);
      outputs.setPwm(piPin(gpio), 0, 0);
      outputs.setOutput(piPin(gpio), true);
      outputs.setLevel(piPin(gpio), isHigh);
    },
    setPwm: (gpio: number, frequency: number, duty: number, at: number) => {
      outputs.advanceTo(at);
      outputs.setOutput(piPin(gpio), true);
      outputs.setPwm(piPin(gpio), frequency, duty);
    },
    read,
    write: (text: string) => {
      printed += text;
    },
    end: (message?: string, line?: number, column?: number) => {
      end = { message: message ?? null, line: line ?? null, column: column ?? null };
    },
  };

  const python = await loadPyodide({ indexURL: files.python });
  python.FS.mkdirTree(LIBRARIES);
  for (const library of files.libraries) {
    python.unpackArchive(library, 'wheel', { extractDir: LIBRARIES });
  }
  python.FS.mkdirTree(`${LIBRARIES}/RPi`);
  python.FS.writeFile(`${LIBRARIES}/RPi/__init__.py`, '');
  python.FS.writeFile(`${LIBRARIES}/RPi/GPIO.py`, rpiGpio);
  python.registerJsModule('host', host);
  await python.runPythonAsync(kernel);
  const pinChanged = python.globals.get('pin_changed') as (gpio: number, isHigh: boolean) => void;
  const receiveText = python.globals.get('receive_text') as (text: string) => void;
  const start = python.globals.get('start') as (source: string) => void;

  /** The next thread to continue before a moment, moving the clock if all of them are waiting. */
  const next = (before: number) => {
    const task = ready.shift();
    if (task) return task;
    let first: Token | null = null;
    for (const token of waiting) {
      if (token.deadline <= before && (!first || token.deadline < first.deadline)) first = token;
    }
    if (!first) return null;
    const { deadline, resolve } = first;
    waiting.delete(first);
    now = Math.max(now, deadline);
    outputs.advanceTo(now);
    return () => resolve?.(false);
  };

  return (program) => {
    start(program);
    return {
      run: async (microseconds) => {
        const until = now + microseconds;
        while (!end) {
          const task = next(until);
          if (!task) break;
          const paused = new Promise<void>((resolve) => {
            pause = resolve;
          });
          task();
          await paused;
        }
        now = until;
        outputs.advanceTo(now);
        return microseconds;
      },
      end: () => end,
      readLevels: outputs.readLevels,
      readSerial: () => {
        const text = printed;
        printed = '';
        return text;
      },
      sendSerial: receiveText,
      setInputs: (levels: PinInputs) => {
        const before = PI_GPIOS.map(read);
        inputs = new Map();
        for (const gpio of PI_GPIOS) {
          const level = levels[piPin(gpio)];
          if (level !== undefined) inputs.set(gpio, level >= 0.5);
        }
        PI_GPIOS.forEach((gpio, i) => {
          if (read(gpio) !== before[i]) pinChanged(gpio, read(gpio));
        });
      },
      isHigh: outputs.isHigh,
      onPinChange: outputs.onPinChange,
      time: outputs.time,
    };
  };
}
