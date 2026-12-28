import { Canvas } from './canvas/Canvas';
import { DEMO_MODE } from './compiler/compiler';
import { Editor } from './editor/Editor';
import { ProjectControls } from './ProjectControls';
import { RunControls } from './RunControls';
import { SerialMonitor } from './SerialMonitor';
import { useCircuit } from './store/circuit';

const SETUP_URL = 'https://github.com/Fikkkkkkkkkk/ProtoPad#setup';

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
        {import.meta.env.MODE === DEMO_MODE ? (
          <span className="hint">
            <a href={SETUP_URL}>Install ProtoPad</a> ·{' '}
            <a href={`${import.meta.env.BASE_URL}credits.md`}>Credits</a> · Demo: Arduino examples
            run as they are, and Python can be changed.
          </span>
        ) : (
          <span className="hint">
            Drag parts in from the tray, then click two pins to wire them. Drag to pan, scroll to
            zoom.
          </span>
        )}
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
