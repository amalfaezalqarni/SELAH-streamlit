#!/usr/bin/env bash
# Starts Qwen3, the Python service, the API and the website on this computer.
# Ctrl+C stops all of them. Extra arguments go to Qwen3, e.g. -ngl 99 for a GPU.
set -euo pipefail
cd "$(dirname "$0")/.."
set -a; . ./.env; set +a
trap 'trap - EXIT; kill 0' EXIT INT TERM

asr-server/start-qwen.sh "$@" > qwen.log 2>&1 &
ml-service/start.sh > ml-service.log 2>&1 &
(PORT=8080 pnpm --filter @workspace/api-server run dev) &
(PORT="${WEB_PORT:-3000}" BASE_PATH=/ API_URL=http://127.0.0.1:8080 \
  pnpm --filter @workspace/call-center-qa run dev) &
echo "SELAH opens at http://localhost:${WEB_PORT:-3000}"
wait -n
echo "One part stopped. See the messages above, qwen.log and ml-service.log." >&2
exit 1
