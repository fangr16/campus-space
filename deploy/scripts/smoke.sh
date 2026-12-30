#!/usr/bin/env bash
# Post-deploy smoke: every service healthy and, when a tag is given, reporting that tag.
#   smoke.sh http://host:8080 [expected-tag]
# With SMOKE_USER and SMOKE_PASSWORD set it also signs in through the web entry point and lists
# the study rooms, which proves the migrations, the seeds and the service-to-service token.
set -euo pipefail

BASE="${1:?usage: smoke.sh <base-url> [expected-tag]}"
EXPECTED="${2:-}"
services=(platform m1 m2 m3)

for i in $(seq 1 30); do
  ok=0
  for s in "${services[@]}"; do
    if curl -fsS "${BASE}/api/${s}/health" >/dev/null 2>&1; then ok=$((ok + 1)); fi
  done
  [[ ${ok} -eq ${#services[@]} ]] && break
  sleep 3
done
[[ ${ok} -eq ${#services[@]} ]] || { echo "smoke: only ${ok}/${#services[@]} services healthy"; exit 1; }

for s in "${services[@]}"; do
  body="$(curl -fsS "${BASE}/api/${s}/version")"
  tag="$(printf '%s' "${body}" | sed -n 's/.*"tag":"\([^"]*\)".*/\1/p')"
  sha="$(printf '%s' "${body}" | sed -n 's/.*"sha":"\([^"]*\)".*/\1/p')"
  echo "smoke: ${s} sha=${sha} tag=${tag}"
  if [[ -n "${EXPECTED}" && "${tag}" != "${EXPECTED}" && "${sha}" != "${EXPECTED}"* ]]; then
    echo "smoke: ${s} reports ${tag}/${sha}, expected ${EXPECTED}"; exit 1
  fi
done
curl -fsS "${BASE}/" | grep -q "<title>" || { echo "smoke: web index missing"; exit 1; }

# Quotes a value as a JSON string, escaping backslashes and double quotes.
json_string() {
  local v="${1//\\/\\\\}"
  printf '"%s"' "${v//\"/\\\"}"
}

if [[ -n "${SMOKE_USER:-}" ]]; then
  credentials="{\"username\":$(json_string "${SMOKE_USER}"),\"password\":$(json_string "${SMOKE_PASSWORD:?SMOKE_PASSWORD is required with SMOKE_USER}")}"
  login="$(curl -fsS -H 'Content-Type: application/json' -d "${credentials}" \
    "${BASE}/api/platform/auth/login")" || { echo "smoke: ${SMOKE_USER} cannot sign in"; exit 1; }
  token="$(printf '%s' "${login}" | sed -n 's/.*"accessToken":"\([^"]*\)".*/\1/p')"
  [[ -n "${token}" ]] || { echo "smoke: login returned no token"; exit 1; }
  rooms="$(curl -fsS -H "Authorization: Bearer ${token}" "${BASE}/api/m1/rooms")" \
    || { echo "smoke: ${SMOKE_USER} cannot list rooms"; exit 1; }
  total="$(printf '%s' "${rooms}" | sed -n 's/.*"total":\([0-9]*\).*/\1/p')"
  [[ "${total:-0}" -gt 0 ]] || { echo "smoke: no seeded rooms visible to ${SMOKE_USER}"; exit 1; }
  echo "smoke: ${SMOKE_USER} signed in and sees ${total} rooms"
fi
echo "smoke: ok"
