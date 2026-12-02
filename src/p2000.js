// P2000: live alarmeringen van brandweer en hulpdiensten. De snelste bron die er is.
//
//  - Elke minuut de openbare feed van alarmeringen.nl (alle P2000-meldingen van Nederland).
//  - Alleen ernstige meldingen tellen. Ambulanceritten, reanimaties, automatische brandmeldingen en kleine
//    meldingen (schoorsteen, container, liftopsluiting) gooien we direct weg: daar staan soms medische
//    gegevens van mensen in, en het is geen nieuws.
//  - Meldingen over hetzelfde incident (zelfde straat en plaats, binnen een uur) worden samengevoegd.
//  - Ernstig (grote brand, explosie, GRIP, trein-/vliegtuigongeluk, persoon te water...):
//    melding op je telefoon + meteen een kort breaking-artikel in Snel keuren (zonder huisnummer).
//  - Belangrijk (woningbrand met spoed, beknelling, traumaheli, gaslek): zichtbaar in de radar.
// Uitzetten: P2000=uit in .env. Alleen een melding, geen automatisch artikel: P2000_ARTIKEL=uit.
import { XMLParser } from "fast-xml-parser";
import { config } from "./config.js";
import { db, getSetting, setSetting } from "./db.js";
import { resolveName } from "./places.js";

// Feed met P2000-meldingen (alleen een bron die automatisch ophalen toestaat). Leeg = alleen de eigen ontvanger.
const FEED = process.env.P2000_FEED || "";
const parser = new XMLParser({ ignoreAttributes: true });

db.exec(`
CREATE TABLE IF NOT EXISTS p2000_incidents (
  id INTEGER PRIMARY KEY,
  key TEXT NOT NULL,              -- plaats|straat (om meldingen samen te voegen)
  level INTEGER NOT NULL,         -- 2 = belangrijk, 3 = ernstig
  kind TEXT NOT NULL,             -- bv. "Grote brand", "Woningbrand", "Traumaheli"
  street TEXT, town TEXT,
  place_slug TEXT,
  first_at TEXT NOT NULL, last_at TEXT NOT NULL,
  messages INTEGER NOT NULL DEFAULT 1,
  services TEXT NOT NULL DEFAULT '[]', -- brandweer, ambulance, politie, traumaheli
  summary TEXT,
  source_item_id INTEGER,
  notified INTEGER NOT NULL DEFAULT 0,
  dismissed INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_p2000_key ON p2000_incidents(key, last_at);
CREATE TABLE IF NOT EXISTS p2000_seen (guid TEXT PRIMARY KEY, seen_at TEXT NOT NULL);
`);

// ---------- Hoe erg is een melding? ----------
// Altijd weg: medisch, automatisch, klein of geen nieuws
const IGNORE = /^(a[12]|b\d?)\b|\bambu\b|ambulance|reanim|\boms\b|autom|brandmelding|nalooprit|proefalarm|\btest\b|dienstverlening|liftopsluiting|assistentie|wachtpost|nacontrole|\bcontrole\b|schoorsteen|container|afvalbak|vuilnisbak|prullenbak|buitenbrand|bermbrand|\bklein\b|stormschade|wateroverlast|\bdier\b|dieren|nazorg|besteld vervoer|ambulancevervoer|herhaling|oefening|inruk/i;
// Ernstig: altijd nieuws
const SEVERE = [
  [/grip ?[1-4]/i, "Grote calamiteit (GRIP)"],
  [/zeer grote brand/i, "Zeer grote brand"],
  [/grote brand/i, "Grote brand"],
  [/middel ?brand/i, "Middelbrand"],
  [/explosie/i, "Explosie"],
  [/instorting|ingestort/i, "Instorting"],
  [/gevaarlijke stof|\bogs\b/i, "Ongeval met gevaarlijke stoffen"],
  [/ongeval (trein|spoor)|spoorvervoer|aanrijding trein|trein.*aanrijding/i, "Ongeluk met trein"],
  [/luchtvaart|vliegtuig|helikopter neergestort/i, "Ongeluk met vliegtuig"],
  [/\bbrand (industrie|bedrijf|school|zorginstelling|ziekenhuis|trein|schip|boot|kerk|winkelcentrum|loods|fabriek)\b/i, "Grote brand in gebouw"],
  [/persoon te water|waterongeval|ongeval water|duikteam|auto te water|voertuig te water/i, "Persoon te water"],
  [/nl-?alert/i, "NL-Alert"],
];
// Belangrijk: zichtbaar in de radar, meestal (nog) geen artikel
const NOTABLE = [
  [/\bbr(and)? woning\b|woningbrand|\bbrand (gebouw|winkel|restaurant|appartement|flat|garage|schuur)\b/i, "Woningbrand"],
  [/beknel/i, "Ongeluk met beknelling"],
  [/traumaheli|lifeliner|\bmmt\b/i, "Traumaheli"],
  [/gaslek|gaslucht|stank\/hind/i, "Gaslek"],
  [/\bbrand (voertuig|auto|bus|vrachtwagen)\b/i, "Voertuigbrand"],
];
const isP1 = (t) => /^(p ?1|prio ?1|a1 )\b/i.test(t) || /\bp ?1\b|prio ?1/i.test(t.slice(0, 12));

