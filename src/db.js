// SQLite-database (ingebouwd in Node, geen aparte databaseserver nodig).
import { DatabaseSync } from "node:sqlite";
import { config } from "./config.js";

export const db = new DatabaseSync(config.dbFile);
db.exec("PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000; PRAGMA foreign_keys = ON;");

db.exec(`
CREATE TABLE IF NOT EXISTS source_items (
  id INTEGER PRIMARY KEY,
  source TEXT NOT NULL,
  source_uid TEXT NOT NULL,
  url TEXT,
  title TEXT,
  text TEXT,
  area TEXT,
  lat REAL, lon REAL,
  published_at TEXT,
  status TEXT NOT NULL DEFAULT 'new',      -- new | processing | done | skipped | error
  note TEXT,
  attempts INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE(source, source_uid)
);
CREATE INDEX IF NOT EXISTS idx_items_status ON source_items(status, published_at);

CREATE TABLE IF NOT EXISTS articles (
  id INTEGER PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  source_item_id INTEGER REFERENCES source_items(id),
  title TEXT NOT NULL,
  dek TEXT NOT NULL DEFAULT '',
  body TEXT NOT NULL DEFAULT '',           -- eenvoudige markdown
  category TEXT NOT NULL DEFAULT 'binnenland',
  emoji TEXT NOT NULL DEFAULT '',
  tags TEXT NOT NULL DEFAULT '[]',
  is_national INTEGER NOT NULL DEFAULT 0,
  image TEXT,                              -- bestandsnaam in storage/media
  image_alt TEXT,
  image_meta TEXT,                         -- intern: fotograaf/licentie
  image_query TEXT,
  status TEXT NOT NULL DEFAULT 'review',   -- review | published | rejected
  ai_label INTEGER NOT NULL DEFAULT 0,
  demo INTEGER NOT NULL DEFAULT 0,
  views INTEGER NOT NULL DEFAULT 0,
  reviewed_by TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  published_at TEXT,
  updated_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_articles_pub ON articles(status, published_at DESC);
CREATE INDEX IF NOT EXISTS idx_articles_cat ON articles(category, status, published_at DESC);

CREATE TABLE IF NOT EXISTS article_places (
  article_id INTEGER NOT NULL REFERENCES articles(id) ON DELETE CASCADE,
  place_id TEXT NOT NULL,
  primary_place INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (article_id, place_id)
);
CREATE INDEX IF NOT EXISTS idx_ap_place ON article_places(place_id, article_id);

CREATE TABLE IF NOT EXISTS tips (
  id INTEGER PRIMARY KEY,
  name TEXT, contact TEXT, place TEXT, message TEXT NOT NULL,
  handled INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT);

CREATE TABLE IF NOT EXISTS used_photos (provider TEXT, photo_id TEXT, used_at TEXT, PRIMARY KEY(provider, photo_id));

CREATE VIRTUAL TABLE IF NOT EXISTS articles_fts USING fts5(title, dek, body, content='articles', content_rowid='id', tokenize='unicode61 remove_diacritics 2');
CREATE TRIGGER IF NOT EXISTS articles_ai AFTER INSERT ON articles BEGIN
  INSERT INTO articles_fts(rowid, title, dek, body) VALUES (new.id, new.title, new.dek, new.body);
END;
CREATE TRIGGER IF NOT EXISTS articles_ad AFTER DELETE ON articles BEGIN
  INSERT INTO articles_fts(articles_fts, rowid, title, dek, body) VALUES ('delete', old.id, old.title, old.dek, old.body);
END;
CREATE TRIGGER IF NOT EXISTS articles_au AFTER UPDATE OF title, dek, body ON articles BEGIN
  INSERT INTO articles_fts(articles_fts, rowid, title, dek, body) VALUES ('delete', old.id, old.title, old.dek, old.body);
  INSERT INTO articles_fts(rowid, title, dek, body) VALUES (new.id, new.title, new.dek, new.body);
END;
`);

