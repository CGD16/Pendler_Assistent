// Automatisch erzeugt von scripts/web_build.sh aus "workflows/Route und Verkehrsmeldungen.json". Nicht von Hand ändern.
export const nodes = {
"Start/Ziel": async function ($input, $) {
// Merge liefert 2 Items: [0] = Start, [1] = Ziel. Prüft, ob wirklich die eingegebene Adresse gefunden wurde.
const items = $input.all();
const eingabe = $('Eingabe').first().json;

const norm = s => String(s || '').toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
  .replace(/str(asse|\.)?(?=\s|\d|$)/g, 'str').replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
const woerter = s => norm(s).split(' ').filter(w => w.length >= 3 && !/^\d+$/.test(w));

function pruefe(was, text, antwort) {
  const f = antwort?.features?.[0];
  const abbruch = grund => { throw new Error(`${was} nicht gefunden: „${text}“. ${grund} Bitte Adresse prüfen.`); };
  if (!String(text || '').trim()) abbruch('Das Feld ist leer.');
  if (!f) abbruch('Kein Treffer in Deutschland.');
  const p = f.properties || {};
  const plz = (text.match(/\b\d{5}\b/) || [])[0] || null;
  const teile = text.split(',').map(t => t.trim()).filter(Boolean);
  const ort = plz ? text.split(plz)[1].split(',')[0].trim() : teile[teile.length - 1];
  const strasse = teile.length > 1 ? teile[0] : null;

  const namen = [p.locality, p.localadmin, p.county, p.borough, p.neighbourhood, p.label].map(norm).join(' ');
  const ortPasst = !woerter(ort).length || woerter(ort).some(w => namen.split(' ').some(n => n === w || (w.length >= 5 && n.startsWith(w))));
  const plzPasst = plz && p.postalcode ? plz === p.postalcode : null;
  if (!ortPasst && plzPasst !== true) abbruch(`Die Suche lieferte stattdessen „${p.label}“.`);

  const gruende = [];
  if (p.match_type === 'fallback' || (p.confidence ?? 0) < 0.8) gruende.push('Adresse nur ungefähr gefunden');
  else if (strasse) {
    const nr = (strasse.match(/\d+\s*[a-z]?$/i) || [''])[0].replace(/\s/g, '').toLowerCase();
    if (!woerter(strasse).some(w => norm(p.label).includes(w))) gruende.push('Straße nicht gefunden');
    else if (nr && !norm(p.name).replace(/ /g, '').endsWith(nr)) gruende.push('Hausnummer nicht gefunden');
  }
  if (plzPasst === false) gruende.push(`Postleitzahl ist dort ${p.postalcode}`);
  if (!ortPasst) gruende.push('Ort passt nicht zur Postleitzahl');
  const label = String(p.label || '').replace(/(, [A-Z]{2})?, Deutschland$/, '');
  return { eingabe: text, label, ort: p.locality || p.localadmin || label, strasse: p.name || label, sicher: !gruende.length, grund: gruende.join(', ') || null,
    coords: f.geometry.coordinates };                                                      // [lon, lat]
}
const start = pruefe('Start', eingabe.start, items[0]?.json), ziel = pruefe('Ziel', eingabe.ziel, items[1]?.json);

const rad = x => x * Math.PI / 180, [a, b] = [start.coords, ziel.coords];
const abstand = Math.hypot(rad(b[0] - a[0]) * Math.cos(rad(a[1])), rad(b[1] - a[1])) * 6371000;
if (abstand < 50) throw new Error(`Start und Ziel sind gleich („${start.label}“). Bitte zwei verschiedene Adressen eingeben.`);

return [{
  json: {
    startLabel: start.label, zielLabel: ziel.label,
    adressen: { start, ziel, sicher: start.sicher && ziel.sicher },
    body: { coordinates: [start.coords, ziel.coords], language: 'de', instructions: true }
  }
}];

},

"Code in JavaScript1": async function ($input, $) {
// Straßen, Ausfahrten und Orte entlang der Route (Quelle: OpenStreetMap über Overpass)
// ---------- Einstellungen ----------
const INTERVALL        = 15000;                                    // m  - Abschnittslänge
const STRASSEN_ABSTAND = 500;                                      // m  - alle x m Straßenkennung prüfen
const STRASSEN_RADIUS  = 30;                                       // m  - so nah muss die Straße an der Route liegen
const AUSFAHRT_RADIUS  = 250;                                      // m  - Ausfahrten entlang der Route
const ORT_ABSTAND      = { city: 5000, town: 3000, village: 1500 };  // m - so nah führt die Route am Ortskern vorbei
const MAX_ORTE         = 8;                                        // pro Abschnitt im Text
const PAUSEN           = [0, 3000, 8000, 15000];                   // ms - Wartezeit vor jedem Versuch

// ---------- Route einlesen (String oder Objekt) ----------
let raw = $input.first().json;
if (typeof raw.data === 'string') raw = JSON.parse(raw.data);
const feature = raw.features[0];
const coords  = feature.geometry.coordinates;                      // [lon, lat]
const summary = feature.properties.summary;

// ---------- Geometrie (lokal eben gerechnet, in Metern) ----------
const rad = x => x * Math.PI / 180;
function haversine(a, b) {
  const h = Math.sin(rad(b[1] - a[1]) / 2) ** 2 + Math.cos(rad(a[1])) * Math.cos(rad(b[1])) * Math.sin(rad(b[0] - a[0]) / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.sqrt(h));
}
const cum = [0];
for (let i = 1; i < coords.length; i++) cum.push(cum[i - 1] + haversine(coords[i - 1], coords[i]));
const total = cum[cum.length - 1];
// Abstand p zur Strecke a-b und Anteil t
function zurStrecke(p, a, b) {
  const kx = 111320 * Math.cos(rad(p[1])), ky = 110574;
  const dx = (b[0] - a[0]) * kx, dy = (b[1] - a[1]) * ky, px = (p[0] - a[0]) * kx, py = (p[1] - a[1]) * ky, l2 = dx * dx + dy * dy;
  const t = l2 ? Math.max(0, Math.min(1, (px * dx + py * dy) / l2)) : 0;
  return [Math.hypot(px - t * dx, py - t * dy), t];
}
function aufRoute(p) {
  let abstand = Infinity, d = 0;
  for (let i = 1; i < coords.length; i++) {
    const [m, t] = zurStrecke(p, coords[i - 1], coords[i]);
    if (m < abstand) { abstand = m; d = cum[i - 1] + t * (cum[i] - cum[i - 1]); }
  }
  return { abstand, d };
}
function raster(schritt) {
  const out = [];
  let i = 1;
  for (let d = 0; ; d = Math.min(total, d + schritt)) {
    while (i < cum.length - 1 && cum[i] < d) i++;
    const l = cum[i] - cum[i - 1], t = l ? Math.max(0, Math.min(1, (d - cum[i - 1]) / l)) : 0, a = coords[i - 1], b = coords[i];
    out.push({ d, lon: a[0] + (b[0] - a[0]) * t, lat: a[1] + (b[1] - a[1]) * t });
    if (d >= total) return out;
  }
}
// Linie vereinfachen (Douglas-Peucker): wenige Punkte auf Geraden, genaue Kurven
function vereinfacht(toleranz) {
  const behalten = new Set([0, coords.length - 1]), stapel = [[0, coords.length - 1]];
  while (stapel.length) {
    const [a, b] = stapel.pop();
    let max = 0, mi = 0;
    for (let i = a + 1; i < b; i++) { const [m] = zurStrecke(coords[i], coords[a], coords[b]); if (m > max) { max = m; mi = i; } }
    if (max > toleranz) { behalten.add(mi); stapel.push([a, mi], [mi, b]); }
  }
  return coords.filter((_, i) => behalten.has(i)).map(p => `${p[1].toFixed(5)},${p[0].toFixed(5)}`).join(',');
}

// ---------- Overpass: zwei kleine Abfragen, jede mit Wiederholung ----------
const overpass = async query => {
  let fehler = null;
  for (const pause of PAUSEN) {
    if (pause) await new Promise(ok => setTimeout(ok, pause));
    try {
      const res = await this.helpers.httpRequest({
        method: 'POST', url: 'https://overpass-api.de/api/interpreter',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': 'n8n-pendler-assistent' },
        body: 'data=' + encodeURIComponent(query), json: true, timeout: 12000   // Erfolgreiche Antworten kommen in unter 1 s, sonst lieber neu versuchen
      });
      if (!Array.isArray(res?.elements) || res.remark) throw new Error(res?.remark || 'unerwartete Antwort');
      return { elements: res.elements, fehler: null };
    } catch (err) { fehler = String(err.message || err).split('\n')[0].slice(0, 200); }
  }
  return { elements: [], fehler };                                 // Graceful Degradation
};
const fein = vereinfacht(10), grob = vereinfacht(200);
const strassenAntwort = await overpass(`[out:json][timeout:10];
way["highway"~"^(motorway|trunk|primary|secondary)$"]["ref"](around:${STRASSEN_RADIUS},${fein});
out tags geom;`);
const orteAntwort = await overpass(`[out:json][timeout:10];
(${Object.entries(ORT_ABSTAND).map(([art, m]) => `node["place"="${art}"](around:${m},${grob});`).join('')});out;
node["highway"="motorway_junction"](around:${AUSFAHRT_RADIUS},${grob});out;`);

// ---------- Straßenkennung je Rasterpunkt ----------
const typ = ref =>
  /^A\s?\d+/i.test(ref) ? 'Autobahn' :
  /^B\s?\d+/i.test(ref) ? 'Bundesstraße' :
  /^(St|S)\s?\d+/i.test(ref) ? 'Staatsstraße' :
  /^E\s?\d+/i.test(ref) ? 'Europastraße' : 'Sonstige';
const wege = strassenAntwort.elements.filter(e => e.tags?.ref && e.geometry?.length > 1).map(e => {
  const g = e.geometry.map(p => [p.lon, p.lat]), xs = g.map(p => p[0]), ys = g.map(p => p[1]), r = 0.0006;
  return { refs: e.tags.ref.split(';').map(s => s.trim()).filter(Boolean), g, box: [Math.min(...xs) - r, Math.min(...ys) - r, Math.max(...xs) + r, Math.max(...ys) + r] };
});
const strassenPunkte = raster(STRASSEN_ABSTAND).map(p => {
  const refs = new Set();
  for (const w of wege) {
    if (p.lon < w.box[0] || p.lat < w.box[1] || p.lon > w.box[2] || p.lat > w.box[3]) continue;
    if (w.g.some((q, i) => i && zurStrecke([p.lon, p.lat], w.g[i - 1], q)[0] <= STRASSEN_RADIUS)) w.refs.forEach(r => refs.add(r));
  }
  return { d: p.d, refs: [...refs] };
});
// Eine nur gekreuzte Autobahn taucht höchstens an einem Punkt auf
const anzahl = {};
strassenPunkte.forEach(p => p.refs.forEach(r => { anzahl[r] = (anzahl[r] || 0) + 1; }));

// ---------- Orte und Ausfahrten: Position bestimmen, jeden Namen nur einmal ----------
const schluessel = s => String(s || '').toLowerCase().replace(/[\s\/-]+/g, ' ').trim();
const einmalig = () => { const s = new Set(); return k => !!k && !s.has(k) && !!s.add(k); };
const neuerOrt = einmalig(), neueAusfahrt = einmalig();
const orte = orteAntwort.elements.filter(e => e.tags?.place && e.tags.name).map(e => {
  const t = e.tags;
  return { name: t.name, art: t.place, einwohner: parseInt(t.population) || null, plz: t.postal_code || null, hoehe_m: t.ele ? parseFloat(t.ele) : null,
    wikidata: t.wikidata || null, website: t.website || t['contact:website'] || null, lat: e.lat, lon: e.lon, ...aufRoute([e.lon, e.lat]) };
}).sort((a, b) => a.d - b.d).filter(o => neuerOrt(schluessel(o.name)));
const ausfahrten = orteAntwort.elements.filter(e => e.tags?.highway === 'motorway_junction')
  .flatMap(e => {                                                  // "Köln-Süd;Köln-Eifeltor" sind zwei Ausfahrten
    const namen = (e.tags.name || '').split(';').map(s => s.trim()), nrn = (e.tags.ref || '').split(';').map(s => s.trim()), pos = aufRoute([e.lon, e.lat]);
    return namen.map((name, i) => ({ nr: (nrn.length === namen.length ? nrn[i] : namen.length === 1 ? nrn[0] : '') || null, name: name || null, ...pos }));
  })
  .sort((a, b) => a.d - b.d)
  .filter(a => a.nr || !/^(raststätte|rasthof|rastplatz|rastanlage|tank)/i.test(a.name || ''))   // stehen im Node "Raststätten"
  .filter(a => neueAusfahrt(schluessel(a.name || a.nr)));

// ---------- Abschnitte zusammenbauen ----------
const rang = { city: 0, town: 1, village: 2 }, km = m => Math.round(m / 100) / 10;
const punkte = raster(INTERVALL);
const abschnitte = punkte.map((p, i) => {
  const drin = x => x.d > (i === 0 ? -1 : punkte[i - 1].d) && x.d <= p.d;
  const refs = [...new Set(strassenPunkte.filter(drin).flatMap(s => s.refs))].filter(r => typ(r) !== 'Autobahn' || anzahl[r] > 1);
  const strassen = refs.map(ref => ({ ref, typ: typ(ref) }));
  return {
    km_ab_start: km(p.d), km_bis_ziel: km(total - p.d), position: { lat: p.lat, lon: p.lon }, strassen,
    wichtige_strassen: strassen.filter(s => ['Autobahn', 'Bundesstraße'].includes(s.typ)).map(s => s.ref),
    ausfahrten: ausfahrten.filter(drin).map(a => ({ km: km(a.d), nr: a.nr, name: a.name })),
    orte: orte.filter(drin).map(({ abstand, d, ...o }) => ({ ...o, km: km(d), entfernung_km: km(abstand) }))
  };
});

// ---------- Lesbarer Text ----------
const text = abschnitte.map(a => {
  const wichtig = [...a.orte].sort((x, y) => rang[x.art] - rang[y.art] || (y.einwohner || 0) - (x.einwohner || 0)).slice(0, MAX_ORTE).sort((x, y) => x.km - y.km);
  return [`📍 km ${a.km_ab_start} (noch ${a.km_bis_ziel} km)${a.wichtige_strassen.length ? `: ${a.wichtige_strassen.join(', ')}` : ''}`,
    wichtig.length ? `   🏘️ ${wichtig.map(o => o.name).join(', ')}` : '',
    a.ausfahrten.length ? `   🚪 ${a.ausfahrten.map(x => `${x.nr ? 'AS ' + x.nr + ' ' : ''}${x.name || ''}`.trim()).join(' · ')}` : ''
  ].filter(Boolean).join('\n');
}).join('\n');

return [{
  json: {
    distanz_km: Math.round(summary.distance / 100) / 10,
    dauer_min: Math.round(summary.duration / 60),
    overpassFehler: strassenAntwort.fehler, orteFehler: orteAntwort.fehler,
    abschnitte,
    text: text + (orteAntwort.fehler ? '\nℹ️ Orte und Ausfahrten aktuell nicht abrufbar' : '')
  }
}];

},

"Raststätten": async function ($input, $) {
// Raststätten und Autohöfe mit Tankstelle oder Ladesäule entlang der Route (Quelle: OpenStreetMap)
// ---------- Einstellungen ----------
const RASTSTAETTE_ABSTAND = 400;               // m - so weit darf die Anlage von der Route entfernt sein
const RAND                = 50;                // m - Tankstelle/Ladesäule höchstens so weit neben der Anlage
const LINIEN_ABSTAND      = 400;               // m - Stützpunkte der vereinfachten Route
const PAUSEN              = [0, 3000, 8000, 15000]; // ms - Wartezeit vor jedem Versuch, Overpass ist oft kurz überlastet

const basis = $input.first().json;
let raw = $('HTTP Request_Coordinaten').first().json;
if (typeof raw.data === 'string') raw = JSON.parse(raw.data);
const route = raw.features[0].geometry.coordinates;          // [lon, lat]

// ---------- Geometrie (lokal eben gerechnet, in Metern) ----------
const LAT0 = route[0][1] * Math.PI / 180;
const xy = (lon, lat) => [lon * 111320 * Math.cos(LAT0), lat * 110574];
const r = route.map(p => xy(p[0], p[1]));
const cum = [0];
for (let i = 1; i < r.length; i++) cum.push(cum[i - 1] + Math.hypot(r[i][0] - r[i - 1][0], r[i][1] - r[i - 1][1]));
const skala = cum[cum.length - 1] > 0 ? basis.distanz_km * 1000 / cum[cum.length - 1] : 1;

// Position auf der Route und Straßenseite in Fahrtrichtung
function lage(p) {
  let best = { abstand: Infinity, d: 0, rechts: false };
  for (let i = 1; i < r.length; i++) {
    const a = r[i - 1], dx = r[i][0] - a[0], dy = r[i][1] - a[1], l2 = dx * dx + dy * dy;
    if (!l2) continue;
    const px = p[0] - a[0], py = p[1] - a[1];
    const t = Math.max(0, Math.min(1, (px * dx + py * dy) / l2));
    const abstand = Math.hypot(px - t * dx, py - t * dy);
    if (abstand < best.abstand) best = { abstand, d: cum[i - 1] + t * Math.sqrt(l2), rechts: dx * py - dy * px < 0 };
  }
  return best;
}

// ---------- Overpass abfragen ----------
const linie = [route[0]];
let letzter = r[0];
r.forEach((p, i) => {
  if (Math.hypot(p[0] - letzter[0], p[1] - letzter[1]) >= LINIEN_ABSTAND) { linie.push(route[i]); letzter = p; }
});
// "around" misst ab dem Rand der Anlage. Daher 300 m, damit auch Ladesäulen in der Mitte dabei sind.
const query = `[out:json][timeout:10];
nwr["highway"="services"](around:${RASTSTAETTE_ABSTAND},${linie.map(p => `${p[1].toFixed(5)},${p[0].toFixed(5)}`).join(',')})->.rast;
nwr["amenity"~"^(fuel|charging_station)$"](around.rast:300)->.vers;
way["highway"="motorway"](around.rast:100)->.bab;
.rast out geom;
.bab out geom;
.vers out center;`;

let elements = null, fehler = null;
for (const pause of PAUSEN) {
  if (pause) await new Promise(ok => setTimeout(ok, pause));
  try {
    const res = await this.helpers.httpRequest({
      method: 'POST', url: 'https://overpass-api.de/api/interpreter',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': 'n8n-pendler-assistent' },
      body: 'data=' + encodeURIComponent(query), json: true, timeout: 12000
    });
    if (!Array.isArray(res?.elements) || res.remark) throw new Error(res?.remark || 'unerwartete Antwort');
    elements = res.elements; fehler = null;
    break;
  } catch (err) { fehler = String(err.message || err); }
}

// ---------- Hilfen für Umrisse ----------
function zurStrecke(p, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy;
  const t = l2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2)) : 0;
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
}
function zumUmriss(p, u) {                                   // 0 = innerhalb
  let innen = false, min = Infinity;
  for (let i = 0, k = u.length - 1; i < u.length; k = i++) {
    const a = u[i], b = u[k];
    if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < (b[0] - a[0]) * (p[1] - a[1]) / (b[1] - a[1]) + a[0]) innen = !innen;
    min = Math.min(min, zurStrecke(p, a, b));
  }
  return innen ? 0 : min;
}
// kleinster Abstand zwischen Umriss und einer Linie
function linieZumUmriss(l, u) {
  let min = Infinity;
  for (let i = 1; i < l.length; i++) for (const p of u) min = Math.min(min, zurStrecke(p, l[i - 1], l[i]));
  for (const p of l) min = Math.min(min, zumUmriss(p, u));
  return min;
}
const punkteAus = g => (g || []).filter(Boolean).map(p => xy(p.lon, p.lat));

