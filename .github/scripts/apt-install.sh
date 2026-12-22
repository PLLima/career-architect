#!/usr/bin/env bash
# Installs Ubuntu packages on a GitHub runner: apt-install.sh PACKAGE...
#
# A package mirror sometimes stalls without failing, and apt then waits for as
# long as the job may run. Each download therefore has a time limit and is tried
# again; apt keeps what it already has. Only the downloads are ever stopped:
# stopping an installation halfway would leave the packages broken.
set -euo pipefail

readonly ATTEMPTS=3
readonly INDEX_LIMIT=60s
readonly PACKAGES_LIMIT=180s
readonly PAUSE_SECONDS=10

if [ "$#" -eq 0 ]; then
  echo "Usage: apt-install.sh PACKAGE..." >&2
  exit 2
fi

download() {
  sudo timeout --kill-after=10s "$INDEX_LIMIT" apt-get update &&
    sudo timeout --kill-after=10s "$PACKAGES_LIMIT" \
      apt-get install -y --no-install-recommends --download-only "$@"
}

attempt=1
until download "$@"; do
  if [ "$attempt" -ge "$ATTEMPTS" ]; then
    echo "::error::The Ubuntu packages could not be downloaded in $ATTEMPTS attempts."
    exit 1
  fi
  echo "::warning::Attempt $attempt to download the Ubuntu packages failed or took too long. Trying again."
  attempt=$((attempt + 1))
  sleep "$PAUSE_SECONDS"
done

sudo apt-get install -y --no-install-recommends "$@"
