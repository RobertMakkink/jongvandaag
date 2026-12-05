// Nieuwsradar: houdt in de gaten wat andere nieuwssites publiceren, zodat de redactie nooit iets mist.
//
//  - Leest elke paar minuten de openbare RSS-feeds van NOS en de regionale omroepen.
//  - Bewaart alleen kop, link en tijd (voor intern gebruik in de redactie; er wordt niets van overgenomen of gepubliceerd).
//  - Groepeert berichten over hetzelfde nieuws ("cluster") en telt op hoeveel sites het staat.
//  - Kijkt of wij er al een artikel over hebben, en of er een vrije bron (politie, OM, overheid) over is
//    waar de redactie met één klik een eigen artikel van kan laten maken.
//  - Staat iets op 3 of meer sites en hebben wij het nog niet: melding op je telefoon.
//
// Sites die automatisch lezen blokkeren (bijv. DPG Media, RTL, Telegraaf) slaan we over: dat respecteren we.
// Extra feeds: RADAR_FEEDS="Naam|https://.../rss,Naam 2|https://..."
import { XMLParser } from "fast-xml-parser";
import { config } from "./config.js";
import { db, getSetting, setSetting } from "./db.js";
import { findInText, resolveName } from "./places.js";
import { stripHtml } from "./util.js";

export const FEEDS = [
  { name: "NOS", url: "https://feeds.nos.nl/nosnieuwsalgemeen", region: "landelijk" },
  { name: "NOS Binnenland", url: "https://feeds.nos.nl/nosnieuwsbinnenland", region: "landelijk" },
  { name: "NOS Buitenland", url: "https://feeds.nos.nl/nosnieuwsbuitenland", region: "landelijk" },
  { name: "NOS Politiek", url: "https://feeds.nos.nl/nosnieuwspolitiek", region: "landelijk" },
  { name: "NOS Economie", url: "https://feeds.nos.nl/nosnieuwseconomie", region: "landelijk" },
  { name: "NOS Tech", url: "https://feeds.nos.nl/nosnieuwstech", region: "landelijk" },
  { name: "NOS Sport", url: "https://feeds.nos.nl/nossportalgemeen", region: "landelijk" },
  { name: "Jeugdjournaal", url: "https://feeds.nos.nl/jeugdjournaal", region: "landelijk" },
  { name: "RTV Utrecht", url: "https://www.rtvutrecht.nl/rss/index.xml", region: "Utrecht" },
  { name: "Omroep Brabant", url: "https://www.omroepbrabant.nl/rss", region: "Noord-Brabant" },
  { name: "RTV Oost", url: "https://www.rtvoost.nl/rss/index.xml", region: "Overijssel" },
  { name: "Omrop Fryslân", url: "https://www.omropfryslan.nl/rss/index.xml", region: "Fryslân" },
  { name: "RTV Noord", url: "https://www.rtvnoord.nl/rss/index.xml", region: "Groningen" },
  { name: "RTV Drenthe", url: "https://www.rtvdrenthe.nl/rss/index.xml", region: "Drenthe" },
  { name: "Omroep Gelderland", url: "https://www.gld.nl/rss/index.xml", region: "Gelderland" },
  { name: "Omroep West", url: "https://www.omroepwest.nl/rss/index.xml", region: "Zuid-Holland" },
  { name: "Rijnmond", url: "https://www.rijnmond.nl/rss/index.xml", region: "Zuid-Holland" },
  { name: "L1", url: "https://www.l1.nl/rss/index.xml", region: "Limburg" },
  { name: "Omroep Zeeland", url: "https://www.omroepzeeland.nl/rss/index.xml", region: "Zeeland" },
  ...String(process.env.RADAR_FEEDS || "").split(",").map((s) => s.trim()).filter(Boolean).map((s) => {
    const [name, url] = s.split("|").map((x) => x.trim());
    return url && /^https?:\/\//.test(url) ? { name, url, region: "extra" } : null;
  }).filter(Boolean),
];

