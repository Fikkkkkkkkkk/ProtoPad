import type { Device, DeviceIo } from './devices';

const DHT_BITS = 40;
/** Times of the DHT22, in microseconds. A program asks by holding the line low for a millisecond. */
const DHT_SHORTEST_REQUEST = 800;
const DHT_LONGEST_REQUEST = 40_000;
const DHT_REACTION = 20;
const DHT_READY = 80;
const DHT_GAP = 54;
const DHT_ZERO = 24;
const DHT_ONE = 74;
/** How often to look whether a request has ended, on boards that only notice when they are asked. */
const DHT_WATCH = 10;

/** What a DHT22 sends: humidity and temperature in tenths, and a checksum. */
function dhtBytes(humidity: number, temperature: number) {
  const wet = Math.round(humidity * 10);
  const warm = Math.round(Math.abs(temperature) * 10) | (temperature < 0 ? 0x8000 : 0);
  const bytes = [wet >> 8, wet & 0xff, warm >> 8, warm & 0xff];
  return [...bytes, bytes.reduce((sum, byte) => sum + byte, 0) & 0xff];
}

/** The DHT22 measures temperature and humidity, and answers over the wire that it is asked on. */
export function createDht({ isLow, isPowered, setting, drive, at: call, slack }: DeviceIo): Device {
  let lowSince: number | null = null;
  let isAnswering = false;

  const answer = (from: number) => {
    isAnswering = true;
    let at = from + DHT_REACTION;
    const send = (level: boolean | null, length: number) => {
      call(at, () => drive('SDA', level));
      at += length;
    };
    send(false, DHT_READY + slack);
    send(true, DHT_READY);
    const bytes = dhtBytes(setting('humidity'), setting('temperature'));
    for (let bit = 0; bit < DHT_BITS; bit++) {
      const isOne = ((bytes[bit >> 3] ?? 0) << (bit & 7)) & 0x80;
      send(false, DHT_GAP);
      send(true, isOne ? DHT_ONE : DHT_ZERO);
    }
    send(false, DHT_GAP);
    send(null, 0);
    call(at, () => {
      isAnswering = false;
    });
  };

  const update = (at: number) => {
    if (isAnswering) return;
    const low = isLow('SDA');
    if (low && lowSince === null) {
      const since = at;
      lowSince = since;
      const watch = (next: number) =>
        call(next, () => {
          if (lowSince !== since) return;
          update(next);
          if (next - since < DHT_LONGEST_REQUEST) watch(next + DHT_WATCH);
        });
      watch(since + DHT_SHORTEST_REQUEST);
    } else if (!low && lowSince !== null) {
      const length = at - lowSince;
      lowSince = null;
      if (length >= DHT_SHORTEST_REQUEST && isPowered('VCC', 'GND')) answer(at);
    }
  };
  return { update: (_, at) => update(at), read: () => null };
}

/** Times of the HC-SR04, in microseconds. */
const SONAR_SHORTEST_REQUEST = 8;
/** It first sends eight waves of sound. */
const SONAR_DELAY = 450;
/** Sound travels at 343 m/s, there and back. */
const SONAR_PER_CM = 2 / 0.0343;

/** The HC-SR04 measures a distance. Its echo pin is high for as long as the sound was on its way. */
export function createSonar({ setting, drive, isPowered, at: call }: DeviceIo): Device {
  let rise: number | null = null;
  let isMeasuring = false;
  drive('ECHO', false);
  return {
    update: (isHigh, at) => {
      const high = isHigh('TRIG');
      if (high) {
        rise ??= at;
        return;
      }
      const length = rise === null ? 0 : at - rise;
      rise = null;
      if (length < SONAR_SHORTEST_REQUEST || isMeasuring || !isPowered('VCC', 'GND')) return;
      isMeasuring = true;
      const start = at + SONAR_DELAY;
      call(start, () => drive('ECHO', true));
      call(start + setting('distance') * SONAR_PER_CM, () => {
        drive('ECHO', false);
        isMeasuring = false;
      });
    },
    read: () => null,
  };
}
