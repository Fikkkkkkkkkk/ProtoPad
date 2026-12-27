import { join } from 'node:path';
import type { BoardKind } from '../src/sim/board.ts';

/** Everything ProtoPad needs besides its npm packages. See "Setup" in README.md. */
export const TOOLS_DIR = join(import.meta.dirname, '..', '.tools');

/**
 * Where arduino-cli finds the compiler for a board. Each has its own folder, because arduino-cli
 * reads every board list in a folder on each run, and the long ones made Uno builds three times slower.
 */
export const packageDir = (board: BoardKind) => join(TOOLS_DIR, board);

/** Makes arduino-cli keep its files inside ProtoPad. */
export const cliEnv = (board: BoardKind) => ({
  ARDUINO_DIRECTORIES_DATA: packageDir(board),
  ARDUINO_DIRECTORIES_USER: TOOLS_DIR,
  ARDUINO_BUILD_CACHE_PATH: join(TOOLS_DIR, 'cache'),
});
