// CO2 für eine Strecke. Modellwerte: EEA, neue Pkw in Deutschland 2025 (docs/autos.json, erzeugt mit scripts/autos_build.py)
const STROMMIX = 0.344;                                  // kg CO2 je kWh, deutscher Strommix 2025, Umweltbundesamt
// Abstand zwischen Alltag und Normwert WLTP laut EU-Kommission, COM(2024) 122
const ALLTAG = { Benzin: 1.237, Diesel: 1.181 }, PLUGIN = { g: 100, l: 4 };
let daten = null;

const schoen = s => s.replace(/\p{L}{4,}/gu, w => w[0] + w.slice(1).toLowerCase());
const kern = s => s.normalize('NFD').toLowerCase().replace(/[^a-z0-9 ]/g, '');
const ZUSATZ = { VOLKSWAGEN: 'vw', 'MERCEDES-BENZ': 'mercedes benz' };

export async function ladeAutos() {
  const r = await fetch('autos.json');
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const d = await r.json();
  daten = { faktor: d.kg_pro_liter, autos: d.autos.map(([marke, modell, a, anzahl, g, gVon, gBis, liter, wh]) => {
    const titel = schoen(`${marke} ${modell}`), antrieb = d.antriebe[a];
    return { id: `${marke}|${modell}|${antrieb}`, titel, zusatz: antrieb, text: `${titel} (${antrieb})`, antrieb, anzahl, g, gVon, gBis, liter, wh, suche: kern(`${marke} ${ZUSATZ[marke] || ''} ${modell} ${antrieb}`) };
  }) };
}
export const autoMitId = id => daten?.autos.find(a => a.id === id) || null;
export function sucheAutos(text) {
  const worte = kern(text).split(' ').filter(Boolean);
  if (!daten || !worte.length) return [];
  const rang = a => worte.every(w => ` ${a.suche}`.includes(` ${w}`)) ? 0 : 1;      // Treffer am Wortanfang zuerst, dann häufige Autos
  return daten.autos.filter(a => worte.every(w => a.suche.includes(w))).sort((a, b) => rang(a) - rang(b) || b.anzahl - a.anzahl).slice(0, 8);
}
export const kraftstoff = a => a.antrieb.includes('Benzin') ? 'Benzin' : a.antrieb.includes('Diesel') ? 'Diesel' : null;   // null: Elektro, Autogas

// Verbrauch und CO2 je km im Alltag, ohne Angabe der EU-Kommission (Elektro, Autogas) null
export function alltag(a) {
  if (a.antrieb.startsWith('Plug-in')) return { g: a.g + PLUGIN.g, l: a.liter + PLUGIN.l };
  const f = ALLTAG[kraftstoff(a)];
  return f ? { g: a.g * f, l: a.liter * f } : null;
}
export function fuerStrecke(a, km) {
  if (a.antrieb === 'Elektro') return { art: 'strom', kwh: a.wh * km / 1000, kg: a.wh * km / 1000 * STROMMIX, strommix: STROMMIX * 1000 };
  const real = alltag(a), norm = a.g * km / 1000;
  return { art: real ? 'alltag' : 'norm', plugin: a.antrieb.startsWith('Plug-in'), kg: real ? real.g * km / 1000 : norm, g: real?.g ?? a.g, liter: (real?.l ?? a.liter) * km / 100,
    norm, von: a.gVon * km / 1000, bis: a.gBis * km / 1000, mehr: real && (real.g / a.g - 1) * 100 };
}
// Eigener Verbrauch, zum Beispiel für ältere Autos
export function mitVerbrauch(sorte, l100, km) {
  if (!daten || !(l100 > 0)) return null;
  const g = l100 * daten.faktor[sorte === 'Diesel' ? 'diesel' : 'petrol'] * 10;
  return { kg: g * km / 1000, g, liter: l100 * km / 100 };
}
