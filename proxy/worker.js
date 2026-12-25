// Zwischendienst für Spritpreise (Cloudflare Worker). Der Tankerkönig-Key liegt nur hier als Geheimnis TANKERKOENIG_KEY.
import { DurableObject } from 'cloudflare:workers';

const FRISCH_MS  = 5 * 60000;    // so lange werden Preise wiederverwendet
const ABSTAND_MS = 61000;        // Tankerkönig erlaubt eine Anfrage pro Minute
const FELDER = ['id', 'name', 'brand', 'street', 'houseNumber', 'postCode', 'place', 'lat', 'lng', 'e5', 'e10', 'diesel', 'isOpen'];

export default {
  async fetch(req, env) {
    const herkunft = req.headers.get('Origin'), url = new URL(req.url);
    if (!env.ERLAUBT.split(',').includes(herkunft)) return new Response('Nicht erlaubt', { status: 403 });
    const antwort = (daten, status = 200) => Response.json(daten, { status, headers: { 'Access-Control-Allow-Origin': herkunft, Vary: 'Origin', 'Cache-Control': 'no-store' } });
    if (req.method !== 'GET' || url.pathname !== '/preise') return antwort({ ok: false, message: 'Unbekannte Anfrage' }, 404);
    const [lat, lng, rad] = ['lat', 'lng', 'rad'].map(k => parseFloat(url.searchParams.get(k)));
    if (!(lat > 47 && lat < 55.2 && lng > 5.8 && lng < 15.1 && rad >= 1 && rad <= 25)) return antwort({ ok: false, message: 'Ungültiger Bereich' }, 400);
    // Ein einziges Objekt für alle Besucher, sonst gälte der Mindestabstand nur je Rechenzentrum
    return antwort(await env.TOR.get(env.TOR.idFromName('alle')).preise(lat, lng, rad));
  }
};

export class Tor extends DurableObject {
  async preise(lat, lng, rad) {
    const jetzt = Date.now(), speicher = this.ctx.storage;
    // Vorhandene Preise nutzen, wenn ein frischer Bereich den gewünschten ganz enthält
    for (const [k, b] of await speicher.list({ prefix: 'b:' })) {
      if (jetzt - b.zeit >= FRISCH_MS) await speicher.delete(k);
      else if (km(lat, lng, b.lat, b.lng) + rad <= b.rad + 0.01) return { ok: true, alter_s: Math.round((jetzt - b.zeit) / 1000), stations: b.stations };
    }
    const tag = new Date(jetzt).toISOString().slice(0, 10);
    const z = await speicher.get('zaehler') || {}, anzahl = z.tag === tag ? z.anzahl : 0;
    const warten_s = Math.ceil(((z.zeit || 0) + ABSTAND_MS - jetzt) / 1000);
    if (warten_s > 0) return { ok: false, warten_s, message: `Gerade wurden schon Preise abgefragt. Bitte in ${warten_s} Sekunden noch einmal versuchen.` };
    if (anzahl >= Number(this.env.TAGESGRENZE)) return { ok: false, warten_s: 3600, message: 'Das Tageslimit für Preisabfragen ist erreicht. Morgen geht es weiter.' };
    await speicher.put('zaehler', { tag, anzahl: anzahl + 1, zeit: jetzt });      // vor dem Abruf, damit auch Fehlversuche zählen
    try {
      const q = new URLSearchParams({ lat, lng, rad, type: 'all', apikey: this.env.TANKERKOENIG_KEY });
      const r = await fetch(`${this.env.TK_URL || 'https://creativecommons.tankerkoenig.de'}/json/list.php?${q}`, { signal: AbortSignal.timeout(10000) });
      const a = await r.json();
      if (a.ok !== true || !Array.isArray(a.stations)) throw new Error('keine Preise');
      const stations = a.stations.map(s => Object.fromEntries(FELDER.map(f => [f, s[f]])));
      await speicher.put(`b:${jetzt}`, { lat, lng, rad, zeit: jetzt, stations });
      return { ok: true, alter_s: 0, stations };
    } catch { return { ok: false, message: 'Tankerkönig antwortet gerade nicht.' }; }   // Fehlertexte könnten den Key enthalten
  }
}

const bogen = x => x * Math.PI / 180;
const km = (aLat, aLng, bLat, bLng) => Math.hypot(bogen(bLng - aLng) * Math.cos(bogen((aLat + bLat) / 2)), bogen(bLat - aLat)) * 6371;
