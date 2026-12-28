import type { Device, DeviceIo } from './devices';

/** What both sensors give while nothing happens, as a share of their supply voltage. */
const REST = 0.5;

/** A sound of 440 Hz, and how often its voltage changes, in microseconds. */
const SOUND_PERIOD = 1e6 / 440;
const SOUND_STEP = 400;

/**
 * A microphone with an amplifier. Its output swings around the middle, further for a louder sound, so a
 * program has to look at the difference between the highest and the lowest value.
 */
export const createMicrophone =
  (gain: number) =>
  ({ setting, drive, now, at }: DeviceIo): Device => {
    let isSounding = false;
    const swing = () => Math.min(REST, (REST * gain * setting('loudness')) / 100);
    const next = () => {
      const height = swing();
      isSounding = height > 0;
      drive('AOUT', REST + height * Math.sin((2 * Math.PI * now()) / SOUND_PERIOD));
      if (isSounding) at(now() + SOUND_STEP, next);
      else drive('AOUT', REST);
    };
    drive('AOUT', REST);
    return {
      update: () => {},
      onRewire: () => {
        if (!isSounding && swing() > 0) next();
      },
      read: () => null,
    };
  };

const BEAT_STEP = 5000;
const SECONDS_PER_MINUTE = 60;
const LOW = 0.4;
/**
 * The waves that a beat sends through a finger: when, how long and how high. Times are in seconds. The
 * second one stays below half the voltage, so that a digital input only notices the first.
 */
const WAVES = [
  { at: 0.15, width: 0.05, height: 0.45 },
  { at: 0.4, width: 0.07, height: 0.07 },
];
/** Beats that are shorter than this many seconds have shorter waves as well. */
const FULL_BEAT = 0.8;

/** The output of a pulse sensor at a moment of a beat, both in seconds. */
export function pulseLevel(moment: number, beat: number) {
  const time = moment / Math.min(1, beat / FULL_BEAT);
  return WAVES.reduce(
    (level, { at, width, height }) => level + height * Math.exp(-(((time - at) / width) ** 2)),
    LOW,
  );
}

/** Shines light through a finger, and gives a voltage that rises with each beat of the heart. */
export function createPulseSensor({ setting, drive, now, at }: DeviceIo): Device {
  /** The part of the current beat that is over, from 0 to 1, so that a new rate does not make it jump. */
  let phase = 0;
  let last = now();
  const next = () => {
    const beat = SECONDS_PER_MINUTE / Math.max(1, setting('rate'));
    phase = (phase + (now() - last) / 1e6 / beat) % 1;
    last = now();
    drive('OUT', pulseLevel(phase * beat, beat));
    at(now() + BEAT_STEP, next);
  };
  next();
  return { update: () => {}, read: () => null };
}
