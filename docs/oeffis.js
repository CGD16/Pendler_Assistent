// Verbindungen mit Bahn und Bus über Transitous (https://transitous.org), eine Anfrage pro Strecke oder Wunschzeit
// Treibhausgase in g je Personenkilometer, Deutschland 2024: Umweltbundesamt, TREMOD 6.71B, mit Herstellung von Strom und Kraftstoff
const FERN = 26, FERNBUS = 30, NAH = 44, STADT = 42, BUS = 90;
const NACH_ART = { HIGHSPEED_RAIL: FERN, LONG_DISTANCE: FERN, NIGHT_RAIL: FERN, COACH: FERNBUS, REGIONAL_RAIL: NAH, REGIONAL_FAST_RAIL: NAH, SUBURBAN: NAH, RAIL: NAH, TRAM: STADT, SUBWAY: STADT, BUS };
const ICON = { TRAM: '🚊', SUBWAY: '🚇', BUS: '🚌', COACH: '🚌', FERRY: '⛴️' };

// Weg aus der kodierten Linie (Google-Polyline)
function kilometer({ points = '', precision = 6 } = {}) {
  let i = 0, lat = 0, lng = 0, vor = null, km = 0;
  const naechste = () => { let b, s = 0, r = 0; do { b = points.charCodeAt(i++) - 63; r |= (b & 31) << s; s += 5; } while (b >= 32); return r & 1 ? ~(r >> 1) : r >> 1; };
  while (i < points.length) {
    lat += naechste(); lng += naechste();
    const p = [lat / 10 ** precision * Math.PI / 180, lng / 10 ** precision * Math.PI / 180];
    if (vor) km += Math.hypot(p[0] - vor[0], (p[1] - vor[1]) * Math.cos((p[0] + vor[0]) / 2)) * 6371;
    vor = p;
  }
  return km;
}
// Die Verbünde benennen Haltestellen uneinheitlich, in Stuttgart heißt der Bahnhof nur "Hauptbahnhof".
// Die Kennung (z. B. de:08111:6115) enthält den amtlichen Kreisschlüssel. Bei kreisfreien Städten steht damit die Stadt fest.
const STAEDTE = new Map(`
  01001:Flensburg|01002:Kiel|01003:Lübeck|01004:Neumünster|02000:Hamburg|03101:Braunschweig|03102:Salzgitter|03103:Wolfsburg|03401:Delmenhorst|
  03402:Emden|03403:Oldenburg|03404:Osnabrück|03405:Wilhelmshaven|04011:Bremen|04012:Bremerhaven|05111:Düsseldorf|05112:Duisburg|05113:Essen|
  05114:Krefeld|05116:Mönchengladbach|05117:Mülheim an der Ruhr|05119:Oberhausen|05120:Remscheid|05122:Solingen|05124:Wuppertal|05314:Bonn|05315:Köln|
  05316:Leverkusen|05512:Bottrop|05513:Gelsenkirchen|05515:Münster|05711:Bielefeld|05911:Bochum|05913:Dortmund|05914:Hagen|05915:Hamm|
  05916:Herne|06411:Darmstadt|06412:Frankfurt am Main|06413:Offenbach am Main|06414:Wiesbaden|06611:Kassel|07111:Koblenz|07211:Trier|07311:Frankenthal|
  07312:Kaiserslautern|07313:Landau in der Pfalz|07314:Ludwigshafen am Rhein|07315:Mainz|07316:Neustadt an der Weinstraße|07317:Pirmasens|07318:Speyer|07319:Worms|07320:Zweibrücken|
  08111:Stuttgart|08121:Heilbronn|08211:Baden-Baden|08212:Karlsruhe|08221:Heidelberg|08222:Mannheim|08231:Pforzheim|08311:Freiburg im Breisgau|08421:Ulm|
  09161:Ingolstadt|09162:München|09163:Rosenheim|09261:Landshut|09262:Passau|09263:Straubing|09361:Amberg|09362:Regensburg|09363:Weiden in der Oberpfalz|
  09461:Bamberg|09462:Bayreuth|09463:Coburg|09464:Hof|09561:Ansbach|09562:Erlangen|09563:Fürth|09564:Nürnberg|09565:Schwabach|
  09661:Aschaffenburg|09662:Schweinfurt|09663:Würzburg|09761:Augsburg|09762:Kaufbeuren|09763:Kempten|09764:Memmingen|11000:Berlin|12051:Brandenburg an der Havel|
  12052:Cottbus|12053:Frankfurt (Oder)|12054:Potsdam|13003:Rostock|13004:Schwerin|14511:Chemnitz|14612:Dresden|14713:Leipzig|15001:Dessau-Roßlau|
  15002:Halle (Saale)|15003:Magdeburg|16051:Erfurt|16052:Gera|16053:Jena|16054:Suhl|16055:Weimar`.replace(/\n\s*/g, '').split('|').map(x => x.split(':')));
