import { useState } from 'react';
import { formatOhms, parseOhms } from '../parts/ohms';
import { partDef } from '../parts/registry';
import { type Part, useCircuit } from '../store/circuit';

/** A field for the value of a resistor. */
export function Resistance({ part }: { part: Part }) {
  const setOhms = useCircuit((s) => s.setOhms);
  // Null while the user is not typing, so that the field follows undo.
  const [typed, setTyped] = useState<string | null>(null);
  const { resistance } = partDef(part.type);
  if (!resistance) return null;

  const ohms = typed === null ? null : parseOhms(typed);
  const finish = () => {
    if (ohms !== null) setOhms(part.id, ohms);
    setTyped(null);
  };
  return (
    <label className="setting">
      Resistance
      <input
        type="text"
        className="ohms"
        title="For example 330, 4.7k or 1M. From 1 Ω to 10 MΩ."
        spellCheck={false}
        autoComplete="off"
        value={typed ?? formatOhms(part.ohms ?? resistance.ohms)}
        aria-invalid={typed !== null && ohms === null}
        onFocus={(e) => e.target.select()}
        onChange={(e) => setTyped(e.target.value)}
        onBlur={finish}
        onKeyDown={(e) => {
          if (e.key === 'Enter') finish();
          else if (e.key === 'Escape') setTyped(null);
        }}
      />
    </label>
  );
}
