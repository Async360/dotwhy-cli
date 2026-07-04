// parser.js
//
// Pure parsing of bash xtrace (`set -x`) output lines produced by trace.sh.
//
// trace.sh sources the target dotfile with PS4 set to something like:
//   PS4='+${BASH_SOURCE}:${LINENO}: '
// so every traced line is prefixed with the file and line number that is
// about to execute, followed by the (already variable-expanded) command.
//
// Nested sourcing (a .zshrc that sources a version-manager script, which
// itself sources something else) increases bash's nesting depth, and bash
// indicates that by repeating the *first character* of PS4 once per level.
// So a depth-2 line looks like "++/path/to/nvm.sh:42: ..." instead of
// "+/path/to/nvm.sh:42: ...". The regex below tolerates any number of
// leading '+' characters, and an optional space before the file path (some
// PS4 strings put a space right after the '+').
//
// Two real bash quirks this module has to account for, discovered by
// tracing actual dotfiles rather than just guessing at the format:
//
// 1. Declaration builtins (export/declare/local/typeset/readonly) trace
//    TWICE per "NAME=value" argument: once as the full command
//    ("+ export EDITOR=vim") and once as the bare underlying assignment
//    ("+ EDITOR=vim"). `alias` does not do this -- it traces once.
// 2. When a value needs quoting for safe re-parsing (most commonly
//    because it contains a space), bash quotes the *entire* "name=value"
//    token, not just the value -- e.g. `export 'PATH=/a/b:/c d/e'` and
//    `alias 'll=ls -la'`, rather than `export PATH='/a/b:/c d/e'`.
//
// This module does no I/O and has no side effects, by design: it's the
// piece of dotwhy that most needs to be trustworthy, so it's kept small,
// pure, and thoroughly tested against realistic sample lines.

const TRACE_LINE_RE = /^\+{1,}\s*([^\s:][^:]*):(\d+):\s?(.*)$/;

// A declaration keyword ("export" or "alias") followed by its argument.
const KEYWORD_RE = /^(export|alias)\s+([\s\S]*)$/;

// A well-formed shell identifier followed by '=' (used for export/PATH).
const IDENTIFIER_EQ_RE = /^([A-Za-z_][A-Za-z0-9_]*)=([\s\S]*)$/;

// Alias names are far less restricted than variable identifiers (e.g. "..",
// "l.", "-"), so just require "no whitespace/quote before the first '='".
const ALIAS_NAME_EQ_RE = /^([^\s='"]+)=([\s\S]*)$/;

/**
 * Strip a single layer of matching enclosing quotes, if the *entire*
 * string is wrapped in one matching pair. This is a best-effort
 * convenience, not a full shell unquoting/unescaping implementation --
 * values with nested or escaped quotes are left as bash's xtrace rendered
 * them.
 *
 * @param {string} raw
 * @returns {string}
 */
function unwrapMatchingQuotes(raw) {
  if (raw.length >= 2) {
    const first = raw[0];
    const last = raw[raw.length - 1];
    if ((first === "'" || first === '"') && first === last) {
      return raw.slice(1, -1);
    }
  }
  return raw;
}

/**
 * Classify the command portion of a trace line (everything after the
 * "file:line: " prefix) as an export, alias, or PATH mutation -- or null
 * if it's none of those.
 *
 * @param {string} rest
 * @returns {{kind: 'export'|'alias'|'path', name: string, value: string} | null}
 */
function classifyCommand(rest) {
  const keywordMatch = KEYWORD_RE.exec(rest);
  const keyword = keywordMatch ? keywordMatch[1] : null;

  // bash may quote the *entire* "name=value" word (not just the value) when
  // the value needs quoting to round-trip safely -- unwrap that before
  // trying to split on '='.
  const token = unwrapMatchingQuotes(keywordMatch ? keywordMatch[2] : rest);

  if (keyword === 'alias') {
    const m = ALIAS_NAME_EQ_RE.exec(token);
    if (!m) return null;
    return { kind: 'alias', name: m[1], value: unwrapMatchingQuotes(m[2]) };
  }

  // Either "export NAME=value" or a bare "NAME=value" (only meaningful,
  // per dotwhy's scope, when NAME is PATH).
  const m = IDENTIFIER_EQ_RE.exec(token);
  if (!m) return null;

  const name = m[1];
  const value = unwrapMatchingQuotes(m[2]);

  if (name === 'PATH') {
    return { kind: 'path', name: 'PATH', value };
  }
  if (keyword === 'export') {
    return { kind: 'export', name, value };
  }
  return null; // bare non-PATH assignment -- out of scope for dotwhy
}

/**
 * Parse a single raw line of xtrace output.
 *
 * @param {string} line - one line of trace.sh output (no trailing newline required)
 * @returns {{file: string, line: number, kind: 'export'|'alias'|'path', name: string, value: string} | null}
 */
export function parseTraceLine(line) {
  if (typeof line !== 'string') return null;

  const trimmed = line.replace(/\r$/, '');
  const match = TRACE_LINE_RE.exec(trimmed);
  if (!match) return null;

  const [, file, lineNoRaw, rest] = match;
  const lineNo = Number(lineNoRaw);
  if (!file || Number.isNaN(lineNo)) return null;

  const classified = classifyCommand(rest);
  if (!classified) return null;

  return { file, line: lineNo, ...classified };
}

/**
 * Parse a full block of xtrace output (as read from trace.sh's log file)
 * into an ordered array of relevant events, in the order they occurred.
 *
 * Also collapses bash's double-trace of declaration builtins: an
 * "export NAME=value" statement produces two consecutive raw trace lines
 * (the command itself, and the bare underlying assignment) that both
 * describe the exact same file:line:kind:name:value -- those collapse to
 * a single event here so `dotwhy why` doesn't report the same write twice.
 *
 * @param {string} text
 * @returns {Array<ReturnType<typeof parseTraceLine>>}
 */
export function parseTraceOutput(text) {
  if (typeof text !== 'string' || text.length === 0) return [];

  const events = text
    .split('\n')
    .map(parseTraceLine)
    .filter((event) => event !== null);

  const deduped = [];
  for (const event of events) {
    const prev = deduped[deduped.length - 1];
    const isDuplicateOfPrev =
      prev &&
      prev.file === event.file &&
      prev.line === event.line &&
      prev.kind === event.kind &&
      prev.name === event.name &&
      prev.value === event.value;

    if (!isDuplicateOfPrev) {
      deduped.push(event);
    }
  }

  return deduped;
}
