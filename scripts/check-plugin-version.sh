#!/usr/bin/env bash
# Fail when a change ships plugin files without a version bump. Claude Code
# reinstalls a plugin only when plugin.json's version changes, so an unbumped
# change never reaches anyone who already has the plugin.
set -euo pipefail

base=${1:?usage: check-plugin-version.sh <base-ref>}
dir=plugins/html-artifact
manifest=$dir/.claude-plugin/plugin.json
skill=$dir/skills/html-artifact/SKILL.md

version=$(jq -r .version "$manifest")
skill_version=$(sed -n 's/^ *version: *"\([^"]*\)".*/\1/p' "$skill" | head -1)

if [ "$skill_version" != "$version" ]; then
  echo "✗ $skill says version $skill_version but $manifest says $version. Set both to the same version."
  exit 1
fi

# The evals are a test harness, so changing them alone doesn't need a release.
changed=$(git diff --name-only "$base"...HEAD -- "$dir" ":(exclude)$dir/evals")
if [ -z "$changed" ]; then
  echo "✓ No plugin files changed, so no version bump is needed."
  exit 0
fi

base_version=$(git show "$base:$manifest" | jq -r .version)
newest=$(printf '%s\n%s\n' "$base_version" "$version" | sort -V | tail -1)
if [ "$version" = "$base_version" ] || [ "$newest" != "$version" ]; then
  echo "✗ Plugin files changed but the version is still $version (base has $base_version)."
  echo "  Bump version in $manifest and $skill."
  exit 1
fi

echo "✓ Version goes from $base_version to $version."
