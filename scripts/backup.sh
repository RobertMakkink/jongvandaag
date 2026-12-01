#!/usr/bin/env bash
# Maakt een back-up van de database en de foto's naar /root/jongvandaag-backups (14 dagen bewaard).
# Wordt elke nacht automatisch gedraaid (zie scripts/install.sh). Handmatig: bash scripts/backup.sh
set -euo pipefail
cd "$(dirname "$0")/.."
DEST=/root/jongvandaag-backups
VOLUME="$(basename "$PWD")_storage"
mkdir -p "$DEST"

# Consistente kopie van de database terwijl de site gewoon draait
docker compose exec -T web node --no-warnings -e '
const fs = require("node:fs");
const { DatabaseSync } = require("node:sqlite");
const out = "/app/storage/backup.db";
fs.rmSync(out, { force: true });
const q = String.fromCharCode(39); // enkel aanhalingsteken voor SQL
new DatabaseSync("/app/storage/jongvandaag.db").exec("VACUUM INTO " + q + out + q);
'
docker run --rm -v "$VOLUME":/data:ro -v "$DEST":/backup alpine \
  tar czf "/backup/jongvandaag-$(date +%F).tgz" -C /data backup.db media
find "$DEST" -name 'jongvandaag-*.tgz' -mtime +14 -delete
echo "$(date '+%F %T') back-up klaar: $DEST/jongvandaag-$(date +%F).tgz"