/** Bepaalt het niveau van één melding: 3 = ernstig, 2 = belangrijk, 0 = weg. */
export function classify(raw, summary = "") {
  const t = String(raw || "").toLowerCase();
  const s = String(summary || "");
  for (const [re, kind] of SEVERE) if (re.test(t) || re.test(s)) return { level: 3, kind };
  if (/traumaheli/i.test(s)) return { level: 2, kind: "Traumaheli" }; // samenvatting zegt het duidelijker dan de code
  if (IGNORE.test(t) || /^ambulance/i.test(s)) return { level: 0 };
  for (const [re, kind] of NOTABLE) if ((re.test(t) || re.test(s)) && (isP1(t) || kind === "Traumaheli")) return { level: 2, kind };
  return { level: 0 };
}

const serviceOf = (summary) => /^brandweer|brand|gaslucht|gaslek/i.test(summary) ? "brandweer" : /^traumaheli/i.test(summary) ? "traumaheli" : /^politie/i.test(summary) ? "politie" : /^ambulance/i.test(summary) ? "ambulance" : "hulpdiensten";

/** "Woningbrand op Moutmolen in Alphen Aan Den Rijn" → { street, town } */
function whereOf(summary) {
  const m = /\b(?:op|naar|aan|bij)\s+(.+?)\s+in\s+([^,]+?)(?:\s+(?:rijksweg|voor)\b.*)?$/i.exec(summary) || /\bin\s+([^,]+?)(?:\s+(?:rijksweg|voor)\b.*)?$/i.exec(summary);
  if (!m) return { street: null, town: null };
  const street = m.length > 2 ? m[1] : null;
  const town = (m.length > 2 ? m[2] : m[1]).replace(/\b\w/g, (c) => c.toUpperCase()).replace(/\b(Aan|Den|De|Het|Op|In|Bij)\b/g, (w) => w.toLowerCase()).replace(/^\w/, (c) => c.toUpperCase());
  return { street: street && !/^\d/.test(street) ? street.replace(/\s+\d+[a-z]?$/i, "") : null, town };
}

