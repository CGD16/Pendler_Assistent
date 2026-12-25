-- Beobachtete Tankstellen für den Spritpreis-Logger.
-- Die Einträge selbst stehen nur in der Datenbank, sie verraten die Wohngegend.
CREATE TABLE IF NOT EXISTS fuel_stations (
    station_id       TEXT PRIMARY KEY,         -- UUID von Tankerkönig
    station_name     TEXT,
    brand            TEXT,
    place            TEXT,
    latitude         NUMERIC(8,5),
    longitude        NUMERIC(8,5),
    active           BOOLEAN NOT NULL DEFAULT true,
    last_attempt_at  TIMESTAMPTZ,              -- letzte Anfrage, sichert den Mindestabstand von 5 Minuten
    last_success_at  TIMESTAMPTZ               -- so lange gilt der letzte Preis in fuel_prices als bestätigt
);

-- Kurzzeitspeicher der Umkreissuchen aus dem Routen-Workflow (Einträge werden nach 1 Stunde gelöscht).
-- Sichert zugleich den Mindestabstand zwischen zwei Anfragen, auch gegenüber dem Logger.
CREATE TABLE IF NOT EXISTS fuel_areas (
    id            BIGSERIAL PRIMARY KEY,
    latitude      NUMERIC(8,5) NOT NULL,
    longitude     NUMERIC(8,5) NOT NULL,
    radius_km     NUMERIC(4,1) NOT NULL,
    stations      JSONB,                       -- NULL = Anfrage fehlgeschlagen
    requested_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_fuel_areas_time ON fuel_areas (requested_at);