// ---------- Antwort aufteilen ----------
const liste = [], fahrbahnen = [], versorgung = [];
for (const e of elements || []) {
  const t = e.tags || {};
  if (t.highway === 'services') {
    const u = e.type === 'node' ? [xy(e.lon, e.lat)]
      : e.type === 'way' ? punkteAus(e.geometry)
      : (e.members || []).filter(m => m.role !== 'inner').flatMap(m => punkteAus(m.geometry));
    if (u.length) liste.push({ name: t.name || 'Raststätte', autohof: /autohof|rastpark/i.test(t.name || ''), u, tanken: [], laden: [], zapf: [] });
  } else if (t.highway === 'motorway') {
    fahrbahnen.push(punkteAus(e.geometry));
  } else if (t.amenity) {
    const lon = e.lon ?? e.center?.lon, lat = e.lat ?? e.center?.lat;
    if (lon != null) versorgung.push({ t, p: xy(lon, lat), pos: [lat, lon] });
  }
}

// ---------- Erreichbar? Rechts der Fahrbahn, und die Route ist die nächste Fahrbahn ----------
for (const a of liste) {
  const lagen = a.u.map(lage).sort((x, y) => x.d - y.d);
  a.d = lagen[Math.floor(lagen.length / 2)].d;
  const rechts = lagen.filter(l => l.rechts).length > lagen.length / 2;
  const nah = Math.min(...a.u.map(p => Math.min(...fahrbahnen.map(f => f.length > 1 ? linieZumUmriss(f, [p]) : Infinity))));
  const routeNah = Math.min(...lagen.map(l => l.abstand));
  a.erreichbar = a.autohof || (rechts && routeNah <= nah + 15);
}