db.exec(`
CREATE TABLE IF NOT EXISTS radar_items (
  id INTEGER PRIMARY KEY,
  feed TEXT NOT NULL,
  guid TEXT NOT NULL,
  title TEXT NOT NULL,
  link TEXT NOT NULL,
  published_at TEXT NOT NULL,
  seen_at TEXT NOT NULL,
  cluster_id INTEGER,
  UNIQUE(feed, guid)
);
CREATE INDEX IF NOT EXISTS idx_radar_items_seen ON radar_items(seen_at);
CREATE TABLE IF NOT EXISTS radar_clusters (
  id INTEGER PRIMARY KEY,
  title TEXT NOT NULL,
  tokens TEXT NOT NULL,
  places TEXT NOT NULL DEFAULT '[]',
  first_seen TEXT NOT NULL,
  last_seen TEXT NOT NULL,
  sites INTEGER NOT NULL DEFAULT 1,
  article_id INTEGER,
  source_item_id INTEGER,
  notified INTEGER NOT NULL DEFAULT 0,
  dismissed INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_radar_clusters_seen ON radar_clusters(last_seen);
CREATE TABLE IF NOT EXISTS radar_feeds (name TEXT PRIMARY KEY, etag TEXT, modified TEXT, last_ok TEXT, last_error TEXT, items INTEGER DEFAULT 0);
`);

const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: "@" });
const text = (v) => (v == null ? "" : typeof v === "object" ? String(v["#text"] ?? v["@href"] ?? "") : String(v));

