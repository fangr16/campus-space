#!/usr/bin/env bash
# Deploys (or rolls forward) one environment on this host to one image tag.
#   APP_DIR=~/campus-space-envs/test deploy.sh <image-tag>     e.g. v0.1.0 or 9a37335
# APP_DIR holds the environment's .env (REGISTRY, HTTP_PORT, COMPOSE_PROJECT_NAME, secrets; see
# init-env.sh) and its release history. Every attempt is written to releases.log as
# "<utc-time> <tag> start|ok|failed", and the tag that is actually serving traffic is kept in
# .current-tag so rollback.sh never picks the version that just failed. A private REGISTRY needs a
# docker login first; the public ghcr.io images do not. COMPOSE_FILE defaults to the deploy stack
# next to this script.
set -euo pipefail

TAG="${1:?usage: deploy.sh <image-tag>}"
[[ "${TAG}" =~ ^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$ ]] || { echo "not an image tag: ${TAG}" >&2; exit 2; }
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
APP_DIR="${APP_DIR:-/opt/campus-space}"
COMPOSE_FILE="${COMPOSE_FILE:-${SCRIPT_DIR}/../docker-compose.deploy.yml}"
cd "${APP_DIR}"

set -a
# shellcheck disable=SC1091
. ./.env
set +a
HTTP_PORT="${HTTP_PORT:-8080}"
COMPOSE=(docker compose -f "${COMPOSE_FILE}" --env-file "${APP_DIR}/.env")

current="$(cat .current-tag 2>/dev/null || echo none)"
echo "deploying ${TAG} to ${COMPOSE_PROJECT_NAME:-campus-space} on port ${HTTP_PORT} (currently serving: ${current})"
echo "$(date -u +%FT%TZ) ${TAG} start" >> releases.log

export IMAGE_TAG="${TAG}"
if "${COMPOSE[@]}" pull --quiet && "${COMPOSE[@]}" up -d --remove-orphans \
   && bash "${SCRIPT_DIR}/smoke.sh" "http://127.0.0.1:${HTTP_PORT}" "${TAG}"; then
  echo "${TAG}" > .current-tag
  echo "$(date -u +%FT%TZ) ${TAG} ok" >> releases.log
  echo "deployed ${TAG}"
else
  echo "$(date -u +%FT%TZ) ${TAG} failed" >> releases.log
  echo "deploy of ${TAG} failed; ${current} remains the last known good version" >&2
  "${COMPOSE[@]}" ps -a >&2 || true
  exit 1
fi
