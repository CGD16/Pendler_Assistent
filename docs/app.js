// Oberfläche. Gerechnet wird in worker.js.
const $ = id => document.getElementById(id);
const zahl = (x, n = 1) => Number(x).toLocaleString('de-DE', { maximumFractionDigits: n, minimumFractionDigits: n === 1 ? 0 : n });
const dauer = min => min < 60 ? `${min} min` : `${Math.floor(min / 60)} h ${min % 60} min`;
// Fremde Daten kommen nur als Text in die Seite, nie als HTML
function el(tag, attr = {}, ...kinder) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attr)) k === 'class' ? e.className = v : e.setAttribute(k, v);
  e.append(...kinder.flat().filter(x => x != null && x !== ''));
  return e;
}
const p = (klasse, ...t) => el('p', { class: klasse }, ...t);

// ---------- Gespeichert werden nur Fahrzeug, Key und kurz die Preise, keine Adressen ----------
const lies = (k, sonst) => { try { return JSON.parse(localStorage.getItem('pendler.' + k)) ?? sonst; } catch { return sonst; } };
const merke = (k, v) => { try { localStorage.setItem('pendler.' + k, JSON.stringify(v)); } catch { /* privater Modus */ } };
const auto = lies('auto', { sorte: 'E10', verbrauch: 7, liter: 40 });
$('sorte').value = auto.sorte; $('verbrauch').value = auto.verbrauch; $('liter').value = auto.liter; $('key').value = lies('key', '');
let letzteAnfrage = lies('anfrage', 0), bereiche = lies('bereiche', []);

// ---------- Karte ----------
let ebene, linie = [], cum = [], gesamtKm = 0;
function zeigeKarte(coords, km) {
  linie = coords.map(c => [c[1], c[0]]); gesamtKm = km; cum = [0];
  for (let i = 1; i < linie.length; i++) cum.push(cum[i - 1] + L.latLng(linie[i - 1]).distanceTo(linie[i]));
  ebene?.remove(); ebene = L.layerGroup().addTo(karte);
  L.polyline(linie, { color: '#fff', weight: 8, opacity: .9 }).addTo(ebene);
  L.polyline(linie, { color: '#1251a3', weight: 5 }).addTo(ebene);
  ausrichten();
}
// Die Karte ist immer da: ohne Strecke zeigt sie Deutschland
const DEUTSCHLAND = [[47.3, 5.9], [55.0, 15.0]];
const karte = L.map('karte', { scrollWheelZoom: false });
L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap-Mitwirkende' }).addTo(karte);
function ausrichten() {
  karte.invalidateSize({ animate: false });
  karte.fitBounds(linie.length ? L.latLngBounds(linie) : DEUTSCHLAND, { padding: linie.length ? [24, 24] : [0, 0], animate: false });
}
ausrichten();
let breite = innerWidth;                                              // auf dem Handy ändert Scrollen nur die Höhe
addEventListener('resize', () => { if (innerWidth !== breite) { breite = innerWidth; ausrichten(); } });
function index(km) { const d = km / gesamtKm * cum[cum.length - 1]; const i = cum.findIndex(c => c >= d); return i < 0 ? linie.length - 1 : i; }
function pin(pos, zeichen, titel) {
  L.marker(pos, { title: titel, alt: titel, icon: L.divIcon({ className: '', html: el('span', { class: 'pin' }, zeichen), iconSize: [26, 26] }) })
    .bindPopup(el('span', {}, titel)).addTo(ebene);
}

