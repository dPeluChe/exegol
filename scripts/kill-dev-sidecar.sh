#!/bin/sh
# Stop THIS checkout's dev PTY sidecar (live terminals of the dev app end).
# Matches only `pty-sidecar-entry.js` processes whose command line points inside this repo's
# apps/desktop/out/, never the installed Exegol.app's sidecar or another checkout's.
ROOT=$(cd "$(dirname "$0")/.." && pwd -P)
OUT="$ROOT/apps/desktop/out/"

pids=""
for pid in $(pgrep -f 'pty-sidecar-entry\.js' 2>/dev/null); do
  # -ww: ps cuts the line at the terminal width
  cmd=$(ps -ww -o command= -p "$pid" 2>/dev/null)
  case "$cmd" in
    *"$OUT"*pty-sidecar-entry.js*) pids="$pids $pid" ;;
  esac
done

if [ -z "$pids" ]; then echo "no dev sidecar running for $ROOT"; exit 0; fi
# shellcheck disable=SC2086
kill -INT $pids 2>/dev/null
echo "dev sidecar stopped (pid$pids); installed app sidecar left running"
