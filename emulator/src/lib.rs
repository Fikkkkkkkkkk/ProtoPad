//! Runs one ESP32 per WebAssembly instance. `src/sim/esp32.ts` is the only caller.
//!
//! JavaScript passes data in through `alloc`. Functions with a list as result keep it here and return
//! its length in numbers. It starts at `result`, and stays there until the next call.

use std::cell::RefCell;

use esp32::Machine;
use esp_soc::{LoadKind, SocBus, Stop};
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

struct Emulator {
    machine: Machine,
    /// What the circuit applies to each pin, from 0 to 1.
    inputs: [Option<f64>; PINS],
    /// The level that `apply_inputs` gave each pin, to pass on changes only.
    applied: [Option<bool>; PINS],
}

thread_local! {
    static EMULATOR: RefCell<Option<Emulator>> = const { RefCell::new(None) };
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
    machine.bus.gpio_events = Some(Vec::new());
    machine.boot_rom();
    EMULATOR.set(Some(Emulator { machine, inputs: [None; PINS], applied: [None; PINS] }));
    0
}

/// Runs for a number of clock cycles. Returns 1 if the program cannot continue.
#[no_mangle]
pub extern "C" fn run(cycles: u32) -> u32 {
    with(|emulator| {
        emulator.apply_inputs();
        let machine = &mut emulator.machine;
        machine.max_cycles = machine.bus.cycles + u64::from(cycles);
        loop {
            match machine.run(u64::MAX) {
                Stop::Halted | Stop::MaxInsns => return 0,
                Stop::SwReset => {
                    machine.reboot();
                    machine.bus.gpio_events.get_or_insert_default();
                    emulator.applied = [None; PINS];
                    emulator.apply_inputs();
                    return 0;
                }
                Stop::Requested => {}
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

/// Lists the changes of output pins since the previous call: clock cycle, pin, and 1 for high. The
/// emulator does not list those of PWM signals, which `pins` describes.
#[no_mangle]
pub extern "C" fn changes() -> usize {
    let events = with(|emulator| {
        let events = emulator.machine.bus.gpio_events.as_mut();
        events.map(std::mem::take).unwrap_or_default()
    });
    give(events.into_iter().flat_map(|(cycle, pin, level)| {
        [cycle as f64, f64::from(pin), f64::from(u8::from(level))]
    }))
}

/// Lists three numbers for each pin: whether it is an output, the frequency of its PWM signal or 0
/// without one, and the share of the time that this signal is high.
#[no_mangle]
pub extern "C" fn pins() -> usize {
    let pins = with(|emulator| {
        let periph = &emulator.machine.bus.periph;
        std::array::from_fn::<_, PINS, _>(|pin| {
            let enabled = periph.gpio.gpio.enable & (1 << pin) != 0;
            let pwm = periph.pwm_output(pin as u32);
            let (frequency, duty) = pwm.unwrap_or((0.0, 0));
            let is_output = pin < FIRST_INPUT_ONLY && (enabled || pwm.is_some());
            [f64::from(u8::from(is_output)), frequency, f64::from(duty) / 65535.0]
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

impl Emulator {
    fn apply_inputs(&mut self) {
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
            if level == self.applied[pin] {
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
