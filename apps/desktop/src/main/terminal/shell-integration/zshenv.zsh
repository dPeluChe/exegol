# exegol-shell-integration (zshenv)
#
# Trailing `:` is load-bearing — without it, a missing user .zshenv leaves
# $?=1, which propagates through the rest of init into the first prompt's
# `%?` (themes that color the prompt by exit code show red on a clean shell).
# The user's file runs with ZDOTDIR at the user's folder, as it would outside Exegol
# (history, compinit and `source $ZDOTDIR/...` lines would otherwise point here), then
# ZDOTDIR comes back so zsh keeps reading this folder. A file that moves ZDOTDIR (XDG
# setups) names the folder the user's next files are read from.
{
  _exegol_zdotdir="$ZDOTDIR"
  ZDOTDIR="${EXEGOL_USER_ZDOTDIR:-$HOME}"
  [ -f "$ZDOTDIR/.zshenv" ] && source "$ZDOTDIR/.zshenv"
  export EXEGOL_USER_ZDOTDIR="$ZDOTDIR"
  ZDOTDIR="$_exegol_zdotdir"
  unset _exegol_zdotdir
}
:
