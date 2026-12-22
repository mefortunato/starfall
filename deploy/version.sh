#!/bin/sh
# Prints the version of the checked-out commit: package.json's version, its last number raised by one for every merge on main
# (first-parent commit) since that version was set, and the commit. The merge that sets 0.2.0 is 0.2.0+3cbf7c3, the next
# 0.2.1+... A shallow checkout cannot count them and gives 0.2.0-local+3cbf7c3.
set -eu
cd "$(dirname "$0")/.."
read_version() { sed -n 's/^  "version": "\([0-9]*\.[0-9]*\.[0-9]*\)".*/\1/p'; }
base="$(read_version < package.json)"
[ -n "$base" ] || { echo "no x.y.z version in package.json" >&2; exit 1; }
sha="$(git rev-parse HEAD | cut -c1-7)"
if [ "$(git rev-parse --is-shallow-repository)" = true ]; then echo "$base-local+$sha"; exit; fi
# The merge that set this version: the newest one whose predecessor on main had another (or no package.json).
set_in=""
for c in $(git rev-list --first-parent HEAD -- package.json); do
  if [ "$(git show "$c^1:package.json" 2>/dev/null | read_version)" != "$base" ]; then set_in="$c"; break; fi
done
[ -n "$set_in" ] || { echo "no commit sets version $base in package.json" >&2; exit 1; }
echo "${base%.*}.$((${base##*.} + $(git rev-list --count --first-parent "$set_in..HEAD")))+$sha"
