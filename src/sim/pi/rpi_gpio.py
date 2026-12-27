"""The `RPi.GPIO` library, which many older programs use, on top of ProtoPad's `lgpio`.

The original talks to the hardware directly. This follows its documented behaviour:
https://sourceforge.net/p/raspberry-gpio-python/wiki/Home/
"""

import threading
import time
import warnings

import lgpio

VERSION = "0.7.2"
RPI_REVISION = 3
RPI_INFO = {
    "P1_REVISION": 3,
    "REVISION": "c03115",
    "TYPE": "Pi 4 Model B",
    "MANUFACTURER": "Sony UK",
    "PROCESSOR": "BCM2711",
    "RAM": "4G",
}
LOW, HIGH = 0, 1
OUT, IN = 0, 1
SERIAL, SPI, I2C, HARD_PWM, UNKNOWN = 40, 41, 42, 43, -1
BOARD, BCM = 10, 11
PUD_OFF, PUD_DOWN, PUD_UP = 20, 21, 22
RISING, FALLING, BOTH = 31, 32, 33

# GPIO numbers by position on the header.
_HEADER = {
    3: 2, 5: 3, 7: 4, 8: 14, 10: 15, 11: 17, 12: 18, 13: 27, 15: 22, 16: 23, 18: 24, 19: 10,
    21: 9, 22: 25, 23: 11, 24: 8, 26: 7, 27: 0, 28: 1, 29: 5, 31: 6, 32: 12, 33: 13, 35: 19,
    36: 16, 37: 26, 38: 20, 40: 21,
}  # fmt: skip
_PULLS = {
    PUD_OFF: lgpio.SET_PULL_NONE,
    PUD_DOWN: lgpio.SET_PULL_DOWN,
    PUD_UP: lgpio.SET_PULL_UP,
}
_EDGES = {RISING: lgpio.RISING_EDGE, FALLING: lgpio.FALLING_EDGE, BOTH: lgpio.BOTH_EDGES}

_mode = None
_directions = {}
_events = {}
_pwms = {}


class _Event:
    def __init__(self, channel, gpio, edge, bouncetime):
        self.channel, self.edge = channel, edge
        self.functions = []
        self.detected = threading.Event()
        self._pause = (bouncetime or 0) / 1000
        self._last = None
        self._callback = lgpio.callback(0, gpio, _EDGES[edge], self._happened)

    def _happened(self, chip, gpio, level, at):
        now = at / 1e9
        if self._last is not None and now - self._last < self._pause:
            return
        self._last = now
        self.detected.set()
        for function in list(self.functions):
            function(self.channel)

    def cancel(self):
        self._callback.cancel()


def _gpio(channel):
    if _mode is None:
        raise RuntimeError(
            "Please set pin numbering mode using GPIO.setmode(GPIO.BOARD) or GPIO.setmode(GPIO.BCM)"
        )
    gpio = _HEADER.get(channel) if _mode == BOARD else channel
    if not isinstance(gpio, int) or not 0 <= gpio <= 27:
        raise ValueError("The channel sent is invalid on a Raspberry Pi")
    return gpio


def _several(value):
    return list(value) if isinstance(value, (list, tuple)) else [value]


def _need(channel, direction, message):
    gpio = _gpio(channel)
    if _directions.get(gpio) != direction:
        raise RuntimeError(message)
    return gpio


def setmode(mode):
    global _mode
    if mode not in (BOARD, BCM):
        raise ValueError("An invalid mode was passed to setmode()")
    if _mode is not None and mode != _mode:
        raise ValueError("A different mode has already been set!")
    _mode = mode


def getmode():
    return _mode


def setwarnings(enabled):
    pass


def setup(channel, direction, pull_up_down=PUD_OFF, initial=None):
    if direction not in (IN, OUT):
        raise ValueError("An invalid direction was passed to setup()")
    if direction == OUT and pull_up_down != PUD_OFF:
        raise ValueError("pull_up_down parameter is not valid for outputs")
    if direction == IN and initial is not None:
        raise ValueError("initial parameter is not valid for inputs")
    for each in _several(channel):
        gpio = _gpio(each)
        if direction == IN:
            lgpio.gpio_claim_input(0, gpio, _PULLS[pull_up_down])
        else:
            lgpio.gpio_claim_output(0, gpio, int(bool(initial)))
        _directions[gpio] = direction