// ---------- Ophalen ----------
async function fetchFeed() {
  if (!FEED) return [];
  const res = await fetch(FEED, { headers: { "user-agent": config.userAgent }, signal: AbortSignal.timeout(15000) });
  if (!res.ok) throw new Error(`P2000-feed ${res.status}`);
  const xml = parser.parse(await res.text());
  let items = xml?.rss?.channel?.item || [];
  if (!Array.isArray(items)) items = [items];
  return items.map((it) => ({
    guid: String(it.guid || it.link || it.title),
    raw: String(it.title || ""),
    summary: String(it.description || "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim(),
    at: new Date(it.pubDate || Date.now()).toISOString(),
  }));
}

/**
 * Eén ronde: nieuwe meldingen ophalen, ernstige bewaren en samenvoegen.
 * @param {{onSevere?: (incident) => Promise<void>|void, log?: Function}} opts
 */
export async function scanP2000({ onSevere = null, log = () => {} } = {}) {
  const items = await fetchFeed();
  const seen = db.prepare("SELECT 1 FROM p2000_seen WHERE guid = ?");
  const markSeen = db.prepare("INSERT OR IGNORE INTO p2000_seen (guid, seen_at) VALUES (?, ?)");
  const now = new Date().toISOString();
  let kept = 0;
  for (const it of items.reverse()) {
    if (seen.get(it.guid)) continue;
    markSeen.run(it.guid, now);
    const { level, kind } = classify(it.raw, it.summary);
    if (!level) continue; // niet ernstig: niets bewaren
    const { street, town } = whereOf(it.summary);
    if (!town) continue;
    kept++;
    const key = `${town.toLowerCase()}|${(street || "").toLowerCase()}`;
    const since = new Date(Date.parse(it.at) - 60 * 60_000).toISOString();
    const service = serviceOf(it.summary);
    let inc = db.prepare("SELECT * FROM p2000_incidents WHERE key = ? AND last_at >= ? ORDER BY id DESC LIMIT 1").get(key, since);
    if (!inc) {
      const place = resolveName(town);
      const r = db.prepare(`INSERT INTO p2000_incidents (key, level, kind, street, town, place_slug, first_at, last_at, services, summary)
        VALUES (?,?,?,?,?,?,?,?,?,?)`).run(key, level, kind, street, town, place?.slug || null, it.at, it.at, JSON.stringify([service]), it.summary.slice(0, 200));
      inc = db.prepare("SELECT * FROM p2000_incidents WHERE id = ?").get(Number(r.lastInsertRowid));
    } else {
      const services = [...new Set([...JSON.parse(inc.services), service])];
      const upgrade = level > inc.level;
      let newLevel = Math.max(level, inc.level);
      // Veel eenheden of traumaheli bij een ongeluk/brand: dan is het ernstig
      if (newLevel === 2 && (inc.messages + 1 >= 6 || (services.includes("traumaheli") && services.includes("brandweer")))) newLevel = 3;
      db.prepare("UPDATE p2000_incidents SET level = ?, kind = ?, last_at = ?, messages = messages + 1, services = ? WHERE id = ?")
        .run(newLevel, upgrade ? kind : inc.kind, it.at, JSON.stringify(services), inc.id);
      inc = db.prepare("SELECT * FROM p2000_incidents WHERE id = ?").get(inc.id);
    }
    if (inc.level >= 3 && !inc.notified && !inc.dismissed) {
      db.prepare("UPDATE p2000_incidents SET notified = 1 WHERE id = ?").run(inc.id);
      log(`P2000 ernstig: ${inc.kind} in ${inc.town}${inc.street ? ` (${inc.street})` : ""}`);
      if (onSevere) await onSevere(inc);
    }
  }
  setSetting("p2000_last_scan", now);
  return kept;
}

/** Bronbericht voor de schrijver: alleen de feiten uit de alarmering, zonder huisnummer of medische details. */
export function incidentAsSourceItem(inc) {
  const services = JSON.parse(inc.services || "[]");
  const time = new Date(inc.first_at).toLocaleString("nl-NL", { timeZone: "Europe/Amsterdam", weekday: "long", hour: "2-digit", minute: "2-digit" });
  return {
    source: "p2000",
    source_uid: `incident-${inc.id}`,
    url: null,
    title: `${inc.kind} in ${inc.town}`,
    text: [
      `Alarmering van de hulpdiensten (P2000): ${inc.kind.toLowerCase()} in ${inc.town}${inc.street ? `, ${inc.street}` : ""}.`,
      `Eerste melding: ${time}. Aantal alarmeringen voor dit incident: ${inc.messages}.`,
      `Ingezette diensten: ${services.join(", ")}.`,
      "Meer is nog niet bekend: geen oorzaak, geen informatie over slachtoffers.",
    ].join("\n"),
    area: inc.town,
    published_at: inc.first_at,
  };
}

export function incidentsForAdmin({ hours = 6 } = {}) {
  const since = new Date(Date.now() - hours * 3600_000).toISOString();
  return db.prepare(`SELECT i.*, s.status source_status, s.note source_note, a.id article_id, a.slug article_slug, a.status article_status
    FROM p2000_incidents i LEFT JOIN source_items s ON s.id = i.source_item_id
    LEFT JOIN articles a ON a.source_item_id = i.source_item_id
    WHERE i.last_at >= ? AND i.dismissed = 0 ORDER BY i.level DESC, i.last_at DESC LIMIT 80`).all(since)
    .map((i) => ({ ...i, services: JSON.parse(i.services || "[]") }));
}
export const dismissIncident = (id) => db.prepare("UPDATE p2000_incidents SET dismissed = 1 WHERE id = ?").run(id);
export const lastP2000Scan = () => getSetting("p2000_last_scan");

/** Opruimen: meldingen na 3 dagen weg. */
export function cleanupP2000() {
  const old = new Date(Date.now() - 3 * 86400_000).toISOString();
  db.prepare("DELETE FROM p2000_incidents WHERE last_at < ?").run(old);
  db.prepare("DELETE FROM p2000_seen WHERE seen_at < ?").run(old);
}
