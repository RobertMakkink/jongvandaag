#!/usr/bin/env bash
# Nieuwste versie van GitHub ophalen en opnieuw starten:  bash scripts/update.sh
set -euo pipefail
cd "$(dirname "$0")/.."
git pull --ff-only
docker compose up -d --build
docker image prune -f >/dev/null
echo "Bijgewerkt naar: $(git log -1 --format='%h %s')"
