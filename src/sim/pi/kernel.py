"""Prepares Python for ProtoPad, before the user's program: threads, time, the terminal and the pins.

Python in the browser has no threads. Here they take turns on simulated time: only one runs, until it
waits for something. `host` is the scheduler in `src/sim/pi.ts`, which decides who is next.
"""

import _thread
import atexit
import builtins
import io
import itertools
import os
import signal
import sys
import threading
import time
import traceback
import types

import host
from pyodide.ffi import create_proxy, run_sync

PROGRAM = "main.py"

# How long things take, in simulated microseconds. Without this, a loop that never sleeps would stop
# the clock. A pin takes about this long through gpiozero on a real Raspberry Pi.
PIN_ACCESS = 25
LOOP_STEP = 2
PRINT = 500
# A byte and its acknowledgement at 100 kHz.
I2C_BYTE = 90
# How long a thread runs before others get a turn.
TURN = 1000

_thread_ids = itertools.count(2)
_current = 1
# Time that the current thread used since the host's clock last moved.
_used = 0


def now():
    return host.now() + _used


def block(token, deadline=None):
    """Lets others run until the token is woken, or the deadline. Returns whether it was woken."""
    global _current, _used
    me = _current
    _used = 0
    woken = run_sync(host.block(token, -1 if deadline is None else deadline))
    _current = me
    return woken


def spend(microseconds):
    global _used
    _used += microseconds
    if _used >= TURN:
        block(host.token(), now())


# --- Threads. Python's own `threading` works on top of these few functions.


class Lock:
    def __init__(self):
        self._locked = False
        self._waiting = []

    def acquire(self, blocking=True, timeout=-1):
        deadline = None if timeout is None or timeout < 0 else now() + timeout * 1e6
        while self._locked:
            if not blocking or (deadline is not None and now() >= deadline):
                return False
            token = host.token()
            self._waiting.append(token)
            if not block(token, deadline) and token in self._waiting:
                self._waiting.remove(token)
        self._locked = True
        return True

    def release(self):
        if not self._locked:
            raise RuntimeError("release unlocked lock")
        self._locked = False
        if self._waiting:
            host.wake(self._waiting.pop(0))

    def locked(self):
        return self._locked

    def _at_fork_reinit(self):
        self.__init__()

    def __enter__(self):
        return self.acquire()

    def __exit__(self, *_):
        self.release()


class ThreadHandle:
    def __init__(self):
        self.ident = None
        self._is_done = False
        self._running = Lock()
        self._running.acquire()

    def is_done(self):
        return self._is_done

    def _set_done(self):
        if not self._is_done:
            self._is_done = True
            self._running.release()

    def join(self, timeout=None):
        if not self._is_done and self._running.acquire(timeout=-1 if timeout is None else timeout):
            self._running.release()


def start_thread(function, handle=None, daemon=True):
    handle = handle or ThreadHandle()
    handle.ident = next(_thread_ids)

    def run():
        global _current
        _current = handle.ident
        try:
            function()
        except SystemExit:
            pass
        finally:
            handle._set_done()

    host.spawn(create_proxy(run))
    return handle


def start_new_thread(function, args, kwargs=None):
    return start_thread(lambda: function(*args, **(kwargs or {}))).ident


threading._start_joinable_thread = start_thread
threading._ThreadHandle = ThreadHandle
threading.Lock = threading._allocate_lock = _thread.allocate_lock = Lock
threading.RLock = threading._PyRLock
threading.get_ident = _thread.get_ident = lambda: _current
_thread.start_new_thread = start_new_thread
threading._main_thread._ident = 1
threading._active.clear()
threading._active[1] = threading._main_thread


# --- Time


def sleep(seconds):
    if seconds < 0:
        raise ValueError("sleep length must be non-negative")
    block(host.token(), now() + seconds * 1e6)


_epoch = time.time()
time.sleep = sleep
time.time = lambda: _epoch + now() / 1e6
time.time_ns = lambda: int(time.time() * 1e9)
time.monotonic = time.perf_counter = lambda: now() / 1e6
time.monotonic_ns = time.perf_counter_ns = lambda: int(now() * 1000)
signal.pause = lambda: block(host.token())


# --- The terminal, which is the serial monitor


class Output(io.TextIOBase):
    encoding = "utf-8"

    def writable(self):
        return True

    def write(self, text):
        host.write(str(text))
        spend(PRINT)
        return len(text)


class Input(io.TextIOBase):
    encoding = "utf-8"

    def __init__(self):
        self._text = ""
        self._reader = None

    def readable(self):
        return True

    def receive(self, text):
        self._text += text
        if self._reader:
            host.wake(self._reader)

    def readline(self, size=-1):
        while "\n" not in self._text:
            self._reader = host.token()
            block(self._reader)
        line, _, self._text = self._text.partition("\n")
        return line + "\n"


def read_input(prompt=""):
    sys.stdout.write(prompt)
    return sys.stdin.readline().rstrip("\r\n")


sys.stdout = sys.stderr = Output()
sys.stdin = Input()
builtins.input = read_input
receive_text = sys.stdin.receive


# --- The pins: a stand-in for `lgpio`, the driver that gpiozero uses on a real Raspberry Pi

lgpio = types.ModuleType("lgpio")
lgpio.error = type("error", (Exception,), {})
lgpio.RISING_EDGE, lgpio.FALLING_EDGE, lgpio.BOTH_EDGES = 1, 2, 3
lgpio.SET_PULL_UP, lgpio.SET_PULL_DOWN, lgpio.SET_PULL_NONE = 32, 64, 128
_PULLS = 32 | 64 | 128
_IS_OUTPUT = 2

