//! Runs one ESP32 per WebAssembly instance. `src/sim/esp32.ts` is the only caller.
//!
//! JavaScript passes data in through `alloc`. Functions with a list as result keep it here and return
//! its length in numbers. It starts at `result`, and stays there until the next call.

use std::cell::{Cell, RefCell};

use esp32::Machine;
use esp_periph::{i2c::I2cDevice, Device};
use esp_soc::board::{BoardEdge, SpiPins};
use esp_soc::{BoardModel, LoadKind, SocBus, Stop, StopRequest};
use xtensa_lx7::Core;

const PINS: usize = 40;
/// Pins from here on have no output.
const FIRST_INPUT_ONLY: usize = 34;
const FLASH_BYTES: usize = 4 * 1024 * 1024;
const MAC: [u8; 6] = [0x24, 0x6f, 0x28, 0, 0x11, 0x22];
/// How many instructions one processor core runs before the other gets its turn.
const QUANTUM: u32 = 256;
const UART0: usize = 0;

/// Pins that also work in deep sleep, with the register and the bit of their pull-down. The emulator
/// does not apply these. It does for other pins, and lets a pin without any pull read high.
const DEEP_SLEEP_PULL_DOWNS: [(usize, u32, u32); 12] = [
    (0, 0x3ff4_8498, 28),
    (2, 0x3ff4_849c, 28),
    (4, 0x3ff4_8494, 28),
    (12, 0x3ff4_84a8, 28),
    (13, 0x3ff4_84a4, 28),
    (14, 0x3ff4_84ac, 28),
    (15, 0x3ff4_84a0, 28),
    (25, 0x3ff4_8484, 28),
    (26, 0x3ff4_8488, 28),
    (27, 0x3ff4_84b0, 28),
    (32, 0x3ff4_848c, 23),
    (33, 0x3ff4_848c, 28),
];

// Parts are simulated in JavaScript. Pins are the ones that the program has chosen.
#[link(wasm_import_module = "env")]
extern "C" {
    /// Returns 1 if a part has this address.
    fn host_i2c_start(sda: u32, scl: u32, address: u32, is_read: u32) -> u32;
    /// Returns 1 if a part accepts the byte.
    fn host_i2c_write(byte: u32) -> u32;
    fn host_i2c_read() -> u32;
    fn host_i2c_stop();
    /// The program made a pin an output or an input. Always followed by `host_pins_changed`.
    fn host_output(pin: u32, is_output: u32);
    /// An output pin changed, at a clock cycle.
    fn host_level(cycle: f64, pin: u32, level: u32);
    /// All changes of a moment have been told.
    fn host_pins_changed();
    /// Sends a byte over SPI and returns the answer. Pins that it does not use are `NO_PIN`.
    fn host_spi(sck: u32, mosi: u32, miso: u32, byte: u32) -> u32;
}

const NO_PIN: u32 = u32::MAX;

/// The first pin of a mask.
fn first_pin(pins: u64) -> u32 {
    if pins == 0 { NO_PIN } else { pins.trailing_zeros() }
}

/// Passes on what happens on one pair of pins. The emulator tells a device of its own pins only.
struct HostI2c {
    sda: u8,
    scl: u8,
}

// SAFETY, for all calls: `esp32.ts` provides these functions. All they may call back is `drive`, which
// does not touch the emulator.
impl I2cDevice for HostI2c {
    fn pins(&self) -> Option<(u8, u8)> {
        Some((self.sda, self.scl))
    }
    fn start_address(&mut self, _: u8, address: u8, read: bool) -> bool {
        unsafe { host_i2c_start(self.sda.into(), self.scl.into(), address.into(), read.into()) != 0 }
    }
    fn write(&mut self, byte: u8) -> bool {
        unsafe { host_i2c_write(byte.into()) != 0 }
    }
    fn read(&mut self) -> u8 {
        unsafe { host_i2c_read() as u8 }
    }
    fn stop(&mut self) {
        unsafe { host_i2c_stop() }
    }
}

/// Lets a program use any two pins for I2C, as on the real chip.
fn attach_i2c(machine: &mut Machine) {
    for i2c in &mut machine.bus.periph.i2c {
        i2c.clear_devices();
        for sda in 0..FIRST_INPUT_ONLY as u8 {
            for scl in (0..FIRST_INPUT_ONLY as u8).filter(|scl| *scl != sda) {
                i2c.attach(0, Box::new(HostI2c { sda, scl }));
            }
        }
    }
}

/// Channels of the RMT, the part of the chip that sends precise pulses, mostly to color lights.
const RMT_CHANNELS: usize = 8;
/// Where its registers with the clock divider and the state of each channel start.
const RMT_CONF0: u32 = 0x20;
const RMT_STATUS: u32 = 0x60;
const RMT_IS_RUNNING: u32 = 1 << 24;

