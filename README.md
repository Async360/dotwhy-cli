# dotwhy-cli

A shell config attribution debugger. `dotwhy` traces a dotfile (`.zshrc`,
`.bashrc`, `.profile`, whatever) and lets you ask, after the fact: **"why is
this alias/env var/PATH entry set to what it is, and which file set it?"**

## The problem

If you've ever had a `.zshrc` that sources five other files, a version
manager or two (`nvm`, `pyenv`, `rbenv`...) each quietly prepending onto
`PATH`, and a pile of plugin files defining aliases, you've probably had to
answer "wait, which file set this?" Today the standard answer is `set -x` or
`zprof` -- both of which show you *timing*, not *attribution*. You get a wall
of trace output and have to manually eyeball which line touched the variable
you actually care about.

`dotwhy` doesn't try to be smarter than that trace -- it just makes the trace
queryable. Trace once, then ask as many "why" questions as you want against
that trace, instead of re-reading raw `set -x` output every time.

## How it works (and what it honestly doesn't do)

`dotwhy` is a trace-then-query tool, not a static analyzer. It does not
parse shell syntax or understand control flow -- it only sees what actually
executed.

1. **`dotwhy trace <file>`** runs `trace.sh`, which sources the target file
   inside a `bash` subshell with `set -x` turned on and `PS4` set to
   `+${BASH_SOURCE}:${LINENO}: `, so every executed line is prefixed with
   the file and line number that produced it. The raw trace is written to
   `~/.dotwhy/trace.log`.
2. A pure parser (`src/parser.js`) reads that trace output line by line and
   picks out the three things dotwhy tracks: `export NAME=value` statements,
   `alias NAME=value` statements, and `PATH=value` mutations (with or
   without an `export` in front). Everything else is discarded.
3. Those events get folded into an index (`src/index-builder.js`) and
   written to `~/.dotwhy/index.json` -- one entry per name, with the full
   ordered history of every file:line that touched it, plus which one won
   (the last write).
4. **`dotwhy why <name>`** reads that index and prints the answer: the
   file:line that last set `<name>`, its resulting value, and the full
   chain of every earlier file:line that touched it too, in execution
   order. This is useful for `PATH` in particular, since it usually gets
   appended to repeatedly rather than set once.

### Limitations, stated plainly

- **It only captures what actually executes on the traced run.** If a
  dotfile has an `if [[ -n "$SSH_CONNECTION" ]]; then ... fi` block, and
  that condition isn't true when you run `dotwhy trace`, whatever's inside
  never shows up. This is not a static analyzer -- if you need to see what
  happens under some other condition, set that condition up and trace
  again. That's a real constraint, not a bug.
- **The tracer uses `bash`, even for `.zshrc` files.** Sourcing a
  `.zshrc` under `bash` is how `dotwhy` gets `set -x` / `PS4` / `BASH_SOURCE`
  attribution, but it means genuinely zsh-only syntax (`setopt`, zsh-style
  arrays, `emulate zsh`, etc.) may not execute the same way it would under
  real zsh, or may error out partway through. In practice, most `PATH`
  mangling, `export`, and `alias` lines in real-world dotfiles are
  bash-compatible, but this is a real gap worth knowing about rather than
  pretending it isn't there.
- **The tracer deliberately runs without `set -e`/`set -u`**, even though
  it can't stop a dotfile that calls `exit` outright. Real interactive
  shells don't run startup files with `-e`/`-u` either, and plenty of real
  dotfiles have commands that return non-zero without that being a real
  failure (a `grep` with no match, a `command -v` check). Tracing under
  `-e`/`-u` would abort partway through and produce a misleadingly
  incomplete trace, so `dotwhy` avoids it.
- **Quoting is handled on a best-effort basis.** The parser strips one
  layer of matching enclosing quotes so values look clean, but it isn't a
  full shell-unescaping implementation -- deeply nested or escaped quoting
  inside a value may come through with some of bash's own re-quoting
  artifacts still attached.
