#!/usr/bin/env bash
# Pushes the five images already built by build-images.sh for one tag.
#   REGISTRY=ghcr.io/owner IMAGE_TAG=v0.1.0 bash deploy/scripts/push-images.sh
# The caller must be logged in to REGISTRY (docker login). Each push is tried up to three times,
# because ghcr.io sometimes denies the first push into a package it has just created; a push that
# still fails stops the script.
set -euo pipefail

: "${REGISTRY:?REGISTRY is required to push}"
: "${IMAGE_TAG:?IMAGE_TAG is required to push}"
ATTEMPTS=3
RETRY_DELAY_SECONDS=15

push() {
  local image="$1" attempt
  for attempt in $(seq 1 "${ATTEMPTS}"); do
    docker push "${image}" && return 0
    if [[ "${attempt}" -lt "${ATTEMPTS}" ]]; then
      echo "push of ${image} failed (attempt ${attempt}/${ATTEMPTS}); retrying in ${RETRY_DELAY_SECONDS}s" >&2
      sleep "${RETRY_DELAY_SECONDS}"
    fi
  done
  echo "push of ${image} failed ${ATTEMPTS} times" >&2
  return 1
}

for app in platform m1-seat m2-room m3-repair web; do
  push "${REGISTRY}/campus-space-${app}:${IMAGE_TAG}"
done
echo "images pushed: ${REGISTRY}/campus-space-{platform,m1-seat,m2-room,m3-repair,web}:${IMAGE_TAG}"
