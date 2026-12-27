import { Canvas } from './canvas/Canvas';
import { PART_TYPES, PARTS } from './parts/registry';
import { useCircuit } from './store/circuit';

export function App() {
  const addPart = useCircuit((s) => s.addPart);

  return (
    <div className="app">
      <header className="toolbar">
        <h1>ProtoPad</h1>
        {PART_TYPES.map((type) => (
          <button key={type} type="button" onClick={() => addPart(type)}>
            Add {PARTS[type].label}
          </button>
        ))}
        <span className="hint">Drag parts to move, drag the background to pan, scroll to zoom</span>
      </header>
      <Canvas />
    </div>
  );
}
