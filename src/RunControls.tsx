import { partDef } from './parts/registry';
import { useCircuit } from './store/circuit';
import { useSimulation } from './store/simulation';

export function RunControls() {
  const boards = useCircuit((s) => s.parts).filter((p) => partDef(p.type).board);
  const { compilingFor, running, speed, diagnostics, error, run, stop } = useSimulation();

  const compiling = boards.find((p) => p.id === compilingFor);
  const compileNote = compiling && partDef(compiling.type).board?.compileNote;

  if (running || compilingFor !== null) {
    const status = !running
      ? ['Compiling…', compileNote].filter(Boolean).join(' ')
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
    ? 'Add an Arduino Uno or a Raspberry Pi Pico to run'
    : others.length > 0
      ? 'Only one board can run. Remove the others.'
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
