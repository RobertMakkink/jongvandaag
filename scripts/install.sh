#!/usr/bin/env bash
# JongVandaag installeren op een verse server (Ubuntu/Debian, als root).
# Gebruik, vanuit de map jongvandaag:   bash scripts/install.sh
set -euo pipefail
cd "$(dirname "$0")/.."
APP_DIR="$PWD"

say()  { printf "\n\033[1;35m▶ %s\033[0m\n" "$*"; }
ok()   { printf "  \033[1;32m✔\033[0m %s\n" "$*"; }
warn() { printf "  \033[1;33m!\033[0m %s\n" "$*"; }
esc()  { printf '%s' "$1" | sed -e 's/[\/&|\\]/\\&/g'; }
set_env() { sed -i "s|^$1=.*|$1=$(esc "$2")|" .env; }

if [ "$(id -u)" -ne 0 ]; then echo "Draai dit als root (of met sudo)."; exit 1; fi

# ---------- 1. Docker ----------
say "Docker controleren"
if ! command -v docker >/dev/null 2>&1 || ! docker compose version >/dev/null 2>&1; then
  curl -fsSL https://get.docker.com | sh
fi
ok "$(docker --version)"

# ---------- 2. Instellingen ----------
if [ -f .env ]; then
  say "Bestaand .env-bestand gevonden, dat laat ik staan"
else
  say "Instellingen (Enter = standaardwaarde tussen haakjes)"
  read -rp "  Domeinnaam [jongvandaag.nl]: " DOMAIN; DOMAIN=${DOMAIN:-jongvandaag.nl}
  read -rp "  Naam hoofdredacteur: " EDITOR
  read -rp "  Contact-e-mailadres: " EMAIL
  read -rsp "  Anthropic API-sleutel (begint met sk-ant-, blijft onzichtbaar): " KEY; echo
  read -rp "  Redactie-wachtwoord (leeg = ik maak een sterk wachtwoord): " PASS
  [ -z "$PASS" ] && PASS="$(openssl rand -base64 24 | tr -d '/+=' | cut -c1-20)"
  NTFY="https://ntfy.sh/jongvandaag-$(openssl rand -hex 6)"

  cp .env.example .env
  chmod 600 .env
  set_env DOMAIN "$DOMAIN"
  set_env SITE_URL "https://$DOMAIN"
  set_env EDITOR_NAME "$EDITOR"
  set_env CONTACT_EMAIL "$EMAIL"
  set_env ANTHROPIC_API_KEY "$KEY"
  set_env ADMIN_PASSWORD "$PASS"
  set_env NTFY_URL "$NTFY"
  set_env INDEXNOW_KEY "$(openssl rand -hex 16)"
  # Zolang het domein nog niet naar deze server wijst, is de site via het IP-adres te bekijken
  IP4="$(curl -s -4 https://ifconfig.me || true)"
  [ -n "$IP4" ] && echo "SERVER_IP=$IP4" >> .env
  ok "Instellingen opgeslagen in .env"
fi
# shellcheck disable=SC1091
DOMAIN="$(grep -E '^DOMAIN=' .env | cut -d= -f2-)"

# ---------- 3. Firewall ----------
say "Firewall"
if command -v ufw >/dev/null 2>&1; then
  ufw allow OpenSSH >/dev/null
  ufw allow 80/tcp >/dev/null
  ufw allow 443/tcp >/dev/null
  ufw --force enable >/dev/null
  ok "Alleen SSH (22) en de website (80/443) staan open"
else
  warn "ufw niet gevonden; stel de firewall in via de Hetzner Console (poort 22, 80, 443)"
fi

# ---------- 4. Starten ----------
say "Site bouwen en starten (de eerste keer duurt dit een paar minuten)"
docker compose up -d --build
sleep 5
ok "Draait: $(docker compose ps --services --filter status=running | tr '\n' ' ')"

# ---------- 5. Startpakket ----------
read -rp $'\n  Startpakket met 14 voorbeeldartikelen + foto\'s toevoegen? [J/n]: ' SP
if [[ ! "${SP:-J}" =~ ^[nN] ]]; then
  docker compose run --rm web npm run -s startpakket
fi

# ---------- 6. Dagelijkse back-up ----------
say "Dagelijkse back-up instellen (elke nacht om 03:30, 14 dagen bewaard)"
mkdir -p /root/jongvandaag-backups
cat > /etc/cron.d/jongvandaag-backup <<CRON
30 3 * * * root cd $APP_DIR && bash scripts/backup.sh >> /var/log/jongvandaag-backup.log 2>&1
CRON
ok "Back-ups komen in /root/jongvandaag-backups"

# ---------- 7. Controle ----------
say "Controle"
docker compose run --rm web npm run -s check || true

# ---------- Klaar ----------
IP="$(curl -s -4 https://ifconfig.me || hostname -I | awk '{print $1}')"
PASS_NOW="$(grep -E '^ADMIN_PASSWORD=' .env | cut -d= -f2-)"
USER_NOW="$(grep -E '^ADMIN_USER=' .env | cut -d= -f2-)"
NTFY_NOW="$(grep -E '^NTFY_URL=' .env | cut -d= -f2-)"
cat <<EOF

$(printf "\033[1;32m")JongVandaag is geïnstalleerd!$(printf "\033[0m")

  1. DNS: laat bij je domeinprovider deze A-records naar $IP wijzen:
       @   → $IP
       www → $IP
     Zodra dat werkt, regelt de site zelf het HTTPS-certificaat.

  2. Redactie:  https://$DOMAIN/redactie
       gebruiker:  $USER_NOW
       wachtwoord: $PASS_NOW
     Schrijf dit wachtwoord ergens veilig op.

  3. Meldingen op je telefoon: installeer de app "ntfy" en abonneer je op:
       ${NTFY_NOW##*/}

  Handig:
     logboek nieuwsmachine:  docker compose logs -f worker
     updaten:                bash scripts/update.sh

EOF
