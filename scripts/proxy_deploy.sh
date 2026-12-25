#!/usr/bin/env bash
# Veröffentlicht den Zwischendienst für Spritpreise bei Cloudflare und trägt seine Adresse in die Webseite ein.
# Der Tankerkönig-Key geht aus .env direkt zu Cloudflare, er wird nicht angezeigt und nicht ins Projekt geschrieben.
set -euo pipefail
cd "$(dirname "$0")/.."
KEY=$(sed -nE 's/^TANKERKOENIG_API_KEY[[:space:]]*=[[:space:]]*//p' .env | tr -d "\"' \r")
[[ $KEY =~ ^[0-9a-fA-F-]{36}$ ]] || { echo "❌ TANKERKOENIG_API_KEY fehlt in .env oder hat das falsche Format"; exit 1; }
AUSGABE=$(mktemp); trap 'rm -f "$AUSGABE"' EXIT
wr() { npx --yes wrangler@4 "$@" --config proxy/wrangler.toml; }

npx --yes wrangler@4 whoami 2>/dev/null | grep "logged in" >/dev/null || npx --yes wrangler@4 login
WRANGLER_OUTPUT_FILE_PATH="$AUSGABE" wr deploy
printf '%s' "$KEY" | wr secret put TANKERKOENIG_KEY

URL=$(grep -oE 'https://[a-z0-9.-]+\.workers\.dev' "$AUSGABE" | head -1 || true)
[ -n "$URL" ] || { echo "❌ Adresse des Dienstes nicht gefunden, Webseite unverändert"; exit 1; }
sed -i -E "s#^export const PREISDIENST = .*#export const PREISDIENST = '$URL';#" docs/config.js
sed -i -E "/Content-Security-Policy/{s# https://[a-z0-9.-]+\.workers\.dev##g;s#(https://creativecommons\.tankerkoenig\.de)#\1 $URL#}" docs/index.html
python3 scripts/web_version.py
echo "✅ Dienst läuft unter $URL und ist in docs/ eingetragen. Jetzt committen und pushen."
