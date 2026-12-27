import { expect, test } from 'vitest';
import { EXAMPLES } from './examples';
import { parseCircuit, serializeCircuit } from './persistence';
import { fileNameOf, readProject } from './projectFile';

test.each([
  ['Traffic light', 'Traffic light.protopad.json'],
  ['  a/b: "c"? ', 'a b c.protopad.json'],
  ['../secret.', 'secret.protopad.json'],
  ['', 'Untitled project.protopad.json'],
  ['...', 'Untitled project.protopad.json'],
])('a project named %j is saved as %j', (name, file) => {
  expect(fileNameOf(name)).toBe(file);
});

test('a file without a name in it gives the project its own', async () => {
  const json = JSON.stringify({ version: 4, parts: [], wires: [] });
  expect((await readProject(new File([json], 'My lamp.protopad.json'))).name).toBe('My lamp');
  expect((await readProject(new File([json], 'Other.json'))).name).toBe('Other');
});

test('a file that is no project is refused', async () => {
  for (const text of ['', 'hello', '{}', '[1, 2]']) {
    await expect(readProject(new File([text], 'x.json'))).rejects.toThrow();
  }
});

test('the examples have different names, and stay the same when they are saved', () => {
  expect(EXAMPLES.length).toBeGreaterThan(4);
  expect(new Set(EXAMPLES.map((e) => e.name)).size).toBe(EXAMPLES.length);
  for (const example of EXAMPLES) {
    expect(example.name).not.toBe('');
    expect(parseCircuit(serializeCircuit(example))).toEqual(example);
  }
});
