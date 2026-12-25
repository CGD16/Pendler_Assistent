#!/usr/bin/env python3
"""Fasst data/data_cleaned_cars*.csv je Modell, Antrieb und Zulassungsjahr zusammen -> docs/autos.json für die Webseite.
Weitere Jahrgänge können in derselben Datei stehen oder daneben, z. B. data/data_cleaned_cars_2011.csv.
Quelle: Europäische Umweltagentur (EEA), CO2-Monitoring neuer Pkw in Deutschland."""
import csv, json, re, subprocess, sys
from collections import Counter, defaultdict
from pathlib import Path

WURZEL = Path(__file__).resolve().parent.parent
DATEIEN = sorted((WURZEL / 'data').glob('data_cleaned_cars*.csv'))
if not DATEIEN: sys.exit('❌ Keine Datei data/data_cleaned_cars*.csv gefunden')
MIN_ZULASSUNGEN = 5                    # seltenere Einträge sind oft Tippfehler oder Einzelstücke
ANTRIEB = {('petrol', 'M'): 'Benzin', ('petrol', 'H'): 'Benzin-Hybrid', ('diesel', 'M'): 'Diesel', ('diesel', 'H'): 'Diesel-Hybrid',
           ('petrol/electric', 'P'): 'Plug-in-Hybrid Benzin', ('diesel/electric', 'P'): 'Plug-in-Hybrid Diesel', ('electric', 'E'): 'Elektro', ('lpg', 'B'): 'Autogas'}
MARKEN = {'VOLKSWAGEN, VW': 'VOLKSWAGEN', 'VW': 'VOLKSWAGEN', 'AUDI AG': 'AUDI', 'AUDI SPORT': 'AUDI', 'BMW AG': 'BMW', 'HYUNDAI, GENESIS': 'GENESIS', 'MG, ROEWE': 'MG',
          'BAIC, BEIJING': 'BAIC', 'DFSK MOTOR CO. LTD': 'DFSK', 'AUTOMOBILI LAMBORGHINI': 'LAMBORGHINI', 'GREAT WALL MOTOR CO. LTD.': 'GWM',
          'INEOS AUTOMOTIVE GMBH': 'INEOS', 'LUCID MOTORS': 'LUCID', 'VAZ': 'LADA'}
KURZ = {'VOLKSWAGEN': 'VW', 'MERCEDES-BENZ': 'MERCEDES'}   # weitere Schreibweise vor dem Modellnamen

def zahl(x):
    try: return float(x)
    except ValueError: return None

# co2 und l getrennt nach Norm: 0 = WLTP, 1 = NEFZ (ältere Autos)
gruppen = defaultdict(lambda: {'n': 0, 'namen': Counter(), 'co2': (Counter(), Counter()), 'l': (Counter(), Counter()), 'wh': Counter()})
gesehen = set()                        # dieselbe Zulassung in zwei Dateien nur einmal zählen
faktor = defaultdict(lambda: [0, 0])
def alle_zeilen():
    for datei in DATEIEN:
        with open(datei, encoding='utf-8-sig', newline='') as f:
            zeilen = csv.reader(f)
            kopf = next(zeilen)
            # Ältere Jahrgänge haben nicht alle Spalten
            i = [kopf.index(s) if s in kopf else None for s in ('ID', 'year', 'Mk', 'Cn', 'Ft', 'Fm', 'Ewltp (g/km)', 'Enedc (g/km)', 'Fuel consumption', 'z (Wh/km)')]
            for z in zeilen: yield ['' if k is None else z[k] for k in i]

