// why.js
//
// Pure formatting of the "why is X set" answer from a previously-built
// index (see src/index-builder.js). No I/O -- given an index object and a
// name, returns a string. The CLI layer is responsible for reading the
// index off disk and printing the result.

/**
 * @param {{entries: Record<string, any>}} index
 * @param {string} name
 * @returns {object | null}
 */
export function lookupWhy(index, name) {
  if (!index || !index.entries || !Object.prototype.hasOwnProperty.call(index.entries, name)) {
    return null;
  }
  return index.entries[name];
}

function describeKind(kind) {
  if (kind === 'path') return 'PATH';
  if (kind === 'alias') return 'alias';
  return 'export';
}

/**
 * Format the human-readable answer to "why is <name> set the way it is".
 *
 * @param {{entries: Record<string, any>}} index
 * @param {string} name
 * @returns {string}
 */
export function formatWhy(index, name) {
  const entry = lookupWhy(index, name);

  if (!entry) {
    return [
      `No record of "${name}" in the most recent trace.`,
      `Run "dotwhy trace <file>" first, and make sure whatever sets "${name}" actually executes on that run (dotwhy only sees code paths that run, not ones behind an untaken conditional).`,
    ].join('\n');
  }

  const { final, history } = entry;
  const lines = [];

  lines.push(`${name} was last set by ${final.file}:${final.line}`);
  lines.push(`  ${describeKind(final.kind)} -> ${final.value}`);
  lines.push('');
  lines.push(`Full chain (${history.length} touch${history.length === 1 ? '' : 'es'}, in order):`);

  history.forEach((record, i) => {
    lines.push(`  ${i + 1}. ${record.file}:${record.line}  ${describeKind(record.kind)} -> ${record.value}`);
  });

  return lines.join('\n');
}