// ---------- Anzeigen ----------
let adressen, min, km;
function fakten(verzug = 0) {
  $('fakten').replaceChildren(el('strong', {}, dauer(min)),
    verzug ? el('span', { class: 'verzug' }, `, davon ${verzug} min Verzögerung`) : '',
    ` · ${zahl(km)} km · Stand ${new Date().toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })} Uhr`);
}
const zeige = {
  status: t => { $('status').textContent = t; $('status').hidden = false; },
  adressen(a) {
    adressen = a;
    $('titel').textContent = `${a.start.label} → ${a.ziel.label}`;
    $('pruefen').replaceChildren(...[['Start', a.start], ['Ziel', a.ziel]].filter(([, x]) => !x.sicher)
      .map(([n, x]) => el('li', {}, `${n} bitte prüfen: ${x.grund}. Eingegeben war „${x.eingabe}“.`)));
  },
  route(r) {
    min = r.min; km = r.km;
    $('ergebnis').classList.remove('nur-karte'); fakten(); zeigeKarte(r.linie, r.km);
    pin(linie[0], 'S', `Start: ${adressen.start.label}`); pin(linie[linie.length - 1], 'Z', `Ziel: ${adressen.ziel.label}`);
    spritBereit();
  },
  verkehr(v) {
    min = v.min; fakten(v.verzoegerung_min);
    const punkt = m => {
      const stelle = linie.slice(index(m.km_von), index(m.km_bis) + 1);
      if (m.art !== 'Baustelle') {
        if (stelle.length > 1) L.polyline(stelle, { color: '#c8420a', weight: 6 }).addTo(ebene);
        pin(stelle[0] || linie[index(m.km_von)], m.art === 'Sperrung' ? '⛔' : '⚠️', `${m.autobahn}: ${m.ort}${m.ereignis ? ` – ${m.ereignis}` : ''}`);
      }
      return el('li', {}, el('span', { class: 'marke' }, m.autobahn), el('strong', {}, m.art === 'Sperrung' ? `Sperrung ${m.ort}` : m.ort),
        m.verzoegerung_min ? el('span', { class: 'stau' }, ` +${m.verzoegerung_min} min`) : '',
        p('', [m.ereignis, m.tempolimit && `max. ${m.tempolimit} km/h`, `km ${zahl(m.km_von)} bis ${zahl(m.km_bis)}`].filter(Boolean).join(' · ')));
    };
    const wichtig = v.meldungen.filter(m => m.art !== 'Baustelle'), bau = v.meldungen.filter(m => m.art === 'Baustelle');
    $('verkehr').replaceChildren(...[
      wichtig.length ? el('ul', { class: 'liste' }, wichtig.map(punkt)) : v.hinweise.length ? '' : p('ruhig', 'Keine Staus oder Sperrungen gemeldet.'),
      bau.length ? el('details', {}, el('summary', {}, bau.length === 1 ? '1 Baustelle' : `${bau.length} Baustellen`), el('ul', { class: 'liste' }, bau.map(punkt))) : '',
      ...v.hinweise.map(h => p('leer', h))].filter(Boolean));
  },
  wetter(w) {
    if (w.fehler) return $('fahrt').replaceChildren(p('leer', 'Wetterdaten sind gerade nicht verfügbar.'));
    const halt = x => el('div', { class: 'halt' }, el('span', { class: 'zeit' }, x.uhrzeit), el('span', {}, x.name),
      el('span', { class: 'wetter' }, `${x.icon} ${Math.round(x.temperatur_c) || 0} °C`, el('small', {}, x.zustand)));
    const offen = $('orte')?.open;
    const ereignisse = w.ereignisse.filter(e => e.stufe >= 2);
    const zeit = e => e.uhrzeit_von === e.uhrzeit_bis ? e.uhrzeit_von : `${e.uhrzeit_von}–${e.uhrzeit_bis}`;
    $('fahrt').replaceChildren(halt(w.start), el('div', { class: 'unterwegs' },
      ereignisse.length ? ereignisse.map(e => p('ereignis', `${e.text}: ${e.von === e.bis ? `bei ${e.von}` : `${e.von} bis ${e.bis}`} (${zeit(e)})`))
        : p('ruhig', 'Unterwegs kein außergewöhnliches Wetter.'),
      w.orte.length ? el('details', { id: 'orte' }, el('summary', {}, w.orte.length === 1 ? '1 Ort an der Strecke' : `${w.orte.length} Orte an der Strecke`),
        el('ul', { class: 'orte', tabindex: '0', 'aria-label': 'Orte an der Strecke' }, w.orte.map(o => el('li', { class: `ort${o.art === 'village' ? '' : ' stadt'}` },
          el('span', { class: 'zeit' }, o.uhrzeit), el('span', {}, o.name),
          el('span', { class: 'wetter', title: o.wetter.zustand }, `${o.wetter.icon} ${Math.round(o.wetter.temperatur_c) || 0} °C`)))))
        : w.orteStand === 'laden' ? p('leer', 'Orte werden geladen …') : w.orteStand === 'fehler' ? p('leer', 'Orte sind gerade nicht abrufbar.') : ''), halt(w.ziel));
    if (offen && $('orte')) $('orte').open = true;
  },
  raststaetten({ liste, fehler }) {
    if (fehler) return $('rast').replaceChildren(p('leer', 'Raststätten sind gerade nicht abrufbar.'));
    if (!liste.length) return $('rast').replaceChildren(p('leer', 'Keine Raststätte mit Tankstelle oder Ladesäule auf der Strecke.'));
    const zeilen = liste.map(r => {
      pin(linie[index(r.km)], r.tanken.length ? '⛽' : '🔌', r.name);
      return el('li', {}, el('strong', {}, r.name), ` · km ${zahl(r.km)}`,
        p('', [r.tanken.length && `⛽ ${r.tanken.join(', ')}`, r.laden.length && `🔌 ${r.laden.join(', ')}`].filter(Boolean).join('  ·  ')));
    });
    $('rast').replaceChildren(...[el('ul', { class: 'liste' }, zeilen.slice(0, 6)),
      zeilen.length > 6 ? el('details', {}, el('summary', {}, `${zeilen.length - 6} weitere`), el('ul', { class: 'liste' }, zeilen.slice(6))) : ''].filter(Boolean));
  },
  bereit() { fertig = true; spritBereit(); },
  fertig() { $('status').hidden = true; },
  anfrage() { letzteAnfrage = Date.now(); merke('anfrage', letzteAnfrage); },
  tanken({ sprit: s, bereich }) {
    if (bereich?.stations) {
      bereiche = [{ ...bereich, zeit: Date.now() }, ...bereiche.filter(b => Date.now() - b.zeit < 18e5)].slice(0, 6); merke('bereiche', bereiche);
    }
    spritBereit();
    if (!s.bestaetigt) return $('preise').replaceChildren(p('leer', s.hinweis));
    const sorte = s.sorte.toLowerCase(), uhr = sek => new Date(Date.now() + sek * 1000).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
    spritEbene?.remove(); spritEbene = L.layerGroup().addTo(karte);
    const alt = ebene; ebene = spritEbene;
    const liste = s.empfehlungen.map((t, i) => {
      pin([t.lat, t.lng], String(i + 1), `${t.marke}, ${t.adresse}: ${zahl(t[sorte], 3)} €`);
      return el('li', { class: 'tanke' }, el('span', { class: 'preis' }, `${zahl(t[sorte], 3)} €`), el('div', {}, el('strong', {}, t.marke), `, ${[t.adresse, t.ort].filter(Boolean).join(', ')}`,
        p('', [`km ${zahl(t.km)}`, t.umweg_km ? `ca. ${zahl(t.umweg_km)} km Umweg` : 'direkt am Weg', t.ersparnis_eur > 0 && `spart ${zahl(t.ersparnis_eur, 2)} €`].filter(Boolean).join(' · '))));
    });
    ebene = alt;
    $('preise').replaceChildren(...[
      liste.length ? el('ol', { class: 'liste' }, liste) : '',
      liste.length ? p('klein', `Durchschnitt ${zahl(s.durchschnitt, 3)} € an geöffneten Tankstellen bis 5 km neben der Strecke, Stand ${uhr(-Math.max(...s.empfehlungen.map(t => t.alter_s)))} Uhr. Die Ersparnis gilt für ${zahl(s.liter)} Liter, der Umweg ist geschätzt und abgezogen.`) : '',
      s.fehler ? p('leer', `Preise nicht abrufbar: ${s.fehler}`) : '',
      !s.fehler && !liste.length ? p('leer', s.warten_s ? `Preise sind ab ${uhr(s.warten_s)} Uhr wieder abrufbar, höchstens eine Anfrage alle 5 Minuten.` : 'Keine geöffnete Tankstelle mit Preis gefunden.') : '',
      s.geprueft.length && !s.vollstaendig ? p('klein', `Bisher geprüft: ${s.geprueft.map(g => `km ${g.von} bis ${g.bis}`).join(', ')} von ${Math.round(km)}. Pro Anfrage sind 25 km Umkreis möglich. Nach 5 Minuten kannst du das nächste Stück laden.`) : ''
    ].filter(Boolean));
  },
  fehler({ bei, text }) {
    $('status').hidden = true; $('los').disabled = false;
    if (bei === 'tanken') { spritBereit(); return $('preise').replaceChildren(p('leer', text)); }
    $('fehler').textContent = text; $('fehler').hidden = false;
  }
};

