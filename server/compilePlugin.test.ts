import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { handleCompile } from './compilePlugin';

let server: Server;
let origin: string;

beforeAll(async () => {
  server = createServer(handleCompile);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => server.close());

// Each request is refused before arduino-cli would start.
test.each([
  ['another website', 403, { Origin: 'https://example.com' }, '{"source":""}'],
  ['a request without an origin', 403, {}, '{"source":""}'],
  ['broken JSON', 400, null, '{'],
  ['a missing source', 400, null, '{}'],
  ['a source that is not text', 400, null, '{"source":1}'],
  ['a missing board', 400, null, '{"source":""}'],
  ['an unknown board', 400, null, '{"source":"","board":"toString"}'],
  ['a huge sketch', 413, null, JSON.stringify({ source: 'x'.repeat(300_000) })],
])('refuses %s', async (_, status, headers, body) => {
  const response = await fetch(origin, {
    method: 'POST',
    headers: headers ?? { Origin: origin },
    body,
  });
  expect(response.status).toBe(status);
  expect(await response.json()).toHaveProperty('error');
});

test('refuses GET', async () => {
  expect((await fetch(origin)).status).toBe(405);
});
