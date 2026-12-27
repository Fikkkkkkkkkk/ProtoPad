import { partDef, settingsOf } from '../parts/registry';
import type { Part } from '../store/circuit';
import { useSimulation } from '../store/simulation';

/** Sliders for what a sensor measures. */
export function Settings({ part: { id, type } }: { part: Part }) {
  const state = useSimulation((s) => s.controls[id]);
  const setControl = useSimulation((s) => s.setControl);
  const values = settingsOf(type, state);
  return partDef(type).settings?.map(({ name, label, unit, min, max, step }) => (
    <label key={name} className="setting">
      {label}
      <input
        type="range"
        {...{ min, max, step }}
        value={values[name]}
        onChange={(e) => setControl(id, { ...values, [name]: Number(e.target.value) })}
      />
      <output>
        {values[name]} {unit}
      </output>
    </label>
  ));
}
