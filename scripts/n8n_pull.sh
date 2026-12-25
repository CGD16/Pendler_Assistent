#!/usr/bin/env bash
# n8n -> workflows/   (committet und pusht nichts)
# Aufruf: scripts/n8n_pull.sh [--force]
#   --force  auch lokale Dateien überschreiben, die noch nicht in n8n sind
set -euo pipefail
cd "$(dirname "$0")/.."

FORCE=0; [ "${1:-}" = "--force" ] && FORCE=1
API="${N8N_URL:-http://localhost:5679}/api/v1"
SYNC=data/.n8n_sync            # zuletzt abgeglichener Stand (per .gitignore ausgeschlossen)
KEY="$(sed -n 's/^N8N_API_KEY *= *//p' .env | tail -1 | tr -d " \"'\r")"
[ -n "$KEY" ] || { echo "❌ N8N_API_KEY fehlt in .env" >&2; exit 1; }
mkdir -p "$SYNC" workflows
TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT

# Der Key geht über eine Config an curl, damit er nicht in der Prozessliste steht
api() { curl -sS --fail-with-body -m 30 -K <(printf 'header = "X-N8N-API-KEY: %s"\n' "$KEY") "$@"; }
inhalt() { jq -S '{name, nodes, connections, settings}' "$1"; }

api "$API/workflows?limit=250" > "$TMP/alle.json" || { cat "$TMP/alle.json" >&2; echo "❌ n8n-API nicht erreichbar oder Key ungültig" >&2; exit 1; }
[ "$(jq -r '.nextCursor // empty' "$TMP/alle.json")" = "" ] || echo "⚠️  Mehr als 250 Workflows, nur die ersten 250 werden geholt"

RC=0
while read -r id; do
  jq --arg id "$id" '.data[] | select(.id == $id)' "$TMP/alle.json" > "$TMP/remote.json"
  # Nur diese Felder: "shared" enthält z. B. persönliche Kontodaten
  jq '{name, nodes, pinData: (.pinData // {}), connections, active, settings, versionId, meta, id, tags}' "$TMP/remote.json" > "$TMP/neu.json"

  # Vorhandene Datei mit gleicher ID weiterverwenden, sonst nach dem Namen benennen
  ziel=""
  for f in workflows/*.json; do
    [ -e "$f" ] && [ "$(jq -r '.id // empty' "$f")" = "$id" ] && { ziel="$f"; break; }
  done
  if [ -z "$ziel" ]; then
    ziel="workflows/$(jq -r '.name | gsub("[/\\\\]"; "_")' "$TMP/neu.json").json"
    [ -e "$ziel" ] && ziel="${ziel%.json} ($id).json"
  fi

  if [ -e "$ziel" ] && [ "$FORCE" = 0 ] && ! cmp -s <(inhalt "$ziel") <(inhalt "$TMP/neu.json"); then
    if [ ! -e "$SYNC/$id.json" ] || ! cmp -s <(inhalt "$ziel") <(inhalt "$SYNC/$id.json"); then
      echo "❌ $ziel hat lokale Änderungen, übersprungen (n8n_push.sh oder --force)"; RC=1; continue
    fi
  fi
  cp "$TMP/neu.json" "$ziel"
  cp "$TMP/remote.json" "$SYNC/$id.json"
  echo "✅ $ziel"
done < <(jq -r '.data[] | select(.isArchived != true) | .id' "$TMP/alle.json")
exit $RC
