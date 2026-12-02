// Verkeersongelukken uit de open data van het NDW (Nationaal Dataportaal Wegverkeer): de meldingen die
// Rijkswaterstaat, provincies en gemeenten zelf doorgeven. Elke paar minuten bijgewerkt.
// Ongelukken komen in de radar ("🚨 112 live"). Meldt P2000 op dezelfde plek ook brandweer of een
// traumaheli, dan voegen ze samen tot één incident (en is het ernstig: melding + breaking-bericht).
// Uitzetten: NDW=uit in .env.
import zlib from "node:zlib";
import { config } from "./config.js";
import { db, setSetting, getSetting } from "./db.js";
import { reverseGeocode } from "./places.js";

const FEED = "https://opendata.ndw.nu/veiligheidsgerelateerde_informatie_srti.xml.gz";

/** Straat/weg en plaats bij coördinaten (PDOK, het officiële adressenregister). */
async function whereIs(lat, lon) {
  let street = null, town = null;
  try {
    const r = await fetch(`https://api.pdok.nl/bzk/locatieserver/search/v3_1/reverse?lat=${lat}&lon=${lon}&type=weg&rows=1&distance=500`, { headers: { "user-agent": config.userAgent }, signal: AbortSignal.timeout(8000) });
    const d = (await r.json()).response?.docs?.[0];
    if (d?.weergavenaam) [street, town] = d.weergavenaam.split(/,\s*/);
  } catch { /* hieronder verder */ }
  const place = await reverseGeocode(lat, lon).catch(() => null);
  return { street: street || null, town: town || place?.name || null, slug: place?.slug || null };
}

/** Eén ronde: nieuwe ongelukken ophalen en in de radar zetten. */
export async function scanNdw({ log = () => {}, onSevere = null } = {}) {
  const res = await fetch(FEED, { headers: { "user-agent": config.userAgent }, signal: AbortSignal.timeout(30000) });
  if (!res.ok) throw new Error(`NDW ${res.status}`);
  const xml = zlib.gunzipSync(Buffer.from(await res.arrayBuffer())).toString("utf8");
  const seen = db.prepare("SELECT 1 FROM p2000_seen WHERE guid = ?");
  const markSeen = db.prepare("INSERT OR IGNORE INTO p2000_seen (guid, seen_at) VALUES (?, ?)");
  const now = new Date().toISOString();
  let added = 0;
  for (const m of xml.matchAll(/<sit:situation id="([^"]+)">([\s\S]*?)<\/sit:situation>/g)) {
    const [, id, body] = m;
    if (!/xsi:type="sit:Accident"/.test(body)) continue;
    const guid = `ndw:${id}`;
    if (seen.get(guid)) continue;
    const created = (/<sit:situationRecordCreationTime>([^<]+)</.exec(body) || [])[1];
    const lat = Number((/<loc:latitude>([^<]+)</.exec(body) || [])[1]);
    const lon = Number((/<loc:longitude>([^<]+)</.exec(body) || [])[1]);
    if (!created || isNaN(lat) || Date.now() - Date.parse(created) > 3 * 3600_000) { markSeen.run(guid, now); continue; }
    markSeen.run(guid, now);
    const { street, town, slug } = await whereIs(lat, lon);
    if (!town) continue;
    const road = /^(A|N)\d+/i.exec(street || "");
    const kind = road ? `Ongeluk op de ${road[0].toUpperCase()}` : /rijksweg|snelweg/i.test(street || "") ? "Ongeluk op de snelweg" : "Verkeersongeluk";
    const at = new Date(created).toISOString();
    const key = `${town.toLowerCase()}|${(street || "").toLowerCase()}`;
    // Meldt P2000 hier (zelfde straat, of zelfde plaats binnen 30 minuten) al iets? Dan samenvoegen.
    let inc = db.prepare("SELECT * FROM p2000_incidents WHERE key = ? AND last_at >= ? ORDER BY id DESC LIMIT 1").get(key, new Date(Date.parse(at) - 60 * 60_000).toISOString())
      || db.prepare("SELECT * FROM p2000_incidents WHERE town = ? AND last_at >= ? AND services NOT LIKE '%\"weg\"%' ORDER BY id DESC LIMIT 1").get(town, new Date(Date.parse(at) - 30 * 60_000).toISOString());
    if (inc) {
      const services = [...new Set([...JSON.parse(inc.services), "weg"])];
      // Brandweer of traumaheli bij een verkeersongeluk: ernstig
      const level = services.includes("traumaheli") || (services.includes("brandweer") && /beknel|ongeval|ongeluk/i.test(inc.kind + inc.summary)) ? 3 : inc.level;
      db.prepare("UPDATE p2000_incidents SET services = ?, level = ?, messages = messages + 1, last_at = ? WHERE id = ?").run(JSON.stringify(services), level, at, inc.id);
      inc = db.prepare("SELECT * FROM p2000_incidents WHERE id = ?").get(inc.id);
      if (inc.level >= 3 && !inc.notified && !inc.dismissed && onSevere) {
        db.prepare("UPDATE p2000_incidents SET notified = 1 WHERE id = ?").run(inc.id);
        await onSevere(inc);
      }
    } else {
      db.prepare(`INSERT INTO p2000_incidents (key, level, kind, street, town, place_slug, first_at, last_at, services, summary) VALUES (?,?,?,?,?,?,?,?,?,?)`)
        .run(key, 2, kind, street, town, slug, at, at, JSON.stringify(["weg"]), `${kind} gemeld door de wegbeheerder${street ? ` op ${street}` : ""} in ${town}`);
    }
    added++;
  }
  setSetting("ndw_last_scan", now);
  if (added) log(`NDW: ${added} nieuwe ongelukken`);
  return added;
}
export const lastNdwScan = () => getSetting("ndw_last_scan");