// ---------- Woorden vergelijken ----------
const STOP = new Set("de het een en in op van voor met bij na naar is zijn wordt worden door om uit aan te tot over ook niet al maar of dat die dit er nog wel geen meer dan als hij zij ze we je wat wie hoe waar waarom nu na bij tegen onder na zo kan moet gaat komt laat heeft hebben had was waren veel minder nieuwe nieuw jaar jaren dag dagen week uur man vrouw mensen".split(" "));
const norm = (w) => w.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "");
/** Woorden uit een kop. Namen (met hoofdletter, niet aan het begin van een zin) krijgen een ^ ervoor. */
export function tokens(title) {
  const out = new Set();
  const words = String(title).replace(/[^\p{L}\p{N}\s:'-]/gu, " ").split(/\s+/).filter(Boolean);
  let start = true;
  for (const raw of words) {
    const clean = raw.replace(/[:'-]+$/g, "").replace(/^['-]+/, "");
    const w = norm(clean).replace(/[^a-z0-9-]/g, "");
    const isName = !start && /^\p{Lu}/u.test(clean) && clean.length >= 3;
    start = /:$/.test(raw);
    for (const part of w.split("-")) {
      if (part.length < 3 || STOP.has(part) || /^\d+$/.test(part)) continue;
      const stem = part.length > 6 ? part.replace(/(en|s)$/, "") : part;
      out.add(stem);
      if (isName) out.add("^" + stem);
    }
  }
  return [...out];
}
/** Gaan twee koppen over hetzelfde nieuws? Minstens 3 woorden gemeen, of 2 waaronder een naam (plaats, persoon, bedrijf). */
export function same(a, b, min = 0.5) {
  const A = a.filter((w) => !w.startsWith("^")), B = new Set(b.filter((w) => !w.startsWith("^")));
  if (!A.length || !B.size) return false;
  const common = A.filter((w) => B.has(w)).length;
  const sim = common / Math.min(A.length, B.size);
  const bn = new Set(b.filter((w) => w.startsWith("^")));
  const sharedName = a.some((w) => w.startsWith("^") && bn.has(w));
  return sim >= min && (common >= 3 || (common >= 2 && sharedName));
}

// ---------- Feeds lezen ----------
async function readFeed(feed) {
  const st = db.prepare("SELECT * FROM radar_feeds WHERE name = ?").get(feed.name) || {};
  const headers = { "user-agent": config.userAgent, accept: "application/rss+xml, application/atom+xml, application/xml;q=0.9, */*;q=0.5" };
  if (st.etag) headers["if-none-match"] = st.etag;
  if (st.modified) headers["if-modified-since"] = st.modified;
  const res = await fetch(feed.url, { headers, signal: AbortSignal.timeout(15000) });
  if (res.status === 304) return [];
  if (!res.ok) throw new Error(res.status === 403 ? "deze site blokkeert automatisch lezen" : `status ${res.status}`);
  const xml = parser.parse(await res.text());
  let items = xml?.rss?.channel?.item || xml?.feed?.entry || [];
  if (!Array.isArray(items)) items = [items];
  db.prepare(`INSERT INTO radar_feeds (name, etag, modified, last_ok, last_error, items) VALUES (?,?,?,?,NULL,?)
    ON CONFLICT(name) DO UPDATE SET etag = excluded.etag, modified = excluded.modified, last_ok = excluded.last_ok, last_error = NULL, items = excluded.items`)
    .run(feed.name, res.headers.get("etag"), res.headers.get("last-modified"), new Date().toISOString(), items.length);
  return items.map((it) => {
    const link = text(it.link?.["@href"] ? it.link : it.link) || text(it.guid);
    const date = new Date(text(it.pubDate || it.published || it.updated || it["dc:date"]) || Date.now());
    return {
      guid: text(it.guid) || link, title: stripHtml(text(it.title)).slice(0, 300), link,
      published_at: (isNaN(date) ? new Date() : date).toISOString(),
    };
  }).filter((x) => x.title && /^https?:\/\//.test(x.link));
}

/** Eén ronde: alle feeds lezen, nieuwe koppen groeperen, kijken of wij het al hebben, melden. */
export async function scan({ log = () => {} } = {}) {
  const now = new Date().toISOString();
  const since = new Date(Date.now() - 18 * 3600_000).toISOString();
  const clusters = db.prepare("SELECT * FROM radar_clusters WHERE last_seen >= ?").all(since).map((c) => ({ ...c, tok: JSON.parse(c.tokens) }));
  const insItem = db.prepare("INSERT OR IGNORE INTO radar_items (feed, guid, title, link, published_at, seen_at) VALUES (?,?,?,?,?,?)");
  let fresh = 0;
  for (const feed of FEEDS) {
    let items;
    try { items = await readFeed(feed); } catch (e) {
      db.prepare("INSERT INTO radar_feeds (name, last_error) VALUES (?,?) ON CONFLICT(name) DO UPDATE SET last_error = excluded.last_error").run(feed.name, e.message);
      continue;
    }
    for (const it of items) {
      if (it.published_at < since) continue;
      const r = insItem.run(feed.name, it.guid, it.title, it.link, it.published_at, now);
      if (!r.changes) continue;
      fresh++;
      const id = Number(r.lastInsertRowid);
      const tok = tokens(it.title);
      // Bij een bestaand cluster? (kop lijkt genoeg op een van de koppen in het cluster)
      let cl = clusters.find((c) => same(tok, c.tok));
      if (!cl) {
        const places = findInText(it.title).map((n) => resolveName(n)).filter(Boolean).map((p) => ({ name: p.name, slug: p.slug }));
        const rr = db.prepare("INSERT INTO radar_clusters (title, tokens, places, first_seen, last_seen) VALUES (?,?,?,?,?)").run(it.title, JSON.stringify(tok), JSON.stringify(places), it.published_at, now);
        cl = { id: Number(rr.lastInsertRowid), title: it.title, tok, sites: 1, notified: 0, article_id: null, source_item_id: null, dismissed: 0 };
        clusters.push(cl);
      } else {
        cl.tok = [...new Set([...cl.tok, ...tok])].slice(0, 60);
        db.prepare("UPDATE radar_clusters SET tokens = ?, last_seen = ? WHERE id = ?").run(JSON.stringify(cl.tok), now, cl.id);
      }
      db.prepare("UPDATE radar_items SET cluster_id = ? WHERE id = ?").run(cl.id, id);
    }
  }
  // Per cluster: op hoeveel verschillende sites, hebben wij het al, is er een vrije bron?
  const ours = db.prepare("SELECT id, title FROM articles WHERE status IN ('published','review') AND created_at >= ?").all(new Date(Date.now() - 48 * 3600_000).toISOString()).map((a) => ({ ...a, tok: tokens(a.title) }));
  const sources = db.prepare("SELECT id, title, status FROM source_items WHERE published_at >= ? AND status IN ('new','skipped','error','archive')").all(new Date(Date.now() - 72 * 3600_000).toISOString()).map((s) => ({ ...s, tok: tokens(s.title) }));
  for (const c of clusters) {
    const sites = db.prepare("SELECT COUNT(DISTINCT CASE WHEN feed LIKE 'NOS%' THEN 'NOS' ELSE feed END) n FROM radar_items WHERE cluster_id = ?").get(c.id).n;
    const art = c.article_id || ours.find((a) => same(c.tok, a.tok, 0.45))?.id || null;
    const src = c.source_item_id || (art ? null : sources.find((s) => same(c.tok, s.tok, 0.45))?.id) || null;
    db.prepare("UPDATE radar_clusters SET sites = ?, article_id = ?, source_item_id = ? WHERE id = ?").run(sites, art, src, c.id);
    // Hoe meer sites, hoe meer voorrang (schrijven) en hoe hoger op onze voorpagina
    if (art) db.prepare("UPDATE articles SET heat = MAX(heat, ?) WHERE id = ?").run(sites, art);
    if (src) db.prepare("UPDATE source_items SET priority = MAX(priority, ?) WHERE id = ?").run(sites, src);
    // Groot nieuws dat wij nog niet hebben: melding (één keer per cluster)
    if (sites >= 3 && !art && !c.notified && !c.dismissed) {
      db.prepare("UPDATE radar_clusters SET notified = 1 WHERE id = ?").run(c.id);
      notifyRadar(c, sites, src);
    }
  }
  setSetting("radar_last_scan", now);
  if (fresh) log(`radar: ${fresh} nieuwe koppen`);
  return fresh;
}

async function notifyRadar(c, sites, src) {
  if (!config.ntfyUrl) return;
  try {
    const u = new URL(config.ntfyUrl);
    await fetch(u.origin, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({
        topic: u.pathname.replace(/^\/+|\/+$/g, ""),
        title: `📡 Groot nieuws (${sites} sites): wordt nu gemaakt`,
        message: `${c.title}\n${process.env.RADAR_AUTO === "uit" ? "Klik om het artikel te laten maken." : "De AI zoekt de officiële bron en schrijft het artikel. Je krijgt zo een melding om te keuren."}`,
        click: `${config.siteUrl}/redactie/radar#c${c.id}`, priority: 4, tags: ["satellite"],
      }),
      signal: AbortSignal.timeout(8000),
    });
  } catch (e) { console.error("radarmelding mislukt:", e.message); }
}

/** Clusters voor de redactie: nieuwste en grootste eerst. */
export function clustersForAdmin({ hours = 12, filter = "alles" } = {}) {
  const since = new Date(Date.now() - hours * 3600_000).toISOString();
  const where = filter === "missen" ? "AND c.article_id IS NULL AND c.dismissed = 0" : filter === "groot" ? "AND c.sites >= 2" : "";
  const rows = db.prepare(`SELECT c.*, a.slug article_slug, a.status article_status, s.title source_title, s.url source_url, s.source source_name, s.status source_status
    FROM radar_clusters c LEFT JOIN articles a ON a.id = c.article_id LEFT JOIN source_items s ON s.id = c.source_item_id
    WHERE c.last_seen >= ? ${where} ORDER BY (c.sites >= 3) DESC, c.first_seen DESC LIMIT 150`).all(since);
  const items = db.prepare("SELECT cluster_id, feed, title, link, published_at FROM radar_items WHERE cluster_id IN (SELECT id FROM radar_clusters WHERE last_seen >= ?) ORDER BY published_at ASC").all(since);
  const byCluster = new Map();
  for (const it of items) { if (!byCluster.has(it.cluster_id)) byCluster.set(it.cluster_id, []); byCluster.get(it.cluster_id).push(it); }
  return rows.map((c) => ({ ...c, places: JSON.parse(c.places || "[]"), items: byCluster.get(c.id) || [] }));
}
export function feedStatus() {
  const st = new Map(db.prepare("SELECT * FROM radar_feeds").all().map((r) => [r.name, r]));
  return FEEDS.map((f) => ({ ...f, ...(st.get(f.name) || {}) }));
}
export function dismissCluster(id) { db.prepare("UPDATE radar_clusters SET dismissed = 1 WHERE id = ?").run(id); }

/** Oude radargegevens opruimen (na 3 dagen). */
export function cleanupRadar() {
  const old = new Date(Date.now() - 3 * 86400_000).toISOString();
  db.prepare("DELETE FROM radar_items WHERE seen_at < ?").run(old);
  db.prepare("DELETE FROM radar_clusters WHERE last_seen < ?").run(old);
}
export const lastScan = () => getSetting("radar_last_scan");
