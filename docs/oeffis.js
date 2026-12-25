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
const minuten = (ist, soll) => ist && soll ? Math.round((new Date(ist) - new Date(soll)) / 60000) : 0;
function abschnitt(l) {
  const name = (l.displayName || l.routeShortName || '').replace(/\s*\(\d+\)$/, ''), zuFuss = l.mode === 'WALK';
  const regional = /^(RE|RB|IRE|MEX|S)\s?\d/.test(name) && NACH_ART[l.mode] === FERN;     // RE-Züge laufen im Dienst teils als Fernverkehr
  const g = zuFuss ? 0 : regional ? NAH : NACH_ART[l.mode] ?? null, km = kilometer(l.legGeometry);
  return { zuFuss, name: ['BUS', 'COACH'].includes(l.mode) && /^\w{1,5}$/.test(name) ? `Bus ${name}` : l.mode === 'TRAM' ? `Tram ${name}` : name || 'Linie', icon: zuFuss ? '🚶' : ICON[l.mode] || '🚆',
    von: l.from.name, nach: l.to.name, ab: new Date(l.startTime), an: new Date(l.endTime), min: Math.round(l.duration / 60), km, kg: g == null ? null : g * km / 1000,
    halte: (l.intermediateStops || []).map(h => ({ name: h.name, zeit: new Date(h.departure || h.arrival), entfaellt: !!h.cancelled }))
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