// Kolommen die later zijn toegevoegd (bestaande databases worden automatisch bijgewerkt)
const cols = new Set(db.prepare("PRAGMA table_info(articles)").all().map((c) => c.name));
if (!cols.has("archive")) db.exec("ALTER TABLE articles ADD COLUMN archive INTEGER NOT NULL DEFAULT 0");
if (!cols.has("news_date")) db.exec("ALTER TABLE articles ADD COLUMN news_date TEXT");
// Naamsvermelding van de fotograaf (CC BY / CC BY-SA) en welke fotozoeker de foto koos (2 = Nederlandse foto's)
if (!cols.has("image_credit")) db.exec("ALTER TABLE articles ADD COLUMN image_credit TEXT");
if (!cols.has("image_credit_url")) db.exec("ALTER TABLE articles ADD COLUMN image_credit_url TEXT");
if (!cols.has("image_v")) db.exec("ALTER TABLE articles ADD COLUMN image_v INTEGER NOT NULL DEFAULT 0");
// Wat moet er op de foto? (gekozen door de AI: onderwerp, Nederlandse zoekterm, mag de plaats zelf erop)
if (!cols.has("photo_subject")) db.exec("ALTER TABLE articles ADD COLUMN photo_subject TEXT");
if (!cols.has("photo_search")) db.exec("ALTER TABLE articles ADD COLUMN photo_search TEXT");
if (!cols.has("photo_place")) db.exec("ALTER TABLE articles ADD COLUMN photo_place INTEGER");

// Bronberichten: naamsvermelding (als de bron die vraagt) en de afzender (bv. "Gemeente Almere")
const srcCols = new Set(db.prepare("PRAGMA table_info(source_items)").all().map((c) => c.name));
if (!srcCols.has("credit")) db.exec("ALTER TABLE source_items ADD COLUMN credit TEXT");
if (!srcCols.has("org")) db.exec("ALTER TABLE source_items ADD COLUMN org TEXT");
// Op hoeveel nieuwssites staat dit nieuws? (uit de radar) Hoe meer, hoe meer voorrang en hoe hoger op de site.
if (!srcCols.has("priority")) db.exec("ALTER TABLE source_items ADD COLUMN priority INTEGER NOT NULL DEFAULT 0");
if (!cols.has("heat")) db.exec("ALTER TABLE articles ADD COLUMN heat INTEGER NOT NULL DEFAULT 0");

// Eenmalig: publicatietijd van goedgekeurde artikelen = moment van binnenkomst (niet van goedkeuren)
if (!db.prepare("SELECT 1 FROM settings WHERE key = 'published_at_is_created_v1'").get()) {
  db.exec("UPDATE articles SET published_at = created_at WHERE status = 'published' AND archive = 0 AND demo = 0 AND published_at > created_at");
  db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('published_at_is_created_v1', '1')").run();
}
db.exec("CREATE INDEX IF NOT EXISTS idx_articles_news ON articles(status, archive, news_date DESC)");

