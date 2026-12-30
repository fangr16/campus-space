#!/usr/bin/env bash
# Empty-database replay (TASK-061): builds the five images from this checkout, starts the deploy
# stack on a fresh database with throwaway secrets, runs the smoke checks including a demo sign-in,
# and removes everything again. GitHub Actions runs it on every pull request (images.yml).
#   bash deploy/scripts/replay.sh             # build, replay, clean up
#   SKIP_BUILD=1 bash deploy/scripts/replay.sh   # reuse images already tagged local/...:<short sha>
#   REGISTRY=ghcr.io/owner IMAGE_TAG=v0.1.0 SKIP_BUILD=1 bash deploy/scripts/replay.sh
#                                                # replay images built for a registry, before pushing
# Needs Docker with compose and a free port REPLAY_PORT (default 18080). Exits non-zero, after
# printing the container logs, when any step fails.
set -euo pipefail

cd "$(dirname "$0")/../.."
export REGISTRY="${REGISTRY:-local}"
export IMAGE_TAG="${IMAGE_TAG:-$(git rev-parse --short HEAD)}"
PORT="${REPLAY_PORT:-18080}"
PROJECT="campus-replay"
WORK="$(mktemp -d)"
ENV_FILE="${WORK}/.env"
COMPOSE=(docker compose -p "${PROJECT}" -f deploy/docker-compose.deploy.yml --env-file "${ENV_FILE}")

secret() { openssl rand -hex 16; }
db_password="$(secret)"
demo_password="$(secret)"
url() { echo "postgresql://campus:${db_password}@db:5432/campus?schema=$1"; }
cat > "${ENV_FILE}" <<EOF
REGISTRY=${REGISTRY}
IMAGE_TAG=${IMAGE_TAG}
HTTP_PORT=${PORT}
POSTGRES_PASSWORD=${db_password}
PLATFORM_DATABASE_URL=$(url platform)
M1_DATABASE_URL=$(url m1)
M2_DATABASE_URL=$(url m2)
M3_DATABASE_URL=$(url m3)
JWT_SECRET=$(secret)
INTERNAL_SERVICE_TOKEN=$(secret)
SEED_DEMO_USERS=true
SEED_DEMO_PASSWORD=${demo_password}
EOF

cleanup() {
  "${COMPOSE[@]}" down -v --remove-orphans >/dev/null 2>&1 || true
  rm -rf "${WORK}"
}
trap cleanup EXIT

if [[ "${SKIP_BUILD:-}" != "1" ]]; then
  bash deploy/scripts/build-images.sh
fi

echo "replay: starting ${IMAGE_TAG} on an empty database"
if "${COMPOSE[@]}" up -d \
  && SMOKE_USER=student SMOKE_PASSWORD="${demo_password}" \
     bash deploy/scripts/smoke.sh "http://127.0.0.1:${PORT}" "${IMAGE_TAG}"; then
  echo "replay: ok"
else
  echo "replay: failed; container status and logs follow" >&2
  "${COMPOSE[@]}" ps -a >&2 || true
  "${COMPOSE[@]}" logs --no-color --tail 80 >&2 || true
  exit 1
fi
