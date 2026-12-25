#!/usr/bin/env bash
# Übernimmt den Code der n8n-Nodes in die Webseite (docs/nodes.js), damit beide gleich rechnen.
# Nach Änderungen am Routen-Workflow ausführen. Committet nichts.
set -euo pipefail
cd "$(dirname "$0")/.."
WF="workflows/Route und Verkehrsmeldungen.json"
{
  echo "// Automatisch erzeugt von scripts/web_build.sh aus \"$WF\". Nicht von Hand ändern."
  echo "export const nodes = {"
  for n in "Start/Ziel" "Code in JavaScript1" "Raststätten" "Verkehrsmeldungen" "Wetter" "Tankbereich wählen" "Günstig tanken"; do
    jq -er --arg n "$n" '.nodes[] | select(.name == $n) | "\($n | tojson): async function ($input, $) {\n\(.parameters.jsCode)\n},\n"' "$WF"
  done
  echo "};"
} > docs/nodes.js.neu
mv docs/nodes.js.neu docs/nodes.js
echo "✅ docs/nodes.js erzeugt"
python3 scripts/web_version.py
