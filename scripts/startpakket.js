// Zet het startpakket (14 herschreven nieuwsberichten met foto's) in de database,
// zodat de site niet leeg begint. Ze komen klaar te staan in /redactie om goed te keuren.
// Twee keer draaien kan geen kwaad: wat er al is, wordt overgeslagen.
//   npm run startpakket
import fs from "node:fs";
import path from "node:path";
import { ROOT, config } from "../src/config.js";
import { db } from "../src/db.js";
import { saveArticle } from "../src/pipeline.js";
import { bySlug, expand } from "../src/places.js";

const dir = path.join(ROOT, "data", "startpakket");
const items = JSON.parse(fs.readFileSync(path.join(dir, "artikelen.json"), "utf8"));
let added = 0;

for (const a of items) {
  const s = a.source;
  // Heeft de nieuwsmachine dit bronbericht al opgehaald? Dan het startpakket-artikel eraan koppelen,
  // tenzij er al een artikel van bestaat of de AI er op dit moment mee bezig is.
  let itemId;
  const existing = db.prepare("SELECT id, status FROM source_items WHERE source = ? AND source_uid = ?").get(s.source, s.source_uid);
  if (existing) {
    const hasArticle = db.prepare("SELECT 1 FROM articles WHERE source_item_id = ?").get(existing.id);
    if (hasArticle || existing.status === "processing") continue;
    db.prepare("UPDATE source_items SET status = 'done', note = 'startpakket' WHERE id = ?").run(existing.id);
    itemId = existing.id;
  } else {
    const r = db.prepare(`INSERT INTO source_items (source, source_uid, url, title, text, area, lat, lon, published_at, status, note)
      VALUES (?,?,?,?,?,?,?,?,?, 'done', 'startpakket')`).run(s.source, s.source_uid, s.url, s.title, s.text, s.area, s.lat, s.lon, s.published_at);
    itemId = Number(r.lastInsertRowid);
  }

  const ids = new Set();
  let primary = null;
  for (const slug of a.places) {
    const p = bySlug.get(slug);
    if (!p) continue;
    for (const id of expand(p.id)) ids.add(id);
    primary ||= expand(p.id)[0];
  }

  let image = null;
  if (a.image && fs.existsSync(path.join(dir, "media", a.image))) {
    fs.copyFileSync(path.join(dir, "media", a.image), path.join(config.mediaDir, a.image));
    image = { file: a.image, meta: a.image_meta };
  }

  const id = saveArticle(a, { itemId, image, places: { ids: [...ids], primary } });
  // Oorspronkelijke tijd, zodat het startpakket niet meetelt voor het dagquotum van vandaag
  db.prepare("UPDATE articles SET created_at = ? WHERE id = ?").run(a.created_at, id);
  added++;
}

const where = config.publishMode === "review" ? "staan klaar in /redactie om goed te keuren" : "staan direct online";
console.log(added ? `${added} artikelen uit het startpakket toegevoegd. Ze ${where}.` : "Het startpakket staat er al in.");