// ---------- Tankstellen und Ladesäulen der nächsten Anlage zuordnen ----------
// LNG und Wasserstoff nützen einem normalen Pkw nichts
const nurSonderkraftstoff = t => /\b(LNG|H2|Wasserstoff)\b/i.test(t.name || '') || /^H2/i.test(t.brand || '');
const zapfAndere = [];                                       // Tankstellen anderer Anlagen, z. B. der Gegenseite
for (const { t, p, pos } of versorgung) {
  if (['private', 'no'].includes(t.access)) continue;
  const strom = t.amenity === 'charging_station';
  if (!strom && nurSonderkraftstoff(t)) continue;
  const ziel = liste.map(a => ({ a, m: zumUmriss(p, a.u) })).filter(x => x.m <= RAND).sort((x, y) => x.m - y.m)[0];
  if (!strom) (ziel?.a.erreichbar ? ziel.a.zapf : zapfAndere).push(pos);
  if (ziel) ziel.a[strom ? 'laden' : 'tanken'].push(t.brand || (strom ? null : t.name) || t.operator || null);
}

// Anbieter ohne Duplikate: "EnBW" und "EnBW Energie Baden-Württemberg AG" sind derselbe
function anbieter(namen, ersatz) {
  const m = new Map();
  for (const n of namen.filter(Boolean)) {
    const kurz = n.replace(/^Autobahn (?=Tank)/i, '').replace(/\s+(Gruppe|GmbH|AG|SE|Supercharger|Energie)\b.*$/i, '').trim();
    const key = kurz.toLowerCase().split(/[\s-]/)[0];
    if (!m.has(key) || kurz.length < m.get(key).length) m.set(key, kurz);
  }
  return m.size ? [...m.values()] : namen.length ? [ersatz] : [];
}

// ---------- Ergebnis: nur erreichbare Anlagen mit Angebot, jede einmal ----------
const gesehen = new Map();
const orte = (basis.abschnitte || []).flatMap(a => a.orte || []).filter(o => o.km != null);
const beiOrt = km => { const o = orte.reduce((a, b) => !a || Math.abs(b.km - km) < Math.abs(a.km - km) ? b : a, null); return o && Math.abs(o.km - km) <= 10 ? ` bei ${o.name}` : ''; };
const raststaetten = liste
  .filter(a => a.erreichbar && (a.tanken.length || a.laden.length))
  .sort((a, b) => a.d - b.d)
  .map(a => ({
    name: a.name === 'Raststätte' ? a.name + beiOrt(a.d * skala / 1000) : a.name, km: Math.round(a.d * skala / 100) / 10, autohof: a.autohof,
    tanken: anbieter(a.tanken, 'Tankstelle'), laden: anbieter(a.laden, 'Ladesäule'), zapf: a.zapf
  }))
  .filter(a => {
    const key = a.name === 'Raststätte' ? `${a.name}|${a.km}` : a.name.toLowerCase();
    if (gesehen.has(key)) { gesehen.get(key).zapf.push(...a.zapf); return false; }
    return gesehen.set(key, a);
  });

const zeilen = raststaetten.map(a => `• km ${a.km} ${a.name}: ` + [
  a.tanken.length ? `⛽ ${a.tanken.join(', ')}` : '', a.laden.length ? `🔌 ${a.laden.join(', ')}` : ''
].filter(Boolean).join(' · '));
const text = fehler ? 'ℹ️ Tank- und Lademöglichkeiten aktuell nicht abrufbar'
  : zeilen.length ? '🅿️ Tanken & Laden unterwegs\n' + zeilen.join('\n')
  : '🅿️ Keine Raststätte mit Tankstelle oder Ladesäule auf der Route';

return [{ json: { ...basis, raststaetten, raststaettenFehler: fehler, zapfAndere, text: text + '\n\n' + basis.text } }];

},

