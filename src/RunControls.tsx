import { partDef } from './parts/registry';
import { useCircuit } from './store/circuit';
import { useSimulation } from './store/simulation';

export function RunControls() {
  const boards = useCircuit((s) => s.parts).filter((p) => partDef(p.type).programPins);
  const { compilingFor, running, speed, diagnostics, error, run, stop } = useSimulation();

  if (running || compilingFor !== null) {
    const status = !running
      ? 'Compiling…'
      : speed === null
        ? 'Running'
        : `Running at ${Math.round(speed * 100)}% speed`;
    return (
      <>
        <button type="button" className="run" onClick={stop}>
          {running ? 'Stop' : 'Cancel'}
        </button>
        <output>{status}</output>
      </>
    );
  }

  const [board, ...others] = boards;
  const problem = !board
    ? 'Add an Arduino Uno to run'
    : others.length > 0
      ? 'Only one Arduino Uno can run. Remove the others.'
      : null;
  return (
    <>
      <button
        type="button"
        className="run"
        disabled={problem !== null}
        onClick={() => board && run(board.id, useCircuit.getState().sketch)}
      >
        Run
      </button>
      <output>{problem ?? error ?? (diagnostics.length > 0 && 'The sketch has errors')}</output>
    </>
  );
}