/// Passes on what happens at the pins while the program runs, so that parts react before it goes on.
/// It also notices when the RMT starts, and keeps what that has sent.
struct HostBoard {
    stop: StopRequest,
    /// The pins that are outputs.
    enabled: u64,
    cycle: u64,
}

impl BoardModel for HostBoard {
    fn name(&self) -> &'static str {
        "protopad"
    }
    fn gpio_output_at(&mut self, cycle: u64, changes: &[(u8, bool)], enabled: u64, _: u64) {
        self.cycle = cycle;
        let turned = self.enabled ^ enabled;
        self.enabled = enabled;
        for pin in (0..PINS as u32).filter(|pin| turned & (1 << pin) != 0) {
            unsafe { host_output(pin, (enabled >> pin & 1) as u32) }
        }
        for &(pin, level) in changes {
            unsafe { host_level(cycle as f64, pin.into(), level.into()) }
        }
        unsafe { host_pins_changed() }
        // The start of a message changes a pin. `run` then looks whether it was one.
        if !changes.is_empty() {
            self.stop.request();
        }
    }
    fn take_edges(&mut self) -> Vec<BoardEdge> {
        let cycle = self.cycle;
        let driven = DRIVEN.take().into_iter();
        driven.map(|(pin, level)| BoardEdge { cycle, pin, level }).collect()
    }
    fn released_inputs(&mut self) -> Vec<u8> {
        RELEASED.take()
    }
    fn uses_spi_pins(&self) -> bool {
        true
    }
    fn spi_transfer_pins(&mut self, _: u8, pins: SpiPins, tx: &[u8], rx_len: usize) -> Vec<u8> {
        let (sck, mosi) = (first_pin(pins.sclk), first_pin(pins.mosi));
        let miso = pins.miso.map_or(NO_PIN, u32::from);
        let mut answers: Vec<u8> = (0..tx.len().max(rx_len))
            .map(|i| unsafe {
                host_spi(sck, mosi, miso, tx.get(i).copied().unwrap_or(0xff).into()) as u8
            })
            .collect();
        answers.truncate(rx_len);
        answers
    }
    fn rmt_frame(&mut self, pin: u8, bits: &[bool]) {
        MESSAGES.with_borrow_mut(|messages| messages.push((pin, bits.to_vec())));
    }
}

struct Emulator {
    machine: Machine,
    /// How much slower than on a real chip the processor is.
    slowdown: u32,
    /// The clock divider that `slow_rmt` gave each channel of the RMT.
    rmt_dividers: [u32; RMT_CHANNELS],
    /// What the circuit applies to each pin, from 0 to 1.
    inputs: [Option<f64>; PINS],
    /// The level that `apply_inputs` gave each pin, to pass on changes only.
    applied: [Option<bool>; PINS],
}

thread_local! {
    static EMULATOR: RefCell<Option<Emulator>> = const { RefCell::new(None) };
    static MESSAGES: RefCell<Vec<(u8, Vec<bool>)>> = const { RefCell::new(Vec::new()) };
    /// What parts did to pins while the program ran, which the emulator has not taken yet.
    static DRIVEN: RefCell<Vec<(u8, bool)>> = const { RefCell::new(Vec::new()) };
    static RELEASED: RefCell<Vec<u8>> = const { RefCell::new(Vec::new()) };
    /// Pins that `drive` changed, so that `Emulator::applied` is not right for them. One bit each.
    static TOUCHED: Cell<u64> = const { Cell::new(0) };
    static RESULT: RefCell<Vec<f64>> = const { RefCell::new(Vec::new()) };
    static MESSAGE: RefCell<String> = const { RefCell::new(String::new()) };
}

fn with<T>(f: impl FnOnce(&mut Emulator) -> T) -> T {
    EMULATOR.with_borrow_mut(|emulator| f(emulator.as_mut().expect("start was not called")))
}

fn give(values: impl Iterator<Item = f64>) -> usize {
    RESULT.with_borrow_mut(|result| {
        result.clear();
        result.extend(values);
        result.len()
    })
}

#[no_mangle]
pub extern "C" fn alloc(len: usize) -> *mut u8 {
    Box::leak(vec![0u8; len].into_boxed_slice()).as_mut_ptr()
}

/// Takes back data that JavaScript put at an address from `alloc`.
fn take(ptr: *mut u8, len: usize) -> Vec<u8> {
    // SAFETY: esp32.ts passes on what `alloc(len)` returned, and uses it once.
    unsafe { Box::from_raw(std::ptr::slice_from_raw_parts_mut(ptr, len)) }.into_vec()
}