const ZUG = ['HIGHSPEED_RAIL', 'LONG_DISTANCE', 'NIGHT_RAIL', 'REGIONAL_RAIL', 'REGIONAL_FAST_RAIL', 'SUBURBAN'];
export function haltName(h, linie) {
  const name = h.name.replace(/(?<!\p{L})Hbf(?!\p{L})\.?/gu, 'Hauptbahnhof').replace(/(?<!\p{L})(Bhf|Bf)(?!\p{L})\.?/gu, 'Bahnhof').trim();
  const kreis = (h.stopId || '').match(/(?:^|_)de:(\d{5}):/)?.[1], stadt = STAEDTE.get(kreis);
  const zug = (h.modes?.length ? h.modes : [linie]).some(m => ZUG.includes(m)), ohneZusatz = name.replace(/\s*\(.*?\)/g, '');
  if (stadt) {
    const kurz = stadt.replace(/ (am|an der|im|in der|\().*$/, '').replace('Dessau-Roßlau', 'Dessau');
    if (ohneZusatz === kurz || name === stadt) return zug ? `${name} Bahnhof` : name;      // nur "Erlangen"
    return new RegExp(`(?<!\\p{L})${kurz}(?!\\p{L})`, 'u').test(name) ? name : `${stadt} ${name}`;
  }
  // Im Landkreis heißt der Bahnhof meist nur wie der Ort
  return kreis && zug && ZUG.includes(linie) && !/bahnhof|flughafen|messe|halt|zob|str\.|straße|platz/i.test(name) ? `${name} Bahnhof` : name;
}
const minuten = (ist, soll) => ist && soll ? Math.round((new Date(ist) - new Date(soll)) / 60000) : 0;
function abschnitt(l) {
  const name = (l.displayName || l.routeShortName || '').replace(/\s*\(\d+\)$/, ''), zuFuss = l.mode === 'WALK';
  const regional = /^(RE|RB|IRE|MEX|S)\s?\d/.test(name) && NACH_ART[l.mode] === FERN;     // RE-Züge laufen im Dienst teils als Fernverkehr
  const g = zuFuss ? 0 : regional ? NAH : NACH_ART[l.mode] ?? null, km = kilometer(l.legGeometry);
  return { zuFuss, name: ['BUS', 'COACH'].includes(l.mode) && /^\w{1,5}$/.test(name) ? `Bus ${name}` : l.mode === 'TRAM' ? `Tram ${name}` : name || 'Linie', icon: zuFuss ? '🚶' : ICON[l.mode] || '🚆',
    von: haltName(l.from, l.mode), nach: haltName(l.to, l.mode), ab: new Date(l.startTime), an: new Date(l.endTime), min: Math.round(l.duration / 60), km, kg: g == null ? null : g * km / 1000,
    halte: (l.intermediateStops || []).map(h => ({ name: haltName(h, l.mode), zeit: new Date(h.departure || h.arrival), entfaellt: !!h.cancelled }))
      .filter((h, i, alle) => !i || h.name !== alle[i - 1].name),
    live: !!l.realTime, ausfall: !!(l.cancelled || l.from.cancelled || l.to.cancelled), spaetAb: minuten(l.startTime, l.scheduledStartTime), spaetAn: minuten(l.endTime, l.scheduledEndTime) };
}
// Pünktlichkeit einer Linie: [Klasse, Text]
export function puenktlich(t) {
  if (t.ausfall) return ['stau', 'fällt aus'];
  if (!t.live) return ['unklar', 'nur Fahrplan'];
  const ab = Math.max(0, t.spaetAb), an = Math.max(0, t.spaetAn);
  if (!ab && !an) return ['puenktlich', 'pünktlich'];
  return ['stau', ab === an ? `+${ab} min` : [ab && `ab +${ab} min`, an ? `an +${an} min` : 'an pünktlich'].filter(Boolean).join(', ')];
}
// Status der Ankunft am Ziel: es zählt die letzte Linie, auch wenn der Verzug erst unterwegs entsteht
export function ankunftStatus(v) {
  const t = v.linien[v.linien.length - 1];
  return !t.live ? ['unklar', 'nur Fahrplan'] : t.spaetAn > 0 ? ['stau', `+${t.spaetAn} min`] : ['puenktlich', 'pünktlich'];
}
export async function verbindungen([vonLat, vonLng], [nachLat, nachLng], { zeit, ankunft }, signal) {
  const q = new URLSearchParams({ fromPlace: `${vonLat.toFixed(5)},${vonLng.toFixed(5)}`, toPlace: `${nachLat.toFixed(5)},${nachLng.toFixed(5)}`,
    time: zeit.toISOString(), arriveBy: ankunft, numItineraries: 4, maxPreTransitTime: 1800, maxPostTransitTime: 1800, language: 'de' });
  // Transitous möchte sehen, welche Webseite anfragt. Die Adresse der Seite enthält keine Eingaben.
  const r = await fetch(`https://api.transitous.org/api/v5/plan?${q}`, { signal: AbortSignal.any([signal, AbortSignal.timeout(20000)]), referrerPolicy: 'no-referrer-when-downgrade' });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const gesehen = new Set();
  return ((await r.json()).itineraries || []).filter(i => i.legs.some(l => l.mode !== 'WALK')).map(i => {
    const teile = i.legs.map(abschnitt), linien = teile.filter(t => !t.zuFuss);
    return { ausfall: linien.filter(t => t.ausfall), ab: new Date(i.startTime), an: new Date(i.endTime), min: Math.round(i.duration / 60), umstiege: linien.length - 1, teile, linien,
      kg: linien.some(t => t.kg == null) ? null : linien.reduce((s, t) => s + t.kg, 0) };
  }).filter(v => { const k = `${+v.ab}|${+v.an}|${v.linien.map(t => t.name)}`; return !gesehen.has(k) && gesehen.add(k); }).sort((a, b) => a.ab - b.ab);
}
