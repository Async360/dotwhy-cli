// cli.js
//
// All the impure plumbing: argv parsing, spawning trace.sh, reading and
// writing files. The actual parsing/index/formatting logic lives in
// parser.js, index-builder.js and why.js and stays pure and unit-tested;
// this file just wires those pieces to the filesystem and the shell.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

import { parseTraceOutput } from './parser.js';
import { buildIndex } from './index-builder.js';
import { formatWhy } from './why.js';

const __dirname = dirname(fileURLToPath(import.meta.url));

const DOTWHY_DIR = join(homedir(), '.dotwhy');
const DEFAULT_INDEX_PATH = join(DOTWHY_DIR, 'index.json');
const DEFAULT_TRACE_LOG_PATH = join(DOTWHY_DIR, 'trace.log');
const DEFAULT_TRACE_SCRIPT = resolve(__dirname, '..', 'trace.sh');

function usage() {
  return [
    'dotwhy - find out which dotfile set an alias, env var, or PATH entry',
    '',
    'Usage:',
    '  dotwhy trace <file>     trace a dotfile (e.g. ~/.zshrc) and build an index',
    '  dotwhy why <name>       show which file:line last set <name>, and the full chain',
    '',
    'Examples:',
    '  dotwhy trace ~/.zshrc',
    '  dotwhy why PATH',
    '  dotwhy why NVM_DIR',
    '  dotwhy why ll',
    '',
    'Notes:',
    '  - dotwhy only sees what actually runs during the trace. Conditional',
    '    logic that is not taken on that run will not show up.',
    '  - the tracer sources the target file with bash, so zsh-only syntax',
    '    in a .zshrc may not trace faithfully. See the README for details.',
  ].join('\n');
}

function expandHome(p) {
  if (p === '~') return homedir();
  if (p.startsWith('~/')) return join(homedir(), p.slice(2));
  return p;
}

/**
 * Run trace.sh against a target dotfile, parse the resulting xtrace log,
 * build an index, and write it to disk.
 *
 * @param {string} targetFile
 * @param {{traceScript?: string, indexPath?: string, traceLogPath?: string}} [opts]
 */
export function runTrace(targetFile, opts = {}) {
  const {
    traceScript = DEFAULT_TRACE_SCRIPT,
    indexPath = DEFAULT_INDEX_PATH,
    traceLogPath = DEFAULT_TRACE_LOG_PATH,
  } = opts;

  const resolvedTarget = resolve(expandHome(targetFile));
  if (!existsSync(resolvedTarget)) {
    throw new Error(`file not found: ${resolvedTarget}`);
  }

  mkdirSync(dirname(indexPath), { recursive: true });
  mkdirSync(dirname(traceLogPath), { recursive: true });

  const result = spawnSync('bash', [traceScript, resolvedTarget, traceLogPath], {
    encoding: 'utf8',
  });

  if (result.error) {
    throw result.error;
  }
  if (result.status !== 0) {
    throw new Error(`trace.sh exited with status ${result.status}${result.stderr ? `\n${result.stderr}` : ''}`);
  }

  const rawTrace = readFileSync(traceLogPath, 'utf8');
  const events = parseTraceOutput(rawTrace);
  const index = buildIndex(events);

  const output = {
    tracedAt: new Date().toISOString(),
    sourceFile: resolvedTarget,
    ...index,
  };

  writeFileSync(indexPath, JSON.stringify(output, null, 2));

  return { index: output, eventCount: events.length, indexPath, traceLogPath };
}

/**
 * Answer "why is <name> set" from a previously-written index file.
 *
 * @param {string} name
 * @param {{indexPath?: string}} [opts]
 * @returns {string}
 */
export function runWhy(name, opts = {}) {
  const { indexPath = DEFAULT_INDEX_PATH } = opts;

  if (!existsSync(indexPath)) {
    return [
      `No trace index found at ${indexPath}.`,
      'Run "dotwhy trace <file>" first.',
    ].join('\n');
  }

  const index = JSON.parse(readFileSync(indexPath, 'utf8'));
  return formatWhy(index, name);
}

/**
 * CLI entrypoint. Returns a process exit code; does not call process.exit
 * itself, so it stays easy to call from tests / bin/dotwhy.js.
 *
 * @param {string[]} argv - e.g. process.argv.slice(2)
 */
export function main(argv) {
  const [cmd, arg] = argv;

  if (!cmd || cmd === '-h' || cmd === '--help') {
    console.log(usage());
    return 0;
  }

  if (cmd === 'trace') {
    if (!arg) {
      console.error('dotwhy trace: missing <file> argument\n');
      console.error(usage());
      return 1;
    }
    try {
      const { eventCount, indexPath } = runTrace(arg);
      console.log(`traced ${arg} -> ${eventCount} export/alias/PATH events recorded`);
      console.log(`index written to ${indexPath}`);
      return 0;
    } catch (err) {
      console.error(`dotwhy trace failed: ${err.message}`);
      return 1;
    }
  }

  if (cmd === 'why') {
    if (!arg) {
      console.error('dotwhy why: missing <name> argument\n');
      console.error(usage());
      return 1;
    }
    console.log(runWhy(arg));
    return 0;
  }

  console.error(`dotwhy: unknown command "${cmd}"\n`);
  console.error(usage());
  return 1;
}
