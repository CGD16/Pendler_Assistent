// Oberfläche. Gerechnet wird in worker.js.
import { PREISDIENST } from './config.js?v=2852d3f3';
import { ladeAutos, autoMitId, sucheAutos, jahrgaenge, kraftstoff, fuerStrecke, mitVerbrauch, gesamt } from './co2.js?v=2852d3f3';
import { verbindungen, puenktlich, ankunftStatus } from './oeffis.js?v=2852d3f3';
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
if (PREISDIENST) {                                                    // Preise ohne eigenen Key
  $('keybereich').firstChild.textContent = 'Eigener Tankerkönig-Key (freiwillig)';
  $('datenschutz-preise').textContent = ' Spritpreise laufen über einen Zwischendienst bei Cloudflare. Er bekommt nur den Umkreis an der Strecke, nicht deine Adressen. Mit eigenem Key fragt dein Browser direkt bei Tankerkönig an.';
}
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
const orteTitel = (n, offen) => offen ? 'Orte zuklappen' : n === 1 ? '1 Ort an der Strecke' : `${n} Orte an der Strecke`;
let adressen, min, km, lage = null, autoAn = '', verkehrUhr = '', verkehrPause, verkehrEbene;
function fakten(stau = 0) {
  $('fakten').replaceChildren(el('strong', {}, dauer(min)),
    stau ? el('span', { class: 'verzug' }, `, davon ${stau} min Verzögerung`) : '',
    ` · ${zahl(km)} km${verkehrUhr ? ` · Verkehr Stand ${verkehrUhr} Uhr` : ''}`);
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
    spritBereit(); ladeOeffis();
  },
  auto(a) {
    autoAn = uhr(a.an); min = a.min; fakten(a.aktuell ? lage.verzoegerung_min : 0);
    $('auto-zeit').replaceChildren(...losfahren(a.ab, a.an, `${dauer(a.min)} mit dem Auto`, a.aktuell ? autoStatus() : null), ...a.aktuell ? hochrechnung(a) : [p('klein', 'Ohne Staus gerechnet, denn die Verkehrslage ist nur für jetzt bekannt. Plane etwas Reserve ein.')]);
    $('verkehr-hinweis').hidden = a.aktuell; $('verkehr-hinweis').textContent = `Stand jetzt, nicht für deine Abfahrt ${tag(a.ab)}um ${uhr(a.ab)} Uhr.`;
  },
  verkehr(v) {
    lage = v; verkehrUhr = uhr(Date.now());
    verkehrEbene?.remove(); verkehrEbene = L.layerGroup().addTo(karte);
    const alt = ebene; ebene = verkehrEbene;                          // eigene Ebene, damit Aktualisieren nichts doppelt einzeichnet
    const punkt = m => {
      const stelle = linie.slice(index(m.km_von), index(m.km_bis) + 1);
      if (m.art !== 'Baustelle') {
        if (stelle.length > 1) L.polyline(stelle, { color: '#c8420a', weight: 6 }).addTo(ebene);
        pin(stelle[0] || linie[index(m.km_von)], m.art === 'Sperrung' ? '⛔' : '⚠️', `${m.autobahn}: ${m.ort}${m.ereignis ? ` – ${m.ereignis}` : ''}`);
      }
      return el('li', {}, el('span', { class: 'marke' }, m.autobahn), el('strong', {}, m.art === 'Sperrung' ? `Sperrung ${m.ort}` : m.ort),
        m.verzoegerung_min ? el('span', { class: 'stau' }, ` ${m.geschaetzt ? 'geschätzt ' : ''}+${m.verzoegerung_min} min${m.trend ? `, ${m.trend}` : ''}`) : m.dauer_unbekannt ? el('span', { class: 'puls unklar' }, 'Dauer nicht gemeldet') : '',
        p('', [m.ereignis, m.tempolimit && `max. ${m.tempolimit} km/h`, `km ${zahl(m.km_von)} bis ${zahl(m.km_bis)}`].filter(Boolean).join(' · ')));
    };
    const wichtig = v.meldungen.filter(m => m.art !== 'Baustelle'), bau = v.meldungen.filter(m => m.art === 'Baustelle');
    $('verkehr').replaceChildren(...[
      wichtig.length ? el('ul', { class: 'liste' }, wichtig.map(punkt)) : v.hinweise.length ? '' : p('ruhig', 'Keine Staus oder Sperrungen gemeldet.'),
      bau.length ? el('details', {}, el('summary', {}, bau.length === 1 ? '1 Baustelle' : `${bau.length} Baustellen`), el('ul', { class: 'liste' }, bau.map(punkt))) : '',
      ...v.hinweise.map(h => p('leer', h))].filter(Boolean));
    ebene = alt;
    $('verkehr-neu').hidden = !v.autobahnen.length; $('verkehr-neu').disabled = true; clearTimeout(verkehrPause);
    verkehrPause = setTimeout(() => { $('verkehr-neu').disabled = false; }, 60000);   // schont die Autobahn-API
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
      w.orte.length ? el('details', { id: 'orte' }, el('summary', {}, orteTitel(w.orte.length, false)),
        el('ul', { class: 'orte', tabindex: '0', 'aria-label': 'Orte an der Strecke' }, w.orte.map(o => el('li', { class: 'ort stadt' },
          el('span', { class: 'zeit' }, o.uhrzeit), el('span', {}, o.name),
          el('span', { class: 'wetter', title: o.wetter.zustand }, `${o.wetter.icon} ${Math.round(o.wetter.temperatur_c) || 0} °C`)))),
        el('button', { type: 'button', class: 'zuklappen' }, 'Orte zuklappen'))
        : w.orteStand === 'laden' ? p('leer', 'Orte werden geladen …') : w.orteStand === 'fehler' ? p('leer', 'Orte sind gerade nicht abrufbar.') : p('leer', 'Keine größeren Orte an der Strecke.')), halt({ ...w.ziel, uhrzeit: autoAn || w.ziel.uhrzeit }));
    const orte = $('orte');
    if (!orte) return;
    orte.addEventListener('toggle', () => { orte.firstChild.textContent = orteTitel(w.orte.length, orte.open); });
    orte.querySelector('.zuklappen').addEventListener('click', () => { orte.open = false; orte.firstChild.focus(); });
    if (offen) orte.open = true;
  },
  raststaetten(r) {
    rast = r;
    if (!r.fehler) for (const x of r.liste) pin(linie[index(x.km)], x.tanken.length ? '⛽' : '🔌', x.name);
    zeigeRast();
  },
  bereit() { fertig = true; spritBereit(); if (!$('bestaetigen').disabled && $('sprit').checkValidity()) ladePreise(true); },
  fertig() { $('status').hidden = true; },
  anfrage() { letzteAnfrage = Date.now(); merke('anfrage', letzteAnfrage); },
  tanken({ sprit: s, bereich }) {
    if (bereich?.stations) {
      bereiche = [{ ...bereich, zeit: Date.now() - (bereich.alter_s || 0) * 1000 }, ...bereiche.filter(b => Date.now() - b.zeit < 18e5)].slice(0, 6); merke('bereiche', bereiche);
    }
    spritBereit();
    if (s.bestaetigt && s.tankstellen.length) preise = { tankstellen: s.tankstellen, geprueft: s.geprueft, stand: Date.now() - Math.max(...s.tankstellen.map(t => t.alter_s)) * 1000 };
    zeigeRast();
    if (!s.bestaetigt) return $('preise').replaceChildren(p('leer', s.hinweis));
    const sorte = s.sorte.toLowerCase(), uhr = sek => new Date(Date.now() + sek * 1000).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
    spritEbene?.remove(); spritEbene = L.layerGroup().addTo(karte);
    const alt = ebene; ebene = spritEbene;
    const liste = s.empfehlungen.map((t, i) => {
      pin([t.lat, t.lng], String(i + 1), `${t.marke}, ${t.adresse}: ${zahl(t[sorte], 3)} €`);
      return el('li', { class: 'tanke' }, el('span', { class: 'preis' }, `${zahl(t[sorte], 3)} €`), el('div', {}, el('strong', {}, t.marke), `, ${[t.adresse, t.ort].filter(Boolean).join(', ')}`,
        p('', [`km ${zahl(t.km)}`, t.umweg_km ? `ca. ${zahl(t.umweg_km)} km Umweg` : 'direkt am Weg'].filter(Boolean).join(' · ')),
        t.ersparnis_eur > 0 ? p('gut', `${eur(t.ersparnis_eur, 2)} billiger als im Durchschnitt`) : ''));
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

// ---------- Raststätten mit Preis für Sorte und Tankmenge aus "Günstig tanken", ohne eigene Anfrage ----------
let rast = null, preise = null;
const eur = (x, n) => `${zahl(x, n)} €`;
// Preis je Raststätte: jede Tankstelle gehört zur nächsten Zapfanlage, so bleibt die Gegenseite außen vor
function rastPreise(sorte) {
  const alle = [...rast.liste.flatMap(r => r.zapf.map(pos => ({ r, pos }))), ...rast.andere.map(pos => ({ r: null, pos }))], gefunden = new Map();
  for (const t of preise.tankstellen) {
    let naechste = null, m = 250;                                     // m, höchstens so weit auseinander
    for (const z of alle) { const d = L.latLng(z.pos).distanceTo([t.lat, t.lng]); if (d < m) { m = d; naechste = z.r; } }
    if (naechste) gefunden.set(naechste, [...(gefunden.get(naechste) || []), t]);
  }
  return new Map(rast.liste.map(r => {
    const ts = gefunden.get(r) || [], offen = ts.filter(t => t.offen && t[sorte]);
    return [r, offen.length ? { preis: Math.min(...offen.map(t => t[sorte])) } : { zu: ts.length > 0 && ts.every(t => !t.offen) }];
  }));
}
function zeigeRast() {
  if (!rast || !linie.length) return;
  if (rast.fehler) return $('rast').replaceChildren(p('leer', 'Raststätten sind gerade nicht abrufbar.'));
  if (!rast.liste.length) return $('rast').replaceChildren(p('leer', 'Keine Raststätte mit Tankstelle oder Ladesäule auf der Strecke.'));
  const offen = $('rast').querySelector('details')?.open, sorte = $('sorte').value, liter = +$('liter').value;
  const zeigen = !ohneSprit() && liter > 0, werte = zeigen && preise ? rastPreise(sorte.toLowerCase()) : null;
  // Ohne geladenen Preis: Durchschnitt der Raststätten bzw. Autohöfe, deren Preis bekannt ist
  const schnitt = autohof => { const x = [...werte].filter(([r, w]) => w.preis && r.autohof === autohof).map(([, w]) => w.preis); return x.length ? x.reduce((a, b) => a + b) / x.length : null; };
  let geschaetzt = false;
  const kosten = r => {
    if (!werte || !r.tanken.length) return '';
    const w = werte.get(r);
    if (w.preis) return p('', el('strong', {}, eur(w.preis * liter, 2)), ` für ${zahl(liter)} l ${sorte} · ${eur(w.preis, 3)} je Liter`);
    if (w.zu) return p('leer', 'Tankstelle ist gerade geschlossen gemeldet.');
    const s = schnitt(r.autohof);
    if (s) { geschaetzt = true; return p('leer', `ca. ${eur(s * liter, 2)} für ${zahl(liter)} l ${sorte} · geschätzt`); }
    return p('leer', preise.geprueft.some(g => r.km >= g.von && r.km <= g.bis) ? `Kein Preis für ${sorte} gemeldet.` : 'Preis noch nicht geladen.');
  };
  const zeilen = rast.liste.map(r => el('li', {}, el('strong', {}, r.name), ` · km ${zahl(r.km)}`,
    p('', [r.tanken.length && `⛽ ${r.tanken.join(', ')}`, r.laden.length && `🔌 ${r.laden.join(', ')}`].filter(Boolean).join('  ·  ')), kosten(r)));
  const mehr = zeilen.length > 6 ? el('details', {}, el('summary', {}, `${zeilen.length - 6} weitere`), el('ul', { class: 'liste' }, zeilen.slice(6))) : '';
  if (mehr && offen) mehr.open = true;
  $('rast').replaceChildren(...[el('ul', { class: 'liste' }, zeilen.slice(0, 6)), mehr,
    ohneSprit() ? p('klein', wagen.antrieb === 'Elektro' ? 'Ohne Ladekosten, denn der Preis an derselben Säule hängt von deiner Ladekarte oder App ab.' : 'Ohne Preise, denn für Autogas liefert Tankerkönig keine.')
      : !zeigen || !rast.liste.some(r => r.tanken.length) ? '' : !werte ? p('klein', 'Preise erscheinen hier, sobald sie unter „Günstig tanken“ geladen sind.')
      : p('klein', `Spritpreise Stand ${uhr(preise.stand)} Uhr, Sorte und Menge aus „Günstig tanken“.${geschaetzt ? ' Geschätzt heißt: Durchschnitt der Raststätten oder Autohöfe mit bekanntem Preis auf dieser Strecke.' : ''}`)].filter(Boolean));
}
$('liter').addEventListener('input', zeigeRast);

// ---------- Verkehrslage fürs Auto: rot bei Verzögerung, grün bei freier Fahrt, grau ohne Daten ----------
function autoStatus() {
  if (lage.verzoegerung_min) return ['stau', `${lage.meldungen.some(m => m.geschaetzt) ? 'ca. ' : ''}+${lage.verzoegerung_min} min`];
  if (lage.unbekannt) return ['stau', 'Behinderung gemeldet'];
  return lage.geprueft ? ['puenktlich', 'Autobahn frei'] : ['unklar', lage.autobahnen.length ? 'Verkehrslage unvollständig' : 'keine Staudaten'];
}
function hochrechnung(a) {
  const mehr = lage.hochrechnung_min - lage.verzoegerung_min, frueher = wunsch().art === 'an' && a.ab - mehr * 60000 > Date.now();
  return [mehr > 0 ? p('ereignis', `Hochrechnung: Der Stau nimmt zu. Wächst er so weiter, werden es bis zu +${lage.hochrechnung_min} min. ${frueher ? `Fahr zur Sicherheit ${mehr} min früher los.` : `Ankunft dann gegen ${tag(a.an + mehr * 60000)}${uhr(a.an + mehr * 60000)} Uhr.`}`) : '',
    lage.unbekannt ? p('ereignis', `${lage.unbekannt === 1 ? 'Für eine Behinderung' : `Für ${lage.unbekannt} Behinderungen`} auf der Strecke ist keine Dauer gemeldet. Das ist nicht eingerechnet.`) : ''].filter(Boolean);
}
$('verkehr-neu').addEventListener('click', () => { if (worker && lage) { $('verkehr-neu').disabled = true; worker.postMessage({ typ: 'verkehr', zeit: wunsch() }); } });

// ---------- CO2: gewähltes Automodell oder eigener Verbrauch ----------
let wagen = null, eigen = lies('eigen', false);                       // eigen: Verbrauch selbst eingetragen, geht vor Modellwert
const ohneSprit = () => !!wagen && !kraftstoff(wagen);
function zeigeCo2() {
  if (!linie.length) return;
  const text = $('wagen').value.trim(), l100 = +$('verbrauch').value, sorte = $('sorte').value, kg = x => `${zahl(x)} kg`;
  const modell = wagen && !(eigen && !ohneSprit()), c = modell ? fuerStrecke(wagen, km) : mitVerbrauch(sorte, l100, km);
  if (!c) return $('co2').replaceChildren(p('leer', 'CO₂ ist gerade nicht berechenbar.'));
  // Auto mit Herstellung von Kraftstoff oder Strom, sonst wäre der Vergleich mit den Öffis nicht fair
  const auto = gesamt(c, modell ? kraftstoff(wagen) === 'Diesel' : sorte === 'Diesel');
  const beste = empfehlung(), v = beste && (beste.kg != null ? beste : oeffis.find(x => x.kg != null)) || null;
  const max = Math.max(auto, v?.kg || 0), weniger = v ? auto - v.kg : 0;
  const balken = (name, wert, klasse) => el('div', { class: `balken ${klasse}` }, el('span', {}, name), el('strong', {}, `${kg(wert)} CO₂`), el('i', { style: `width:${Math.max(1, wert / max * 100)}%` }));
  $('co2').replaceChildren(balken(`Auto: ${modell ? wagen.text : `${zahl(l100)} l/100 km ${sorte}`}`, auto, 'auto'), v ? balken('Öffis', v.kg, 'oeffi') : p('leer', oeffis ? Array.isArray(oeffis) ? 'Keine Öffi-Verbindung für den Vergleich gefunden.' : 'Öffis sind gerade nicht abrufbar.' : 'Öffis werden geladen …'),
    !v ? '' : weniger > 0 ? p('ruhig', `Mit den Öffis sparst du auf dieser Fahrt ${kg(weniger)} CO₂, das sind ${Math.round(weniger / auto * 100)} % weniger.`) : p('leer', 'Das Auto verursacht auf dieser Fahrt nicht mehr CO₂ als die Öffis.'),
    text && !wagen ? p('klein', `„${text}“ ist nicht ausgewählt. Bitte oben einen Vorschlag anklicken. Die Liste enthält Neuwagen aus ${jahrgaenge()}. Fehlt dein Auto, trägst du den Verbrauch ein.`)
      : !wagen ? p('klein', 'Für dein Auto wählst du oben das Modell oder trägst den Verbrauch ein.') : '');

  // Einzelheiten zum Aufklappen
  const aendern = el('button', { type: 'button', class: 'link' }, 'Verbrauch ändern');
  aendern.addEventListener('click', () => $('verbrauch').focus());
  const zeilen = c.art === 'strom' ? [p('', `Auto: ${zahl(c.kwh)} kWh, 0 kg aus dem Auspuff, ${kg(auto)} bei der Stromerzeugung.`),
      p('klein', 'Normverbrauch (WLTP) mit deutschem Durchschnittsstrom. Mit Ökostrom ist es weniger, im Winter und bei hohem Tempo mehr.')]
    : [p('', `Auto: ${kg(c.kg)} aus dem Auspuff (${Math.round(c.g)} g/km, ca. ${zahl(c.liter)} l) und ${kg(auto - c.kg)} für die Herstellung des Kraftstoffs.`),
      !modell ? p('klein', wagen ? `Gerechnet mit deinem Verbrauch statt dem Modellwert für ${wagen.text}.` : 'Gerechnet mit dem Verbrauch unter „Günstig tanken“.')
        : wagen.nefz ? p('ereignis', `Gerechnet mit der alten Messnorm NEFZ. Sie liegt meist deutlich unter dem Alltag${c.plugin ? ', bei Plug-in-Hybriden ganz besonders' : ''}. Genauer wird es mit deinem echten Verbrauch.`)
        : c.plugin ? p('ereignis', `Der Normwert von ${kg(c.norm)} aus dem Auspuff gilt nur, wenn du sehr oft lädst. Laut EU-Kommission stoßen Plug-in-Hybride im Alltag im Schnitt 100 g/km mehr aus. Der Ladestrom ist nicht mitgerechnet.`)
        : p('klein', `Verbrauch laut Tabelle: ${zahl(wagen.liter)} l/100 km. Nach Norm (WLTP) wären es ${kg(c.norm)} aus dem Auspuff${c.von !== c.bis ? `, je nach Motor ${kg(c.von)} bis ${kg(c.bis)}` : ''}.${c.mehr ? ` Laut EU-Kommission sind es im Alltag im Schnitt ${zahl(c.mehr)} % mehr, das ist eingerechnet.` : ''}`),
      p('klein', 'Du kennst deinen echten Verbrauch? ', aendern)];
  $('co2-einzelheiten').replaceChildren(...zeilen, v ? p('', `Öffis: ${v.linien.map(t => t.name).join(' → ')}, siehe „Mit Bahn und Bus“.`) : '',
    p('klein', 'Alle Werte gelten für eine Person und eine Fahrt. Bei den Öffis sind es Durchschnittswerte für Deutschland, Strom und Kraftstoff samt Herstellung.'));
}
// ---------- Bahn und Bus ----------
const offeneFahrten = new Set();
let oeffis = null, ausfaelle = [], oeffiAbbruch, oeffiPause;                                      // null: lädt noch, 'fehler' oder Liste
async function ladeOeffis() {
  oeffiAbbruch?.abort(); oeffis = null; ausfaelle = []; $('oeffi-stand').hidden = true; zeigeOeffis();
  const dieser = oeffiAbbruch = new AbortController(), w = wunsch();
  let ergebnis;
  try { ergebnis = await verbindungen(linie[0], linie[linie.length - 1], { zeit: new Date(w.ms ?? Date.now()), ankunft: w.art === 'an' }, dieser.signal); } catch { ergebnis = 'fehler'; }
  if (dieser.signal.aborted) return;
  if (Array.isArray(ergebnis)) {                                      // ausgefallene Verbindungen nennen, aber nicht empfehlen
    ausfaelle = [...new Set(ergebnis.flatMap(v => v.ausfall).map(t => `${t.name} um ${uhr(t.ab)} Uhr ab ${t.von}`))];
    ergebnis = ergebnis.filter(v => !v.ausfall.length);
  }
  oeffis = ergebnis; zeigeOeffis();
  $('oeffi-uhr').textContent = `Stand ${uhr(Date.now())} Uhr`; $('oeffi-stand').hidden = false;
  $('oeffi-neu').disabled = true; clearTimeout(oeffiPause);           // schont Transitous
  oeffiPause = setTimeout(() => { $('oeffi-neu').disabled = false; }, 30000);
}
$('oeffi-neu').addEventListener('click', () => { if (linie.length) ladeOeffis(); });
// Ankunft bis: möglichst spät los. Sonst: möglichst früh da.
function empfehlung() {
  if (!Array.isArray(oeffis)) return null;
  const w = wunsch(), passend = w.art === 'an' ? oeffis.filter(v => +v.an <= w.ms) : oeffis;
  return [...passend].sort(w.art === 'an' ? (a, b) => b.ab - a.ab || a.min - b.min : (a, b) => a.an - b.an || b.ab - a.ab)[0] || oeffis[0];
}
// Losfahrzeit für Auto und Öffis im selben Aufbau
const marke = s => s ? el('span', { class: `puls ${s[0]}` }, s[1]) : '';
function losfahren(ab, an, zusatz, status) {
  const weg = wunsch().art === 'an' && ab < Date.now() - 60000;       // Ankunft zu knapp gewählt
  return [p(weg ? 'los stau' : 'los', weg ? `Du hättest um ${tag(ab)}${uhr(ab)} Uhr losfahren müssen` : `Losfahren: ${tag(ab)}${uhr(ab)} Uhr`), p('', `Ankunft ${tag(an)}${uhr(an)} Uhr`, marke(status), ` · ${zusatz}`)];
}
const uhr = d => new Date(d).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
const tag = d => new Date(d).toDateString() === new Date().toDateString() ? '' : `${new Date(d).toLocaleDateString('de-DE', { weekday: 'short', day: 'numeric', month: 'numeric' })} `;
function zeigeOeffis() {
  if (!linie.length) return;
  zeigeCo2();
  $('ausfaelle').replaceChildren(...ausfaelle.map(a => p('ereignis', `Fällt aus: ${a}`)));
  if (!Array.isArray(oeffis)) return $('oeffis').replaceChildren(p('leer', oeffis ? 'Verbindungen sind gerade nicht abrufbar.' : 'Verbindungen werden geladen …'));
  if (!oeffis.length) return $('oeffis').replaceChildren(p('leer', 'Keine Verbindung zu dieser Zeit mit höchstens 30 Minuten Fußweg zur Haltestelle gefunden.'));
  const melder = t => marke(puenktlich(t));
  const an = t => el('span', { class: !t.live ? '' : t.spaetAn > 0 ? 'stau' : 'gut' }, `an ${uhr(t.an)}`);
  // Plus und Minus zwischen Einstieg und Ausstieg zeigen die Haltestellen dazwischen
  const fahrt = t => {
    if (!t.halte.length) return p('', `${t.von} → ${t.nach}, `, an(t));
    const key = `${t.name}|${t.von}|${t.nach}`, n = t.halte.length;
    const liste = el('ul', { class: 'halte' }, t.halte.map(h => el('li', {}, el('span', { class: 'zeit' }, uhr(h.zeit)), ` ${h.name}`, h.entfaellt ? ' (Halt entfällt)' : '')));
    const knopf = el('button', { type: 'button', class: 'plus' });
    const setze = auf => {
      liste.hidden = !auf; knopf.textContent = auf ? '−' : '+'; knopf.setAttribute('aria-expanded', String(auf));
      knopf.title = `${n === 1 ? '1 Haltestelle' : `${n} Haltestellen`} ${auf ? 'ausblenden' : 'anzeigen'}`; knopf.setAttribute('aria-label', knopf.title);
      auf ? offeneFahrten.add(key) : offeneFahrten.delete(key);       // bleibt beim Aktualisieren offen
    };
    knopf.addEventListener('click', () => setze(liste.hidden)); setze(offeneFahrten.has(key));
    return [p('', `${t.von} `, knopf, ` ${t.nach}, `, an(t)), liste];
  };
  const kurz = v => [dauer(v.min), v.umstiege ? `${v.umstiege}× umsteigen` : 'ohne Umstieg'].join(' · ');
  const weg = v => el('ul', { class: 'liste' }, v.teile.filter(t => !t.zuFuss || t.min > 0).map(t => el('li', {}, el('span', { class: 'zeit' }, uhr(t.ab)), ` ${t.icon} `, t.zuFuss ? `${t.min} min zu Fuß` : el('strong', {}, t.name),
    t.zuFuss ? '' : melder(t), t.zuFuss ? '' : fahrt(t))));
  const beste = empfehlung(), andere = oeffis.filter(v => v !== beste);
  const w = wunsch(), frueh = w.art === 'an' && w.ms - beste.an > 3600000;
  $('oeffis').replaceChildren(...losfahren(+beste.ab, +beste.an, kurz(beste), ankunftStatus(beste)), frueh ? p('ereignis', `Eine spätere Verbindung, die noch bis ${uhr(w.ms)} Uhr ankommt, wurde nicht gefunden.`) : '', weg(beste),
    andere.length ? el('details', { class: 'weitere' }, el('summary', {}, andere.length === 1 ? '1 weitere Verbindung' : `${andere.length} weitere Verbindungen`),
      andere.map(v => el('details', { class: 'verbindung' }, el('summary', {}, el('span', { class: 'zeit' }, `${tag(v.ab)}${uhr(v.ab)} – ${uhr(v.an)}`), marke(ankunftStatus(v)), el('small', {}, kurz(v)),
        el('small', {}, v.linien.flatMap((t, i) => [i ? ' → ' : '', `${t.icon} ${t.name}`, melder(t)]))), weg(v)))) : '');
}

// ---------- Wunschzeit im Kopf, gilt für Auto und Öffis ----------
const alsEingabe = d => new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
function wunsch() { const art = $('wann').value; return art === 'jetzt' ? { art } : { art, ms: +new Date($('zeitpunkt').value) }; }
let zeitGeaendert = false, zeitWarten;
$('wann').value = 'jetzt';                                            // manche Browser stellen sonst die alte Auswahl wieder her
$('wann').addEventListener('change', () => {
  const jetzt = $('wann').value === 'jetzt', d = new Date(), f = $('zeitpunkt');
  f.hidden = jetzt; f.required = !jetzt; f.disabled = jetzt;
  f.min = alsEingabe(d); f.max = alsEingabe(new Date(+d + 14 * 864e5));   // so weit reicht die Wettervorhersage
  if (!jetzt && !zeitGeaendert) {                                     // Vorschlag: nächster Werktag, Abfahrt 7 Uhr oder Ankunft 8 Uhr
    do d.setDate(d.getDate() + 1); while ([0, 6].includes(d.getDay()));
    d.setHours($('wann').value === 'an' ? 8 : 7, 0, 0, 0); f.value = alsEingabe(d);
  }
  neueZeit();
});
$('zeitpunkt').addEventListener('input', () => { zeitGeaendert = true; neueZeit(); });
function neueZeit() {
  clearTimeout(zeitWarten);
  if (!linie.length || !worker) return;
  zeitWarten = setTimeout(() => {                                     // erst wenn die Eingabe ruht: eine Anfrage statt vieler
    if (!linie.length || !worker || !$('zeitpunkt').checkValidity()) return;
    worker.postMessage({ typ: 'zeit', zeit: wunsch() }); ladeOeffis();
  }, 900);
}

// Verbrauch aus der Fahrzeugtabelle. Ein selbst eingetragener Wert geht vor.
function tabellenwert(a) { if (kraftstoff(a)) $('verbrauch').value = Math.max(1, a.liter).toFixed(1); }
function nimmWagen(a) {
  wagen = a; merke('wagen', a?.id ?? null);
  if (a) {
    eigen = false; merke('eigen', false);
    const k = kraftstoff(a);
    if (k === 'Diesel') $('sorte').value = 'Diesel'; else if (k && $('sorte').value === 'Diesel') $('sorte').value = 'E10';
    tabellenwert(a); merkeAuto();
  }
  if (ohneSprit()) { $('preise').replaceChildren(); spritEbene?.remove(); }
  spritBereit(); zeigeCo2(); zeigeRast();
  if (a && !ohneSprit() && !preise && !$('bestaetigen').disabled && $('sprit').checkValidity()) ladePreise(true);   // Wechsel vom Elektroauto
}
const merkeAuto = () => merke('auto', { sorte: $('sorte').value, verbrauch: +$('verbrauch').value, liter: +$('liter').value });
$('verbrauch').addEventListener('input', () => { eigen = true; merke('eigen', true); merkeAuto(); zeigeCo2(); });
$('sorte').addEventListener('change', () => {
  if (wagen && (kraftstoff(wagen) === 'Diesel') !== ($('sorte').value === 'Diesel')) { eigen = true; merke('eigen', true); }
  merkeAuto(); zeigeCo2(); zeigeRast();
});

// ---------- Vorschläge beim Tippen: Adressen (Photon) und Autos (eigene Liste) ----------
const wahl = { start: null, ziel: null, wagen: null }, schliesse = {};
function vorschlag(f) {
  const p = f.properties, istOrt = ['city', 'district', 'locality', 'county'].includes(p.type);
  const strasse = p.street && p.housenumber ? `${p.street} ${p.housenumber}` : p.street;
  // Benannte Orte wie "Köln Hauptbahnhof" behalten ihren Namen, Adressen bestehen aus Straße und Nummer
  const titel = p.name || strasse, stadt = [p.postcode, p.city || p.county].filter(Boolean).join(' ');
  if (!titel) return null;
  return { titel, geometry: f.geometry, properties: p,
    zusatz: istOrt ? [p.city !== p.name && p.city, p.state].filter(Boolean).join(', ') : [p.name && strasse !== p.name && strasse, stadt].filter(Boolean).join(', '),
    text: istOrt ? [titel, p.city !== p.name && p.city].filter(Boolean).join(', ') : [titel, stadt].filter(Boolean).join(', ') };
}
async function adressen_suchen(text, signal) {
  const q = new URLSearchParams({ q: text, limit: 10, lang: 'de', bbox: '5.8,47.2,15.1,55.1' });
  const r = await fetch(`https://photon.komoot.io/api/?${q}`, { signal });
  if (!r.ok) return [];
  const daten = await r.json(), gesehen = new Set();
  return daten.features.filter(f => f.properties.countrycode === 'DE').map(vorschlag).filter(Boolean)
    .filter(v => { const k = `${v.titel}|${v.zusatz}`.toLowerCase(); return !gesehen.has(k) && gesehen.add(k); })
    .filter((v, _, alle) => v.zusatz || !alle.some(x => x.zusatz && x.titel === v.titel)).slice(0, 5);  // "Regen" neben "Regen, Bayern" wäre doppelt
}
function autovervollstaendigung(id, quelle, { ab, pause, danach }) {
  const feld = $(id), liste = $(`${id}-liste`);
  let eintraege = [], aktiv = -1, warten, abbruch;
  const zu = schliesse[id] = () => {
    clearTimeout(warten); abbruch?.abort(); eintraege = []; aktiv = -1; liste.hidden = true; liste.replaceChildren();
    feld.setAttribute('aria-expanded', 'false'); feld.removeAttribute('aria-activedescendant');
  };
  const markiere = i => {
    aktiv = i;
    [...liste.children].forEach((li, n) => li.setAttribute('aria-selected', String(n === i)));
    i < 0 ? feld.removeAttribute('aria-activedescendant') : feld.setAttribute('aria-activedescendant', `${id}-v${i}`);
  };
  const nimm = i => { const v = eintraege[i]; feld.value = v.text; wahl[id] = v; zu(); danach?.(v); };
  feld.addEventListener('input', () => {
    zu();
    const text = feld.value.trim();
    if (text.length < ab) return;
    warten = setTimeout(async () => {                                 // erst nach einer kurzen Tipppause anfragen
      const dieser = abbruch = new AbortController();
      try {
        const gefunden = await quelle(text, dieser.signal);
        if (dieser.signal.aborted) return;
        eintraege = gefunden;
      } catch { return; }                                             // ohne Vorschläge geht die Eingabe weiter von Hand
      if (!eintraege.length) return;
      liste.replaceChildren(...eintraege.map((v, i) => {
        const li = el('li', { id: `${id}-v${i}`, role: 'option', 'aria-selected': 'false' }, v.titel, v.zusatz ? el('small', {}, v.zusatz) : '');
        li.addEventListener('pointerdown', e => e.preventDefault());  // Feld behält den Fokus
        li.addEventListener('click', () => nimm(i));
        return li;
      }));
      liste.hidden = false; feld.setAttribute('aria-expanded', 'true');
    }, pause);
  });
  feld.addEventListener('keydown', e => {
    if (!eintraege.length) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); const n = eintraege.length; markiere(e.key === 'ArrowDown' ? (aktiv + 1) % n : (aktiv <= 0 ? n : aktiv) - 1); }
    else if (e.key === 'Enter' && aktiv >= 0) { e.preventDefault(); nimm(aktiv); }
    else if (e.key === 'Escape') { e.preventDefault(); zu(); }
  });
  feld.addEventListener('blur', zu);
}
autovervollstaendigung('start', adressen_suchen, { ab: 3, pause: 300, danach: () => { if (!$('ziel').value) $('ziel').focus(); } });
autovervollstaendigung('ziel', adressen_suchen, { ab: 3, pause: 300 });
autovervollstaendigung('wagen', async text => sucheAutos(text), { ab: 2, pause: 60, danach: nimmWagen });
$('wagen').addEventListener('input', () => { if (wagen) nimmWagen(null); else zeigeCo2(); });
ladeAutos().then(() => {
  const a = autoMitId(lies('wagen', null));
  if (a && !$('wagen').value) { wagen = a; $('wagen').value = a.text; if (!eigen) { tabellenwert(a); merkeAuto(); } spritBereit(); zeigeRast(); }
  $('auto-jahre').textContent = jahrgaenge();
  if (jahrgaenge().includes('bis')) $('wagen').placeholder = 'Modell und Baujahr, z. B. VW Golf 2015';
  zeigeCo2();
}).catch(() => { $('wagen').placeholder = 'Modellliste gerade nicht verfügbar'; });

// ---------- Strecke prüfen ----------
let worker, fertig = false, spritEbene;
function zuruecksetzen() {
  oeffiAbbruch?.abort(); worker?.terminate(); worker = null; fertig = false; spritEbene?.remove(); spritEbene = null;
  for (const id of ['status', 'fehler']) $(id).hidden = true;
  offeneFahrten.clear(); rast = preise = null; lage = null; verkehrUhr = ''; clearTimeout(verkehrPause); verkehrEbene?.remove(); verkehrEbene = null; $('verkehr-neu').hidden = true;
  $('ergebnis').classList.add('nur-karte'); ebene?.remove(); ebene = null; linie = []; ausrichten();
  $('preise').replaceChildren(); $('auto-zeit').replaceChildren(); $('verkehr-hinweis').hidden = true;
  for (const id of ['fahrt', 'verkehr', 'rast']) $(id).replaceChildren(p('leer', 'Wird geladen …'));
}
$('suche').addEventListener('submit', e => {
  e.preventDefault(); zuruecksetzen(); for (const zu of Object.values(schliesse)) zu();
  worker = new Worker('worker.js?v=2852d3f3', { type: 'module' });
  worker.onmessage = ({ data }) => zeige[data.schritt](data.daten);
  worker.onerror = () => zeige.fehler({ bei: 'strecke', text: 'Die Berechnung konnte nicht gestartet werden. Bitte die Seite neu laden.' });
  worker.postMessage({ typ: 'strecke', start: $('start').value.trim(), ziel: $('ziel').value.trim(), startWahl: wahl.start, zielWahl: wahl.ziel, zeit: wunsch() });
});
// Neue Eingabe: Ergebnis und Bestätigung gelten nicht mehr
for (const id of ['start', 'ziel']) $(id).addEventListener('input', () => { wahl[id] = null; if (worker) zuruecksetzen(); });
// ---------- Eigener Standort als voreingestellter Start ----------
async function adresseBei({ latitude, longitude }) {
  const q = new URLSearchParams({ lat: latitude.toFixed(5), lon: longitude.toFixed(5), lang: 'de', limit: 10, radius: 0.5 });
  const r = await fetch(`https://photon.komoot.io/reverse?${q}`, { signal: AbortSignal.timeout(10000) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const alle = (await r.json()).features || [], de = alle.filter(f => f.properties.countrycode === 'DE');
  if (alle.length && !de.length) return null;                         // Ausland
  const f = de.find(x => x.properties.street && x.properties.housenumber) || de.find(x => x.properties.street) || de[0];
  if (!f) return null;
  // Straße und Nummer statt des Namens, sonst stünde dort z. B. ein Geschäft im selben Haus
  return vorschlag(f.properties.street ? { ...f, properties: { ...f.properties, name: f.properties.housenumber ? undefined : f.properties.street } } : f);
}
async function standort(automatisch) {
  const info = t => { $('standort-info').textContent = t; $('standort-info').hidden = !t; }, feld = $('start'), vorher = feld.value;
  const frei = () => feld.value === vorher;                           // inzwischen Getipptes nie überschreiben
  if (!navigator.geolocation) return automatisch || info('Dein Browser kann den Standort nicht bestimmen.');
  $('standort').disabled = true; info(automatisch ? '' : 'Standort wird gesucht …');
  try {
    const { coords } = await new Promise((ja, nein) => navigator.geolocation.getCurrentPosition(ja, nein, { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 }));
    if (!frei()) return info('');
    const v = await adresseBei(coords);
    if (!frei()) return info('');
    if (!v) return info('An deinem Standort wurde keine Adresse in Deutschland gefunden. Bitte den Start eintippen.');
    if (worker) zuruecksetzen();
    schliesse.start(); feld.value = v.text; wahl.start = v;
    info(coords.accuracy > 300 ? `Dein Standort ist nur auf etwa ${coords.accuracy < 1000 ? `${Math.round(coords.accuracy / 100) * 100} m` : `${zahl(coords.accuracy / 1000, coords.accuracy < 10000 ? 1 : 0)} km`} genau. Bitte den Start prüfen.` : '');
  } catch (e) {
    info(automatisch ? '' : e.code === 1 ? 'Der Standort ist für diese Seite gesperrt. Du kannst ihn in den Browser-Einstellungen erlauben oder den Start eintippen.' : 'Der Standort ist gerade nicht verfügbar. Bitte den Start eintippen.');
  } finally { $('standort').disabled = false; }
}
$('standort').addEventListener('click', () => standort(false));
$('start').addEventListener('input', () => { $('standort-info').hidden = true; });
if (!$('start').value) standort(true);                                // beim Öffnen, der Browser fragt vorher um Erlaubnis

$('tauschen').addEventListener('click', () => { [$('start').value, $('ziel').value] = [$('ziel').value, $('start').value]; [wahl.start, wahl.ziel] = [wahl.ziel, wahl.start]; if (worker) zuruecksetzen(); });
$('beispiel').addEventListener('click', () => { wahl.start = wahl.ziel = null; $('start').value = 'Bahnhofplatz 9, 90443 Nürnberg'; $('ziel').value = 'Bayerstraße 10A, 80335 München'; $('suche').requestSubmit(); });

// ---------- Spritpreise: automatisch nach "Strecke prüfen", aber nur bei eindeutigem Start und Ziel ----------
function spritBereit() {
  const sicher = adressen?.start.sicher && adressen?.ziel.sicher;
  $('bestaetigen').disabled = !fertig || !sicher;
  for (const id of ['tankfelder', 'keybereich', 'bestaetigen']) $(id).hidden = ohneSprit();
  if (ohneSprit()) return $('sprit-info').textContent = wagen.antrieb === 'Elektro' ? 'Dein Auto fährt elektrisch, deshalb stehen hier keine Spritpreise. Ladekosten sind nicht eingerechnet: Sie hängen von Ladekarte oder App ab, und uns ist keine freie Quelle mit aktuellen Ladepreisen für ganz Deutschland bekannt. Ladesäulen an der Autobahn stehen weiter unten.' : 'Für Autogas liefert Tankerkönig keine Preise.';
  $('sprit-info').textContent = sicher === false ? 'Start oder Ziel wurde nicht genau gefunden. Bitte die Adresse oben korrigieren, dann lassen sich Preise laden.'
    : 'Die Preise laden automatisch, höchstens eine Anfrage alle 5 Minuten. Das schont den kostenlosen Dienst Tankerkönig.';
}
$('sprit').addEventListener('submit', e => { e.preventDefault(); ladePreise(false); });
function ladePreise(automatisch) {
  if (ohneSprit()) return;                                            // Elektro und Autogas: keine Anfrage an Tankerkönig
  const key = $('key').value.trim();
  if (!(PREISDIENST && !key) && !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(key)) {
    if (automatisch && !key) return;                                  // ohne Preisdienst und Key gibt es nichts zu laden
    $('keybereich').open = true; if (!automatisch) $('key').focus();
    return $('preise').replaceChildren(p('leer', key ? 'Dieser Key hat nicht das richtige Format.' : 'Für Spritpreise brauchst du einen eigenen Tankerkönig-Key.'));
  }
  merke('key', key); merkeAuto();
  $('bestaetigen').disabled = true; $('preise').replaceChildren(p('leer', 'Preise werden geladen …'));
  letzteAnfrage = lies('anfrage', letzteAnfrage);
  worker.postMessage({ typ: 'tanken', key, dienst: key ? '' : PREISDIENST, speicher: {
    bereiche: bereiche.filter(b => Date.now() - b.zeit < 18e5).map(({ zeit, ...b }) => ({ ...b, alter_s: Math.round((Date.now() - zeit) / 1000) })),
    letzte_anfrage_s: letzteAnfrage ? Math.round((Date.now() - letzteAnfrage) / 1000) : null,
    config: { fuel_type: $('sorte').value, consumption_l_per_100km: $('verbrauch').value, tank_liters: $('liter').value }
  } });
}
$('key-weg').addEventListener('click', () => { $('key').value = ''; try { localStorage.removeItem('pendler.key'); } catch { /* egal */ } });