export function getSetting(key, dflt = null) {
  const row = db.prepare("SELECT value FROM settings WHERE key = ?").get(key);
  return row ? row.value : dflt;
}
export function setSetting(key, value) {
  db.prepare("INSERT INTO settings(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(key, String(value));
}

export function tx(fn) {
  db.exec("BEGIN");
  try { const r = fn(); db.exec("COMMIT"); return r; } catch (e) { db.exec("ROLLBACK"); throw e; }
}

// ---------- Artikelen lezen ----------
const PUB = "a.status = 'published'";

// Volgorde op nieuwsdatum: archiefartikelen staan op de datum waarop het nieuws gebeurde.
const NEWS_ORDER = "COALESCE(a.news_date, a.published_at) DESC";

/** Nieuwste artikelen. Archief standaard niet (voorpagina, ticker, RSS); wel als includeArchive. */
export function latest({ limit = 20, offset = 0, category = null, excludeIds = [], includeArchive = false } = {}) {
  const ex = excludeIds.length ? `AND a.id NOT IN (${excludeIds.map(Number).join(",")})` : "";
  const arch = includeArchive ? "" : "AND a.archive = 0";
  if (category) {
    return db.prepare(`SELECT a.* FROM articles a WHERE ${PUB} ${arch} AND a.category = ? ${ex} ORDER BY ${NEWS_ORDER} LIMIT ? OFFSET ?`).all(category, limit, offset);
  }
  return db.prepare(`SELECT a.* FROM articles a WHERE ${PUB} ${arch} ${ex} ORDER BY ${NEWS_ORDER} LIMIT ? OFFSET ?`).all(limit, offset);
}

// Voorpagina-nieuws: landelijk, op meerdere sites (hitte), liveblog of eigen onderzoek. Klein lokaal nieuws niet.
export const HOME_WORTHY = "(a.heat >= 2 OR a.is_national = 1 OR a.live = 1 OR a.kind = 'onderzoek' OR a.category IN ('politiek','internationaal'))";
/** Belangrijkste nieuws voor de voorpagina (nieuwste eerst). */
export function homeNews({ limit = 12, excludeIds = [] } = {}) {
  const ex = excludeIds.length ? `AND a.id NOT IN (${excludeIds.map(Number).join(",")})` : "";
  return db.prepare(`SELECT a.* FROM articles a WHERE ${PUB} AND a.archive = 0 AND ${HOME_WORTHY} ${ex} ORDER BY a.published_at DESC LIMIT ?`).all(limit);
}
/** Nieuwe artikelen sinds een tijdstip, voor het live bijwerken van pagina's. scope: home | alles | rubriek | plek */
export function newSince(since, { scope = "alles", category = null, placeId = null, limit = 20 } = {}) {
  const base = `${PUB} AND a.archive = 0 AND a.published_at > ?`;
  if (scope === "plek" && placeId) return db.prepare(`SELECT DISTINCT a.* FROM articles a JOIN article_places ap ON ap.article_id = a.id WHERE ${base} AND ap.place_id = ? ORDER BY a.published_at DESC LIMIT ?`).all(since, placeId, limit);
  if (scope === "rubriek" && category) return db.prepare(`SELECT a.* FROM articles a WHERE ${base} AND a.category = ? ORDER BY a.published_at DESC LIMIT ?`).all(since, category, limit);
  if (scope === "home") return db.prepare(`SELECT a.* FROM articles a WHERE ${base} AND ${HOME_WORTHY} ORDER BY a.published_at DESC LIMIT ?`).all(since, limit);
  return db.prepare(`SELECT a.* FROM articles a WHERE ${base} ORDER BY a.published_at DESC LIMIT ?`).all(since, limit);
}
/** Openbare 112-meldingen (branden, ongelukken, gaslekken) in een gebied. Geen medische meldingen, geen huisnummers. */
export function publicIncidents(slugs, { hours = 6, limit = 12 } = {}) {
  if (!slugs.length) return [];
  try {
    const qs = slugs.map(() => "?").join(",");
    return db.prepare(`SELECT * FROM p2000_incidents WHERE place_slug IN (${qs}) AND last_at >= ? AND dismissed = 0
      AND kind NOT IN ('Traumaheli') AND kind NOT LIKE '%Ambulance%' ORDER BY first_at DESC LIMIT ?`).all(...slugs, new Date(Date.now() - hours * 3600_000).toISOString(), limit);
  } catch { return []; }
}

/** Begin van vandaag (Nederlandse tijd) als ISO-tijd. */
export function startOfToday() {
  const now = new Date();
  const day = now.toLocaleDateString("sv-SE", { timeZone: "Europe/Amsterdam" });
  const offset = now.toLocaleString("en-US", { timeZone: "Europe/Amsterdam", timeZoneName: "shortOffset" }).match(/GMT([+-]\d+)/)?.[1] || "+1";
  return new Date(`${day}T00:00:00${offset.startsWith("-") ? "-" : "+"}${String(Math.abs(Number(offset))).padStart(2, "0")}:00`).toISOString();
}
/** Aantal nieuwe artikelen vandaag, per rubriek (en totaal). */
export function todayCounts() {
  const rows = db.prepare(`SELECT a.category c, COUNT(*) n FROM articles a WHERE ${PUB} AND a.archive = 0 AND a.published_at >= ? GROUP BY a.category`).all(startOfToday());
  const out = Object.fromEntries(rows.map((r) => [r.c, r.n]));
  out._total = rows.reduce((s, r) => s + r.n, 0);
  return out;
}
/** Meest gelezen in een rubriek (laatste dagen). */
export function topInCategory(category, { days = 7, limit = 5 } = {}) {
  return db.prepare(`SELECT a.* FROM articles a WHERE ${PUB} AND a.archive = 0 AND a.category = ? AND a.published_at >= ? AND a.views > 0 ORDER BY a.views DESC LIMIT ?`)
    .all(category, new Date(Date.now() - days * 86400_000).toISOString(), limit);
}
/** Artikelen in een rubriek in één provincie (via de plaatsen van het artikel). */
export function byCategoryProvince(category, provinceId, { limit = 20, offset = 0 } = {}) {
  return db.prepare(`SELECT DISTINCT a.* FROM articles a JOIN article_places ap ON ap.article_id = a.id
    WHERE ${PUB} AND a.category = ? AND ap.place_id = ? ORDER BY ${NEWS_ORDER} LIMIT ? OFFSET ?`).all(category, provinceId, limit, offset);
}
/** Per provincie: hoeveel artikelen in deze rubriek (laatste 30 dagen). */
export function provinceCountsForCategory(category) {
  return new Map(db.prepare(`SELECT ap.place_id id, COUNT(DISTINCT a.id) n FROM articles a JOIN article_places ap ON ap.article_id = a.id
    WHERE ${PUB} AND a.category = ? AND a.published_at >= ? AND ap.place_id LIKE 'p%' GROUP BY ap.place_id`).all(category, new Date(Date.now() - 30 * 86400_000).toISOString()).map((r) => [r.id, r.n]));
}

/** Groot nieuws: artikelen die op de meeste andere nieuwssites staan (hitte uit de radar). */
export function biggest({ hours = 12, minHeat = 2, limit = 3 } = {}) {
  const since = new Date(Date.now() - hours * 3600_000).toISOString();
  return db.prepare(`SELECT a.* FROM articles a WHERE ${PUB} AND a.archive = 0 AND a.heat >= ? AND COALESCE(a.published_at, a.created_at) >= ?
    ORDER BY a.heat DESC, a.published_at DESC LIMIT ?`).all(minHeat, since, limit);
}

export function archiveList({ limit = 30, offset = 0 } = {}) {
  return db.prepare(`SELECT a.* FROM articles a WHERE ${PUB} AND a.archive = 1 ORDER BY ${NEWS_ORDER} LIMIT ? OFFSET ?`).all(limit, offset);
}

export function byPlace(placeIds, { limit = 20, offset = 0, category = null } = {}) {
  if (!placeIds.length) return [];
  const qs = placeIds.map(() => "?").join(",");
  const catSql = category ? "AND a.category = ?" : "";
  return db.prepare(`SELECT DISTINCT a.* FROM articles a JOIN article_places ap ON ap.article_id = a.id
    WHERE ${PUB} AND ap.place_id IN (${qs}) ${catSql} ORDER BY ${NEWS_ORDER} LIMIT ? OFFSET ?`).all(...placeIds, ...(category ? [category] : []), limit, offset);
}

/** Aantal artikelen per rubriek in een plaats, bv. { "112": 14, verkeer: 3 } */
export function placeCategoryCounts(placeId) {
  return Object.fromEntries(db.prepare(`SELECT a.category c, COUNT(*) n FROM articles a JOIN article_places ap ON ap.article_id = a.id
    WHERE ${PUB} AND ap.place_id = ? GROUP BY a.category`).all(placeId).map((r) => [r.c, r.n]));
}
/** Alle combinaties plaats + rubriek met minstens `min` artikelen (voor de sitemap). */
export function placeCategoryPairs(min = 2) {
  return db.prepare(`SELECT ap.place_id id, a.category c, COUNT(*) n, MAX(COALESCE(a.updated_at, a.published_at)) last FROM articles a
    JOIN article_places ap ON ap.article_id = a.id WHERE ${PUB} GROUP BY ap.place_id, a.category HAVING COUNT(*) >= ?`).all(min);
}

export function countByPlace(placeId) {
  return db.prepare(`SELECT COUNT(*) n FROM articles a JOIN article_places ap ON ap.article_id = a.id WHERE ${PUB} AND ap.place_id = ?`).get(placeId).n;
}

export function placeCounts() {
  return new Map(db.prepare(`SELECT ap.place_id id, COUNT(*) n, MAX(COALESCE(a.updated_at, a.published_at)) last FROM article_places ap JOIN articles a ON a.id = ap.article_id WHERE ${PUB} GROUP BY ap.place_id`).all().map((r) => [r.id, r]));
}

export function trending(limit = 5) {
  return db.prepare(`SELECT a.* FROM articles a WHERE ${PUB} AND a.archive = 0 AND a.published_at > datetime('now','-2 days') ORDER BY a.views DESC, a.published_at DESC LIMIT ?`).all(limit);
}

export function articleBySlug(slug) {
  return db.prepare("SELECT * FROM articles WHERE slug = ?").get(slug);
}
export function articleById(id) {
  return db.prepare("SELECT * FROM articles WHERE id = ?").get(id);
}
export function placesOf(articleId) {
  return db.prepare("SELECT place_id, primary_place FROM article_places WHERE article_id = ? ORDER BY primary_place DESC").all(articleId);
}

export function search(q, limit = 30) {
  const terms = String(q).toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];
  if (!terms.length) return [];
  const match = terms.slice(0, 8).map((t) => `"${t}"*`).join(" ");
  return db.prepare(`SELECT a.* FROM articles_fts f JOIN articles a ON a.id = f.rowid WHERE articles_fts MATCH ? AND ${PUB} ORDER BY bm25(articles_fts), a.published_at DESC LIMIT ?`).all(match, limit);
}

export function addView(id) {
  db.prepare("UPDATE articles SET views = views + 1 WHERE id = ?").run(id);
}
