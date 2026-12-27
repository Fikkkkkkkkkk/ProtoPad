/**
 * A small program for the ESP32, so that tests do not need its large compiler. `emulator/fixture.mjs`
 * makes it. D15 and the LED on the board (D2) change every 0.42 s, starting low. RX2 repeats D4, which
 * has a pull-up. D18 has a PWM signal for a servo: 1.5 ms every 20 ms. The serial port sends back
 * what it receives.
 */
const IMAGE = [
  '6QECIJwECEDuAAAAAAAAAAAAAAAAAAAAAAQIQNQBAACkgPQ/oTrYUIyA9D8AAAAAZPD1P0jw9T88kPQ/ACgAAECQ9D9M',
  'kPQ/cJD0P0iQ9D8AKgAAlIT0PwAAAAhsRfQ/AAEAADhF9D9wRfQ/eEX0P0cAAADAAPA/b+jB+UCR9T8tTgABLU4AAASQ',
  '9T8IkPU/YCYAAACQ9T8EAAAADJD1PwAAAIAgQPQ/BIAFAASAAAAAAAEABED0PwAA9D8h2f8x2f/AIAA5AiHY/zHY/8Ag',
  'ADkCIdf/MdP/wCAAOQIh1f8x0//AIAA5AiHU/zHU/8AgADkCIdP/MdH/wCAAOQIh0f8xzv/AIAA5AiHP/zHM/8AgADkC',
  'Ic7/Mc7/wCAAOQIhzf8xzf/AIAA5AiHM/zHM/8AgADkCIcv/Mcr/wCAAOQIhyv8xx//AIAA5AiHI/zHI/8AgADkCIcf/',
  'Mcf/wCAAOQIhxv8xx//AIAA5AiHE/zHF/8AgADkCIcT/Maz/wCAAOQIhwv8xwv/AIAA5AiHB/zHC/8AgADkCIcH/McH/',
  'wCAAOQIhwP8xwP/AIAA5AkHB/1G+/2G//3HA/wwDIOoDICgFFiIAUDMgwCAAKOQgJASMEmAzIMAgADkEwCAAKHcgIHQW',
  'Qv3AIAAoB8AgACkHxvH/AAAAAAAAAAAAAAAAAJM=',
].join('');

/** Where the chip looks for the first program. Empty flash before it reads as ones. */
const IMAGE_AT = 0x1000;

export const ESP32_PROGRAM = btoa('\xff'.repeat(IMAGE_AT) + atob(IMAGE));
