// Liveblogs bij groot nieuws: een artikel met updates (nieuwste boven), dat zichzelf ververst voor lezers.
// Updates plaatst de redactie zelf; P2000 en nieuwe officiële berichten komen binnen als voorstel.
import { db } from "./db.js";

const cols = new Set(db.prepare("PRAGMA table_info(articles)").all().map((c) => c.name));
if (!cols.has("live")) db.exec("ALTER TABLE articles ADD COLUMN live INTEGER NOT NULL DEFAULT 0"); // 0 = geen, 1 = live, 2 = afgelopen
if (!cols.has("live_started_at")) db.exec("ALTER TABLE articles ADD COLUMN live_started_at TEXT");
if (!cols.has("live_ended_at")) db.exec("ALTER TABLE articles ADD COLUMN live_ended_at TEXT");
db.exec(`
CREATE TABLE IF NOT EXISTS live_updates (
  id INTEGER PRIMARY KEY,
  article_id INTEGER NOT NULL REFERENCES articles(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  body TEXT NOT NULL,
  important INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'published',   -- published | suggested
  author TEXT,
  source TEXT                                  -- bv. "P2000" of "politie" (alleen intern)
);
CREATE INDEX IF NOT EXISTS idx_live_updates ON live_updates(article_id, status, id);
`);

export function startLive(articleId) {
  db.prepare("UPDATE articles SET live = 1, live_started_at = COALESCE(live_started_at, ?), live_ended_at = NULL WHERE id = ?").run(new Date().toISOString(), articleId);
}
export function endLive(articleId) {
  db.prepare("UPDATE articles SET live = 2, live_ended_at = ? WHERE id = ?").run(new Date().toISOString(), articleId);
}
export function addUpdate({ articleId, body, important = false, author = null, status = "published", source = null }) {
  const r = db.prepare("INSERT INTO live_updates (article_id, body, important, author, status, source) VALUES (?,?,?,?,?,?)")
    .run(articleId, String(body).trim().slice(0, 4000), important ? 1 : 0, author, status, source);
  if (status === "published") db.prepare("UPDATE articles SET updated_at = ? WHERE id = ?").run(new Date().toISOString(), articleId);
  return Number(r.lastInsertRowid);
}
export function publishUpdate(id, { body = null, important = null, author = null } = {}) {
  const now = new Date().toISOString();
  db.prepare("UPDATE live_updates SET status = 'published', created_at = ?, body = COALESCE(?, body), important = COALESCE(?, important), author = COALESCE(?, author) WHERE id = ?")
    .run(now, body, important == null ? null : important ? 1 : 0, author, id);
  const u = db.prepare("SELECT article_id FROM live_updates WHERE id = ?").get(id);
  if (u) db.prepare("UPDATE articles SET updated_at = ? WHERE id = ?").run(now, u.article_id);
}
export const deleteUpdate = (id) => db.prepare("DELETE FROM live_updates WHERE id = ?").run(id);
export function updatesFor(articleId, { suggested = false, afterId = 0 } = {}) {
  return db.prepare(`SELECT * FROM live_updates WHERE article_id = ? AND status = ? AND id > ? ORDER BY created_at DESC, id DESC LIMIT 300`)
    .all(articleId, suggested ? "suggested" : "published", afterId);
}
/** Lopende liveblogs (voor de voorpagina en het menu). */
export function openLiveblogs({ publishedOnly = true } = {}) {
  return db.prepare(`SELECT * FROM articles WHERE live = 1 ${publishedOnly ? "AND status = 'published'" : "AND status != 'rejected'"} ORDER BY live_started_at DESC LIMIT 5`).all();
}
/** Voorstel toevoegen aan een liveblog (als het artikel live is). */
export function suggest(articleId, body, source) {
  const a = db.prepare("SELECT live FROM articles WHERE id = ?").get(articleId);
  if (a?.live !== 1) return null;
  return addUpdate({ articleId, body, status: "suggested", source });
}
