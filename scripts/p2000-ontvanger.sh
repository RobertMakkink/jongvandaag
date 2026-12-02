#!/usr/bin/env bash
# Eigen P2000-ontvanger: vangt alle alarmeringen van Nederland op en stuurt ze binnen seconden naar de site.
#
# Nodig (ongeveer € 40-120):
#   - RTL-SDR USB-stick (bijv. "RTL-SDR Blog V4") met antenne. P2000 zit op 169,65 MHz; een simpele
#     antenne van ~44 cm, hoog bij een raam, is in bijna heel Nederland genoeg.
#   - Een computer die altijd aan staat: Raspberry Pi 4/5, een oude laptop of een mini-pc met Linux.
#
# Installeren (één keer, op die computer):
#   sudo apt install -y rtl-sdr multimon-ng curl
#
# Starten:
#   SITE=https://jongvandaag.nl TOKEN=<P2000_TOKEN uit .env op de server> bash p2000-ontvanger.sh
#
# Automatisch starten na een herstart: zie README (kopje "P2000-ontvanger").
set -u
SITE="${SITE:?zet SITE, bijv. SITE=https://jongvandaag.nl}"
TOKEN="${TOKEN:?zet TOKEN (dezelfde waarde als P2000_TOKEN in .env op de server)}"
PPM="${PPM:-0}"     # frequentiecorrectie van de stick (meestal 0 bij een V4)
GAIN="${GAIN:-40}"  # versterking; lager als er veel ruis is

echo "P2000-ontvanger gestart, meldingen gaan naar $SITE"
while true; do
  rtl_fm -f 169.65M -M fm -s 22050 -p "$PPM" -g "$GAIN" - 2>/dev/null \
    | multimon-ng -a FLEX -t raw - 2>/dev/null \
    | while IFS= read -r line; do
        case "$line" in
          FLEX*ALN*|FLEX*ALPHA*)
            curl -s -m 5 -X POST "$SITE/api/p2000" \
              -H "Authorization: Bearer $TOKEN" -H "Content-Type: text/plain" \
              --data-binary "$line" >/dev/null || true
            ;;
        esac
      done
  echo "Ontvanger gestopt, over 5 seconden opnieuw..."
  sleep 5
done
