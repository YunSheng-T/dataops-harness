#!/bin/sh
# usage: ./apply-overlay.sh /path/to/dataops-harness
# Copies this handoff's changed-files/ overlay (47 files) onto the baseline repo.
set -eu

if [ "$#" -ne 1 ]; then
  echo "usage: $0 /path/to/dataops-harness" >&2
  exit 2
fi
DEST=$1
ROOT=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
if [ ! -d "$DEST" ] || [ ! -f "$DEST/AGENTS.md" ]; then
  echo "target does not look like the dataops-harness repo: $DEST" >&2
  exit 1
fi
cd "$ROOT"
if command -v shasum >/dev/null 2>&1; then
  shasum -a 256 -c CHECKSUMS.sha256 >/dev/null
else
  sha256sum -c CHECKSUMS.sha256 >/dev/null
fi
cp -a "$ROOT/changed-files/." "$DEST/"
echo "applied Team Provider overlay to $DEST (47 files; 7 modified, 40 added)"
echo "verify: cd packages/dataops-team-providers && npm test && npm run check && node scripts/verify.mjs"