"Verkehrsmeldungen": async function ($input, $) {
// ---------- Einstellungen ----------
const API             = 'https://verkehr.autobahn.de/o/autobahn';
const ROUTE_ABSTAND   = 100;    // m  - so nah muss eine Meldung an der Route liegen
const MIN_UEBERLAPP   = 200;    // m  - Mindestlänge auf der Route (filtert kreuzende Autobahnen)
const MAX_BAUSTELLEN  = 5;      // im Text, die übrigen werden nur gezählt
const FREIE_FAHRT     = 100;    // km/h - Vergleichstempo, wenn ein Stau nur sein Tempo meldet
const DIENSTE = { closure: 'Sperrung', warning: 'Warnung', roadworks: 'Baustelle' };

// ---------- Eingaben ----------
const basis = $input.first().json;
let raw = $('HTTP Request_Coordinaten').first().json;
if (typeof raw.data === 'string') raw = JSON.parse(raw.data);
const route = raw.features[0].geometry.coordinates;      // [lon, lat]

// ---------- Geometrie (lokal eben gerechnet, in Metern) ----------
const LAT0 = route[0][1] * Math.PI / 180;
const xy = ([lon, lat]) => [lon * 111320 * Math.cos(LAT0), lat * 110574];
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const r = route.map(xy);
const cum = [0];
for (let i = 1; i < r.length; i++) cum.push(cum[i - 1] + dist(r[i - 1], r[i]));
// Auf die offizielle Streckenlänge skalieren, damit die km zu den Abschnitten passen
const skala = cum[cum.length - 1] > 0 ? basis.distanz_km * 1000 / cum[cum.length - 1] : 1;

// Punkt auf die Route projizieren: Abstand und Position ab Start
function projiziere(p) {
  let best = { abstand: Infinity, d: 0 };
  for (let i = 1; i < r.length; i++) {
    const a = r[i - 1], b = r[i], dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy;
    const t = l2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2)) : 0;
    const abstand = Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
    if (abstand < best.abstand) best = { abstand, d: cum[i - 1] + t * Math.sqrt(l2) };
  }
  return best;
}

// Linie der Meldung in höchstens 100-m-Schritte teilen
function punkte(m) {
  const g = m.geometry || {};
  let linien = g.type === 'LineString' ? [g.coordinates] : g.type === 'MultiLineString' ? g.coordinates : [];
  if (!linien.length && m.coordinate) linien = [[[Number(m.coordinate.long), Number(m.coordinate.lat)]]];
  const out = [];
  for (const l of linien) {
    const q = l.map(xy);
    q.forEach((p, i) => {
      if (i) {
        const v = q[i - 1], n = Math.ceil(dist(v, p) / 100);
        for (let k = 1; k < n; k++) out.push([v[0] + (p[0] - v[0]) * k / n, v[1] + (p[1] - v[1]) * k / n]);
      }
      out.push(p);
    });
  }
  return out;
}

// Liegt die Meldung auf der Route und in Fahrtrichtung? Die Linien laufen in Fahrtrichtung.
function aufRoute(m) {
  const alle = punkte(m);
  const nah = alle.map(projiziere).filter(p => p.abstand <= ROUTE_ABSTAND);
  if (!nah.length) return null;
  const ds = nah.map(p => p.d), von = Math.min(...ds), bis = Math.max(...ds);
  const kurz = bis - von < MIN_UEBERLAPP;
  if (kurz && nah.length < alle.length) return null;                       // kreuzt nur
  if (alle.length > 1 && ds[ds.length - 1] <= ds[0]) return null;          // Gegenrichtung
  return { von: von * skala, bis: bis * skala, richtungSicher: alle.length > 1 };
}

// ---------- Autobahnen der Route ----------
const autobahnen = [...new Set((basis.abschnitte || []).flatMap(a => a.strassen || [])
  .filter(s => s.typ === 'Autobahn').map(s => s.ref.replace(/\s+/g, '')))];

// ---------- Abrufen (ein Ausfall stoppt den Workflow nicht) ----------
const hinweise = [];
if (!autobahnen.length) {
  hinweise.push(basis.overpassFehler
    ? 'Autobahnen aktuell nicht ermittelbar, Verkehrsmeldungen wurden nicht geprüft'
    : 'Keine Autobahn auf der Route (Verkehrsmeldungen gibt es nur für Autobahnen)');
}
const abrufe = autobahnen.flatMap(ab => Object.keys(DIENSTE).map(dienst => ({ ab, dienst })));
const antworten = await Promise.all(abrufe.map(async ({ ab, dienst }) => {
  try {
    const res = await this.helpers.httpRequest({
      url: `${API}/${encodeURIComponent(ab)}/services/${dienst}`, json: true, timeout: 15000
    });
    if (!Array.isArray(res?.[dienst])) throw new Error('unerwartete Antwort');
    return res[dienst].map(m => ({ ab, dienst, m }));
  } catch (err) {
    hinweise.push(`${ab}: ${DIENSTE[dienst].replace(/e$/, '')}en nicht abrufbar (${err.message || err})`);
    return [];
  }
}));

// ---------- Filtern und aufbereiten ----------
const km = m => Math.round(m / 100) / 10;
// Fehlt der Reisezeitverlust, aus Staulänge und gemeldetem Tempo schätzen
function schaetzung(m, lage) {
  const tempo = Number(m.averageSpeed);
  return tempo > 0 && tempo < FREIE_FAHRT ? Math.round((lage.bis - lage.von) / 1000 * 60 * (1 / tempo - 1 / FREIE_FAHRT)) : 0;
}
// Hochrechnung: Ein wachsender Stau wächst bis zur Ankunft dort so weiter wie bisher, höchstens auf das Doppelte.
// Gerechnet ab Abfahrt jetzt. Ohne Meldung "zunehmend" bleibt es beim aktuellen Wert.
function hochrechnung(min, trend, beginn, lage) {
  const alter = (Date.now() - Date.parse(beginn)) / 60000;
  if (trend !== 'zunehmend' || !(alter > 0)) return min;
  const bisDort = basis.dauer_min * lage.von / 1000 / basis.distanz_km;
  return Math.round(min * Math.min(2, 1 + bisDort / alter));
}
const gesehen = new Set();
const meldungen = [];
for (const { ab, dienst, m } of antworten.flat()) {
  if (String(m.future) === 'true' || gesehen.has(m.identifier)) continue;
  const lage = aufRoute(m);
  if (!lage) continue;
  gesehen.add(m.identifier);
  const zeilen = (m.description || []).map(z => z.trim());
  const ereignis = zeilen.filter(z => z.startsWith('- ')).map(z => z.slice(2)).filter(z => !/^Reisezeitverlust/i.test(z));
  const gemeldet = Number(m.delayTimeValue) || 0, min = gemeldet || schaetzung(m, lage);
  const trend = (zeilen.join(' ').match(/Reisezeitverlust[^()]*\((zunehmend|abnehmend)\)/i) || [])[1]?.toLowerCase() || null;
  const gesperrt = String(m.isBlocked) === 'true';
  meldungen.push({
    art: DIENSTE[dienst], autobahn: ab,
    ort: (m.title || '').split('|').pop().trim(),
    richtung: (m.subtitle || '').trim(),
    km_von: km(lage.von), km_bis: km(lage.bis),
    gesperrt,
    verzoegerung_min: min, geschaetzt: !gemeldet && min > 0, trend,
    hochrechnung_min: hochrechnung(min, trend, m.startTimestamp, lage),
    dauer_unbekannt: !min && (gesperrt || !!m.abnormalTrafficType),       // Unfall oder Sperrung ohne Zeitangabe
    ereignis: ereignis.join(', ') || null,
    tempolimit: Number((zeilen.join(' ').match(/Max\. (\d+) km\/h/) || [])[1]) || null,
    richtung_sicher: lage.richtungSicher,
    beschreibung: zeilen.filter(Boolean).join('\n')
  });
}
meldungen.sort((a, b) => a.km_von - b.km_von || b.verzoegerung_min - a.verzoegerung_min);

// Inhaltlich gleiche Meldungen mit verschiedener ID nur einmal behalten (die mit der größten Verzögerung)
const inhaltGesehen = new Set();
for (let i = 0; i < meldungen.length; i++) {
  const m = meldungen[i];
  const key = [m.art, m.autobahn, m.ort, m.ereignis, m.km_von, m.km_bis].join('|');
  if (inhaltGesehen.has(key)) meldungen.splice(i--, 1);
  else inhaltGesehen.add(key);
}

// Überlappende Meldungen beschreiben oft denselben Stau: je Bereich zählt nur der größte Wert
function summe(feld) {
  let gesamt = 0, bereich = null;
  for (const m of meldungen.filter(x => x[feld] > 0)) {
    if (bereich && m.km_von <= bereich.bis) {
      bereich.bis = Math.max(bereich.bis, m.km_bis);
      bereich.min = Math.max(bereich.min, m[feld]);
    } else {
      if (bereich) gesamt += bereich.min;
      bereich = { bis: m.km_bis, min: m[feld] };
    }
  }
  return gesamt + (bereich ? bereich.min : 0);
}
const verzoegerung = summe('verzoegerung_min'), hochgerechnet = summe('hochrechnung_min');
const unbekannt = meldungen.filter(m => m.dauer_unbekannt).length;