for ID, jahr, mk, cn, ft, fm, wltp, nefz, liter, wh in alle_zeilen():
    jahr = int(float(jahr or 0))
    if len(DATEIEN) > 1:
        if (jahr, ID) in gesehen: continue
        gesehen.add((jahr, ID))
    ft = ft.strip().lower().replace('petrol-electric', 'petrol/electric').replace('diesel-electric', 'diesel/electric')
    fm = fm.strip().upper() or {'petrol': 'M', 'diesel': 'M', 'electric': 'E', 'lpg': 'B'}.get(ft, 'P')
    if ft in ('petrol', 'diesel') and fm not in 'MH': continue
    antrieb = ANTRIEB.get((ft, fm))
    marke = ' '.join(mk.upper().split()); marke = MARKEN.get(marke, marke)
    modell = ' '.join(cn.upper().split())
    for vorsatz in (marke, KURZ.get(marke, marke)):
        if modell.startswith(vorsatz + ' '): modell = modell[len(vorsatz) + 1:]
    if not (antrieb and marke and modell): continue
    wltp, nefz, liter, wh = zahl(wltp), zahl(nefz), zahl(liter), zahl(wh)
    norm = 0 if wltp is not None else 1
    co2 = nefz if norm else wltp
    elektro, plugin = antrieb == 'Elektro', antrieb.startswith('Plug-in')
    if elektro:
        if not wh or not 80 <= wh <= 500: continue
    elif co2 is None or (liter is None and not norm) or (not plugin and (co2 < 60 or (liter is not None and liter < 2))): continue   # Verbrenner nahe null sind Fehler
    g = gruppen[marke, re.sub(r'[^A-Z0-9+]', '', modell), antrieb, jahr]
    g['n'] += 1; g['namen'][modell] += 1
    if elektro: g['wh'][wh] += 1
    else:
        g['co2'][norm][co2] += 1
        if liter is not None: g['l'][norm][liter] += 1
        if plugin and wh: g['wh'][wh] += 1
        if not plugin and liter and not norm: faktor[ft][0] += co2; faktor[ft][1] += liter

def mittel(c): return sum(k * n for k, n in c.items()) / c.total() if c else None
def quantil(c, q):
    rest = q * c.total()
    for k in sorted(c):
        rest -= c[k]
        if rest <= 0: return k

kg_pro_liter = {k: round(a / b / 10, 3) for k, (a, b) in faktor.items() if k in ('petrol', 'diesel', 'lpg')} or {'petrol': 2.268, 'diesel': 2.623, 'lpg': 1.92}
# Je Auto: Marke, Modell, Antrieb, Zulassungen, CO2 g/km (Mittel, 5 %, 95 %), Liter/100 km, Wh/km, Jahr, Norm (0 WLTP, 1 NEFZ)
antriebe = list(ANTRIEB.values())
autos = []
for (marke, _, antrieb, jahr), g in sorted(gruppen.items(), key=lambda x: (-x[1]['n'], x[0])):
    if g['n'] < MIN_ZULASSUNGEN: continue
    r = lambda x, n=0: None if x is None else round(x, n) if n else round(x)
    norm = int(g['co2'][1].total() > g['co2'][0].total())
    co2, liter = g['co2'][norm], mittel(g['l'][norm])
    if co2 and liter is None:             # ältere Jahrgänge nennen nur CO2, der Verbrauch folgt daraus
        liter = mittel(co2) / 10 / kg_pro_liter['diesel' if 'Diesel' in antrieb else 'lpg' if antrieb == 'Autogas' else 'petrol']
    spanne = co2 or g['wh']
    autos.append([marke, g['namen'].most_common(1)[0][0], antriebe.index(antrieb), g['n'], r(mittel(co2)), r(quantil(spanne, .05)), r(quantil(spanne, .95)), r(liter, 1), r(mittel(g['wh'])), jahr, norm])
daten = {'antriebe': antriebe, 'kg_pro_liter': kg_pro_liter, 'autos': autos}
ziel = WURZEL / 'docs/autos.json'
ziel.write_text(json.dumps(daten, ensure_ascii=False, separators=(',', ':')).replace('],[', '],\n['), encoding='utf-8')
jahre = Counter()
for a in autos: jahre[a[9]] += 1
print("Modelle je Jahr:", dict(sorted(jahre.items())))
if len(jahre) == 1: print("ℹ️  Nur ein Jahrgang in den Daten. Ältere Autos erscheinen erst, wenn ihre Jahrgänge heruntergeladen sind.")
print(f"{len(autos)} Einträge aus {sum(a[3] for a in autos)} Zulassungen, {ziel.stat().st_size // 1024} KB, kg CO2 pro Liter: {daten['kg_pro_liter']}")
subprocess.run([sys.executable, WURZEL / 'scripts/web_version.py'], check=True)
