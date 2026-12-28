import { useRef } from 'react';
import { partDef, settingsOf } from '../parts/registry';
import type { Part } from '../store/circuit';
import { useSimulation } from '../store/simulation';

/** Sliders for what a sensor measures. */
export function Settings({ part: { id, type } }: { part: Part }) {
  const state = useSimulation((s) => s.controls[id]);
  const setControl = useSimulation((s) => s.setControl);
  const values = settingsOf(type, state);
  /** The value to go back to after a burst. Null while there is none. */
  const before = useRef<number | null>(null);
  return partDef(type).settings?.map(({ name, label, unit, min, max, step, burst }) => {
    const set = (value: number) => setControl(id, { ...values, [name]: value });
    const start = () => {
      before.current ??= values[name] ?? min;
      set(max);
    };
    const end = () => {
      if (before.current !== null) set(before.current);
      before.current = null;
    };
    return (
      <div key={name} className="setting">
        <label className="setting">
          {label}
          <input
            type="range"
            {...{ min, max, step }}
            value={values[name]}
            onChange={(e) => set(Number(e.target.value))}
          />
          <output>
            {values[name]} {unit}
          </output>
        </label>
        {burst && (
          <button
            type="button"
            title="Hold for a longer sound"
            onPointerDown={(e) => {
              // The button also gets the release if the pointer has left it by then.
              e.currentTarget.setPointerCapture(e.pointerId);
              start();
            }}
            onPointerUp={end}
            onPointerCancel={end}
            onKeyDown={(e) => (e.key === ' ' || e.key === 'Enter') && start()}
            onKeyUp={end}
            onBlur={end}
          >
            {burst}
          </button>
        )}
      </div>
    );
  });
}