// ---------- Text ----------
const zeile = (icon, m) => `${icon} ${m.autobahn} km ${m.km_von}–${m.km_bis}: ${m.ort}` +
  (m.ereignis ? ` – ${m.ereignis}` : '') +
  (m.verzoegerung_min ? ` (${m.geschaetzt ? 'geschätzt ' : ''}+${m.verzoegerung_min} min${m.trend ? `, ${m.trend}` : ''})` : '') +
  (m.tempolimit ? ` (max. ${m.tempolimit} km/h)` : '');
const nach = art => meldungen.filter(m => m.art === art);
const baustellen = nach('Baustelle');
const dauer = basis.dauer_min + verzoegerung;
const geprueft = abrufe.length > 0 && hinweise.length === 0;

const stand = new Date().toLocaleString('de-DE', { timeZone: 'Europe/Berlin', dateStyle: 'short', timeStyle: 'short' });
// Zeigt, mit welchen Adressen wirklich gerechnet wurde
const { start: von, ziel: nach_ } = $('Start/Ziel').first().json.adressen;
const adressZeilen = [`🧭 ${von.label} → ${nach_.label}`,
  ...[['Start', von], ['Ziel', nach_]].filter(([, x]) => !x.sicher).map(([n, x]) => `❗ ${n} bitte prüfen: ${x.grund} (eingegeben: ${x.eingabe})`)];
const verkehrText = [
  ...adressZeilen,
  `🚗 ${basis.distanz_km} km, ca. ${dauer} min` + (verzoegerung ? ` (davon ${verzoegerung} min Verzögerung)` : ''),
  ...(hochgerechnet > verzoegerung ? [`📈 Hochrechnung: Stau nimmt zu, bis zu ${hochgerechnet} min Verzögerung möglich`] : []),
  ...(unbekannt ? [`❔ ${unbekannt} Behinderung${unbekannt > 1 ? 'en' : ''} ohne Zeitangabe, nicht eingerechnet`] : []),
  `🕒 Stand: ${stand} Uhr`,
  ...nach('Sperrung').map(m => zeile('⛔', m)),
  ...nach('Warnung').map(m => zeile('⚠️', m)),
  ...baustellen.slice(0, MAX_BAUSTELLEN).map(m => zeile('🚧', m)),
  ...(baustellen.length > MAX_BAUSTELLEN ? [`🚧 … und ${baustellen.length - MAX_BAUSTELLEN} weitere Baustellen`] : []),
  ...(!meldungen.length && geprueft ? ['✅ Keine Verkehrsmeldungen auf der Route'] : []),
  ...hinweise.map(h => `ℹ️ ${h}`)
].join('\n');

return [{
  json: {
    ...basis,
    dauer_mit_verkehr_min: dauer,
    verkehr: { stand, autobahnen, verzoegerung_min: verzoegerung, hochrechnung_min: hochgerechnet, unbekannt, geprueft, meldungen, hinweise },
    text: verkehrText + '\n\n' + basis.text
  }
}];

},

