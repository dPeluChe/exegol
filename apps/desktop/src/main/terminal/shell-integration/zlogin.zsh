# exegol-shell-integration (zlogin)
#
# zlogin runs as the LAST init file before zsh enters the prompt loop, so its
# exit status becomes the very first `$?`. Trailing `:` keeps `%?`-themed
# prompts from rendering a red error indicator on a clean shell start.
{
  _exegol_zdotdir="$ZDOTDIR"
  ZDOTDIR="${EXEGOL_USER_ZDOTDIR:-$HOME}"
  [ -f "$ZDOTDIR/.zlogin" ] && source "$ZDOTDIR/.zlogin"
  export EXEGOL_USER_ZDOTDIR="$ZDOTDIR"
  ZDOTDIR="$_exegol_zdotdir"
  unset _exegol_zdotdir
}
:
