#!/usr/bin/env bash
# Pushes the five images already built by build-images.sh for one tag.
#   REGISTRY=ghcr.io/owner IMAGE_TAG=v0.1.0 bash deploy/scripts/push-images.sh
# The caller must be logged in to REGISTRY (docker login). Fails on the first image that is missing
# locally or rejected by the registry.
set -euo pipefail

: "${REGISTRY:?REGISTRY is required to push}"
: "${IMAGE_TAG:?IMAGE_TAG is required to push}"
for app in platform m1-seat m2-room m3-repair web; do
  docker push "${REGISTRY}/campus-space-${app}:${IMAGE_TAG}"
done
echo "images pushed: ${REGISTRY}/campus-space-{platform,m1-seat,m2-room,m3-repair,web}:${IMAGE_TAG}"