// ---------- Strecke prüfen ----------
let worker, fertig = false, spritEbene;
function zuruecksetzen() {
  worker?.terminate(); worker = null; fertig = false; spritEbene?.remove(); spritEbene = null;
  for (const id of ['status', 'fehler']) $(id).hidden = true;
  $('ergebnis').classList.add('nur-karte'); ebene?.remove(); ebene = null; linie = []; ausrichten();
  $('preise').replaceChildren();
  for (const id of ['fahrt', 'verkehr', 'rast']) $(id).replaceChildren(p('leer', 'Wird geladen …'));
}
$('suche').addEventListener('submit', e => {
  e.preventDefault(); zuruecksetzen();
  worker = new Worker('worker.js', { type: 'module' });
  worker.onmessage = ({ data }) => zeige[data.schritt](data.daten);
  worker.onerror = () => zeige.fehler({ bei: 'strecke', text: 'Die Berechnung konnte nicht gestartet werden. Bitte die Seite neu laden.' });
  worker.postMessage({ typ: 'strecke', start: $('start').value.trim(), ziel: $('ziel').value.trim() });
});
// Neue Eingabe: Ergebnis und Bestätigung gelten nicht mehr
for (const id of ['start', 'ziel']) $(id).addEventListener('input', () => { if (worker) zuruecksetzen(); });
$('tauschen').addEventListener('click', () => { [$('start').value, $('ziel').value] = [$('ziel').value, $('start').value]; if (worker) zuruecksetzen(); });
$('beispiel').addEventListener('click', () => { $('start').value = 'Bahnhofplatz 9, 90443 Nürnberg'; $('ziel').value = 'Bayerstraße 10A, 80335 München'; $('suche').requestSubmit(); });

