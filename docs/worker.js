// Rechnet im Hintergrund, damit die Seite bedienbar bleibt. Nutzt denselben Code wie die n8n-Nodes.
import { nodes } from './nodes.js?v=3a49e704';

const out = {};
const melde = (schritt, daten) => postMessage({ schritt, daten });

const wetterSpeicher = new Map();                                     // gleiche Wetterabfrage nicht zweimal senden
async function http({ url, method = 'GET', headers = {}, body, timeout = 20000 }) {
  // Straßennummern liefert schon OSRM, diese Abfrage an Overpass entfällt
  if (body && decodeURIComponent(body).includes('way["highway"~"^(motorway|trunk|primary|secondary)$"]')) return { elements: [] };
  if (wetterSpeicher.has(url)) return wetterSpeicher.get(url);
  const { 'User-Agent': _, ...kopf } = headers;                       // setzt der Browser selbst
  const r = await fetch(url, { method, headers: kopf, body, signal: AbortSignal.timeout(timeout) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const daten = await r.json();
  if (url.startsWith('https://api.open-meteo.com/')) wetterSpeicher.set(url, daten);
  return daten;
}
async function node(name, items) {
  const $ = n => ({ first: () => out[n][0] });
  out[name] = await nodes[name].call({ helpers: { httpRequest: http } }, { first: () => items[0], all: () => items }, $);
  return out[name];
}

// ---------- Adresssuche mit Photon, umgeformt in das Format der n8n-Nodes ----------
// Freie Eingabe ist nur eindeutig, wenn Postleitzahl oder Ort dabeisteht. "Hauptstraße 5" gibt es überall.
const worte = s => String(s || '').toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss').split(/[^a-z0-9]+/).filter(w => w.length >= 3);
function eindeutig(text, p) {
  const t = worte(text), name = worte(p.name);
  return /\b\d{5}\b/.test(text) || [p.city, p.district, p.locality].flatMap(worte).some(w => t.includes(w))
    || (p.type !== 'street' && !p.city && name.some(w => t.includes(w)))                  // der Ort selbst
    || (p.type === 'house' && name.length > 1 && name.every(w => t.includes(w)));         // z. B. "Flughafen München"
}
async function suche(text, gewaehlt) {
  const f = gewaehlt || await finde(text);                            // ausgewählter Vorschlag: genau dieser Punkt
  if (!f) return { json: { features: [] } };
  const p = f.properties, istOrt = ['city', 'district', 'locality', 'county'].includes(p.type);
  const name = gewaehlt?.titel || (p.street && p.housenumber ? `${p.street} ${p.housenumber}` : p.name || p.street);
  const ort = p.city || (istOrt ? p.name : p.county) || p.name;
  return { json: { features: [{ geometry: f.geometry, properties: {
    label: [...new Set([name, ort].filter(Boolean))].join(', '), name, locality: ort, county: p.county, borough: p.district, neighbourhood: p.name,
    postalcode: istOrt ? null : p.postcode, layer: istOrt ? 'locality' : 'address', match_type: gewaehlt || eindeutig(text, p) ? 'exact' : 'fallback', confidence: 1
  } }] } };
}
async function finde(text) {
  const q = new URLSearchParams({ q: text, limit: 5, lang: 'de', bbox: '5.8,47.2,15.1,55.1' });
  const antwort = await http({ url: `https://photon.komoot.io/api/?${q}` });
  const treffer = (antwort.features || []).filter(x => x.properties.countrycode === 'DE'), t = text.trim().toLowerCase();
  // "91058 Erlangen" oder "Erlangen" meint den Ort, nicht das Autobahnkreuz oder den Bahnhof dort
  const ort = treffer.find(({ properties: p }) => p.osm_key === 'place' && (/^\d{5}\s+\D+$/.test(t) ? p.type === 'city' || p.osm_value === 'postcode' : p.type === 'city' && p.name?.toLowerCase() === t));
  return ort || treffer[0];
}

// ---------- Route mit OSRM, umgeformt in das Format von OpenRouteService ----------
async function berechneRoute([a, b]) {
  const r = await http({ url: `https://router.project-osrm.org/route/v1/driving/${a};${b}?overview=full&geometries=geojson&annotations=duration&steps=true`, timeout: 30000 });
  if (r.code !== 'Ok' || !r.routes?.[0]) throw new Error('Keine Route gefunden');
  const { geometry: { coordinates: c }, distance, duration, legs } = r.routes[0];
  const zeit = [0];
  legs.flatMap(l => l.annotation.duration).forEach(s => zeit.push(zeit[zeit.length - 1] + s));
  // Linie auf 5 m genau vereinfachen, das spart bei langen Strecken viel Rechenzeit
  const kx = 111320 * Math.cos(c[0][1] * Math.PI / 180), P = c.map(p => [p[0] * kx, p[1] * 110574]);
  const behalten = new Set([0, c.length - 1]), stapel = [[0, c.length - 1]];
  while (stapel.length) {
    const [i, j] = stapel.pop(), dx = P[j][0] - P[i][0], dy = P[j][1] - P[i][1], l2 = dx * dx + dy * dy;
    let max = 0, mi = 0;
    for (let k = i + 1; k < j; k++) {
      const t = l2 ? Math.max(0, Math.min(1, ((P[k][0] - P[i][0]) * dx + (P[k][1] - P[i][1]) * dy) / l2)) : 0;
      const m = Math.hypot(P[k][0] - P[i][0] - t * dx, P[k][1] - P[i][1] - t * dy);
      if (m > max) { max = m; mi = k; }
    }
    if (max > 5) { behalten.add(mi); stapel.push([i, mi], [mi, j]); }
  }
  const idx = [...behalten].sort((x, y) => x - y);
  const steps = idx.slice(1).map((k, i) => ({ duration: (zeit[k] ?? duration) - (zeit[idx[i]] ?? 0), way_points: [i, i + 1] }));
  // Abschnitte alle 15 km mit den Autobahnen der Route, im Format des n8n-Nodes "Code in JavaScript1"
  const cum = [0];
  for (let i = 1; i < P.length; i++) cum.push(cum[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]));
  const gesamt = cum[cum.length - 1] || 1, abschnitte = [];
  for (let d = 0; ; d = Math.min(distance, d + 15000)) {
    const i = Math.max(0, cum.findIndex(x => x >= d / distance * gesamt));
    const k = d >= distance ? c.length - 1 : i;
    abschnitte.push({ km_ab_start: Math.round(d / 100) / 10, position: { lat: c[k][1], lon: c[k][0] }, strassen: [], orte: [] });
    if (d >= distance) break;
  }
  const refs = new Set(legs.flatMap(l => l.steps).filter(x => x.distance > 0).flatMap(x => (x.ref || '').split(/[;,]/)).map(x => x.trim()).filter(x => /^A\s?\d+/.test(x)));
  abschnitte[0].strassen = [...refs].map(ref => ({ ref, typ: 'Autobahn' }));
  out.basis = [{ json: { distanz_km: Math.round(distance / 100) / 10, dauer_min: Math.round(duration / 60), abschnitte, text: '' } }];
  return { json: { features: [{ geometry: { type: 'LineString', coordinates: idx.map(i => c[i]) }, properties: { summary: { distance, duration }, segments: [{ steps }] } }] } };
}

// ---------- Abfahrt und Wetter zur gewünschten Zeit ----------
let zeit = { art: 'jetzt' }, letztes = null, lauf = 0;                // zeit.art: jetzt, ab oder an; zeit.ms: Wunschzeit
async function wetter(verkehr = letztes?.verkehr, orteStand = letztes?.orteStand) {
  if (!verkehr) return;                                               // Route noch nicht so weit, die Zeit wird später benutzt
  letztes = { verkehr, orteStand };
  const nr = ++lauf, b = verkehr[0].json, jetzt = Date.now(), staumin = b.dauer_mit_verkehr_min || b.dauer_min;
  const abfahrt = min => zeit.art === 'an' ? zeit.ms - min * 60000 : zeit.art === 'ab' ? zeit.ms : jetzt;
  const aktuell = Math.abs(abfahrt(staumin) - jetzt) < 3600000;       // Staumeldungen gelten nur für jetzt
  const min = aktuell ? staumin : b.dauer_min, ab = abfahrt(min);
  melde('auto', { ab, an: ab + min * 60000, min, aktuell });
  const w = await node('Wetter', [{ json: { ...b, dauer_mit_verkehr_min: min, ...(zeit.art === 'jetzt' ? {} : { abfahrt_unix: Math.floor(ab / 1000) }) } }]);
  if (nr === lauf) melde('wetter', { ...w[0].json.wetter, orteStand });
}

// Verkehrslage neu abrufen, Route und Orte bleiben
async function neuerVerkehr() {
  if (!letztes) return;
  const [{ json: v }] = await node('Verkehrsmeldungen', out.basis);
  melde('verkehr', v.verkehr);
  await wetter([{ json: { ...v, abschnitte: letztes.verkehr[0].json.abschnitte } }], letztes.orteStand);
}

async function strecke({ start, ziel, startWahl, zielWahl }) {
  out.Eingabe = [{ json: { start, ziel, strecke_bestaetigt: false } }];
  melde('status', 'Adressen werden gesucht …');
  const gefunden = await Promise.all([suche(start, startWahl), suche(ziel, zielWahl)]);
  const [sz] = await node('Start/Ziel', gefunden);
  melde('adressen', sz.json.adressen);

  melde('status', 'Route wird berechnet …');
  out['HTTP Request_Coordinaten'] = [await berechneRoute(sz.json.body.coordinates)];
  const f = out['HTTP Request_Coordinaten'][0].json.features[0];
  melde('route', { linie: f.geometry.coordinates, km: f.properties.summary.distance / 1000, min: Math.round(f.properties.summary.duration / 60) });

  melde('status', 'Verkehr und Wetter werden geladen …');
  const orte = node('Code in JavaScript1', out['HTTP Request_Coordinaten']);
  const rast = node('Raststätten', out.basis).then(r => melde('raststaetten', { liste: r[0].json.raststaetten, fehler: r[0].json.raststaettenFehler, andere: r[0].json.zapfAndere }));
  const verkehr = await node('Verkehrsmeldungen', out.basis);
  melde('verkehr', verkehr[0].json.verkehr);
  await wetter(verkehr, 'laden');
  melde('bereit');                                                    // ab hier sind Spritpreise möglich
  melde('status', 'Orte und Raststätten werden geladen. Das kann bis zu einer Minute dauern, wenn OpenStreetMap ausgelastet ist.');

  const o = (await orte)[0].json;
  // Dörfer weglassen: Ortsliste und Wetterwarnungen nennen nur Städte
  const stand = letztes.verkehr[0].json;                              // der Verkehr kann inzwischen aktualisiert sein
  const mitOrten = [{ json: { ...stand, abschnitte: stand.abschnitte.map((a, n) => ({ ...a, orte: (o.abschnitte[n]?.orte || []).filter(x => x.art !== 'village') })) } }];
  await wetter(mitOrten, o.orteFehler ? 'fehler' : 'da');
  await rast;
  melde('fertig');
}

// Läuft nach "Strecke prüfen" automatisch (nur bei eindeutigem Start und Ziel) oder über "Preise laden"
async function tanken({ speicher, key, dienst }) {
  out.Eingabe[0].json.strecke_bestaetigt = true;
  out['Preisspeicher lesen'] = [{ json: speicher }];
  const plan = await node('Tankbereich wählen', out['Preisspeicher lesen']);
  let antwort = plan, geteilt = null;
  if (plan[0].json.abrufen && dienst) {
    const { umkreis } = plan[0].json;
    let a;
    try { a = await http({ url: `${dienst}/preise?${new URLSearchParams(umkreis)}` }); }
    catch { a = { ok: false, message: 'Der Preisdienst antwortet gerade nicht.' }; }
    if (!a.warten_s) melde('anfrage');                                // nur vertröstet: keine 5 Minuten Pause
    if (a.ok) {                                                       // Preise anderer Besucher können bis zu 5 Minuten alt sein
      geteilt = { ...umkreis, alter_s: a.alter_s, stations: a.stations };
      speicher.bereiche.unshift(geteilt); plan[0].json.abrufen = false;
    } else antwort = [{ json: a }];
  } else if (plan[0].json.abrufen) {
    melde('anfrage');                                                 // Zeitpunkt merken, auch wenn der Abruf scheitert
    const { lat, lng, rad } = plan[0].json.umkreis;
    const q = new URLSearchParams({ lat, lng, rad, type: 'all', apikey: key });
    try { antwort = [{ json: await http({ url: `https://creativecommons.tankerkoenig.de/json/list.php?${q}` }) }]; }
    catch (e) { antwort = [{ json: { error: { message: e.message } } }]; }
  }
  const [erg] = await node('Günstig tanken', antwort);
  melde('tanken', { sprit: erg.json.sprit, bereich: geteilt || erg.json.speichern?.bereich || null });
}

onmessage = async ({ data }) => {
  if (data.zeit) zeit = data.zeit;
  try { await (data.typ === 'strecke' ? strecke(data) : data.typ === 'zeit' ? wetter() : data.typ === 'verkehr' ? neuerVerkehr() : tanken(data)); }
  catch (e) {
    const netz = /HTTP \d|fetch|timed out|timeout|NetworkError/i.test(e.message);
    melde('fehler', { bei: data.typ, text: netz ? 'Ein Dienst antwortet gerade nicht. Bitte in ein paar Minuten noch einmal versuchen.' : e.message });
  }
};
