"""The `smbus2` library, and the older `smbus`, on top of ProtoPad's `lgpio`.

The originals use a part of Linux. This follows the documented behaviour:
https://smbus2.readthedocs.io/
"""

import lgpio

I2C_SMBUS_BLOCK_MAX = 32


class i2c_msg:
    def __init__(self, address, data=None, length=0):
        self.addr = address
        self._data = data
        self.len = length if data is None else len(data)
        self._received = []

    @staticmethod
    def read(address, length):
        return i2c_msg(address, length=length)

    @staticmethod
    def write(address, buf):
        data = buf.encode("latin-1") if isinstance(buf, str) else buf
        return i2c_msg(address, [int(byte) for byte in data])

    def __iter__(self):
        return iter(self._received if self._data is None else self._data)

    def __bytes__(self):
        return bytes(iter(self))

    def __len__(self):
        return self.len


class SMBus:
    def __init__(self, bus=None, force=False):
        self._is_open = False
        if bus is not None:
            self.open(bus)

    def open(self, bus):
        # Only the first bus is on the header, at GPIO 2 and 3.
        if bus not in (1, "/dev/i2c-1"):
            raise FileNotFoundError(2, "No such file or directory", f"/dev/i2c-{bus}")
        self._is_open = True

    def close(self):
        self._is_open = False

    def __enter__(self):
        return self

    def __exit__(self, *_):
        self.close()

    def _send(self, address, *data):
        if not self._is_open:
            raise OSError(9, "Bad file descriptor")
        lgpio.i2c_transfer(address, [byte & 0xFF for byte in data])

    def _receive(self, address, length):
        if not self._is_open:
            raise OSError(9, "Bad file descriptor")
        return lgpio.i2c_transfer(address, length=length)

    def write_quick(self, i2c_addr, force=None):
        self._send(i2c_addr)

    def read_byte(self, i2c_addr, force=None):
        return self._receive(i2c_addr, 1)[0]

    def write_byte(self, i2c_addr, value, force=None):
        self._send(i2c_addr, value)

    def read_byte_data(self, i2c_addr, register, force=None):
        return self.read_i2c_block_data(i2c_addr, register, 1)[0]

    def write_byte_data(self, i2c_addr, register, value, force=None):
        self._send(i2c_addr, register, value)

    def read_word_data(self, i2c_addr, register, force=None):
        low, high = self.read_i2c_block_data(i2c_addr, register, 2)
        return high << 8 | low

    def write_word_data(self, i2c_addr, register, value, force=None):
        self._send(i2c_addr, register, value, value >> 8)

    def read_i2c_block_data(self, i2c_addr, register, length=I2C_SMBUS_BLOCK_MAX, force=None):
        self._send(i2c_addr, register)
        return self._receive(i2c_addr, length)

    def write_i2c_block_data(self, i2c_addr, register, data, force=None):
        if len(data) > I2C_SMBUS_BLOCK_MAX:
            raise ValueError(f"Data length cannot exceed {I2C_SMBUS_BLOCK_MAX} bytes")
        self._send(i2c_addr, register, *data)

    def i2c_rdwr(self, *i2c_msgs):
        for message in i2c_msgs:
            if message._data is None:
                message._received = self._receive(message.addr, message.len)
            else:
                self._send(message.addr, *message._data)
