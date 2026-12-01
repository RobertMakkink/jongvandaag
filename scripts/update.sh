#!/usr/bin/env bash
# Nieuwste versie van GitHub ophalen en opnieuw starten:  bash scripts/update.sh
set -euo pipefail
cd "$(dirname "$0")/.."
git pull --ff-only
docker compose up -d --build
# Caddy opnieuw aanmaken, zodat een gewijzigde Caddyfile ook echt wordt ingelezen
docker compose up -d --force-recreate caddy
docker image prune -f >/dev/null
echo "Bijgewerkt naar: $(git log -1 --format='%h %s')"
