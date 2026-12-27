import type { Device, DeviceIo } from './devices';

/** Times of NEC, the protocol of such remotes, in microseconds. */
const LEADER = 9000;
const LEADER_GAP = 4500;
const REPEAT_GAP = 2250;
const MARK = 560;
const ZERO_GAP = 560;
const ONE_GAP = 1690;
/** From the start of a message to that of the next one, while a button is held. */
const PERIOD = 110_000;

/** What the remote sends, first bit first: its address 0 and the button's code, each followed by its opposite. */
const messageBits = (code: number) =>
  [0x00, 0xff, code, code ^ 0xff].flatMap((byte) =>
    [7, 6, 5, 4, 3, 2, 1, 0].map((bit) => ((byte >> bit) & 1) === 1),
  );

/** A receiver for remotes. Its output is low while it sees infrared light. */
export function createIrReceiver({ setting, drive, now, at }: DeviceIo): Device {
  let held = 0;
  /** Codes of buttons whose message is still to come. */
  const waiting: number[] = [];
  let isReceiving = false;

  const receive = () => {
    const start = now();
    const code = waiting.shift();
    isReceiving = code !== undefined || held !== 0;
    if (!isReceiving) return;
    let time = start;
    const mark = (length: number, gap: number) => {
      at(time, () => drive('DAT', false));
      at(time + length, () => drive('DAT', true));
      time += length + gap;
    };
    if (code === undefined) mark(LEADER, REPEAT_GAP);
    else {
      mark(LEADER, LEADER_GAP);
      for (const isOne of messageBits(code)) mark(MARK, isOne ? ONE_GAP : ZERO_GAP);
    }
    mark(MARK, 0);
    at(start + PERIOD, receive);
  };

  drive('DAT', true);
  return {
    update: () => {},
    onRewire: () => {
      const code = setting('code');
      if (code === held) return;
      held = code;
      if (code === 0) return;
      waiting.push(code);
      if (!isReceiving) receive();
    },
    read: () => null,
  };
}
