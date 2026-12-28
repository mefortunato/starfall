#!/bin/bash
# convert.sh <setup folder> <art name> <main view> [other views...]: makes art/<name>/<name>-raw.glb. Run one at a time: it uses every core.
# Each stage is kept in <setup folder>/run/<name> and skipped when it is there, so a stopped run carries on (delete the folder to start over).
set -eu; H="$(cd "$(dirname "$0")" && pwd)"; A="$H/../../../art/$2"; export TRELLIS_HOME="$(cd "$1" && pwd)"; d="$TRELLIS_HOME/run/$2"; n=$2; shift 2
P="$TRELLIS_HOME/venv/bin/python -W ignore"; mkdir -p "$d"; v=(); for i in "$@"; do v+=("$A/$i.jpg"); done
[ -f "$d/cond.pt" ] || $P "$H/stage.py" cond "$d" "${v[@]}"
[ -f "$d/coords.pt" ] || $P "$H/stage.py" ss "$d"
[ -f "$d/slat.pt" ] || $P "$H/stage.py" slat "$d"
[ -f "$d/mesh.npz" ] || $P "$H/stage.py" mesh "$d"
[ -f "$d/gs.npz" ] || $P "$H/stage.py" gs "$d"
$P "$H/finish.py" "$d" "$A/$n-raw.glb"
