// Builds the emulator for `src/sim/esp32/`. Only needed after changing this folder. See README.md.
import { execFileSync } from 'node:child_process';
import { copyFileSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, join } from 'node:path';

const root = join(import.meta.dirname, '..');
const tools = join(root, '.tools');
const target = join(tools, 'build', 'emulator');
const triple = 'wasm32-unknown-unknown';
const env = {
  ...process.env,
  CARGO_HOME: join(tools, 'rust', 'cargo'),
  RUSTUP_HOME: join(tools, 'rust', 'rustup'),
  CARGO_ENCODED_RUSTFLAGS: [
    // As in esp32sim's own build: it makes the emulator faster.
    '-Cllvm-args=-inline-threshold=2000',
    // Error messages name source files, which would show the folders of this computer.
    `--remap-path-prefix=${root}=.`,
  ].join('\x1f'),
};
execFileSync(
  join(env.CARGO_HOME, 'bin', 'cargo'),
  ['build', '--release', '--locked', '--target', triple, '--target-dir', target],
  { cwd: import.meta.dirname, env, stdio: 'inherit' },
);
const built = join(target, triple, 'release', 'protopad_esp32.wasm');
const content = readFileSync(built, 'latin1');
for (const name of [root, homedir(), basename(homedir())]) {
  if (content.includes(name)) throw new Error(`The emulator contains "${name}"`);
}
copyFileSync(built, join(root, 'src', 'sim', 'esp32', 'emulator.wasm'));
