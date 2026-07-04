import { test } from 'node:test';
import assert from 'node:assert/strict';

import { parseTraceLine, parseTraceOutput } from '../src/parser.js';

test('parses a plain export line at trace depth 1', () => {
  const line = '+/home/user/.zshrc:12: export PATH=/usr/local/bin:/usr/bin:/bin';
  assert.deepEqual(parseTraceLine(line), {
    file: '/home/user/.zshrc',
    line: 12,
    kind: 'path',
    name: 'PATH',
    value: '/usr/local/bin:/usr/bin:/bin',
  });
});

test('classifies "export PATH=..." as kind "path", not "export"', () => {
  const line = '+/home/user/.zshrc:12: export PATH=/opt/homebrew/bin:/usr/bin';
  const parsed = parseTraceLine(line);
  assert.equal(parsed.kind, 'path');
  assert.equal(parsed.name, 'PATH');
});

test('parses a bare PATH= mutation with no "export" keyword', () => {
  const line = '+/home/user/.profile:8: PATH=/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin';
  assert.deepEqual(parseTraceLine(line), {
    file: '/home/user/.profile',
    line: 8,
    kind: 'path',
    name: 'PATH',
    value: '/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin',
  });
});

test('parses a generic export of a non-PATH variable', () => {
  const line = '+/home/user/.nvm/nvm.sh:103: export NVM_DIR=/home/user/.nvm';
  assert.deepEqual(parseTraceLine(line), {
    file: '/home/user/.nvm/nvm.sh',
    line: 103,
    kind: 'export',
    name: 'NVM_DIR',
    value: '/home/user/.nvm',
  });
});

test('handles deeper nesting: bash repeats the leading "+" per source depth', () => {
  const line = '++/home/user/.nvm/nvm.sh:103: export NVM_DIR=/home/user/.nvm';
  const parsed = parseTraceLine(line);
  assert.equal(parsed.file, '/home/user/.nvm/nvm.sh');
  assert.equal(parsed.line, 103);
  assert.equal(parsed.kind, 'export');
});

test('handles a PS4 variant with a space between the pluses and the file path', () => {
  const line = '+ /home/user/.zshrc:20: alias ll=\'ls -la\'';
  assert.deepEqual(parseTraceLine(line), {
    file: '/home/user/.zshrc',
    line: 20,
    kind: 'alias',
    name: 'll',
    value: 'ls -la',
  });
});

test('handles a PS4 variant combining extra depth and a leading space', () => {
  const line = '++ /home/user/.zshrc:21: alias gs="git status"';
  assert.deepEqual(parseTraceLine(line), {
    file: '/home/user/.zshrc',
    line: 21,
    kind: 'alias',
    name: 'gs',
    value: 'git status',
  });
});

test('handles a PS4 variant with no space at all after the file:line prefix', () => {
  const line = '+/home/user/.zshrc:31:echo hello';
  // Not one of the three patterns dotwhy tracks, so it should be ignored.
  assert.equal(parseTraceLine(line), null);
});

test('parses an alias defined with single quotes', () => {
  const line = "+/home/user/.bashrc:5: alias ll='ls -la'";
  assert.deepEqual(parseTraceLine(line), {
    file: '/home/user/.bashrc',
    line: 5,
    kind: 'alias',
    name: 'll',
    value: 'ls -la',
  });
});

test('parses an alias defined with double quotes', () => {
  const line = '+/home/user/.bashrc:6: alias gs="git status"';
  assert.deepEqual(parseTraceLine(line), {
    file: '/home/user/.bashrc',
    line: 6,
    kind: 'alias',
    name: 'gs',
    value: 'git status',
  });
});

test('retains colons inside a captured PATH value', () => {
  const line = '+/home/user/.zshrc:9: export PATH=/a/b:/c/d:/e/f:/g/h';
  const parsed = parseTraceLine(line);
  assert.equal(parsed.value, '/a/b:/c/d:/e/f:/g/h');
});

test('ignores a plain command with no assignment/alias', () => {
  const line = '+/home/user/.zshrc:31: echo hello';
  assert.equal(parseTraceLine(line), null);
});

test('ignores a control-flow line', () => {
  const line = '+/home/user/.zshrc:30: [ -f /etc/bashrc ]';
  assert.equal(parseTraceLine(line), null);
});

test('ignores a line that is not xtrace output at all', () => {
  assert.equal(parseTraceLine('bash: command not found: foo'), null);
});

test('ignores a blank line', () => {
  assert.equal(parseTraceLine(''), null);
});

test('ignores a line starting with "+" but missing the file:line pattern', () => {
  assert.equal(parseTraceLine('+ some plain output without file info'), null);
});

test('ignores a bare "export NAME" with no assignment', () => {
  assert.equal(parseTraceLine('+/home/user/.zshrc:40: export PATH'), null);
});

