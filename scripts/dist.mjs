// Builds the setup. Rust writes the folders it was built in into the program, for error messages.
// They would show the name of whoever built it, so they are replaced.
import { spawnSync } from 'node:child_process'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'

const flags = [
  `--remap-path-prefix=${process.env.CARGO_HOME ?? join(homedir(), '.cargo')}=cargo`,
  `--remap-path-prefix=${resolve('..')}=src`
]
// This separator lets the folder names have spaces.
const env = { ...process.env, CARGO_ENCODED_RUSTFLAGS: flags.join('\x1f') }
process.exit(spawnSync('npx tauri build', { shell: true, stdio: 'inherit', env }).status ?? 1)
