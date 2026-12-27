export interface Diagnostic {
  message: string;
  /** One-based position in the sketch, or null when the problem has no place in it. */
  line: number | null;
  column: number | null;
}

export type CompileResult = { ok: true; hex: string } | { ok: false; diagnostics: Diagnostic[] };

export interface Compiler {
  /** Rejects when compiling was not possible at all. Errors in the sketch are a normal result. */
  compile: (source: string, signal?: AbortSignal) => Promise<CompileResult>;
}

export const COMPILE_PATH = '/api/compile';

/** Compiles with the local service in `server/`. */
export const localCompiler: Compiler = {
  compile: async (source, signal) => {
    let response: Response;
    try {
      response = await fetch(COMPILE_PATH, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ source }),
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
  if (body.ok === true) return 'hex' in body && typeof body.hex === 'string';
  return body.ok === false && 'diagnostics' in body && Array.isArray(body.diagnostics);
}
