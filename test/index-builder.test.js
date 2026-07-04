import { test } from 'node:test';
import assert from 'node:assert/strict';

import { buildIndex } from '../src/index-builder.js';

function event(file, line, kind, name, value) {
  return { file, line, kind, name, value };
}

test('builds one entry per distinct name, preserving history order', () => {
  const events = [
    event('/home/user/.zshrc', 1, 'export', 'EDITOR', 'vim'),
    event('/home/user/lib.sh', 5, 'export', 'NVM_DIR', '/home/user/.nvm'),
    event('/home/user/lib.sh', 6, 'path', 'PATH', '/home/user/.nvm/bin:/usr/bin'),
    event('/home/user/.zshrc', 9, 'export', 'EDITOR', 'nvim'),
  ];

  const index = buildIndex(events);

  assert.deepEqual(Object.keys(index.entries).sort(), ['EDITOR', 'NVM_DIR', 'PATH']);
  assert.equal(index.entries.EDITOR.history.length, 2);
  assert.equal(index.entries.NVM_DIR.history.length, 1);
  assert.equal(index.entries.PATH.history.length, 1);
});

test('assigns an "order" to each history record matching its position in the input', () => {
  const events = [
    event('/a', 1, 'path', 'PATH', '/one'),
    event('/b', 2, 'path', 'PATH', '/one:/two'),
    event('/c', 3, 'path', 'PATH', '/one:/two:/three'),
  ];

  const index = buildIndex(events);
  const orders = index.entries.PATH.history.map((r) => r.order);
  assert.deepEqual(orders, [0, 1, 2]);
});

test('"final" is the last chronological write, even across different files', () => {
  const events = [
    event('/home/user/.zshrc', 1, 'export', 'EDITOR', 'vim'),
    event('/home/user/plugins.sh', 4, 'export', 'EDITOR', 'nano'),
    event('/home/user/.zshrc', 9, 'export', 'EDITOR', 'nvim'),
  ];

  const index = buildIndex(events);
  assert.equal(index.entries.EDITOR.final.file, '/home/user/.zshrc');
  assert.equal(index.entries.EDITOR.final.line, 9);
  assert.equal(index.entries.EDITOR.final.value, 'nvim');
});

test('keeps alias and export/path entries separate by name', () => {
  const events = [
    event('/home/user/.zshrc', 10, 'alias', 'll', 'ls -la'),
    event('/home/user/.zshrc', 11, 'export', 'LL_MODE', 'long'),
  ];

  const index = buildIndex(events);
  assert.equal(index.entries.ll.history[0].kind, 'alias');
  assert.equal(index.entries.LL_MODE.history[0].kind, 'export');
});

test('handles an empty event list', () => {
  const index = buildIndex([]);
  assert.deepEqual(index.entries, {});
});

test('a growing PATH keeps every historical value, not just the latest', () => {
  const events = [
    event('/home/user/.zshrc', 2, 'path', 'PATH', '/usr/bin:/bin'),
    event('/home/user/.nvm/nvm.sh', 40, 'path', 'PATH', '/home/user/.nvm/bin:/usr/bin:/bin'),
    event('/home/user/.pyenv/pyenv-init.sh', 12, 'path', 'PATH', '/home/user/.pyenv/shims:/home/user/.nvm/bin:/usr/bin:/bin'),
  ];

  const index = buildIndex(events);
  const values = index.entries.PATH.history.map((r) => r.value);

  assert.deepEqual(values, [
    '/usr/bin:/bin',
    '/home/user/.nvm/bin:/usr/bin:/bin',
    '/home/user/.pyenv/shims:/home/user/.nvm/bin:/usr/bin:/bin',
  ]);
  assert.equal(index.entries.PATH.final.file, '/home/user/.pyenv/pyenv-init.sh');
});
