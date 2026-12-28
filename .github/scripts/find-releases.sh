#!/usr/bin/env bash
# Says which release to try, and what to install before it: find-releases.sh [VERSION] [FORMER]
#
# Without arguments, the latest published release and the one before it. The answer is two
# lines for the output of a job: `version=v1.2.0`, and `over=["","v1.1.0","v2.3.0"]`, where the
# empty one is a computer that never had the app.
set -euo pipefail

# The program had another name up to this release (UPD-3).
readonly RENAMED_AFTER="v2.3.0"

tags=$(gh api --paginate "repos/${GITHUB_REPOSITORY}/releases" \
  --jq '.[] | select((.draft or .prerelease) | not) | .tag_name' | sort -V)
version="${1:-$(tail -n 1 <<< "$tags")}"
former="${2:-$(awk -v tag="$version" '$0 == tag { print before } { before = $0 }' <<< "$tags")}"

for tag in "$version" "$former"; do
  if ! grep -qxF -- "$tag" <<< "$tags"; then
    echo "::error::There is no published release '${tag}' to try." >&2
    exit 1
  fi
done

echo "version=${version}"
echo "over=$(jq -cn --args '["", $ARGS.positional[]] | unique' "$former" "$RENAMED_AFTER")"