"Wetter": async function ($input, $) {
// Wetter entlang der Route, jeweils zur voraussichtlichen Durchfahrtszeit (Quelle: Open-Meteo)
// ---------- Einstellungen ----------
const PAUSEN        = [0, 4000, 10000];   // ms   - Wartezeit vor jedem Versuch
const BOEEN         = [50, 65, 90];       // km/h - Grenzen für Risiko 1, 2, 3
const REGEN_STARK   = 2.5;                // mm/h - ab hier Risiko 1
const STARKREGEN    = 10;                 // mm/h - ab hier Risiko 2
const SICHT_NEBEL   = 1000;               // m
const SICHT_KRITISCH = 200;               // m
const AUSSERGEWOEHNLICH = 2;              // ab diesem Risiko erscheint ein Ereignis im Text
const ORT_ABSTAND   = { city: 5000, town: 3000, village: 1500 };   // m - so nah führt die Route am Ortskern vorbei

const basis = $input.first().json;
let raw = $('HTTP Request_Coordinaten').first().json;
if (typeof raw.data === 'string') raw = JSON.parse(raw.data);
const feature = raw.features[0];
const coords = feature.geometry.coordinates;                 // [lon, lat]

// ---------- Fahrzeit bis zu jeder Position (aus den ORS-Etappen) ----------
const rad = x => x * Math.PI / 180;
const meter = (a, b) => Math.hypot(rad(b[0] - a[0]) * Math.cos(rad((a[1] + b[1]) / 2)), rad(b[1] - a[1])) * 6371000;
const cum = [0];
for (let i = 1; i < coords.length; i++) cum.push(cum[i - 1] + meter(coords[i - 1], coords[i]));
const gesamt = cum[cum.length - 1] || 1;
const etappen = [];
let t = 0;
for (const s of (feature.properties.segments || []).flatMap(x => x.steps || [])) {
  etappen.push({ von: cum[s.way_points[0]], bis: cum[s.way_points[1]], t, dauer: s.duration });
  t += s.duration;
}
const faktor = basis.dauer_min ? (basis.dauer_mit_verkehr_min || basis.dauer_min) / basis.dauer_min : 1;
function sekundenBis(km) {
  const d = Math.min(gesamt, km * 1000 / (basis.distanz_km * 1000 || gesamt) * gesamt);
  const e = etappen.find(x => d <= x.bis) || etappen[etappen.length - 1];
  const ohneStau = !e ? basis.dauer_min * 60 * d / gesamt
    : e.t + (e.bis > e.von ? e.dauer * Math.min(1, (d - e.von) / (e.bis - e.von)) : 0);
  return ohneStau * faktor;
}

const abfahrt = basis.abfahrt_unix || Math.floor(Date.now() / 1000);       // Wunschzeit der Webseite, sonst jetzt
const punkte = (basis.abschnitte || []).map(a => ({
  km: a.km_ab_start, lat: a.position.lat, lon: a.position.lon, zeit: abfahrt + Math.round(sekundenBis(a.km_ab_start))
}));

// ---------- Abrufen: ein Request für alle Punkte ----------
const viertel = Math.ceil((punkte.length ? punkte[punkte.length - 1].zeit - abfahrt : 0) / 900) + 4;
const lokal = s => new Date(Math.floor(s / 900) * 900000).toLocaleString('sv-SE', { timeZone: 'Europe/Berlin' }).slice(0, 16).replace(' ', 'T');
const url = 'https://api.open-meteo.com/v1/forecast'
  + `?latitude=${punkte.map(p => p.lat.toFixed(3)).join(',')}&longitude=${punkte.map(p => p.lon.toFixed(3)).join(',')}`
  + '&minutely_15=temperature_2m,precipitation,snowfall,weather_code,wind_gusts_10m,visibility'
  + '&hourly=soil_temperature_0cm'
  + (basis.abfahrt_unix
    ? `&start_minutely_15=${lokal(abfahrt - 21600)}&end_minutely_15=${lokal(abfahrt + viertel * 900)}&start_hour=${lokal(abfahrt - 3600)}&end_hour=${lokal(abfahrt + viertel * 900 + 3600)}`
    : `&past_minutely_15=24&forecast_minutely_15=${viertel}&past_hours=1&forecast_hours=${Math.ceil(viertel / 4) + 2}`)
  + '&timeformat=unixtime&timezone=Europe%2FBerlin';
let orte = null, fehler = punkte.length ? null : 'keine Routenpunkte';
for (const pause of punkte.length ? PAUSEN : []) {
  if (pause) await new Promise(ok => setTimeout(ok, pause));
  try {
    const res = await this.helpers.httpRequest({ url, json: true, timeout: 15000 });
    const liste = Array.isArray(res) ? res : [res];
    if (liste.length !== punkte.length || !liste.every(o => o?.minutely_15?.time?.length)) throw new Error('unerwartete Antwort');
    // Veraltete Daten nicht verwenden: jede Durchfahrtszeit muss abgedeckt sein
    if (!liste.every((o, i) => o.minutely_15.time[0] <= punkte[i].zeit && o.minutely_15.time[o.minutely_15.time.length - 1] >= punkte[i].zeit)) {
      throw new Error('Vorhersage deckt die Fahrzeit nicht ab');
    }
    orte = liste; fehler = null;
    break;
  } catch (err) { fehler = String(err.message || err); }
}

// ---------- Auswerten ----------
function zustand(code, sicht, regen) {
  if (code >= 95) return ['⛈️', 'Gewitter'];
  if ([56, 57, 66, 67].includes(code)) return ['🧊', 'gefrierender Regen'];
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return ['🌨️', 'Schnee'];
  // Die Vorhersage meldet teils Regen, obwohl rechnerisch nichts fällt
  if (regen === 0 && ((code >= 51 && code <= 55) || [61, 63, 65, 80, 81, 82].includes(code))) return ['☁️', 'bedeckt, Regen möglich'];
  if ([63, 65, 81, 82].includes(code)) return ['🌧️', 'Regen'];
  if (code === 61 || code === 80) return ['🌦️', 'leichter Regen'];
  if (code >= 51 && code <= 55) return ['🌦️', 'Nieselregen'];
  if (code === 45 || code === 48 || (sicht != null && sicht < SICHT_NEBEL)) return ['🌫️', 'Nebel'];
  if (code === 3) return ['☁️', 'bedeckt'];
  if (code === 2) return ['⛅', 'wolkig'];
  return ['☀️', 'überwiegend klar'];
}
const uhr = s => new Date(s * 1000).toLocaleTimeString('de-DE', { timeZone: 'Europe/Berlin', hour: '2-digit', minute: '2-digit' });

const wetterPunkte = (orte || []).map((o, i) => {
  const p = punkte[i], m = o.minutely_15, h = o.hourly || {};
  // Der Niederschlag gilt für die 15 min VOR dem Zeitstempel, daher der erste Stempel ab Durchfahrt
  const k = m.time.findIndex(z => z >= p.zeit);
  const temp = m.temperature_2m[k], code = m.weather_code[k], sicht = m.visibility?.[k] ?? null;
  const regen = Math.round((m.precipitation[k] || 0) * 4 * 10) / 10, schnee = Math.round((m.snowfall[k] || 0) * 4 * 10) / 10;
  const boeen = Math.round(m.wind_gusts_10m[k] || 0);
  let boden = null, min = Infinity;
  (h.time || []).forEach((z, j) => { if (Math.abs(z - p.zeit) < min) { min = Math.abs(z - p.zeit); boden = h.soil_temperature_0cm?.[j] ?? null; } });
  const nass = m.precipitation.slice(Math.max(0, k - 24), k + 1).reduce((s, x) => s + (x || 0), 0) >= 0.1;

  const warnungen = [];                                     // [Risiko, Text]
  const [icon, text] = zustand(code, sicht, regen);
  if (text === 'gefrierender Regen') warnungen.push([3, 'Glatteis durch gefrierenden Regen']);
  else if (schnee > 0 && temp <= 1) warnungen.push([schnee >= 2 ? 3 : 2, 'Schneeglätte möglich']);
  else if ((boden ?? temp) <= 0 && nass) warnungen.push([2, 'Glätte durch überfrierende Nässe möglich']);
  if (code >= 96) warnungen.push([3, 'Gewitter mit Hagel']); else if (code === 95) warnungen.push([2, 'Gewitter']);
  if (boeen >= BOEEN[2]) warnungen.push([3, 'schwere Sturmböen']);
  else if (boeen >= BOEEN[1]) warnungen.push([2, 'Sturmböen']);
  else if (boeen >= BOEEN[0]) warnungen.push([1, 'Windböen']);
  if (schnee === 0 && regen >= STARKREGEN) warnungen.push([2, 'Starkregen, Aquaplaning möglich']);
  else if (schnee === 0 && regen >= REGEN_STARK) warnungen.push([1, 'kräftiger Regen']);
  if (sicht != null && sicht < SICHT_KRITISCH) warnungen.push([2, 'sehr dichter Nebel']);
  else if (sicht != null && sicht < SICHT_NEBEL) warnungen.push([1, 'eingeschränkte Sicht']);

  return {
    km: p.km, uhrzeit: uhr(p.zeit), icon, zustand: text, temperatur_c: temp, boden_c: boden,
    niederschlag_mm_h: regen, schnee_cm_h: schnee, boeen_kmh: boeen, sicht_m: sicht,
    risiko: Math.max(0, ...warnungen.map(w => w[0])), warnungen: warnungen.map(([stufe, text]) => ({ stufe, text }))
  };
});

// ---------- Orte, an denen die Route vorbeiführt, mit Uhrzeit und Wetter (für die aufklappbare Liste) ----------
const adressen = $('Start/Ziel').first().json.adressen;
const gleicherOrt = adressen.start.ort === adressen.ziel.ort;      // dann mit Straße unterscheiden
const startName = gleicherOrt ? adressen.start.strasse : adressen.start.ort, zielName = gleicherOrt ? adressen.ziel.strasse : adressen.ziel.ort;

function aufRoute(o) {
  const p = [o.lon, o.lat];
  let abstand = Infinity, d = 0;
  coords.forEach((c, i) => {
    if (!i) return;
    const a = coords[i - 1], k = Math.cos(rad(p[1]));
    const dx = (c[0] - a[0]) * k, dy = c[1] - a[1], px = (p[0] - a[0]) * k, py = p[1] - a[1], l2 = dx * dx + dy * dy;
    const f = l2 ? Math.max(0, Math.min(1, (px * dx + py * dy) / l2)) : 0;
    const m = rad(Math.hypot(px - f * dx, py - f * dy)) * 6371000;
    if (m < abstand) { abstand = m; d = cum[i - 1] + f * (cum[i] - cum[i - 1]); }
  });
  return { abstand, km: Math.round(d / gesamt * (basis.distanz_km || gesamt / 1000) * 10) / 10 };
}
const naechster = km => wetterPunkte.reduce((a, b) => Math.abs(b.km - km) < Math.abs(a.km - km) ? b : a);
const gesehen = new Set([startName, zielName, adressen.start.ort, adressen.ziel.ort].map(n => n.toLowerCase()));
const orteUnterwegs = !wetterPunkte.length ? [] : (basis.abschnitte || []).flatMap(a => a.orte || [])
  .map(o => ({ ...o, ...aufRoute(o) }))
  .filter(o => o.abstand <= (ORT_ABSTAND[o.art] || 0))
  .sort((a, b) => a.km - b.km)
  .filter(o => !gesehen.has(o.name.toLowerCase()) && gesehen.add(o.name.toLowerCase()))
  .map(o => {
    const w = naechster(o.km);
    return { name: o.name, art: o.art, km: o.km, uhrzeit: uhr(abfahrt + sekundenBis(o.km)),
      wetter: { icon: w.icon, zustand: w.zustand, temperatur_c: w.temperatur_c, risiko: w.risiko, warnungen: w.warnungen.map(x => x.text) } };
  });

// ---------- Ereignisse: gleiche Warnungen an aufeinanderfolgenden Punkten zusammenfassen ----------
const rang = { city: 0, town: 1, village: 2 };
function ortBei(km) {
  if (km === wetterPunkte[0].km) return startName;
  if (km === wetterPunkte[wetterPunkte.length - 1].km) return zielName;
  const nah = orteUnterwegs.filter(o => Math.abs(o.km - km) <= 7.5)
    .sort((a, b) => rang[a.art] - rang[b.art] || Math.abs(a.km - km) - Math.abs(b.km - km))[0];
  return nah ? nah.name : `km ${km}`;
}
const ereignisse = [];
wetterPunkte.forEach((p, i) => p.warnungen.forEach(({ stufe, text }) => {
  const e = ereignisse.find(x => x.text === text && x.i === i - 1);
  if (e) Object.assign(e, { i, km_bis: p.km, bis: ortBei(p.km), uhrzeit_bis: p.uhrzeit, stufe: Math.max(e.stufe, stufe) });
  else ereignisse.push({ i, text, stufe, km_von: p.km, km_bis: p.km, von: ortBei(p.km), bis: ortBei(p.km), uhrzeit_von: p.uhrzeit, uhrzeit_bis: p.uhrzeit });
}));
ereignisse.forEach(e => delete e.i);

// ---------- Text ----------
const grad = t => `${Math.round(t) || 0} °C`;
const zeile = (icon, name, p) => `${icon} ${name} (${p.uhrzeit}): ${p.icon} ${p.zustand}, ${grad(p.temperatur_c)}`;
const start = wetterPunkte[0] || null, ziel = wetterPunkte[wetterPunkte.length - 1] || null;
const wichtig = ereignisse.filter(e => e.stufe >= AUSSERGEWOEHNLICH);
const text = fehler ? 'ℹ️ Wetterdaten aktuell nicht verfügbar' : [
  '🌡️ Wetter',
  zeile('🏠', startName, start),
  ...wichtig.map(e => `⚠️ ${e.von === e.bis ? `Bei ${e.von}` : `${e.von} bis ${e.bis}`} ` +
    `(${e.uhrzeit_von === e.uhrzeit_bis ? e.uhrzeit_von : `${e.uhrzeit_von}–${e.uhrzeit_bis}`}): ${e.text}`),
  ...(wichtig.length ? [] : ['✅ Unterwegs nichts Außergewöhnliches']),
  zeile('🏁', zielName, ziel)
].join('\n');

// Wetter hinter den Verkehrsblock setzen und in der Streckenübersicht rechts ergänzen
const [verkehr, ...rest] = String(basis.text || '').split('\n\n');
const uebersicht = rest.map(block => block.split('\n').map(z => {
  const p = wetterPunkte.find(x => z.startsWith(`📍 km ${x.km} (`));
  return p ? `${z} · ${p.icon} ${grad(p.temperatur_c)}` : z;
}).join('\n'));

return [{ json: {
  ...basis,
  wetter: {
    abfahrt: uhr(abfahrt), risiko: fehler ? null : Math.max(0, ...wetterPunkte.map(p => p.risiko)),
    start: start && { name: startName, ...start }, ziel: ziel && { name: zielName, ...ziel },
    ereignisse, orte: orteUnterwegs, punkte: wetterPunkte, fehler
  },
  text: [verkehr, text, ...uebersicht].filter(Boolean).join('\n\n')
} }];

},

