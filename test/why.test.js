import { test } from 'node:test';
import assert from 'node:assert/strict';

import { buildIndex } from '../src/index-builder.js';
import { formatWhy, lookupWhy } from '../src/why.js';

function event(file, line, kind, name, value) {
  return { file, line, kind, name, value };
}

const sampleIndex = buildIndex([
  event('/home/user/.zshrc', 1, 'export', 'EDITOR', 'vim'),
  event('/home/user/lib-nvmish.sh', 2, 'export', 'NVM_DIR', '/home/user/.nvm-fake'),
  event('/home/user/lib-nvmish.sh', 3, 'path', 'PATH', '/home/user/.nvm-fake/bin:/usr/bin:/bin'),
  event('/home/user/lib-aliases.sh', 1, 'alias', 'll', 'ls -la'),
  event('/home/user/.zshrc', 9, 'export', 'EDITOR', 'nvim'),
]);

test('lookupWhy returns null for a name with no recorded events', () => {
  assert.equal(lookupWhy(sampleIndex, 'NOT_A_REAL_VAR'), null);
});

test('lookupWhy returns the full entry for a known name', () => {
  const entry = lookupWhy(sampleIndex, 'PATH');
  assert.equal(entry.name, 'PATH');
  assert.equal(entry.history.length, 1);
});

test('formatWhy reports the last-write file:line and value for a single-touch var', () => {
  const output = formatWhy(sampleIndex, 'NVM_DIR');
  assert.match(output, /NVM_DIR was last set by \/home\/user\/lib-nvmish\.sh:2/);
  assert.match(output, /export -> \/home\/user\/\.nvm-fake/);
  assert.match(output, /1 touch,/);
});

test('formatWhy reports the full chain in order for a multiply-touched var', () => {
  const output = formatWhy(sampleIndex, 'EDITOR');
  assert.match(output, /EDITOR was last set by \/home\/user\/\.zshrc:9/);
  assert.match(output, /export -> nvim/);
  assert.match(output, /2 touches,/);
  assert.match(output, /1\. \/home\/user\/\.zshrc:1  export -> vim/);
  assert.match(output, /2\. \/home\/user\/\.zshrc:9  export -> nvim/);
});

test('formatWhy labels a PATH entry as "PATH" rather than "export"', () => {
  const output = formatWhy(sampleIndex, 'PATH');
  assert.match(output, /PATH -> \/home\/user\/\.nvm-fake\/bin:\/usr\/bin:\/bin/);
});

test('formatWhy labels an alias entry as "alias"', () => {
  const output = formatWhy(sampleIndex, 'll');
  assert.match(output, /ll was last set by \/home\/user\/lib-aliases\.sh:1/);
  assert.match(output, /alias -> ls -la/);
});

test('formatWhy gives a helpful message (not a crash) for an unknown name', () => {
  const output = formatWhy(sampleIndex, 'NOPE');
  assert.match(output, /No record of "NOPE"/);
  assert.match(output, /dotwhy trace <file>/);
});
