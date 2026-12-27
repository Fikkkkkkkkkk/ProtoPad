import { useSimulation } from './store/simulation';

const VOLUME = 0.04;
/** Fading this quickly, in seconds, avoids a click without blurring short notes. */
const FADE = 0.004;

interface Voice {
  oscillator: OscillatorNode;
  gain: GainNode;
}

/** Plays every buzzer that has a signal. */
export function startSound() {
  let context: AudioContext | null = null;
  const voices = new Map<string, Voice>();

  const silence = (id: string, { oscillator, gain }: Voice, now: number) => {
    gain.gain.setTargetAtTime(0, now, FADE);
    oscillator.stop(now + FADE * 8);
    voices.delete(id);
  };

  useSimulation.subscribe(({ devices }, previous) => {
    if (devices === previous.devices) return;
    const playing = new Map<string, number>();
    for (const [id, state] of Object.entries(devices)) {
      if (state.kind === 'buzzer' && state.frequency !== null) playing.set(id, state.frequency);
    }
    if (context) {
      for (const [id, voice] of voices) {
        if (!playing.has(id)) silence(id, voice, context.currentTime);
      }
    }
    for (const [id, frequency] of playing) {
      // Browsers only allow sound once the user has clicked, which pressing Run is.
      context ??= new AudioContext();
      const voice = voices.get(id);
      if (voice) {
        voice.oscillator.frequency.setValueAtTime(frequency, context.currentTime);
        continue;
      }
      const oscillator = new OscillatorNode(context, { type: 'square', frequency });
      const gain = new GainNode(context, { gain: 0 });
      gain.gain.setTargetAtTime(VOLUME, context.currentTime, FADE);
      oscillator.connect(gain).connect(context.destination);
      oscillator.start();
      voices.set(id, { oscillator, gain });
    }
  });
}