"Tankbereich wählen": async function ($input, $) {
// Wählt höchstens EINEN Umkreis pro Lauf: Tankerkönig erlaubt nur eine Anfrage pro Minute und 25 km Radius
const KORRIDOR_KM  = 5;      // Tankstellen bis zu diesem Abstand von der Route
const MAX_RADIUS   = 25;     // km, Grenze der API
const ABSTAND_S    = 300;    // s, Mindestabstand zwischen zwei Anfragen
const FRISCH_S     = 300;    // s, jüngere Daten werden nicht erneut abgefragt

// ---------- Stehen Start und Ziel sicher fest? Vorher keine Anfrage und keine Preise ----------
const eingabe = $('Eingabe').first().json;
let sperre = null;
if (eingabe.strecke_bestaetigt !== true) sperre = 'Spritpreise erscheinen, sobald Start und Ziel bestätigt sind';
else {
  const { start, ziel } = $('Start/Ziel').first().json.adressen;
  const unsicher = !start.sicher ? ['Start', start] : !ziel.sicher ? ['Ziel', ziel] : null;
  if (unsicher) sperre = `Keine Spritpreise: ${unsicher[0]} nicht eindeutig (${unsicher[1].grund})`;
}

const speicher = $input.first().json;
const sorte = String(speicher.config?.fuel_type || 'E10').toLowerCase().replace(/[^a-z0-9]/g, '');
const verbrenner = ['e5', 'e10', 'diesel'].includes(sorte);
const bereiche = speicher.bereiche || [];
let raw = $('HTTP Request_Coordinaten').first().json;
if (typeof raw.data === 'string') raw = JSON.parse(raw.data);
const coords = raw.features[0].geometry.coordinates;
const rad = x => x * Math.PI / 180;
const km = (aLat, aLon, bLat, bLon) => Math.hypot(rad(bLon - aLon) * Math.cos(rad((aLat + bLat) / 2)), rad(bLat - aLat)) * 6371;

// Route in Schritte von höchstens 1 km teilen
const punkte = [coords[0]];
for (let i = 1; i < coords.length; i++) {
  const a = coords[i - 1], b = coords[i], n = Math.ceil(km(a[1], a[0], b[1], b[0]));
  for (let k = 1; k <= n; k++) punkte.push([a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n]);
}
const abgedeckt = (p, liste) => liste.some(b => km(p[1], p[0], Number(b.lat), Number(b.lng)) <= Number(b.rad) - KORRIDOR_KM + 0.01);

// Zuerst Lücken füllen, danach ältere Bereiche auffrischen
let i = punkte.findIndex(p => !abgedeckt(p, bereiche));
if (i < 0) { const frisch = bereiche.filter(b => b.alter_s < FRISCH_S); i = punkte.findIndex(p => !abgedeckt(p, frisch)); }

let umkreis = null;
if (i >= 0) {
  let lo = [...punkte[i]], hi = [...punkte[i]];
  for (let j = i; j < punkte.length; j++) {
    const p = punkte[j];
    const l = [Math.min(lo[0], p[0]), Math.min(lo[1], p[1])], h = [Math.max(hi[0], p[0]), Math.max(hi[1], p[1])];
    const lng = (l[0] + h[0]) / 2, lat = (l[1] + h[1]) / 2;
    const r = Math.max(...punkte.slice(i, j + 1).map(q => km(lat, lng, q[1], q[0])));
    if (r + KORRIDOR_KM > MAX_RADIUS) break;
    lo = l; hi = h;
    umkreis = { lat: +lat.toFixed(5), lng: +lng.toFixed(5), rad: Math.min(MAX_RADIUS, Math.ceil((r + KORRIDOR_KM) * 10) / 10) };
  }
}
const warten = speicher.letzte_anfrage_s == null ? 0 : Math.max(0, ABSTAND_S - speicher.letzte_anfrage_s);
const dbFehler = speicher.error ? String(speicher.error.message || speicher.error) : null;
// Ohne Datenbank ist der Mindestabstand nicht prüfbar, dann lieber nicht anfragen
return [{ json: { sperre, abrufen: !sperre && verbrenner && !!umkreis && warten === 0 && !dbFehler, umkreis, warten_s: umkreis ? warten : 0, dbFehler } }];
},

