/**
 * A hand-assembled Blink for the Uno: pin 13 toggles once a second, starting high.
 * It lets tests run a real program without needing the Arduino tools.
 *
 * Like an Arduino sketch it keeps time with Timer 0, which overflows every
 * 1.024 ms (16 MHz / 64 / 256), so 977 overflows are 1.0004 s.
 *
 *   0x00  rjmp main
 *   0x20  adiw r24, 1          ; Timer 0 overflow interrupt: count in r25:r24
 *         cpi  r24, lo8(977)
 *         ldi  r16, hi8(977)
 *         cpc  r25, r16
 *         brne done
 *         sbi  PINB, 5         ; writing 1 to PINB toggles the pin
 *         clr  r24
 *         clr  r25
 *   done: reti
 *   main: sbi  DDRB, 5         ; pin 13 is an output
 *         sbi  PORTB, 5        ; and starts high
 *         ldi  r16, 3
 *         out  TCCR0B, r16     ; Timer 0 at clock / 64
 *         ldi  r16, 1
 *         sts  TIMSK0, r16     ; enable the overflow interrupt
 *         sei
 *   idle: rjmp idle
 */
export const BLINK_HEX = `
:0200000028C016
:100040000196813D03E0900719F41D9A88279927AE
:100050001895259A2D9A03E005BD01E000936E00E6
:040060007894FFCFC2
:00000001FF
`;