def output(channel, value):
    channels = _several(channel)
    values = _several(value)
    if len(values) == 1:
        values *= len(channels)
    if len(values) != len(channels):
        raise RuntimeError("Number of channels != number of values")
    for each, level in zip(channels, values):
        gpio = _need(each, OUT, "The GPIO channel has not been set up as an OUTPUT")
        lgpio.gpio_write(0, gpio, bool(level))


def input(channel):
    gpio = _gpio(channel)
    if gpio not in _directions:
        raise RuntimeError("You must setup() the GPIO channel first")
    return lgpio.gpio_read(0, gpio)


def gpio_function(channel):
    return _directions.get(_gpio(channel), IN)


def add_event_detect(channel, edge, callback=None, bouncetime=None):
    gpio = _need(channel, IN, "You must setup() the GPIO channel as an input first")
    if edge not in _EDGES:
        raise ValueError("The edge must be set to RISING, FALLING or BOTH")
    if gpio in _events:
        raise RuntimeError("Conflicting edge detection already enabled for this GPIO channel")
    _events[gpio] = _Event(channel, gpio, edge, bouncetime)
    if callback:
        _events[gpio].functions.append(callback)


def add_event_callback(channel, callback):
    gpio = _gpio(channel)
    if gpio not in _events:
        raise RuntimeError(
            "Add event detection using add_event_detect first before adding a callback"
        )
    _events[gpio].functions.append(callback)


def event_detected(channel):
    event = _events.get(_gpio(channel))
    if not event or not event.detected.is_set():
        # Programs ask this in a loop, which takes time on a real Raspberry Pi too.
        time.sleep(0.00002)
        return False
    event.detected.clear()
    return True


def remove_event_detect(channel):
    event = _events.pop(_gpio(channel), None)
    if event:
        event.cancel()


def wait_for_edge(channel, edge, bouncetime=None, timeout=None):
    gpio = _need(channel, IN, "You must setup() the GPIO channel as an input first")
    if gpio in _events:
        raise RuntimeError("Conflicting edge detection events already exist for this GPIO channel")
    event = _Event(channel, gpio, edge, bouncetime)
    try:
        return channel if event.detected.wait(timeout and timeout / 1000) else None
    finally:
        event.cancel()


class PWM:
    def __init__(self, channel, frequency):
        self._gpio = _need(channel, OUT, "You must setup() the GPIO channel as an output first")
        if self._gpio in _pwms:
            raise RuntimeError("A PWM object already exists for this GPIO channel")
        self._is_on = False
        self._duty = 0
        self.ChangeFrequency(frequency)
        _pwms[self._gpio] = self

    def _update(self):
        if self._is_on:
            lgpio.tx_pwm(0, self._gpio, self._frequency, self._duty)

    def start(self, dutycycle):
        self.ChangeDutyCycle(dutycycle)
        self._is_on = True
        self._update()

    def ChangeDutyCycle(self, dutycycle):
        if not 0 <= dutycycle <= 100:
            raise ValueError("dutycycle must have a value from 0.0 to 100.0")
        self._duty = dutycycle
        self._update()

    def ChangeFrequency(self, frequency):
        if frequency <= 0:
            raise ValueError("frequency must be greater than 0.0")
        self._frequency = frequency
        self._update()

    def stop(self):
        if self._is_on:
            self._is_on = False
            lgpio.gpio_claim_output(0, self._gpio, 0)

    def __del__(self):
        if _pwms.get(self._gpio) is self:
            del _pwms[self._gpio]
            self.stop()


def cleanup(channel=None):
    global _mode
    if channel is None:
        gpios = list(_directions)
        if not gpios:
            warnings.warn(
                "No channels have been set up yet - nothing to clean up!  "
                "Try cleaning up at the end of your program instead!",
                RuntimeWarning,
                stacklevel=2,
            )
    else:
        gpios = [_gpio(each) for each in _several(channel)]
    for gpio in gpios:
        event = _events.pop(gpio, None)
        if event:
            event.cancel()
        pwm = _pwms.pop(gpio, None)
        if pwm:
            pwm.stop()
        if _directions.pop(gpio, None) is not None:
            lgpio.gpio_claim_input(0, gpio, lgpio.SET_PULL_NONE)
    if channel is None:
        _mode = None