- **Only three things are tracked**: `export NAME=value`, `alias
  NAME=value`, and `PATH=value` mutations. A bare `FOO=bar` (no `export`,
  and not `PATH`) is intentionally out of scope, since it never leaves the
  current shell and isn't the kind of "why is this set in my environment"
  question dotwhy is meant to answer.

## Install / run

No install step is required beyond having Node.js (>=18) and `bash`
available -- there are zero runtime dependencies.

```bash
git clone https://github.com/Async360/dotwhy-cli.git
cd dotwhy-cli
node bin/dotwhy.js --help
```

Or link it onto your `PATH` so you can just run `dotwhy`:

```bash
npm link
dotwhy --help
```

## Usage

```bash
# Trace your actual shell config
dotwhy trace ~/.zshrc

# Then ask questions against the trace
dotwhy why PATH
dotwhy why NVM_DIR
dotwhy why ll
```

### Example

Given a small dotfile chain like this (see `fixtures/` for the actual
files):

```bash
# sample-dotfile.sh
export EDITOR=vim

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

source "$HERE/lib-nvmish.sh"    # exports NVM_DIR, prepends onto PATH
source "$HERE/lib-aliases.sh"   # defines ll, gs, ..

export EDITOR=nvim
```

Tracing it and asking a few questions produces:

```
$ dotwhy trace fixtures/sample-dotfile.sh
traced fixtures/sample-dotfile.sh -> 7 export/alias/PATH events recorded
index written to ~/.dotwhy/index.json

$ dotwhy why EDITOR
EDITOR was last set by /path/to/fixtures/sample-dotfile.sh:14
  export -> nvim

Full chain (2 touches, in order):
  1. /path/to/fixtures/sample-dotfile.sh:7  export -> vim
  2. /path/to/fixtures/sample-dotfile.sh:14  export -> nvim

$ dotwhy why PATH
PATH was last set by /path/to/fixtures/lib-nvmish.sh:5
  PATH -> /home/you/.nvm-fake/versions/node/v20/bin:/usr/bin:/bin

Full chain (1 touch, in order):
  1. /path/to/fixtures/lib-nvmish.sh:5  PATH -> /home/you/.nvm-fake/versions/node/v20/bin:/usr/bin:/bin

$ dotwhy why ll
ll was last set by /path/to/fixtures/lib-aliases.sh:5
  alias -> ls -la

Full chain (1 touch, in order):
  1. /path/to/fixtures/lib-aliases.sh:5  alias -> ls -la
```

`EDITOR` shows the whole story: `.zshrc` set it to `vim` first, then after
sourcing two other files it set it again to `nvim` -- and `dotwhy` shows you
both, in order, not just the final value.

## Project layout

- `src/parser.js` -- pure function, zero I/O: given one raw xtrace line,
  returns a structured event (`{file, line, kind, name, value}`) or `null`.
  This is the piece that most needs to be trustworthy, so it's the most
  heavily tested.
- `src/index-builder.js` -- pure function: given an ordered array of parsed
  events, builds the on-disk index structure (history + final value per
  name).
- `src/why.js` -- pure function: given an index and a name, formats the
  human-readable answer (or a helpful "not found" message).
- `src/cli.js` -- the only place that touches the filesystem or spawns a
  process: argv parsing, running `trace.sh`, reading/writing
  `~/.dotwhy/index.json`.
- `trace.sh` -- the bash wrapper that actually sources the target dotfile
  under `set -x`.
- `fixtures/` -- a small synthetic dotfile chain used by the test suite and
  the example above (not a real shell config).
- `test/` -- `node --test` suite: unit tests for the parser (a couple dozen
  realistic xtrace line variations), unit tests for the index/why logic
  against synthetic events, and one end-to-end integration test that
  actually shells out to `trace.sh` against the fixtures.

## Testing

```bash
npm test
```

Runs the full suite with Node's built-in test runner (`node --test`). No
test framework dependency needed.

## License

MIT. See [LICENSE](LICENSE).