// ---------- Spritpreise: erst nach ausdrücklicher Bestätigung ----------
function spritBereit() {
  const sicher = adressen?.start.sicher && adressen?.ziel.sicher;
  $('bestaetigen').disabled = !fertig || !sicher;
  $('sprit-info').textContent = sicher === false ? 'Start oder Ziel wurde nicht genau gefunden. Bitte die Adresse oben korrigieren, dann lassen sich Preise laden.'
    : 'Stimmen Start und Ziel? Erst dann werden Preise abgefragt. Das schont den kostenlosen Dienst Tankerkönig.';
}
$('sprit').addEventListener('submit', e => {
  e.preventDefault();
  const key = $('key').value.trim();
  if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(key)) {
    $('keybereich').open = true; $('key').focus();
    return $('preise').replaceChildren(p('leer', key ? 'Dieser Key hat nicht das richtige Format.' : 'Für Spritpreise brauchst du einen eigenen Tankerkönig-Key.'));
  }
  merke('key', key); merke('auto', { sorte: $('sorte').value, verbrauch: +$('verbrauch').value, liter: +$('liter').value });
  $('bestaetigen').disabled = true; $('preise').replaceChildren(p('leer', 'Preise werden geladen …'));
  letzteAnfrage = lies('anfrage', letzteAnfrage);
  worker.postMessage({ typ: 'tanken', key, speicher: {
    bereiche: bereiche.filter(b => Date.now() - b.zeit < 18e5).map(({ zeit, ...b }) => ({ ...b, alter_s: Math.round((Date.now() - zeit) / 1000) })),
    letzte_anfrage_s: letzteAnfrage ? Math.round((Date.now() - letzteAnfrage) / 1000) : null,
    config: { fuel_type: $('sorte').value, consumption_l_per_100km: $('verbrauch').value, tank_liters: $('liter').value }
  } });
});
$('key-weg').addEventListener('click', () => { $('key').value = ''; try { localStorage.removeItem('pendler.key'); } catch { /* egal */ } });
