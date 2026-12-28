import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Connect, Plugin } from 'vite';
import { COMPILE_PATH, type CompileResult } from '../src/compiler/compiler.ts';
import { BOARD_KINDS, type BoardKind } from '../src/sim/board.ts';
import { compileSketch, inTurn } from './arduinoCli.ts';
import {
  createFastCompiler,
  ESP32,
  FEATHER_ESP32,
  FEATHER_RP2040,
  NANO_RP2040,
  PICO,
} from './fastCli.ts';

const MAX_BODY_BYTES = 256 * 1024;
const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);

type Compile = (source: string) => Promise<CompileResult>;

export const COMPILE: Partial<Record<BoardKind, Compile>> = {
  uno: (source) => compileSketch(source),
  nano: (source) => compileSketch(source, 'nano'),
  mega: (source) => compileSketch(source, 'mega'),
  pico: createFastCompiler(PICO),
  nanoRp2040: createFastCompiler(NANO_RP2040),
  featherRp2040: createFastCompiler(FEATHER_RP2040),
  esp32: createFastCompiler(ESP32),
  featherEsp32: createFastCompiler(FEATHER_ESP32),
};

class RequestError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

/** Serves the compile service from `vite` and `vite preview`, for this computer only. */
export function compilePlugin(): Plugin {
  const install = ({ middlewares }: { middlewares: Connect.Server }) => {
    middlewares.use(COMPILE_PATH, handleCompile);
  };
  return { name: 'protopad-compile', configureServer: install, configurePreviewServer: install };
}

export async function handleCompile(req: IncomingMessage, res: ServerResponse) {
  const reply = (status: number, body: CompileResult | { error: string }) => {
    res.writeHead(status, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(body));
  };
  try {
    checkCaller(req);
    const { source, compile } = await readRequest(req);
    await inTurn(async () => {
      // The user may have cancelled while an earlier sketch was compiling.
      if (!res.destroyed) reply(200, await compile(source));
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    reply(error instanceof RequestError ? error.status : 500, { error: message });
  }
}

/** Other computers, and other websites open in the user's browser, must not start compiles. */
function checkCaller({ method, headers, socket }: IncomingMessage) {
  if (method !== 'POST') throw new RequestError(405, 'Use POST');
  const isLocal = LOOPBACK.has(socket.remoteAddress ?? '');
  if (!isLocal || !headers.host || headers.origin !== `http://${headers.host}`) {
    throw new RequestError(403, 'The compile service only accepts requests from ProtoPad');
  }
}

async function readRequest(req: IncomingMessage): Promise<{ source: string; compile: Compile }> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) throw new RequestError(413, 'The sketch is too long');
    chunks.push(chunk);
  }
  let body: unknown;
  try {
    body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new RequestError(400, 'The request is not valid JSON');
  }
  if (typeof body !== 'object' || body === null || !('source' in body)) {
    throw new RequestError(400, 'The request has no source');
  }
  if (typeof body.source !== 'string') throw new RequestError(400, 'The source must be text');
  const kind = 'board' in body ? body.board : undefined;
  const board = BOARD_KINDS.find((known) => known === kind);
  const compile = board && COMPILE[board];
  if (!compile) throw new RequestError(400, 'The board is not supported');
  return { source: body.source, compile };
}
