# A small synthetic "dotfile" used to sanity-check dotwhy end-to-end.
# Deliberately mimics the kind of chain dotwhy exists to untangle: a main
# file that sources a couple of others, each touching PATH, exporting
# variables, and defining aliases -- with one variable (EDITOR) getting
# set twice so the "full chain" output has something to show.

export EDITOR=vim

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

source "$HERE/lib-nvmish.sh"
source "$HERE/lib-aliases.sh"

export EDITOR=nvim
