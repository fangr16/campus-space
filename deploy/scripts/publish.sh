#!/usr/bin/env bash
# Release stage 1 (ADR-0033, TASK-051): builds the five images for a registry, replays exactly
# those images on an empty database, and pushes them only when the replay passes.
#   REGISTRY=ghcr.io/owner IMAGE_TAG=v0.1.0 bash deploy/scripts/publish.sh
# The caller must already be logged in to REGISTRY. GIT_TAG defaults to IMAGE_TAG.
set -euo pipefail

cd "$(dirname "$0")/../.."
export REGISTRY="${REGISTRY:?REGISTRY is required}"
export IMAGE_TAG="${IMAGE_TAG:?IMAGE_TAG is required}"
export GIT_TAG="${GIT_TAG:-${IMAGE_TAG}}"

bash deploy/scripts/build-images.sh
SKIP_BUILD=1 bash deploy/scripts/replay.sh
bash deploy/scripts/push-images.sh
