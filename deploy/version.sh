#!/bin/sh
# Prints the version of the checked-out commit: MAJOR.MINOR from package.json, the number of merges on main (first-parent
# commits), and the commit, e.g. 0.1.42+3cbf7c3. A shallow checkout cannot count them and gives 0.1.0-local+3cbf7c3.
set -eu
cd "$(dirname "$0")/.."
base="$(sed -n 's/^  "version": "\([0-9.]*\)".*/\1/p' package.json)"
[ -n "$base" ] || { echo "no version in package.json" >&2; exit 1; }
sha="$(git rev-parse HEAD | cut -c1-7)"
if [ "$(git rev-parse --is-shallow-repository)" = true ]; then echo "$base-local+$sha"; else echo "${base%.*}.$(git rev-list --count --first-parent HEAD)+$sha"; fi
