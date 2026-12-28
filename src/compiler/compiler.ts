import type { BoardKind } from '../sim/board';

export interface Diagnostic {
  message: string;
  /** One-based position in the sketch, or null when the problem has no place in it. */
  line: number | null;
  column: number | null;
}

/**
 * The program is in the format that the board's emulator reads: a HEX file for the Uno, the
 * contents of the flash memory in base64 for the Pico and the ESP32, and Python code for the
 * Raspberry Pi.
 */
export type CompileResult =
  { ok: true; program: string } | { ok: false; diagnostics: Diagnostic[] };

export interface Compiler {
  /** Rejects when compiling was not possible at all. Errors in the sketch are a normal result. */
  compile: (source: string, board: BoardKind, signal?: AbortSignal) => Promise<CompileResult>;
}

export const COMPILE_PATH = '/api/compile';

/** The build that runs without the compile service, for a website. */
export const DEMO_MODE = 'demo';

/** Boards that run the source code itself, so that there is nothing to compile. */
const isInterpreted = (board: BoardKind) => board === 'pi';

export const compiler: Compiler = {
  compile: async (source, board, signal) =>
    isInterpreted(board)
      ? { ok: true, program: source }
      : (import.meta.env.MODE === DEMO_MODE ? readyMade : localCompiler).compile(
          source,
          board,
          signal,
        ),
};

/** Where the demo has the program of a sketch. Its name is a fingerprint of the exact text. */
export async function programPath(source: string, board: BoardKind) {
  const bytes = new TextEncoder().encode(`${board}\n${source}`);
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)).slice(0, 16);
  return `programs/${Array.from(hash, (byte) => byte.toString(16).padStart(2, '0')).join('')}.json`;
}

/** Looks up what `server/demoPlugin.ts` compiled when the demo was built. */
const readyMade: Compiler = {
  compile: async (source, board, signal) => {
    const path = `${import.meta.env.BASE_URL}${await programPath(source, board)}`;
    const response = await fetch(path, { signal });
    // Some servers answer with the start page instead of an error.
    const body: unknown = response.ok ? await response.json().catch(() => null) : null;
    if (isCompileResult(body)) return body;
    if (response.status >= 500) throw new Error('The program could not be loaded. Try again.');
    throw new Error('The demo cannot compile changed Arduino code. Install ProtoPad to run it.');
  },
};

/** Compiles with the local service in `server/`. */
const localCompiler: Compiler = {
  compile: async (source, board, signal) => {
    let response: Response;
    try {
      response = await fetch(COMPILE_PATH, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ source, board }),
        signal,
      });
    } catch (cause) {
      if (signal?.aborted) throw cause;
      throw new Error('The compile service is not reachable', { cause });
    }
    const body: unknown = await response.json().catch(() => null);
    if (isCompileResult(body)) return body;
    if (hasError(body)) throw new Error(body.error);
    throw new Error(`The compile service answered unexpectedly (${response.status})`);
  },
};

const hasError = (body: unknown): body is { error: string } =>
  typeof body === 'object' && body !== null && 'error' in body && typeof body.error === 'string';

function isCompileResult(body: unknown): body is CompileResult {
  if (typeof body !== 'object' || body === null || !('ok' in body)) return false;
  if (body.ok === true) return 'program' in body && typeof body.program === 'string';
  return body.ok === false && 'diagnostics' in body && Array.isArray(body.diagnostics);
}
