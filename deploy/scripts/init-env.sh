#!/usr/bin/env bash
# Creates one environment's settings on the deploy host, once (ADR-0033, TASK-051).
#   init-env.sh <dir> <http-port> <compose-project> <registry>
#   e.g. init-env.sh ~/campus-space-envs/test 8081 campus-test ghcr.io/owner
# Writes <dir>/.env with fresh random secrets. The demo accounts (admin, student, manager,
# maintainer) get DEMO_PASSWORD, or a random one that is printed once. Never overwrites an existing
# .env, so secrets and data survive reruns; delete the file to start over.
set -euo pipefail

usage="usage: init-env.sh <dir> <http-port> <compose-project> <registry>"
DIR="${1:?${usage}}"
PORT="${2:?${usage}}"
PROJECT="${3:?${usage}}"
REGISTRY="${4:?${usage}}"

mkdir -p "${DIR}"
if [[ -f "${DIR}/.env" ]]; then
  echo "init-env: ${DIR}/.env already exists, left unchanged"
  exit 0
fi

secret() { openssl rand -hex 16; }
db_password="$(secret)"
demo_password="${DEMO_PASSWORD:-Campus-$(openssl rand -hex 4)}"
url() { echo "postgresql://campus:${db_password}@db:5432/campus?schema=$1"; }

umask 077
cat > "${DIR}/.env" <<EOF
# ${PROJECT}: written by deploy/scripts/init-env.sh. Never commit this file.
COMPOSE_PROJECT_NAME=${PROJECT}
REGISTRY=${REGISTRY}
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
echo "init-env: wrote ${DIR}/.env (port ${PORT}); demo accounts sign in with: ${demo_password}"
