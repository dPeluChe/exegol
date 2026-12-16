# exegol-shell-integration (zprofile)
#
# See zshenv.zsh for the rationale on the trailing `:`.
{
  _exegol_zdotdir="$ZDOTDIR"
  ZDOTDIR="${EXEGOL_USER_ZDOTDIR:-$HOME}"
  [ -f "$ZDOTDIR/.zprofile" ] && source "$ZDOTDIR/.zprofile"
  export EXEGOL_USER_ZDOTDIR="$ZDOTDIR"
  ZDOTDIR="$_exegol_zdotdir"
  unset _exegol_zdotdir
}
:
