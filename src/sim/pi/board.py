"""The names that Adafruit's libraries use for the pins of a Raspberry Pi: `board.D4` is GPIO 4."""


class Pin:
    def __init__(self, id):
        self.id = id

    def __repr__(self):
        return str(self.id)


for _gpio in range(28):
    globals()[f"D{_gpio}"] = Pin(_gpio)
SDA, SCL = D2, D3  # noqa: F821
MISO, MOSI, SCLK, CE0, CE1 = D9, D10, D11, D8, D7  # noqa: F821
TXD, RXD = D14, D15  # noqa: F821
