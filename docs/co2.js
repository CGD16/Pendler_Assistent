// CO2 für eine Strecke. Modellwerte: EEA, neue Pkw in Deutschland (docs/autos.json, erzeugt mit scripts/autos_build.py)
const STROMMIX = 0.344;                                  // kg CO2 je kWh, deutscher Strommix 2025, Umweltbundesamt
// Abstand zwischen Alltag und Normwert WLTP laut EU-Kommission, COM(2024) 122
const ALLTAG = { Benzin: 1.237, Diesel: 1.181 }, PLUGIN = { g: 100, l: 4 };
// Herstellung des Kraftstoffs, Umweltbundesamt TEXTE 171/2026: Benzin 23,2 und Diesel 23,4 g CO2e je MJ zu 73,3 und 73,4 g aus dem Auspuff
const HERSTELLUNG = { Benzin: 1.316, Diesel: 1.319 };
// Strom mit Vorkette: Elektro-Pkw 70 g/Pkm bei 1,4 Personen und 230 Wh/km (beides Umweltbundesamt 2024)
const STROM_GESAMT = 0.426;
let daten = null;

const schoen = s => s.replace(/\p{L}{4,}/gu, w => w[0] + w.slice(1).toLowerCase());
const kern = s => s.normalize('NFD').toLowerCase().replace(/[^a-z0-9 ]/g, '');
const ZUSATZ = { VOLKSWAGEN: 'vw', 'MERCEDES-BENZ': 'mercedes benz' };

export async function ladeAutos() {
  const r = await fetch('autos.json?v=2852d3f3');
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const d = await r.json();
  const jahre = d.autos.map(a => a[9]), neu = Math.max(...jahre), alt = Math.min(...jahre);
  daten = { faktor: d.kg_pro_liter, jahre: alt === neu ? `${neu}` : `${alt} bis ${neu}`, autos: d.autos.map(([marke, modell, a, anzahl, g, gVon, gBis, liter, wh, jahr, nefz]) => {
    const titel = schoen(`${marke} ${modell}`), antrieb = d.antriebe[a], zusatz = alt === neu ? antrieb : `${antrieb}, ${jahr}`;
    return { id: `${marke}|${modell}|${antrieb}${jahr === neu ? '' : `|${jahr}`}`, titel, zusatz, text: `${titel} (${zusatz})`, jahr, nefz: !!nefz, antrieb, anzahl, g, gVon, gBis, liter, wh, suche: kern(`${marke} ${ZUSATZ[marke] || ''} ${modell} ${antrieb} ${jahr}`) };
  }) };
}
export const jahrgaenge = () => daten?.jahre || '';
export const autoMitId = id => daten?.autos.find(a => a.id === id) || null;
export function sucheAutos(text) {
  const worte = kern(text).split(' ').filter(Boolean);
  if (!daten || !worte.length) return [];
  const rang = a => worte.every(w => ` ${a.suche}`.includes(` ${w}`)) ? 0 : 1;      // Treffer am Wortanfang zuerst, dann häufige Autos
  const treffer = daten.autos.filter(a => worte.every(w => a.suche.includes(w))).sort((a, b) => rang(a) - rang(b) || b.anzahl - a.anzahl);
  if (worte.some(w => /^(19|20)\d\d$/.test(w))) return treffer.slice(0, 8);
  // Ohne Jahr in der Eingabe: je Modell nur der neueste Jahrgang, sonst füllt ein Auto die ganze Liste
  const neueste = new Map(), k = a => `${a.titel}|${a.antrieb}`;
  for (const a of treffer) if (!(neueste.get(k(a))?.jahr >= a.jahr)) neueste.set(k(a), a);
  return [...neueste.values()].slice(0, 8);
}
export const kraftstoff = a => a.antrieb.includes('Benzin') ? 'Benzin' : a.antrieb.includes('Diesel') ? 'Diesel' : null;   // null: Elektro, Autogas

// Verbrauch und CO2 je km im Alltag, ohne Angabe der EU-Kommission (Elektro, Autogas, ältere Norm NEFZ) null
export function alltag(a) {
  if (a.nefz) return null;                               // Die Aufschläge gelten nur für WLTP
  if (a.antrieb.startsWith('Plug-in')) return { g: a.g + PLUGIN.g, l: a.liter + PLUGIN.l };
  const f = ALLTAG[kraftstoff(a)];
  return f ? { g: a.g * f, l: a.liter * f } : null;
}
export function fuerStrecke(a, km) {
  if (a.antrieb === 'Elektro') return { art: 'strom', kwh: a.wh * km / 1000, kg: a.wh * km / 1000 * STROMMIX, strommix: STROMMIX * 1000 };
  const real = alltag(a), norm = a.g * km / 1000;
  return { art: real ? 'alltag' : 'norm', norm_name: a.nefz ? 'NEFZ' : 'WLTP', plugin: a.antrieb.startsWith('Plug-in'), kg: real ? real.g * km / 1000 : norm, g: real?.g ?? a.g, liter: (real?.l ?? a.liter) * km / 100,
    norm, von: a.gVon * km / 1000, bis: a.gBis * km / 1000, mehr: real && (real.g / a.g - 1) * 100 };
}
// Mit Herstellung von Kraftstoff oder Strom, vergleichbar mit den Werten für Bahn und Bus (Autogas näherungsweise wie Benzin)
export const gesamt = ({ kg, kwh }, diesel) => kwh ? kwh * STROM_GESAMT : kg * HERSTELLUNG[diesel ? 'Diesel' : 'Benzin'];
// Eigener Verbrauch, zum Beispiel für ältere Autos
export function mitVerbrauch(sorte, l100, km) {
  if (!daten || !(l100 > 0)) return null;
  const g = l100 * daten.faktor[sorte === 'Diesel' ? 'diesel' : 'petrol'] * 10;
  return { kg: g * km / 1000, g, liter: l100 * km / 100 };
}
