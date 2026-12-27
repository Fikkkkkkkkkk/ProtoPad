// Builds the emulator for `src/sim/esp32/`. Only needed after changing this folder. See README.md.
import { execFileSync } from 'node:child_process';
import { copyFileSync } from 'node:fs';
import { join } from 'node:path';

const root = join(import.meta.dirname, '..');
const tools = join(root, '.tools');
const target = join(tools, 'build', 'emulator');
const triple = 'wasm32-unknown-unknown';
const env = {
  ...process.env,
  CARGO_HOME: join(tools, 'rust', 'cargo'),
  RUSTUP_HOME: join(tools, 'rust', 'rustup'),
  // As in esp32sim's own build: it makes the emulator faster.
  RUSTFLAGS: '-Cllvm-args=-inline-threshold=2000',
};
execFileSync(
  join(env.CARGO_HOME, 'bin', 'cargo'),
  ['build', '--release', '--locked', '--target', triple, '--target-dir', target],
  { cwd: import.meta.dirname, env, stdio: 'inherit' },
);
copyFileSync(
  join(target, triple, 'release', 'protopad_esp32.wasm'),
  join(root, 'src', 'sim', 'esp32', 'emulator.wasm'),
);