#[no_mangle]
pub extern "C" fn result() -> *const f64 {
    RESULT.with_borrow(|result| result.as_ptr())
}

/// The reason of a failed `start` or `run`, or of a crash of the emulator itself.
#[no_mangle]
pub extern "C" fn message() -> *const u8 {
    MESSAGE.with_borrow(|message| message.as_ptr())
}

#[no_mangle]
pub extern "C" fn message_length() -> usize {
    MESSAGE.with_borrow(|message| message.len())
}

fn fail(reason: String) -> u32 {
    MESSAGE.set(reason);
    1
}

/// Switches the ESP32 on, with the contents of its boot ROM and flash. Returns 1 if that fails.
/// Every instruction takes `cycles_per_instruction` of the chip's 240 MHz clock.
#[no_mangle]
pub extern "C" fn start(
    rom: *mut u8,
    rom_len: usize,
    flash: *mut u8,
    flash_len: usize,
    cycles_per_instruction: u32,
) -> u32 {
    std::panic::set_hook(Box::new(|info| MESSAGE.set(info.to_string())));
    let (rom, flash) = (take(rom, rom_len), take(flash, flash_len));
    let mut machine = esp32::machine(MAC, FLASH_BYTES);
    machine.bus.set_flash_size(FLASH_BYTES);
    // There is no clock or terminal here: JavaScript keeps the time and reads the serial port.
    machine.rt.enabled = false;
    machine.console.capture = true;
    for core in &mut machine.cores {
        core.set_jit(true);
    }
    let prepared = machine
        .set_approximate_jit_timing(cycles_per_instruction, QUANTUM)
        .and_then(|()| machine.load_input(LoadKind::Rom, &rom))
        .and_then(|()| machine.load_input(LoadKind::Flash, &flash));
    if let Err(reason) = prepared {
        return fail(reason);
    }
    machine.bus.board = Box::new(HostBoard { stop: machine.stop_request(), enabled: 0, cycle: 0 });
    machine.bus.attach_board_devices();
    machine.boot_rom();
    attach_i2c(&mut machine);
    EMULATOR.set(Some(Emulator {
        machine,
        slowdown: cycles_per_instruction,
        rmt_dividers: [0; RMT_CHANNELS],
        inputs: [None; PINS],
        applied: [None; PINS],
    }));
    0
}

/// Runs for a number of clock cycles. Returns 1 if the program cannot continue.
#[no_mangle]
pub extern "C" fn run(cycles: u32) -> u32 {
    with(|emulator| {
        emulator.apply_inputs();
        emulator.machine.max_cycles = emulator.machine.bus.cycles + u64::from(cycles);
        loop {
            let machine = &mut emulator.machine;
            match machine.run(u64::MAX) {
                Stop::Halted | Stop::MaxInsns => return 0,
                Stop::SwReset => {
                    machine.reboot();
                    attach_i2c(machine);
                    emulator.applied = [None; PINS];
                    emulator.apply_inputs();
                    return 0;
                }
                Stop::Requested => emulator.slow_rmt(),
                Stop::Unimplemented(pc, _) => {
                    return fail(format!("instruction at {pc:#x} is not supported"));
                }
                _ => return fail("the processor stopped".into()),
            }
        }
    })
}

/// Clock cycles since the start.
#[no_mangle]
pub extern "C" fn cycles() -> f64 {
    with(|emulator| emulator.machine.bus.cycles as f64)
}

/// Puts a level on a pin at once, or lets go of it if that is less than 0. This is for parts that react
/// while `run` works. Afterwards, `set_input` has to give the same level.
#[no_mangle]
pub extern "C" fn drive(pin: u8, level: f64) {
    TOUCHED.set(TOUCHED.get() | 1 << pin);
    DRIVEN.with_borrow_mut(|driven| {
        driven.retain(|(other, _)| *other != pin);
        if level >= 0.0 {
            driven.push((pin, level >= 0.5));
        }
    });
    RELEASED.with_borrow_mut(|released| {
        released.retain(|other| *other != pin);
        if level < 0.0 {
            released.push(pin);
        }
    });
}

/// Lists four numbers for each pin: whether it is an output, the frequency of its PWM signal or 0
/// without one, the share of the time that this signal is high, and its pull: 1 up, 0 down or -1 none.
#[no_mangle]
pub extern "C" fn pins() -> usize {
    let pins = with(|emulator| {
        std::array::from_fn::<_, PINS, _>(|pin| {
            let pull = emulator.pull_of(pin);
            let periph = &emulator.machine.bus.periph;
            let enabled = periph.gpio.gpio.enable & (1 << pin) != 0;
            let pwm = periph.pwm_output(pin as u32);
            let (frequency, duty) = pwm.unwrap_or((0.0, 0));
            let is_output = pin < FIRST_INPUT_ONLY && (enabled || pwm.is_some());
            [f64::from(u8::from(is_output)), frequency, f64::from(duty) / 65535.0, pull]
        })
    });
    give(pins.into_iter().flatten())
}

