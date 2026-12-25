-- Konfiguration: ein Fahrzeug, feste Werte (MVP)
CREATE TABLE IF NOT EXISTS config (
    key         TEXT PRIMARY KEY,
    value       TEXT NOT NULL,
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Wetter-Messungen (vom Wetter-Logger)
CREATE TABLE IF NOT EXISTS weather_log (
    id            BIGSERIAL PRIMARY KEY,
    location_name TEXT NOT NULL,
    latitude      NUMERIC(8,5) NOT NULL,
    longitude     NUMERIC(8,5) NOT NULL,
    observed_at   TIMESTAMPTZ NOT NULL,
    temperature_c NUMERIC(4,1),
    precipitation_mm NUMERIC(5,2),
    snowfall_cm   NUMERIC(5,2),
    wind_speed_kmh NUMERIC(5,1),
    weather_code  INTEGER,
    fetched_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (location_name, observed_at)
);

-- Spritpreis-Historie (Preis-Logger, ab Tag 1)
CREATE TABLE IF NOT EXISTS fuel_prices (
    id            BIGSERIAL PRIMARY KEY,
    station_id    TEXT NOT NULL,
    station_name  TEXT,
    brand         TEXT,
    latitude      NUMERIC(8,5),
    longitude     NUMERIC(8,5),
    fuel_type     TEXT NOT NULL,            -- e5, e10, diesel
    price_eur     NUMERIC(5,3),
    is_open       BOOLEAN,
    fetched_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_fuel_station_time ON fuel_prices (station_id, fuel_type, fetched_at DESC);
CREATE INDEX IF NOT EXISTS idx_fuel_time ON fuel_prices (fetched_at);

-- Tägliche Entscheidungen mit Scoring und Rohdaten
CREATE TABLE IF NOT EXISTS decisions (
    id              BIGSERIAL PRIMARY KEY,
    decision_date   DATE NOT NULL,
    recommendation  TEXT NOT NULL,          -- auto | oepnv
    score_auto      NUMERIC(6,2),
    score_oepnv     NUMERIC(6,2),
    reasoning       TEXT,
    car_minutes     INTEGER,
    car_km          NUMERIC(6,1),
    car_cost_eur    NUMERIC(6,2),
    car_co2_kg      NUMERIC(6,2),
    oepnv_minutes   INTEGER,
    oepnv_delay_min INTEGER,
    oepnv_co2_kg    NUMERIC(6,2),
    raw_data        JSONB,
    warnings        TEXT[],
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_decisions_date ON decisions (decision_date);

-- Fehlerprotokoll für Graceful Degradation
CREATE TABLE IF NOT EXISTS api_errors (
    id          BIGSERIAL PRIMARY KEY,
    source      TEXT NOT NULL,              -- open_meteo, ors, tankerkoenig, ...
    error_msg   TEXT,
    occurred_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Config-Startwerte (Auto-Beispielwerte, Strecke, Gewichtungen; später anpassen)
INSERT INTO config (key, value) VALUES
    ('fuel_type', 'E10'),
    ('consumption_l_per_100km', '7.0'),
    ('co2_g_per_l_e10', '2370'),
    ('home_lat', ''), ('home_lon', ''),
    ('work_lat', ''), ('work_lon', ''),
    ('weight_weather', '3'),
    ('weight_punctuality', '3'),
    ('weight_cost', '2'),
    ('weight_co2', '1'),
    ('delay_threshold_min', '10')
ON CONFLICT (key) DO NOTHING;
