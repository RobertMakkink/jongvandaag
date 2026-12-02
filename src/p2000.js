// P2000: live alarmeringen van brandweer en hulpdiensten. De snelste bron die er is.
//
//  - Bron: een eigen P2000-ontvanger (RTL-SDR-stick + multimon-ng, zie scripts/p2000-ontvanger.sh) die elke
//    melding binnen seconden naar /api/p2000 stuurt. Optioneel een feed (P2000_FEED) van een dienst die
//    automatisch ophalen toestaat. (Openbare sites zoals alarmeringen.nl en p2000.page blokkeren dat.)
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
import crypto from "node:crypto";
import { resolveName, findInText } from "./places.js";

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

/** Plaats (en straat) uit een ruwe P2000-melding, bv. "P 1 BDH-02 Br woning Moutmolen Alphen aan den Rijn 162252". */
function whereFromRaw(raw) {
  const names = findInText(String(raw || ""));
  for (let i = names.length - 1; i >= 0; i--) {
    const p = resolveName(names[i]);
    if (!p) continue;
    const before = String(raw).slice(0, String(raw).lastIndexOf(names[i])).trim().split(/\s+/);
    const street = [];
    for (let j = before.length - 1; j >= 0 && street.length < 3; j--) {
      const w = before[j];
      if (!/^[A-Z][\p{L}'.-]+$/u.test(w) || /^(Br|Brand|Woning|Ongeval|Wegvervoer|Letsel|Persoon|Water|Gaslekkage|Prio|Grote|Middelbrand|Zeer|Explosie|Instorting|Industrie|Bdh|Brt|Bnh|Gebouw)$/i.test(w)) break;
      street.unshift(w);
    }
    return { street: street.length ? street.join(" ") : null, town: p.name };
  }
  return { street: null, town: null };
}

/** Kort, leesbaar overzicht van een ruwe melding (zonder codes en capcodes). */
function summaryFromRaw(raw) {
  return String(raw || "").replace(/\b(p ?\d|prio ?\d|a\d|b\d)\b/gi, " ").replace(/\b[A-Z]{2,4}-\d{2}\b/g, " ").replace(/\b\d{4,}\b/g, " ").replace(/\s+/g, " ").trim().slice(0, 160);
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
export async function scanP2000({ onSevere = null, onUpdate = null, log = () => {} } = {}) {
  const items = await fetchFeed();
  const kept = await handleMessages(items.reverse(), { onSevere, onUpdate, log });
  setSetting("p2000_last_scan", new Date().toISOString());
  return kept;
}

/**
 * Meldingen verwerken: ernstige bewaren, samenvoegen per incident, en bij een ernstig incident onSevere aanroepen.
 * @param {{guid?:string, raw:string, summary?:string, at?:string}[]} items
 */
export async function handleMessages(items, { onSevere = null, onUpdate = null, log = () => {} } = {}) {
  const seen = db.prepare("SELECT 1 FROM p2000_seen WHERE guid = ?");
  const markSeen = db.prepare("INSERT OR IGNORE INTO p2000_seen (guid, seen_at) VALUES (?, ?)");
  const now = new Date().toISOString();
  let kept = 0;
  for (const it of items) {
    const at = it.at || now;
    const summary = it.summary || summaryFromRaw(it.raw);
    // Dezelfde melding gaat naar meerdere pagers: één keer tellen per minuut
    const guid = it.guid || crypto.createHash("sha1").update(`${String(it.raw).trim().toLowerCase()}|${at.slice(0, 16)}`).digest("hex");
    if (seen.get(guid)) continue;
    markSeen.run(guid, now);
    const { level, kind } = classify(it.raw, it.summary || "");
    if (!level) continue; // niet ernstig: niets bewaren
    const { street, town } = it.summary ? whereOf(it.summary) : whereFromRaw(it.raw);
    if (!town) continue;
    kept++;
    const key = `${town.toLowerCase()}|${(street || "").toLowerCase()}`;
    const since = new Date(Date.parse(at) - 60 * 60_000).toISOString();
    const service = it.summary ? serviceOf(it.summary) : (/traumaheli|lifeliner|\bmmt\b/i.test(it.raw) ? "traumaheli" : /^a\d/i.test(it.raw) ? "ambulance" : "brandweer");
    let inc = db.prepare("SELECT * FROM p2000_incidents WHERE key = ? AND last_at >= ? ORDER BY id DESC LIMIT 1").get(key, since)
      || db.prepare("SELECT * FROM p2000_incidents WHERE town = ? AND last_at >= ? AND level >= 2 ORDER BY id DESC LIMIT 1").get(town, new Date(Date.parse(at) - 20 * 60_000).toISOString());
    let before = null;
    if (!inc) {
      const place = resolveName(town);
      const r = db.prepare(`INSERT INTO p2000_incidents (key, level, kind, street, town, place_slug, first_at, last_at, services, summary)
        VALUES (?,?,?,?,?,?,?,?,?,?)`).run(key, level, kind, street, town, place?.slug || null, at, at, JSON.stringify([service]), summary.slice(0, 200));
      inc = db.prepare("SELECT * FROM p2000_incidents WHERE id = ?").get(Number(r.lastInsertRowid));
    } else {
      before = inc;
      const services = [...new Set([...JSON.parse(inc.services), service])];
      const upgrade = level > inc.level;
      let newLevel = Math.max(level, inc.level);
      // Veel eenheden, of traumaheli én brandweer: dan is het ernstig
      if (newLevel === 2 && (inc.messages + 1 >= 6 || (services.includes("traumaheli") && services.includes("brandweer")))) newLevel = 3;
      db.prepare("UPDATE p2000_incidents SET level = ?, kind = ?, last_at = ?, messages = messages + 1, services = ? WHERE id = ?")
        .run(newLevel, upgrade ? kind : inc.kind, at, JSON.stringify(services), inc.id);
      inc = db.prepare("SELECT * FROM p2000_incidents WHERE id = ?").get(inc.id);
    }
    if (inc.level >= 3 && !inc.notified && !inc.dismissed) {
      db.prepare("UPDATE p2000_incidents SET notified = 1 WHERE id = ?").run(inc.id);
      log(`P2000 ernstig: ${inc.kind} in ${inc.town}${inc.street ? ` (${inc.street})` : ""}`);
      if (onSevere) await onSevere(inc);
    } else if (before && inc.notified && onUpdate && (inc.kind !== before.kind || JSON.parse(inc.services).length > JSON.parse(before.services).length)) {
      // Al gemeld incident wordt groter (opschaling, traumaheli erbij): voorstel voor een update
      await onUpdate(inc, before);
    }
  }
  return kept;
}

/**
 * Ruwe regels van de ontvanger (multimon-ng) omzetten naar meldingen. Ondersteunt:
 *  FLEX|2026-12-02 10:35:31|1600/2/K/A|10.103|001420103|ALN|P 1 BDH-02 Br woning ...
 *  FLEX: 2026-12-02 10:35:31 1600/2/K/A 10.103 [001420103] ALN P 1 BDH-02 Br woning ...
 *  of gewoon de tekst van de melding.
 */
export function parseReceiverLines(text) {
  const out = [];
  for (const line of String(text || "").split(/\r?\n/)) {
    const l = line.trim();
    if (!l) continue;
    let raw = null, at = null;
    let m = /^FLEX\|(\d{4}-\d\d-\d\d \d\d:\d\d:\d\d)\|[^|]*\|[^|]*\|[^|]*\|(ALN|ALPHA)\|(.*)$/.exec(l);
    if (m) { at = m[1]; raw = m[3]; }
    else if ((m = /^FLEX:\s*(\d{4}-\d\d-\d\d \d\d:\d\d:\d\d)\s+\S+\s+\S+\s+\[\d+\]\s+(ALN|ALPHA)\s+(.*)$/.exec(l))) { at = m[1]; raw = m[3]; }
    else if (/^FLEX/.test(l)) continue; // numerieke of lege berichten
    else raw = l;
    if (!raw || raw.length < 6) continue;
    // Tijd van de ontvanger is Nederlandse tijd
    let iso = null;
    if (at) { const d = new Date(at.replace(" ", "T") + "+01:00"); if (!isNaN(d)) iso = d.toISOString(); }
    out.push({ raw: raw.slice(0, 300), at: iso && Math.abs(Date.now() - Date.parse(iso)) < 6 * 3600_000 ? iso : new Date().toISOString() });
  }
  return out;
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
      `Ingezette diensten: ${services.map((s) => (s === "weg" ? "wegbeheerder (ongeluk gemeld in het verkeerssysteem)" : s)).join(", ")}.`,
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
