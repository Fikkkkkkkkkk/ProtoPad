import { boardOf, languageOf, partDef } from './parts/registry';
import { useCircuit } from './store/circuit';
import { useSimulation } from './store/simulation';

export function RunControls() {
  const boards = useCircuit((s) => s.parts).filter((p) => partDef(p.type).board);
  const { compilingFor, running, hasStarted, hasEnded, speed, diagnostics, error, run, stop } =
    useSimulation();

  const compiling = boards.find((p) => p.id === compilingFor);
  const compileNote = compiling && partDef(compiling.type).board?.compileNote;

  if (running || compilingFor !== null) {
    const status = !running
      ? ['Compiling…', compileNote].filter(Boolean).join(' ')
      : !hasStarted
        ? 'Starting…'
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

  const board = boardOf(boards);
  const problem = !board
    ? 'Add a board to run, such as an Arduino Uno'
    : boards.length > 1
      ? 'Only one board can run. Remove the others.'
      : null;
  const result = hasEnded
    ? diagnostics.length > 0
      ? 'The program stopped at an error'
      : 'The program has ended'
    : diagnostics.length > 0 && 'The sketch has errors';
  return (
    <>
      <button
        type="button"
        className="run"
        disabled={problem !== null}
        onClick={() => {
          const { sketch, python } = useCircuit.getState();
          if (board) run(board.id, languageOf(boards) === 'python' ? python : sketch);
        }}
      >
        Run
      </button>
      <output>{problem ?? error ?? result}</output>
    </>
  );
}
