#!/usr/bin/env python3
"""Fasst data/data_cleaned_cars.csv je Modell und Antrieb zusammen -> docs/autos.json für die Webseite.
Quelle: Europäische Umweltagentur (EEA), CO2-Monitoring neuer Pkw, Deutschland 2025, vorläufig."""
import csv, json, re
from collections import Counter, defaultdict
from pathlib import Path

WURZEL = Path(__file__).resolve().parent.parent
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

gruppen = defaultdict(lambda: {'n': 0, 'namen': Counter(), 'co2': Counter(), 'l': Counter(), 'wh': Counter()})
faktor = defaultdict(lambda: [0, 0])
with open(WURZEL / 'data/data_cleaned_cars.csv', encoding='utf-8-sig', newline='') as f:
    zeilen = csv.reader(f)
    kopf = next(zeilen)
    spalten = [kopf.index(s) for s in ('Mk', 'Cn', 'Ft', 'Fm', 'Ewltp (g/km)', 'Fuel consumption', 'z (Wh/km)')]
    for z in zeilen:
        mk, cn, ft, fm, co2, liter, wh = (z[i] for i in spalten)
        antrieb = ANTRIEB.get((ft, fm))
        marke = ' '.join(mk.upper().split()); marke = MARKEN.get(marke, marke)
        modell = ' '.join(cn.upper().split())
        for vorsatz in (marke, KURZ.get(marke, marke)):
            if modell.startswith(vorsatz + ' '): modell = modell[len(vorsatz) + 1:]
        if not (antrieb and marke and modell): continue
        co2, liter, wh = zahl(co2), zahl(liter), zahl(wh)
        elektro, plugin = antrieb == 'Elektro', antrieb.startswith('Plug-in')
        if elektro:
            if not wh or not 80 <= wh <= 500: continue
        elif co2 is None or liter is None or (not plugin and (co2 < 60 or liter < 2)): continue   # Verbrenner nahe null sind Fehler
        g = gruppen[marke, re.sub(r'[^A-Z0-9+]', '', modell), antrieb]
        g['n'] += 1; g['namen'][modell] += 1
        if elektro: g['wh'][wh] += 1
        else:
            g['co2'][co2] += 1; g['l'][liter] += 1
            if plugin and wh: g['wh'][wh] += 1
            if not plugin and liter: faktor[ft][0] += co2; faktor[ft][1] += liter

def mittel(c): return sum(k * n for k, n in c.items()) / c.total() if c else None
def quantil(c, q):
    rest = q * c.total()
    for k in sorted(c):
        rest -= c[k]
        if rest <= 0: return k

# Je Auto: Marke, Modell, Antrieb, Zulassungen, CO2 g/km (Mittel, 5 %, 95 %), Liter/100 km, Wh/km
antriebe = list(ANTRIEB.values())
autos = []
for (marke, _, antrieb), g in sorted(gruppen.items(), key=lambda x: (-x[1]['n'], x[0])):
    if g['n'] < MIN_ZULASSUNGEN: continue
    r = lambda x, n=0: None if x is None else round(x, n) if n else round(x)
    spanne = g['co2'] or g['wh']
    autos.append([marke, g['namen'].most_common(1)[0][0], antriebe.index(antrieb), g['n'], r(mittel(g['co2'])), r(quantil(spanne, .05)), r(quantil(spanne, .95)), r(mittel(g['l']), 1), r(mittel(g['wh']))])
daten = {'antriebe': antriebe, 'kg_pro_liter': {k: round(a / b / 10, 3) for k, (a, b) in faktor.items() if k in ('petrol', 'diesel', 'lpg')}, 'autos': autos}
ziel = WURZEL / 'docs/autos.json'
ziel.write_text(json.dumps(daten, ensure_ascii=False, separators=(',', ':')).replace('],[', '],\n['), encoding='utf-8')
print(f"{len(autos)} Modelle aus {sum(a[3] for a in autos)} Zulassungen, {ziel.stat().st_size // 1024} KB, kg CO2 pro Liter: {daten['kg_pro_liter']}")
