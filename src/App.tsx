import { Canvas } from './canvas/Canvas';
import { Editor } from './editor/Editor';
import { ProjectControls } from './ProjectControls';
import { RunControls } from './RunControls';
import { SerialMonitor } from './SerialMonitor';
import { useCircuit } from './store/circuit';

export function App() {
  const { undo, redo, past, future } = useCircuit();

  return (
    <div className="app">
      <header className="toolbar">
        <h1>ProtoPad</h1>
        <ProjectControls />
        <RunControls />
        <button type="button" onClick={undo} disabled={past.length === 0}>
          Undo
        </button>
        <button type="button" onClick={redo} disabled={future.length === 0}>
          Redo
        </button>
        <span className="hint">
          Drag parts in from the tray, then click two pins to wire them. Drag to pan, scroll to
          zoom.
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
