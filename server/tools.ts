import { join } from 'node:path';
import type { BoardKind } from '../src/sim/board.ts';

/** Everything ProtoPad needs besides its npm packages. See "Setup" in README.md. */
export const TOOLS_DIR = join(import.meta.dirname, '..', '.tools');

/**
 * Where arduino-cli finds the compiler for a board. Each has its own folder, because arduino-cli
 * reads every board list in a folder on each run, and the long ones made Uno builds three times slower.
 */
export const packageDir = (board: BoardKind) => join(TOOLS_DIR, SAME_PACKAGE[board] ?? board);

/** Boards that share the package of another one. */
const SAME_PACKAGE: Partial<Record<BoardKind, BoardKind>> = {
  nano: 'uno',
  mega: 'uno',
  nanoRp2040: 'pico',
  featherRp2040: 'pico',
  featherEsp32: 'esp32',
};

/** Makes arduino-cli keep its files inside ProtoPad. */
export const cliEnv = (board: BoardKind) => ({
  ARDUINO_DIRECTORIES_DATA: packageDir(board),
  ARDUINO_DIRECTORIES_USER: TOOLS_DIR,
  ARDUINO_BUILD_CACHE_PATH: join(TOOLS_DIR, 'cache'),
});
