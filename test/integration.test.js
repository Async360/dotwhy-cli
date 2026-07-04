import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { runTrace, runWhy } from '../src/cli.js';

const FIXTURE = fileURLToPath(new URL('../fixtures/sample-dotfile.sh', import.meta.url));

test('end-to-end: tracing the fixture dotfile and answering why-queries against it', () => {
  const dir = mkdtempSync(join(tmpdir(), 'dotwhy-test-'));
  const indexPath = join(dir, 'index.json');
  const traceLogPath = join(dir, 'trace.log');

  try {
    const { eventCount } = runTrace(FIXTURE, { indexPath, traceLogPath });

    // EDITOR (x2), NVM_DIR, PATH, and 3 aliases = 7 tracked events.
    assert.equal(eventCount, 7);

    const pathAnswer = runWhy('PATH', { indexPath });
    assert.match(pathAnswer, /PATH was last set by .*lib-nvmish\.sh/);
    assert.match(pathAnswer, /versions\/node\/v20\/bin/);

    const editorAnswer = runWhy('EDITOR', { indexPath });
    assert.match(editorAnswer, /EDITOR was last set by .*sample-dotfile\.sh/);
    assert.match(editorAnswer, /export -> nvim/);
    assert.match(editorAnswer, /2 touches/);
    assert.match(editorAnswer, /export -> vim/);

    const nvmDirAnswer = runWhy('NVM_DIR', { indexPath });
    assert.match(nvmDirAnswer, /NVM_DIR was last set by .*lib-nvmish\.sh/);

    const aliasAnswer = runWhy('ll', { indexPath });
    assert.match(aliasAnswer, /ll was last set by .*lib-aliases\.sh/);
    assert.match(aliasAnswer, /alias -> ls -la/);

    const missingAnswer = runWhy('THIS_DOES_NOT_EXIST', { indexPath });
    assert.match(missingAnswer, /No record of "THIS_DOES_NOT_EXIST"/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('runWhy gives a clear message when no index has been written yet', () => {
  const dir = mkdtempSync(join(tmpdir(), 'dotwhy-test-'));
  const indexPath = join(dir, 'index.json');

  try {
    const answer = runWhy('PATH', { indexPath });
    assert.match(answer, /No trace index found/);
    assert.match(answer, /dotwhy trace <file>/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('runTrace throws a clear error for a missing file', () => {
  assert.throws(() => runTrace('/definitely/not/a/real/file'), /file not found/);
});
