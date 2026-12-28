import { useEffect, useState } from 'react';
import { type Measurement, measure } from '../parts/multimeter';
import { labelOf } from '../parts/registry';
import { type PinRef, useCircuit } from '../store/circuit';
import { useSimulation } from '../store/simulation';

export type Probe = 'red' | 'black';

export interface Meter {
  red: PinRef | null;
  black: PinRef | null;
  /** Which one the next click on a pin moves. */
  moving: Probe;
}

/** How often the number changes. Real ones are about as slow, so that people can read it. */
const INTERVAL_MS = 250;

/** Without the minus of a value that is rounded to zero. */
const format = (volts: number) => `${(Math.abs(volts) < 0.005 ? 0 : volts).toFixed(2)} V`;

function read({ red, black }: Meter): Measurement {
  const { running, hasStarted, controls, sources } = useSimulation.getState();
  if (!red || !black) return { problem: `Click a pin for the ${red ? 'black' : 'red'} probe` };
  if (!running || !hasStarted) return { problem: 'Run the program to measure' };
  return measure(useCircuit.getState(), running, controls, sources, red, black);
}

interface MultimeterProps {
  meter: Meter | null;
  onToggle: () => void;
  onMove: (probe: Probe) => void;
}

/** Shows the voltage between two pins. */
export function Multimeter({ meter, onToggle, onMove }: MultimeterProps) {
  const parts = useCircuit((s) => s.parts);
  const [, setCount] = useState(0);
  const isOpen = meter !== null;
  useEffect(() => {
    if (!isOpen) return;
    const timer = setInterval(() => setCount((n) => n + 1), INTERVAL_MS);
    return () => clearInterval(timer);
  }, [isOpen]);

  const nameOf = (pin: PinRef | null) => {
    const part = parts.find((p) => p.id === pin?.partId);
    return pin && part ? `${labelOf(part)} ${pin.pin}` : 'Not placed';
  };
  const result = meter && read(meter);
  return (
    <section className="meter" aria-label="Multimeter" onPointerDown={(e) => e.stopPropagation()}>
      <button
        type="button"
        className="meter-toggle"
        title="Multimeter (M)"
        aria-expanded={isOpen}
        onClick={onToggle}
      >
        {isOpen ? 'Close multimeter' : 'Multimeter'}
      </button>
      {meter && result && (
        <div className="meter-panel">
          {'volts' in result ? (
            <output>{format(result.volts)}</output>
          ) : (
            <p className="meter-problem">{result.problem}</p>
          )}
          {(['red', 'black'] as const).map((probe) => (
            <button
              key={probe}
              type="button"
              className="meter-probe"
              title={`Move the ${probe} probe with the next click on a pin`}
              aria-label={`Move the ${probe} probe, now at ${nameOf(meter[probe])}`}
              aria-pressed={meter.moving === probe}
              onClick={() => onMove(probe)}
            >
              <i className={`probe ${probe}`} />
              {nameOf(meter[probe])}
            </button>
          ))}
        </div>
      )}
    </section>
  );
}
