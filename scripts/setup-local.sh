#!/usr/bin/env bash
# Prepares everything on one computer. Run it once; about 6 GB is downloaded.
# Needs Node 22+, pnpm, Python 3.11+, ffmpeg, cmake, a C++ compiler, PostgreSQL.
set -euo pipefail
cd "$(dirname "$0")/.."

for tool in node pnpm python3 ffmpeg cmake curl c++; do
  command -v "$tool" >/dev/null || { echo "Please install $tool first." >&2; exit 1; }
done
if [ ! -f .env ]; then
  cp .env.example .env
  echo "Created .env. Set DATABASE_URL in it, then run this script again."
  exit 0
fi
set -a; . ./.env; set +a

pnpm install --frozen-lockfile
pnpm --filter @workspace/db run push
asr-server/setup-whisper.sh
asr-server/setup-speakers.sh
asr-server/setup-qwen.sh
ml-service/setup.sh
echo
echo "Now create the first supervisor:"
echo '  set -a; . ./.env; set +a'
echo '  pnpm --filter @workspace/api-server run create-user --username sara --name "Sara"'
echo "Then start SELAH with scripts/start-local.sh"
