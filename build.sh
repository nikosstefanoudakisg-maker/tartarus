#!/usr/bin/env bash
# Builds my copy of the Tartarus Simulator into ./site:
#   1. the latest upstream version (blahdot3h/tartarus-simulator, main),
#   2. my changes from patches/, each applied only if it still fits exactly,
#   3. small find-and-replace edits (tools/local-edits.js),
#   4. door odds from the live boards (tools/local-odds.js),
#   5. a smoke test (tools/smoke-test.js) before anything is published.
# Writes a Markdown report to $REPORT (default: report.md).
# Exits 0 when everything applied, 2 when the site was built without some of
# my changes, 1 when it must not be published (a script doesn't parse, or the
# smoke test failed): the last good site then stays up.
set -euo pipefail

UPSTREAM="${UPSTREAM:-https://github.com/blahdot3h/tartarus-simulator}"
HERE="$(cd "$(dirname "$0")" && pwd)"
REPORT="${REPORT:-$HERE/report.md}"
cd "$HERE"

rm -rf site
git clone --quiet --depth 1 "$UPSTREAM" site
UP_SHA="$(git -C site rev-parse HEAD)"
UP_COMMIT="$(git -C site log -1 --format='%h %s (%cd)' --date=short)"
OWN_SHA="$(git -C "$HERE" rev-parse HEAD 2> /dev/null || echo local)"

{
  echo "## Tartarus Simulator build"
  echo
  echo "Upstream: \`$UP_COMMIT\`"
  echo
  echo "### My patches"
  echo
} > "$REPORT"

left_out=0
shopt -s nullglob
for p in patches/*.patch; do
  name="$(basename "$p")"
  # No fuzz: a hunk lands where its context matches exactly, or the patch is
  # left out, rather than landing somewhere else. --dry-run first, so a
  # patch that doesn't fit leaves the site untouched.
  if patch -d site -p1 --forward --fuzz=0 --dry-run --silent < "$p" > /dev/null 2>&1; then
    patch -d site -p1 --forward --fuzz=0 --silent --no-backup-if-mismatch < "$p" > /dev/null
    echo "- ✅ $name" >> "$REPORT"
  else
    left_out=1
    echo "- ❌ $name: no longer fits upstream, left out" >> "$REPORT"
  fi
done
echo >> "$REPORT"

node tools/local-edits.js site >> "$REPORT" || left_out=1
node tools/local-odds.js site >> "$REPORT" || left_out=1

# Every script must still parse, and the site must still run.
bad=0
for f in site/js/*.js; do
  if ! node --check "$f" 2> /dev/null; then echo "- ❌ $f doesn't parse" >> "$REPORT"; bad=1; fi
done
if [ "$bad" = 1 ]; then
  echo "A script doesn't parse: not publishing." >> "$REPORT"
  exit 1
fi
if ! node tools/smoke-test.js site >> "$REPORT"; then
  exit 1
fi

# What the pages don't need: the raw boards (~50 MB and growing), the lab,
# the collector. (desktop/ stays: follow.html shows its code.)
rm -rf site/.git site/.github site/beta/data/raw site/trainingdata site/worker site/tools/results

# What this build is, for the next run to tell whether anything changed.
cat > site/build.json << EOF
{ "upstream": "$UP_SHA", "own": "$OWN_SHA", "built": "$(date -u +%Y-%m-%dT%H:%M:%SZ)" }
EOF

echo "Built site/ from $UP_COMMIT"
if [ "$left_out" = 1 ]; then
  echo "Some of my changes were left out: see $REPORT"
  exit 2
fi
