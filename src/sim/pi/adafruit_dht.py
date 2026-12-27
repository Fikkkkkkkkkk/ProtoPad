"""Adafruit's library for the DHT22, on top of ProtoPad's `lgpio`.

The original needs an extra program to time the signal. This follows its documented behaviour:
https://docs.circuitpython.org/projects/dht/
"""

import time

import lgpio

# The sensor needs a pause between measurements. Until then, the last result stays.
_PAUSE = 2.0
_REQUEST = 0.001
_ANSWER = 0.01
# A longer pulse than this is a 1, in nanoseconds.
_ONE = 50_000


class DHT22:
    def __init__(self, pin, use_pulseio=False):
        self._gpio = pin.id
        self._last = None
        self._temperature = self._humidity = None

    def _pulses(self):
        """Asks the sensor, and returns how long its signal was high each time."""
        changes = []
        lgpio.gpio_claim_output(0, self._gpio, 0)
        time.sleep(_REQUEST)
        callback = lgpio.callback(
            0, self._gpio, lgpio.BOTH_EDGES, lambda chip, gpio, level, at: changes.append((level, at))
        )
        lgpio.gpio_claim_input(0, self._gpio, lgpio.SET_PULL_UP)
        time.sleep(_ANSWER)
        callback.cancel()
        pairs = zip(changes, changes[1:])
        return [end - start for (level, start), (_, end) in pairs if level]

    def measure(self):
        if self._last is not None and time.monotonic() - self._last < _PAUSE:
            return
        self._last = time.monotonic()
        pulses = self._pulses()
        if not pulses:
            self._temperature = self._humidity = None
            raise RuntimeError("DHT sensor not found, check wiring")
        # The first pulse only says that the sensor is ready.
        bits = [pulse > _ONE for pulse in pulses[1:]]
        if len(bits) != 40:
            raise RuntimeError("A full buffer was not returned. Try again.")
        value = sum(bit << (39 - i) for i, bit in enumerate(bits))
        wet_high, wet, warm_high, warm, check = value.to_bytes(5, "big")
        if (wet_high + wet + warm_high + warm) & 0xFF != check:
            raise RuntimeError("Checksum did not validate. Try again.")
        self._humidity = (wet_high << 8 | wet) / 10
        size = ((warm_high & 0x7F) << 8 | warm) / 10
        self._temperature = -size if warm_high & 0x80 else size

    @property
    def temperature(self):
        self.measure()
        return self._temperature

    @property
    def humidity(self):
        self.measure()
        return self._humidity

    def exit(self):
        lgpio.gpio_claim_input(0, self._gpio)

    def __enter__(self):
        return self

    def __exit__(self, *_):
        self.exit()


# It uses the same signal.
DHT21 = DHT22
