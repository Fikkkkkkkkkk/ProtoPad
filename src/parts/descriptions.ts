import type { PartType } from './registry';

export interface Description {
  /** What the part is for, in a sentence or two. */
  about: string;
  /** How to wire or operate it. */
  tip: string;
}

const led: Description = {
  about: 'Lights up when current flows from A to C.',
  tip: 'Put a 220 Ω resistor in series with it. A goes towards the pin, C to GND.',
};
const pixels = (what: string): Description => ({
  about: `${what} Each light has its own colour, all set through a single pin.`,
  tip: 'Connect a pin to DIN. DOUT leads on to the DIN of more lights. Works with Adafruit NeoPixel.',
});
const potentiometer = (move: string): Description => ({
  about: 'Gives a voltage between GND and VCC, depending on its position.',
  tip: `Connect SIG to an analog pin. ${move}`,
});
const i2cLcd = (rows: string): Description => ({
  about: `Shows ${rows} of text, over only two signal wires.`,
  tip: 'Connect SDA and SCL to those of the board. Its I2C address is 0x27.',
});

/** What the card says that appears when the user points at a part for a moment. */
export const DESCRIPTIONS: Record<PartType, Description> = {
  uno: {
    about: 'The classic board to start with. Runs Arduino sketches.',
    tip: '5V pins. The ones marked ~ can dim with analogWrite. I2C is on A4 (SDA) and A5 (SCL).',
  },
  nano: {
    about: 'A small Uno that plugs into a breadboard, with two more analog inputs.',
    tip: '5V pins. A6 and A7 can only be read with analogRead. I2C is on A4 (SDA) and A5 (SCL).',
  },
  metroMini: {
    about: 'An Uno by Adafruit, small enough to plug into a breadboard.',
    tip: '5V pins. Its programs are the same as for an Uno. I2C is on A4 (SDA) and A5 (SCL).',
  },
  mega: {
    about: 'A large Arduino for projects that need many pins: 54 digital and 16 analog.',
    tip: '5V pins. I2C is on 20 (SDA) and 21 (SCL). Of its serial ports, only Serial works here.',
  },
  pico: {
    about: 'A small, fast board with the RP2040 chip. Runs Arduino sketches here.',
    tip: '3.3V pins. In a sketch, GP15 is just 15. I2C is on GP4 (SDA) and GP5 (SCL).',
  },
  nanoRp2040: {
    about: 'An Arduino in the size of a Nano, with the chip of the Pico.',
    tip: '3.3V pins. In a sketch, write D8, not 8. I2C is on A4 (SDA) and A5 (SCL). Only its pins and serial port work here.',
  },
  featherRp2040: {
    about: 'A slim board by Adafruit with the chip of the Pico, for a breadboard.',
    tip: '3.3V pins. In a sketch, write D5, not 5. I2C is on SDA and SCL. Its colour LED does not work here.',
  },
  esp32: {
    about: 'A fast board that is popular for connected projects. Runs Arduino sketches here.',
    tip: '3.3V pins. In a sketch, D4 is just 4. I2C is on D21 (SDA) and D22 (SCL).',
  },
  featherEsp32: {
    about: 'A slim ESP32 board by Adafruit, for a breadboard.',
    tip: '3.3V pins. In a sketch, D13 is just 13. I2C is on SDA and SCL. Wi-Fi and its colour LED do not work here.',
  },
  raspberryPi: {
    about: 'A small computer. Here it runs Python programs that use its pins.',
    tip: '3.3V pins, and no analog inputs. I2C is on GPIO2 (SDA) and GPIO3 (SCL).',
  },
  raspberryPiZero: {
    about: 'The smallest Raspberry Pi. Runs the same Python programs as the Pi 4.',
    tip: '3.3V pins, and no analog inputs. I2C is on GPIO2 (SDA) and GPIO3 (SCL).',
  },
  breadboard: {
    about: 'Connects parts without soldering: the holes of a short column are joined.',
    tip: 'Drop parts on it to plug them in. The long rows at the edges are for power and GND.',
  },
  led,
  ledYellow: led,
  ledGreen: led,
  ledBlue: led,
  ledWhite: led,
  rgbLed: {
    about: 'A red, a green and a blue LED in one, which mix to any colour.',
    tip: 'Connect COM to GND, and R, G and B to PWM pins, each through a 220 Ω resistor.',
  },
  sevenSegment: {
    about: 'Shows a digit with seven bars and a dot, each its own LED.',
    tip: 'Connect COM to GND, and A to G and DP to pins, each through a 220 Ω resistor.',
  },
  ledBar: {
    about: 'Ten separate LEDs in a row, for example to show a level.',
    tip: 'Each has an A pin and a C pin. Connect C to GND, and A to a pin through a 220 Ω resistor.',
  },
  pixel: pixels('A single light.'),
  pixelStrip: pixels('A strip of 8 lights.'),
  pixelRing: pixels('A ring of 16 lights.'),
  pixelMatrix: pixels('A grid of 8 × 8 lights.'),
  smallButton: {
    about: 'Joins its two sides while you hold it down.',
    tip: 'Connect one side to a pin and the other to GND, and use pinMode INPUT_PULLUP.',
  },
  button: {
    about: 'Joins its two sides while you hold it down.',
    tip: 'Connect one side to a pin and the other to GND, and use pinMode INPUT_PULLUP.',
  },
  slideSwitch: {
    about: 'Joins its middle pin to the left or the right one, and stays there.',
    tip: 'Connect the middle pin to a pin of the board, and the outer ones to power and GND.',
  },
  dipSwitch: {
    about: 'Eight small switches that stay as you set them.',
    tip: 'Connect one side to pins and the other to GND, and use pinMode INPUT_PULLUP.',
  },
  encoder: {
    about:
      'A knob that turns without end and sends a pulse for each notch. It can also be pressed.',
    tip: 'Click its arrows to turn it. CLK falls first when turning right, and DT when turning left.',
  },
  irRemote: {
    about:
      'A remote control. Its signals reach every infrared receiver on the canvas, without wires.',
    tip: 'Click its buttons, or hold one to repeat. Sends NEC with address 0. Works with IRremote.',
  },
  keypad: {
    about: 'Sixteen keys on eight wires. The program finds the key by its row and column.',
    tip: 'Connect R1 to R4 and C1 to C4 to digital pins, and use INPUT_PULLUP on one of the groups.',
  },
  potentiometer: potentiometer('Drag the knob to turn it.'),
  slidePotentiometer: potentiometer('Drag the slider to move it.'),
  joystick: {
    about: 'Two axes that spring back to the middle, and a button.',
    tip: 'Connect HORZ and VERT to analog pins. SEL is joined to GND when pressed.',
  },
  lightSensor: {
    about: 'Measures how bright it is.',
    tip: 'Select it to set the light. More light gives a lower value at AO, and makes DO low.',
  },
  thermistor: {
    about: 'Measures temperature with a resistor that changes with heat.',
    tip: 'Select it to set the temperature. OUT goes to an analog pin, and falls as it gets warmer.',
  },
  tmp36: {
    about: 'Gives a voltage that rises by 10 mV with every degree. 0.75 V is 25 °C.',
    tip: 'Connect VOUT to an analog pin. Set the temperature while it is selected.',
  },
  soilSensor: {
    about: 'Tells how wet the soil is. The wetter it is, the higher the voltage.',
    tip: 'Connect SIG to an analog pin. Set the moisture while it is selected.',
  },
  gasSensor: {
    about: 'Notices gas and smoke in the air.',
    tip: 'Select it to set the gas. AOUT rises with more gas, and DOUT goes low when there is much.',
  },
  flameSensor: {
    about: 'Notices the infrared light of a fire.',
    tip: 'Select it to set the flame. DOUT goes low when it sees a fire.',
  },
  presenceSensor: {
    about: 'Notices people who move nearby.',
    tip: 'Select it to set whether someone is there. OUT goes high while it notices them.',
  },
  soundSensor: {
    about: 'Hears how loud it is around it.',
    tip: 'Select it to make a sound. DOUT goes high when it is loud. AOUT swings around the middle, further for louder sounds.',
  },
  bigSoundSensor: {
    about: 'Hears quiet sounds as well, with its larger microphone.',
    tip: 'Works like the other sound sensor, but reacts at half the loudness.',
  },
  pulseSensor: {
    about: 'Feels the heartbeat in a finger by shining light through it.',
    tip: 'Read OUT with analogRead: it rises for a moment with each beat. Select it to set the heart rate.',
  },
  dialer: {
    about: 'The dial of an old telephone, which counts out a number in pulses.',
    tip: 'Use INPUT_PULLUP. DIAL is low while it turns. PULSE goes high once for 1, and ten times for 0.',
  },
  tiltSwitch: {
    about: 'Tells whether it is tilted.',
    tip: 'Select it to tilt it, and read OUT with digitalRead.',
  },
  irReceiver: {
    about: 'Receives the signals of an infrared remote.',
    tip: 'Connect DAT to a digital pin and add the infrared remote. Works with IRremote.',
  },
  weightSensor: {
    about: 'Weighs up to 5 kg, with a load cell and the HX711 chip that reads it.',
    tip: 'Connect DT and SCK to two digital pins, and set the weight with its slider. A scale of 419.4 in HX711.h gives grams.',
  },
  reedSwitch: {
    about: 'A switch that closes when a magnet is near, as in door alarms.',
    tip: 'Connect it between a pin and GND, and use INPUT_PULLUP. Set the magnet while it is selected.',
  },
  dht22: {
    about: 'Measures temperature and humidity of the air.',
    tip: 'Select it to set both. SDA goes to any digital pin, not to I2C. Works with the DHT library.',
  },
  distanceSensor: {
    about: 'Measures the distance to an object with sound, from 2 to 400 cm.',
    tip: 'Select it to set the distance. A pulse to TRIG starts it, and the one from ECHO is the time.',
  },
  motionSensor: {
    about: 'Measures tilt and rotation in three directions.',
    tip: 'Select it to tilt it. Uses I2C at 0x68, or at 0x69 with AD0 connected to power.',
  },
  clock: {
    about: "Keeps the date and time. Starts at your computer's time.",
    tip: 'Connect SDA and SCL to those of the board. Its I2C address is 0x68. Works with RTClib.',
  },
  servo: {
    about: 'A motor that turns its arm to an angle from 0 to 180 degrees.',
    tip: 'Connect PWM to a pin, V+ to power and GND. Works with the Servo library.',
  },
  buzzer: {
    about: 'Plays tones.',
    tip: 'Connect one side to a pin and the other to GND, and use tone().',
  },
  lcd: {
    about: 'Shows two lines of 16 characters.',
    tip: 'Works with the LiquidCrystal library. A and K power its light. The I2C one needs fewer wires.',
  },
  lcdI2c: i2cLcd('two lines of 16 characters'),
  lcd2004: i2cLcd('four lines of 20 characters'),
  stepper: {
    about: 'A motor that turns in exact steps, 200 for a full turn.',
    tip: 'Connect all four pins to the board. A real one also needs a driver between them.',
  },
  dcMotor: {
    about:
      'Turns as long as it has power. The more voltage, the faster, and swapped wires turn it back.',
    tip: 'Switch it with a transistor or an L293D, not with a pin. With a transistor, put a diode across it, with its stripe at 5V.',
  },
  transistor: {
    about: 'An electronic switch: a small current into B lets a large one flow from C to E.',
    tip: 'Connect E to GND, and B to a pin through 1 kΩ. The motor or LED goes between 5V and C. PWM sets its speed or brightness.',
  },
  diode: {
    about: 'Lets current through in one direction only, from A to C. The stripe marks C.',
    tip: 'Protects a transistor from its motor or relay: put it across them, with C at 5V and A at the transistor.',
  },
  motorDriver: {
    about: 'Lets a board control two DC motors in both directions, or one stepper motor.',
    tip: 'A motor goes between OUT1 and OUT2. IN1 and IN2 set the direction, and PWM at EN1 the speed. VCC and VMOT both need power.',
  },
  relay: {
    about: 'A switch that is moved by an electromagnet, for circuits a pin cannot power itself.',
    tip: 'Power between COIL1 and COIL2 moves P from NC to NO. A real one also needs a transistor.',
  },
  colorScreen: {
    about: 'A screen of 240 × 320 pixels in colour, over SPI. Works with Adafruit ILI9341.',
    tip: 'Power LED too, or it stays dark. The SPI pins are 11 and 13 on an Uno, 51 and 52 on a Mega, D23 and D18 on an ESP32, GP19 and GP18 on a Pico (MOSI and SCK).',
  },
  shiftRegister: {
    about: 'Gives you eight more outputs for three pins. Works with shiftOut.',
    tip: 'DS is data, SHCP the clock and STCP the latch. Connect MR to VCC and OE to GND. Q7S leads to the DS of the next one. For LEDs and relays, not displays.',
  },
  oled: {
    about: 'A sharp little screen of 128 × 64 dots for text and drawings.',
    tip: 'DATA is SDA and CLK is SCL. Its I2C address is 0x3C. Works with Adafruit SSD1306.',
  },
  sdCard: {
    about: 'Keeps files, such as a log of measurements, also after the program stops.',
    tip: 'DI is MOSI and DO is MISO. Works with the SD library. Select it to see its files.',
  },
  resistor: {
    about:
      'Limits the current for an LED, or keeps an input high or low while nothing else drives it.',
    tip: 'Select it to change its value. Use 220 Ω in series with an LED, or 10 kΩ from an input to power or GND.',
  },
};
