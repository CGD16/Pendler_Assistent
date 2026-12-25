#!/usr/bin/env bash
# workflows/ -> laufende n8n-Instanz   (committet und pusht nichts zu GitHub)
# Aufruf: scripts/n8n_push.sh [--force] "workflows/Name.json"
#   Datei ohne "id": Workflow wird neu angelegt.
#   Aktive Workflows gehen mit dem Schreiben sofort live.
#   --force  auch schreiben, wenn der Workflow in n8n inzwischen geändert wurde
set -euo pipefail
cd "$(dirname "$0")/.."

FORCE=0; [ "${1:-}" = "--force" ] && { FORCE=1; shift; }
DATEI="${1:-}"
[ -f "$DATEI" ] || { echo "Aufruf: scripts/n8n_push.sh [--force] \"workflows/Name.json\"" >&2; exit 1; }
API="${N8N_URL:-http://localhost:5679}/api/v1"
SYNC=data/.n8n_sync            # zuletzt abgeglichener Stand (per .gitignore ausgeschlossen)
KEY="$(sed -n 's/^N8N_API_KEY *= *//p' .env | tail -1 | tr -d " \"'\r")"
[ -n "$KEY" ] || { echo "❌ N8N_API_KEY fehlt in .env" >&2; exit 1; }
mkdir -p "$SYNC"
TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT

# Der Key geht über eine Config an curl, damit er nicht in der Prozessliste steht
api() { curl -sS --fail-with-body -m 30 -K <(printf 'header = "X-N8N-API-KEY: %s"\n' "$KEY") "$@"; }
inhalt() { jq -S '{name, nodes, connections, settings}' "$1"; }

# Die API nimmt nur diese Einstellungen an. Weitere (z. B. binaryMode) behält n8n beim Ändern selbst bei.
jq '{name, nodes, connections, settings: ((.settings // {}) | with_entries(select(.key | IN(
  "saveExecutionProgress", "saveManualExecutions", "saveDataErrorExecution", "saveDataSuccessExecution",
  "executionTimeout", "errorWorkflow", "timezone", "executionOrder", "callerPolicy", "callerIds",
  "timeSavedPerExecution", "availableInMCP"))))}' "$DATEI" > "$TMP/body.json"
ID="$(jq -r '.id // empty' "$DATEI")"

if [ -n "$ID" ]; then
  api "$API/workflows/$ID" > "$TMP/remote.json" || { cat "$TMP/remote.json" >&2; echo "❌ Workflow $ID nicht lesbar" >&2; exit 1; }
  if cmp -s <(inhalt "$DATEI") <(inhalt "$TMP/remote.json"); then
    cp "$TMP/remote.json" "$SYNC/$ID.json"; echo "✅ Schon aktuell: $DATEI"; exit 0
  fi
  if [ "$FORCE" = 0 ]; then
    [ -e "$SYNC/$ID.json" ] || { echo "❌ Noch nie abgeglichen. Erst scripts/n8n_pull.sh ausführen." >&2; exit 1; }
    if [ "$(jq -r .updatedAt "$SYNC/$ID.json")" != "$(jq -r .updatedAt "$TMP/remote.json")" ]; then
      echo "❌ Der Workflow wurde in n8n inzwischen geändert. Nichts geschrieben." >&2; exit 1
    fi
  fi
  METHODE=PUT; URL="$API/workflows/$ID"
else
  METHODE=POST; URL="$API/workflows"
fi

api -X "$METHODE" -H 'Content-Type: application/json' --data-binary "@$TMP/body.json" "$URL" > "$TMP/antwort.json" \
  || { cat "$TMP/antwort.json" >&2; echo; echo "❌ n8n hat den Workflow abgelehnt" >&2; exit 1; }

# ID, Version und Einstellungen aus n8n in die lokale Datei übernehmen
ID="$(jq -r .id "$TMP/antwort.json")"
jq --slurpfile r "$TMP/antwort.json" '.id = $r[0].id | .versionId = $r[0].versionId | .settings = $r[0].settings' "$DATEI" > "$TMP/lokal.json"
cp "$TMP/lokal.json" "$DATEI"
cp "$TMP/antwort.json" "$SYNC/$ID.json"
echo "✅ In n8n gespeichert: $(jq -r .name "$DATEI") – im Browser F5 drücken"
