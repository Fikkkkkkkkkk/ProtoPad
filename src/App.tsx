import { Canvas } from './canvas/Canvas';
import { Editor } from './editor/Editor';
import { PART_TYPES, PARTS } from './parts/registry';
import { RunControls } from './RunControls';
import { SerialMonitor } from './SerialMonitor';
import { useCircuit } from './store/circuit';

export function App() {
  const { addPart, undo, redo, past, future } = useCircuit();

  return (
    <div className="app">
      <header className="toolbar">
        <h1>ProtoPad</h1>
        <RunControls />
        {PART_TYPES.map((type) => (
          <button key={type} type="button" onClick={() => addPart(type)}>
            Add {PARTS[type].label}
          </button>
        ))}
        <button type="button" onClick={undo} disabled={past.length === 0}>
          Undo
        </button>
        <button type="button" onClick={redo} disabled={future.length === 0}>
          Redo
        </button>
        <span className="hint">
          Click two pins to wire them. Drag to move or pan, scroll to zoom.
        </span>
      </header>
      <div className="workspace">
        <div className="sidebar">
          <Editor />
          <SerialMonitor />
        </div>
        <Canvas />
      </div>
    </div>
  );
}