test('ignores a bare non-export, non-PATH variable assignment (out of scope)', () => {
  // dotwhy only tracks export/alias/PATH per the spec; a plain "FOO=bar"
  // with no export is intentionally not one of the tracked patterns.
  assert.equal(parseTraceLine('+/home/user/.zshrc:41: FOO=bar'), null);
});

test('returns null for non-string input', () => {
  assert.equal(parseTraceLine(undefined), null);
  assert.equal(parseTraceLine(null), null);
  assert.equal(parseTraceLine(42), null);
});

test('parseTraceOutput filters a full block of raw trace text down to relevant events, in order', () => {
  const raw = [
    '+/home/user/.zshrc:1: export EDITOR=vim',
    '+/home/user/.zshrc:2: HERE=/home/user',
    '+/home/user/.zshrc:3: source /home/user/lib.sh',
    '++/home/user/lib.sh:1: export NVM_DIR=/home/user/.nvm',
    '++/home/user/lib.sh:2: export PATH=/home/user/.nvm/bin:/usr/bin',
    '++/home/user/lib.sh:3: alias ll=\'ls -la\'',
    '+/home/user/.zshrc:4: export EDITOR=nvim',
    '',
  ].join('\n');

  const events = parseTraceOutput(raw);

  assert.equal(events.length, 5);
  assert.deepEqual(
    events.map((e) => [e.file, e.line, e.kind, e.name, e.value]),
    [
      ['/home/user/.zshrc', 1, 'export', 'EDITOR', 'vim'],
      ['/home/user/lib.sh', 1, 'export', 'NVM_DIR', '/home/user/.nvm'],
      ['/home/user/lib.sh', 2, 'path', 'PATH', '/home/user/.nvm/bin:/usr/bin'],
      ['/home/user/lib.sh', 3, 'alias', 'll', 'ls -la'],
      ['/home/user/.zshrc', 4, 'export', 'EDITOR', 'nvim'],
    ]
  );
});

test('parseTraceOutput returns an empty array for empty input', () => {
  assert.deepEqual(parseTraceOutput(''), []);
});

// Real bash xtrace output has two quirks that don't show up until you trace
// an actual dotfile: (1) when a value needs quoting to round-trip safely
// (most commonly because it contains a space), bash quotes the *entire*
// "name=value" token rather than just the value; and (2) "export"/"declare"
// style builtins trace twice per NAME=value argument -- once as the full
// command, once as the bare underlying assignment. `alias` only traces once.

test('parses an alias whose entire "name=value" is quoted because the value has a space', () => {
  const line = "+/home/user/.zshrc:5: alias 'll=ls -la'";
  assert.deepEqual(parseTraceLine(line), {
    file: '/home/user/.zshrc',
    line: 5,
    kind: 'alias',
    name: 'll',
    value: 'ls -la',
  });
});

test('parses a whole-quoted alias whose name is not a normal identifier (e.g. "..")', () => {
  const line = "+/home/user/.zshrc:6: alias '..=cd ..'";
  assert.deepEqual(parseTraceLine(line), {
    file: '/home/user/.zshrc',
    line: 6,
    kind: 'alias',
    name: '..',
    value: 'cd ..',
  });
});

test('parses a whole-quoted export whose value contains a space', () => {
  const line = "+/home/user/.zshrc:7: export 'GREETING=hello world'";
  assert.deepEqual(parseTraceLine(line), {
    file: '/home/user/.zshrc',
    line: 7,
    kind: 'export',
    name: 'GREETING',
    value: 'hello world',
  });
});

test('parses a whole-quoted PATH export whose value contains a space', () => {
  const line = "+/home/user/.zshrc:8: export 'PATH=/a/b:/c d/e'";
  assert.deepEqual(parseTraceLine(line), {
    file: '/home/user/.zshrc',
    line: 8,
    kind: 'path',
    name: 'PATH',
    value: '/a/b:/c d/e',
  });
});

test('parseTraceOutput collapses bash\'s double-trace of an export statement into one event', () => {
  const raw = [
    '+/home/user/.zshrc:5: export PATH=/a:/b',
    '+/home/user/.zshrc:5: PATH=/a:/b',
  ].join('\n');

  const events = parseTraceOutput(raw);
  assert.equal(events.length, 1);
  assert.deepEqual([events[0].file, events[0].line, events[0].kind, events[0].name, events[0].value], [
    '/home/user/.zshrc', 5, 'path', 'PATH', '/a:/b',
  ]);
});

test('parseTraceOutput does not collapse the same value set on two different lines', () => {
  const raw = [
    '+/home/user/.zshrc:5: export EDITOR=vim',
    '+/home/user/plugins.sh:9: export EDITOR=vim',
  ].join('\n');

  const events = parseTraceOutput(raw);
  assert.equal(events.length, 2);
});
