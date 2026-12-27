import { parseCircuit } from './persistence';

/** Project files that come with ProtoPad. To add one, save it into `examples/`. */
const FILES = import.meta.glob<string>('../../examples/*.json', {
  query: '?raw',
  import: 'default',
  eager: true,
});

/** In the order of their file names. */
export const EXAMPLES = Object.keys(FILES)
  .sort()
  .map((path) => parseCircuit(FILES[path] ?? ''));
