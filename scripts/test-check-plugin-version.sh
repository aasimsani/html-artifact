#!/usr/bin/env bash
# Run check-plugin-version.sh against throwaway repos, one per case.
set -euo pipefail

check=$(cd "$(dirname "$0")" && pwd)/check-plugin-version.sh
failures=0

# Make a repo whose main holds version 1.0.0 in both files, then leave HEAD on a branch.
setup() {
  tmp=$(mktemp -d)
  cd "$tmp"
  git init -q -b main
  mkdir -p plugins/html-artifact/.claude-plugin plugins/html-artifact/skills/html-artifact plugins/html-artifact/evals
  set_versions 1.0.0 1.0.0
  echo a > plugins/html-artifact/skills/html-artifact/build.mjs
  echo a > plugins/html-artifact/evals/README.md
  git add -A && git -c user.name=t -c user.email=t@t commit -qm base
  git switch -qc change
}

set_versions() {
  echo "{\"name\":\"html-artifact\",\"version\":\"$1\"}" > plugins/html-artifact/.claude-plugin/plugin.json
  printf -- '---\nname: html-artifact\nmetadata:\n  version: "%s"\n---\n' "$2" > plugins/html-artifact/skills/html-artifact/SKILL.md
}

commit() { git add -A && git -c user.name=t -c user.email=t@t commit -qm change; }

expect() {
  local want=$1 name=$2
  if "$check" main > out.txt 2>&1; then got=pass; else got=fail; fi
  if [ "$got" = "$want" ]; then echo "✓ $name"; else echo "✗ $name: wanted $want, got $got"; cat out.txt; failures=$((failures + 1)); fi
  cd / && rm -rf "$tmp"
}

setup; echo b > plugins/html-artifact/skills/html-artifact/build.mjs; commit
expect fail "a plugin change without a bump fails"

setup; echo b > plugins/html-artifact/skills/html-artifact/build.mjs; set_versions 1.1.0 1.1.0; commit
expect pass "a plugin change with a bump passes"

setup; echo b > plugins/html-artifact/evals/README.md; commit
expect pass "an evals-only change needs no bump"

setup; set_versions 1.1.0 1.0.0; commit
expect fail "mismatched plugin.json and SKILL.md versions fail"

setup; echo b > plugins/html-artifact/skills/html-artifact/build.mjs; set_versions 0.9.0 0.9.0; commit
expect fail "a lower version fails"

setup; echo b > plugins/html-artifact/skills/html-artifact/build.mjs; set_versions 1.0.10 1.0.10; commit
expect pass "1.0.10 counts as newer than 1.0.0"

exit "$failures"