/// Sets what the circuit applies to a pin, from 0 to 1, or less than 0 for nothing.
#[no_mangle]
pub extern "C" fn set_input(pin: usize, level: f64) {
    with(|emulator| {
        if let Some(input) = emulator.inputs.get_mut(pin) {
            *input = (level >= 0.0).then_some(level);
        }
    });
}

/// Lists the messages that the RMT finished since the previous call. Each is its pin, the number of
/// bits, and the bits.
#[no_mangle]
pub extern "C" fn messages() -> usize {
    let messages = MESSAGES.take();
    give(messages.into_iter().flat_map(|(pin, bits)| {
        let head = [f64::from(pin), bits.len() as f64];
        head.into_iter().chain(bits.into_iter().map(|bit| f64::from(u8::from(bit))))
    }))
}

impl Emulator {
    /// Slows a message down as much as the processor. The program has to fill the RMT's memory again
    /// while it sends, and would be too late otherwise.
    fn slow_rmt(&mut self) {
        let rmt = &mut self.machine.bus.periph.rmt;
        for (channel, slowed) in self.rmt_dividers.iter_mut().enumerate() {
            let channel = channel as u32;
            if rmt.read(RMT_STATUS + 4 * channel) & RMT_IS_RUNNING == 0 {
                continue;
            }
            let register = RMT_CONF0 + 8 * channel;
            let config = rmt.read(register);
            let divider = config & 0xff;
            // The program has not set another one since the last message.
            if divider == *slowed {
                continue;
            }
            // Zero stands for 256, the slowest.
            if divider != 0 {
                *slowed = (divider * self.slowdown).min(0xff);
                rmt.write(register, config & !0xff | *slowed);
            }
        }
    }

    /// The pull that the program has switched on. Pins that also work in deep sleep have theirs in the
    /// register of the pull-down, where the pull-up is the bit before it.
    fn pull_of(&mut self, pin: usize) -> f64 {
        let bus = &mut self.machine.bus;
        let deep_sleep = DEEP_SLEEP_PULL_DOWNS.iter().find(|(other, ..)| *other == pin);
        let (up, down) = match (deep_sleep, bus.gpio_state(pin as u8)) {
            (Some(&(_, register, bit)), _) => {
                let value = bus.periph.read32(register);
                (value & (1 << (bit - 1)) != 0, value & (1 << bit) != 0)
            }
            (None, Some(state)) => (state.pull_up, state.pull_down),
            (None, None) => (false, false),
        };
        match (up, down) {
            (true, false) => 1.0,
            (false, true) => 0.0,
            _ => -1.0,
        }
    }

    fn apply_inputs(&mut self) {
        // What these say is in the inputs too.
        DRIVEN.take();
        RELEASED.take();
        let touched = TOUCHED.take();
        let bus = &mut self.machine.bus;
        for (pin, input) in self.inputs.iter().enumerate() {
            // Pins without an analog input refuse this.
            bus.adc_set_raw(pin as u8, (input.unwrap_or(0.0) * 4095.0).round() as u16);
            let level = match input {
                Some(level) => Some(*level >= 0.5),
                None => DEEP_SLEEP_PULL_DOWNS
                    .iter()
                    .find(|(deep_sleep_pin, ..)| *deep_sleep_pin == pin)
                    .map(|&(_, register, bit)| bus.periph.read32(register) & (1 << bit) == 0),
            };
            if level == self.applied[pin] && touched & (1 << pin) == 0 {
                continue;
            }
            self.applied[pin] = level;
            match level {
                Some(level) => bus.gpio_set_input(pin as u8, level),
                None => bus.gpio_release_input(pin as u8),
            }
            bus.irq_dirty = true;
        }
    }
}

/// Bytes that the program sent over its main serial port since the previous call.
#[no_mangle]
pub extern "C" fn read_serial() -> usize {
    let sent = with(|emulator| {
        let console = &mut emulator.machine.console;
        console.all.clear();
        std::mem::take(&mut console.uart0)
    });
    give(sent.into_iter().map(f64::from))
}

/// How many bytes the serial port can receive now without losing any.
#[no_mangle]
pub extern "C" fn serial_room() -> usize {
    with(|emulator| emulator.machine.bus.uart_input_room(UART0))
}

#[no_mangle]
pub extern "C" fn send_serial(ptr: *mut u8, len: usize) {
    let data = take(ptr, len);
    with(|emulator| emulator.machine.bus.uart_input(UART0, &data));
}
