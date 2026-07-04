#!/usr/bin/env bash
#
# dotwhy's trace wrapper.
#
# Sources a target dotfile inside a subshell with bash's xtrace (`set -x`)
# turned on, with PS4 configured so every traced line is prefixed with the
# source file and line number that produced it:
#
#   PS4='+${BASH_SOURCE}:${LINENO}: '
#
# The raw trace is written to a log file, which the dotwhy Node CLI then
# parses (see src/parser.js) to figure out which file:line set which
# alias/env var/PATH entry.
#
# Usage: trace.sh <file-to-source> [output-log-path]
#
# Note: this deliberately does NOT run the target file with `set -e` or
# `set -u`, even though trace.sh itself starts with `set -euo pipefail`.
# Real interactive shells don't run their startup files with those options
# either, and plenty of real dotfiles contain commands that return non-zero
# (a `grep` with no match, a `command -v` check, etc.) without that being a
# real failure. Tracing under -e/-u would abort partway through and produce
# a misleadingly incomplete trace.

set -euo pipefail

TARGET="${1:-}"
OUT="${2:-$HOME/.dotwhy/trace.log}"

if [ -z "$TARGET" ]; then
  echo "usage: trace.sh <file-to-source> [output-log-path]" >&2
  exit 1
fi

if [ ! -f "$TARGET" ]; then
  echo "trace.sh: file not found: $TARGET" >&2
  exit 1
fi

mkdir -p "$(dirname -- "$OUT")"

sub_status=0
(
  set +e
  set +u
  export PS4='+${BASH_SOURCE}:${LINENO}: '
  set -x
  # shellcheck disable=SC1090
  source "$TARGET"
) 2> "$OUT" || sub_status=$?

if [ "$sub_status" -ne 0 ]; then
  echo "trace.sh: note - sourcing '$TARGET' exited with status $sub_status; the trace up to that point was still captured" >&2
fi

echo "$OUT"
exit 0