"Günstig tanken": async function ($input, $) {
// Günstig tanken entlang der Route: Preis plus Kosten des Umwegs (Preise: Tankerkönig, CC BY 4.0)
const KORRIDOR_KM    = 5;      // km, Tankstellen bis zu diesem Abstand von der Route
const UMWEG_FAKTOR   = 1.3;    // Straße ist länger als Luftlinie
const AM_WEG_KM      = 0.15;   // bis hier zählt eine Tankstelle als direkt am Weg
const ANZAHL         = 3;      // Empfehlungen im Text

const basis = $('Wetter').first().json;
const speicher = $('Preisspeicher lesen').first().json;
const plan = $('Tankbereich wählen').first().json;
// Telegram erlaubt 4096 Zeichen pro Nachricht: zuerst Ausfahrten, dann Orte, dann die Übersicht, zuletzt Raststätten kürzen
const MAX_ZEICHEN = 4000;
function kuerzen(text) {
  const ohne = (t, zeichen) => t.split('\n').filter(z => !z.startsWith(`   ${zeichen}`)).join('\n');
  let t = text;
  if (t.length > MAX_ZEICHEN) t = ohne(t, '🚪');
  if (t.length > MAX_ZEICHEN) t = ohne(t, '🏘️');
  if (t.length > MAX_ZEICHEN) t = t.split('\n\n').filter(b => !b.startsWith('📍 km')).join('\n\n');
  if (t.length > MAX_ZEICHEN) {
    const b = t.split('\n\n'), i = b.findIndex(x => x.startsWith('🅿️')), rest = i < 0 ? [] : b[i].split('\n');
    let weg = 0;
    while (rest.length > 6 && b.join('\n\n').length > MAX_ZEICHEN - 40) { rest.pop(); weg++; b[i] = [...rest, `… und ${weg} weitere`].join('\n'); }
    t = b.join('\n\n');
  }
  return t.length > MAX_ZEICHEN ? t.slice(0, MAX_ZEICHEN - 1) + '…' : t;
}

// Strecke noch nicht bestätigt: nur ein Hinweis, auch keine zwischengespeicherten Preise
if (plan.sperre) {
  const b = String(basis.text || '').split('\n\n');
  b.splice(2, 0, `⛽ ${plan.sperre}`);
  return [{ json: { ...basis, sprit: { bestaetigt: false, hinweis: plan.sperre }, text: kuerzen(b.join('\n\n')), text_lang: b.join('\n\n'), speichern: null } }];
}
let raw = $('HTTP Request_Coordinaten').first().json;
if (typeof raw.data === 'string') raw = JSON.parse(raw.data);
const coords = raw.features[0].geometry.coordinates;

// ---------- Antwort und Zwischenspeicher ----------
let fehler = plan.dbFehler ? 'Datenbank nicht erreichbar' : null, neu = null;
if (plan.abrufen) {
  const a = $input.first().json;
  if (a.ok === true && Array.isArray(a.stations)) {
    neu = { ...plan.umkreis, alter_s: 0, stations: a.stations.map(({ id, name, brand, street, houseNumber, postCode, place, lat, lng, e5, e10, diesel, isOpen }) =>
      ({ id, name, brand, street, houseNumber, postCode, place, lat, lng, e5, e10, diesel, isOpen })) };
  } else {
    const e = a.error;
    fehler = String(a.message || (typeof e === 'string' ? e : e?.message) || 'unerwartete Antwort').replace(/apikey=[^&\s"]*/gi, 'apikey=***').slice(0, 300);
  }
}
const bereiche = [...(neu ? [neu] : []), ...(speicher.bereiche || [])].sort((a, b) => a.alter_s - b.alter_s);

// ---------- Fahrzeug ----------
const cfg = speicher.config || {};
const sorteText = cfg.fuel_type || 'E10', sorte = sorteText.toLowerCase().replace(/[^a-z0-9]/g, '');
const verbrauch = parseFloat(cfg.consumption_l_per_100km) || 7, liter = parseFloat(cfg.tank_liters) || 40;
const verbrenner = ['e5', 'e10', 'diesel'].includes(sorte);

// ---------- Abstand zur Route ----------
const rad = x => x * Math.PI / 180;
const cum = [0];
for (let i = 1; i < coords.length; i++) {
  const a = coords[i - 1], b = coords[i];
  cum.push(cum[i - 1] + Math.hypot(rad(b[0] - a[0]) * Math.cos(rad((a[1] + b[1]) / 2)), rad(b[1] - a[1])) * 6371);
}
const skala = basis.distanz_km && cum[cum.length - 1] ? basis.distanz_km / cum[cum.length - 1] : 1;
function lage(lon, lat) {
  const k = Math.cos(rad(lat));
  let abstand = Infinity, d = 0;
  for (let i = 1; i < coords.length; i++) {
    const a = coords[i - 1], dx = (coords[i][0] - a[0]) * k, dy = coords[i][1] - a[1], px = (lon - a[0]) * k, py = lat - a[1], l2 = dx * dx + dy * dy;
    const t = l2 ? Math.max(0, Math.min(1, (px * dx + py * dy) / l2)) : 0;
    const m = rad(Math.hypot(px - t * dx, py - t * dy)) * 6371;
    if (m < abstand) { abstand = m; d = cum[i - 1] + t * (cum[i] - cum[i - 1]); }
  }
  return { abstand_km: Math.round(abstand * 100) / 100, km: Math.round(d * skala * 10) / 10 };
}
const schoen = s => String(s || '').trim().replace(/\s+/g, ' ').replace(/[\p{L}]+/gu, w => w.length > 3 && w === w.toUpperCase() ? w[0] + w.slice(1).toLowerCase() : w);

// ---------- Tankstellen im Korridor, jede nur einmal und mit dem neuesten Preis ----------
const gesehen = new Set(), tankstellen = [];
for (const b of bereiche) for (const s of b.stations || []) {
  const adresse = `${s.brand}|${s.street}|${s.houseNumber}|${s.postCode}`.toLowerCase().replace(/\s+/g, '');
  if (gesehen.has(s.id) || gesehen.has(adresse)) continue;
  gesehen.add(s.id); gesehen.add(adresse);
  const l = lage(s.lng, s.lat);
  if (l.abstand_km > KORRIDOR_KM) continue;
  tankstellen.push({ id: s.id, marke: schoen(s.brand) || schoen(s.name), name: (s.name || '').trim(),
    adresse: `${schoen(s.street)} ${s.houseNumber || ''}`.trim(), ort: schoen(s.place), lat: s.lat, lng: s.lng, ...l,
    e5: Number(s.e5) || null, e10: Number(s.e10) || null, diesel: Number(s.diesel) || null, offen: s.isOpen === true, alter_s: b.alter_s });
}

// ---------- Bewerten: Tankfüllung plus Sprit für den Umweg ----------
const auswahl = verbrenner ? tankstellen.filter(t => t.offen && t[sorte]) : [];
const schnitt = auswahl.length ? auswahl.reduce((s, t) => s + t[sorte], 0) / auswahl.length : null;
for (const t of auswahl) {
  t.umweg_km = t.abstand_km <= AM_WEG_KM ? 0 : Math.round(t.abstand_km * 2 * UMWEG_FAKTOR * 10) / 10;
  t.ersparnis_eur = Math.round((schnitt * liter - t[sorte] * (liter + t.umweg_km * verbrauch / 100)) * 100) / 100;
}
auswahl.sort((a, b) => b.ersparnis_eur - a.ersparnis_eur || a.km - b.km);
const empfehlungen = auswahl.slice(0, ANZAHL);

// ---------- Welcher Teil der Route ist geprüft? ----------
const deckt = c => bereiche.some(b => Math.hypot(rad(c[0] - Number(b.lng)) * Math.cos(rad((c[1] + Number(b.lat)) / 2)), rad(c[1] - Number(b.lat))) * 6371 <= Number(b.rad) - KORRIDOR_KM + 0.3);
let teile = [];
coords.forEach((c, i) => {
  if (!deckt(c)) return;
  const l = teile[teile.length - 1], d = Math.round(cum[i] * skala);
  if (l && l.i === i - 1) { l.i = i; l.bis = d; } else teile.push({ i, von: d, bis: d });
});
teile = teile.map(({ von, bis }) => ({ von, bis }));
const ganz = teile.length === 1 && teile[0].von === 0 && teile[0].bis >= Math.round(basis.distanz_km || 0) - 1;

// ---------- Text ----------
const eur = (x, n) => x.toFixed(n).replace('.', ',');
const aeltestes = Math.max(0, ...empfehlungen.map(t => t.alter_s));
const uhr = s => new Date(Date.now() - s * 1000).toLocaleTimeString('de-DE', { timeZone: 'Europe/Berlin', hour: '2-digit', minute: '2-digit' });
const zeilen = [];
if (!verbrenner) zeilen.push(`⛽ Für „${sorteText}“ gibt es keine Spritpreise`);
else {
  zeilen.push(`⛽ Günstig tanken (${sorteText}, ${liter} l)`);
  empfehlungen.forEach((t, i) => zeilen.push(`${i + 1}. ${eur(t[sorte], 3)} € ${t.marke}, ${[t.adresse, t.ort].filter(Boolean).join(', ')} – km ${t.km}, ` +
    (t.umweg_km ? `ca. ${eur(t.umweg_km, 1)} km Umweg` : 'direkt am Weg') + (t.ersparnis_eur > 0 ? `, ${eur(t.ersparnis_eur, 2)} € billiger als im Durchschnitt` : '')));
  if (empfehlungen.length) zeilen.push(`Durchschnitt ${eur(schnitt, 3)} € bei ${auswahl.length} geöffneten Tankstellen bis ${KORRIDOR_KM} km neben der Route, Stand ${uhr(aeltestes)}`);
  else if (bereiche.length) zeilen.push('Keine geöffnete Tankstelle mit Preis gefunden');
  if (bereiche.length && !ganz) zeilen.push(`ℹ️ Bisher geprüft: ${teile.map(t => `km ${t.von}–${t.bis}`).join(', ')} von ${Math.round(basis.distanz_km)}. Der nächste Lauf nach 5 Minuten ergänzt weitere Preise.`);
  if (fehler) zeilen.push(`ℹ️ Preise nicht abrufbar: ${fehler}`);
  else if (!bereiche.length) zeilen.push(`ℹ️ Preise erst ab ${uhr(-plan.warten_s)} Uhr abrufbar (höchstens eine Anfrage alle 5 Minuten)`);
  if (tankstellen.length) zeilen.push('Preise: tankerkoenig.de (CC BY 4.0)');
}
// Hinter Verkehr und Wetter einsetzen
const bloecke = String(basis.text || '').split('\n\n');
bloecke.splice(2, 0, zeilen.join('\n'));

// ---------- Für die Datenbank: nur der frische Abruf, dauerhaft nur Tankstellen im Korridor ----------
const frisch = new Set((neu?.stations || []).map(s => s.id));
const speichern = !plan.abrufen ? null : {
  bereich: { ...plan.umkreis, stations: neu ? neu.stations : null }, fehler: fehler || '',
  tankstellen: tankstellen.filter(t => frisch.has(t.id)).map(t => ({ station_id: t.id, station_name: t.name, brand: t.marke, place: t.ort, latitude: t.lat, longitude: t.lng })),
  preise: tankstellen.filter(t => frisch.has(t.id)).flatMap(t => ['e5', 'e10', 'diesel'].filter(f => t[f]).map(f =>
    ({ station_id: t.id, fuel_type: f, price_eur: t.offen ? t[f] : null, is_open: t.offen })))
};
return [{ json: { ...basis,
  sprit: { bestaetigt: true, sorte: sorteText, liter, durchschnitt: schnitt && Math.round(schnitt * 1000) / 1000, empfehlungen, tankstellen, geprueft: teile, vollstaendig: ganz, warten_s: plan.warten_s, fehler, quelle: 'tankerkoenig.de, CC BY 4.0' },
  text: kuerzen(bloecke.join('\n\n')), text_lang: bloecke.join('\n\n'), speichern } }];
},

};
