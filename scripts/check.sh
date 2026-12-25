#!/usr/bin/env bash
# Kurze Checks für den Pendler-Assistenten
cd "$(dirname "$0")/.." || exit 1

ok()   { echo "✅ $1"; }
fail() { echo "❌ $1"; FAILED=1; }
psql_q() { docker exec pendler-postgres sh -c "psql -U \"\$POSTGRES_USER\" -d \"\$POSTGRES_DB\" -tAc \"$1\"" 2>/dev/null; }

# 1. Dateien
[ -f .env ] && ok ".env vorhanden" || fail ".env fehlt"
grep -q '^N8N_ENCRYPTION_KEY=.\+' .env 2>/dev/null && ok "N8N_ENCRYPTION_KEY gesetzt" || fail "N8N_ENCRYPTION_KEY fehlt in .env"
ls sql/ | grep -qi backup && fail "Backup-Datei in sql/ (würde beim Init eingespielt)" || ok "sql/ ohne Backups"
grep -q 'start_period' docker-compose.yml && ok "Healthcheck mit start_period" || fail "start_period fehlt im Healthcheck"

# 2. Container
[ "$(docker inspect -f '{{.State.Health.Status}}' pendler-postgres 2>/dev/null)" = "healthy" ] && ok "Postgres healthy" || fail "Postgres nicht healthy"
[ "$(docker inspect -f '{{.State.Running}}' pendler-n8n 2>/dev/null)" = "true" ] && ok "n8n läuft" || fail "n8n läuft nicht"

# 3. Netzwerk
NETS=$(docker inspect pendler-n8n pendler-postgres --format '{{range $k,$v := .NetworkSettings.Networks}}{{$k}}{{end}}' 2>/dev/null | sort -u | wc -l)
[ "$NETS" = "1" ] && ok "Beide Container im selben Netzwerk" || fail "Container nicht im selben Netzwerk"

# 4. Tabellen
for t in config weather_log fuel_prices fuel_stations decisions api_errors workflow_entity credentials_entity; do
  [ "$(psql_q "SELECT to_regclass('public.$t') IS NOT NULL")" = "t" ] && ok "Tabelle $t" || fail "Tabelle $t fehlt"
done

# 5. n8n erreichbar
curl -fs http://localhost:5679/healthz >/dev/null && ok "n8n antwortet auf :5679" || fail "n8n nicht erreichbar auf :5679"
docker compose logs n8n 2>/dev/null | tail -50 | grep -qi "ENOTFOUND\|password authentication failed" && fail "DB-Fehler in n8n-Logs" || ok "Keine DB-Fehler in n8n-Logs"

# 6. ORS API Key richtig eingeführt
docker exec pendler-n8n sh -c 'test -n "$ORS_API_KEY" && echo "✅ ORS_API_KEY gesetzt" || echo "❌ fehlt"'

echo; [ -z "$FAILED" ] && echo "Alles in Ordnung." || echo "Mindestens ein Check ist fehlgeschlagen."