_modes = {}
_callbacks = []
_edges = []
_edge_token = None


def claim_input(chip, pin, flags=0):
    _modes[pin] = flags & _PULLS
    host.setInput(pin, bool(flags & lgpio.SET_PULL_UP), now())
    return 0


def claim_output(chip, pin, level=0, flags=0):
    _modes[pin] = _IS_OUTPUT
    host.setOutput(pin, bool(level), now())
    return 0


def read_pin(chip, pin):
    spend(PIN_ACCESS)
    return int(host.read(pin, now()))


def write_pin(chip, pin, level):
    spend(PIN_ACCESS)
    host.setOutput(pin, bool(level), now())
    return 0


def set_pwm(chip, pin, frequency, duty, offset=0, cycles=0):
    if not 0 <= duty <= 100:
        raise lgpio.error("bad PWM duty cycle")
    host.setPwm(pin, frequency, duty / 100, now())
    return 0


class Callback:
    def __init__(self, chip, pin, edge=1, func=None):
        self.chip, self.pin, self.edge, self.func = chip, pin, edge, func
        _callbacks.append(self)

    def cancel(self):
        if self in _callbacks:
            _callbacks.remove(self)


def no_effect(*_):
    return 0


lgpio.gpiochip_open = lgpio.gpiochip_close = lgpio.gpio_free = no_effect
# Virtual buttons do not bounce.
lgpio.gpio_set_debounce_micros = no_effect
lgpio.gpio_claim_input = claim_input
lgpio.gpio_claim_output = claim_output
lgpio.gpio_claim_alert = lambda chip, pin, edges, flags=0, notify=None: claim_input(
    chip, pin, flags
)
lgpio.gpio_get_mode = lambda chip, pin: _modes.get(pin, 0)
lgpio.gpio_read = read_pin
lgpio.gpio_write = write_pin
lgpio.tx_pwm = set_pwm
lgpio.callback = Callback

def i2c_transfer(address, sent=None, length=0):
    """Sends bytes to a part, or reads some if there are none to send."""
    try:
        if not host.i2cStart(address, sent is None, now()):
            raise OSError(121, "Remote I/O error")
        spend(I2C_BYTE)
        if sent is None:
            return [host.i2cRead() for _ in range(length)]
        for byte in sent:
            host.i2cWrite(byte)
    finally:
        host.i2cStop()
        spend(I2C_BYTE * (length or len(sent)))


lgpio.i2c_transfer = i2c_transfer
sys.modules["lgpio"] = lgpio


def pin_changed(pin, level, at):
    """Called by the host when the circuit changes an input."""
    _edges.append((pin, level, int(at * 1000)))
    if _edge_token:
        host.wake(_edge_token)


def report_edges():
    global _edge_token
    while True:
        while _edges:
            pin, level, at = _edges.pop(0)
            wanted = lgpio.RISING_EDGE if level else lgpio.FALLING_EDGE
            for callback in list(_callbacks):
                if callback.pin == pin and callback.edge & wanted:
                    callback.func(callback.chip, pin, int(level), at)
        _edge_token = host.token()
        block(_edge_token)


sys.path.append("/usr/lib/python3/dist-packages")

# gpiozero reads here which Raspberry Pi this is: a 4B.
os.makedirs("/proc", exist_ok=True)
with open("/proc/cpuinfo", "w") as file:
    file.write("Revision\t: c03115\n")
os.environ["GPIOZERO_PIN_FACTORY"] = "lgpio"

# Loading these takes half a second, so do it before the user is waiting.
import gpiozero  # noqa: E402
import gpiozero.pins.lgpio  # noqa: E402, F401

# --- The user's program


def count_loops():
    """Lets time pass in every loop of the program, also when it never waits."""
    events = sys.monitoring.events

    def jumped(code, *_):
        if code.co_filename != PROGRAM:
            return sys.monitoring.DISABLE
        spend(LOOP_STEP)

    sys.monitoring.use_tool_id(3, "protopad")
    sys.monitoring.register_callback(3, events.JUMP, jumped)
    sys.monitoring.set_events(3, events.JUMP)


def report_error(error):
    """Prints the error like Python does, and returns its message, line and column."""
    if isinstance(error, SyntaxError) and error.filename == PROGRAM:
        lines = traceback.format_exception_only(error)
        line, column = error.lineno, error.offset
    else:
        # Without the step that started the program, which is ours.
        trace = error.__traceback__ and error.__traceback__.tb_next
        lines = traceback.format_exception(type(error), error, trace)
        steps = [step for step in traceback.extract_tb(trace) if step.filename == PROGRAM]
        line = steps[-1].lineno if steps else None
        column = None
    sys.stderr.write("".join(lines))
    return traceback.format_exception_only(error)[-1].strip(), line, column


def start(source):
    # Python shows the lines of the program in its error messages.
    os.makedirs("/home/pi", exist_ok=True)
    os.chdir("/home/pi")
    sys.path.insert(0, "/home/pi")
    with open(PROGRAM, "w") as file:
        file.write(source)
    count_loops()

    def run():
        global _current
        _current = 1
        threading.Thread(target=report_edges, daemon=True).start()
        problem = (None, None, None)
        try:
            module = types.ModuleType("__main__")
            sys.modules["__main__"] = module
            exec(compile(source, PROGRAM, "exec"), module.__dict__)
        except SystemExit:
            pass
        except BaseException as error:
            problem = report_error(error)
        for thread in threading.enumerate():
            if not thread.daemon and thread is not threading.current_thread():
                thread.join()
        # As on a real Raspberry Pi, gpiozero switches its pins off at the end.
        atexit._run_exitfuncs()
        host.end(*problem)

    host.spawn(create_proxy(run))
