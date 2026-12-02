// Geeft artikelen een Nederlandse foto die bij het onderwerp past (ook archief en artikelen die al online staan).
// Per artikel kiest de AI (Claude Haiku 5.5, ongeveer 0,02 cent per artikel) eerst wat er op de foto moet staan,
// bijvoorbeeld "tankstation" of "rechtbank", en of een foto van de plaats zelf past. Daarna zoekt de site de foto.
//   npm run fotos                -> alleen artikelen zonder foto
//   npm run fotos -- --alles     -> ook bestaande foto's vervangen (door de nieuwe, betere fotokeuze)
//   npm run fotos -- --alles 200 -> maximaal 200 artikelen
// Opnieuw starten kan altijd: artikelen die al een foto van de nieuwste fotozoeker hebben, worden overgeslagen.
// Vindt hij niets beters, dan blijft de oude foto staan.
import fs from "node:fs";
import path from "node:path";
import { db } from "../src/db.js";
import { config } from "../src/config.js";
import { photoForArticle, setPhoto } from "../src/images.js";
import { spend } from "../src/photo-ai.js";
import { sleep } from "../src/util.js";

const args = process.argv.slice(2);
const all = args.includes("--alles");
const max = Number(args.find((a) => /^\d+$/.test(a))) || 1_000_000;
const rows = db.prepare(`SELECT a.*, (SELECT place_id FROM article_places p WHERE p.article_id = a.id AND p.primary_place = 1 LIMIT 1) AS prim
  FROM articles a WHERE a.status != 'rejected' AND ${all ? "a.image_v < 3" : "a.image IS NULL"}
  ORDER BY (a.status = 'published') DESC, a.archive ASC, COALESCE(a.news_date, a.published_at, a.created_at) DESC LIMIT ?`).all(max);
console.log(`${rows.length} artikelen ${all ? "krijgen een (betere) Nederlandse foto" : "zonder foto"}.${config.anthropicKey ? "" : " Let op: zonder ANTHROPIC_API_KEY kiest de site het onderwerp zelf (minder precies)."}`);

let ok = 0, done = 0, kept = 0;
const started = Date.now();
const queue = [...rows];
await Promise.all(Array.from({ length: 3 }, async () => {
  while (queue.length) {
    const a = queue.shift();
    const photo = await photoForArticle(a, a.prim).catch((e) => { if (/API_KEY/.test(e.message)) throw e; return null; });
    if (photo) { setPhoto(a.id, photo); ok++; }
    else if (a.image) { db.prepare("UPDATE articles SET image_v = 3 WHERE id = ?").run(a.id); kept++; } // niets beters: oude foto houden
    done++;
    if (done % 25 === 0 || done === rows.length) {
      const min = (Date.now() - started) / 60000;
      const eta = done ? Math.round((min / done) * (rows.length - done)) : 0;
      console.log(`${done}/${rows.length} bekeken, ${ok} nieuwe foto's${kept ? `, ${kept} oude gehouden` : ""}${spend.calls ? `, AI ~$${spend.usd.toFixed(2)}` : ""}${eta ? `, nog ~${eta} min` : ""}`);
    }
    await sleep(300); // vriendelijk voor Wikimedia Commons
  }
}));
console.log(`Klaar: ${ok} artikelen hebben een nieuwe foto.${kept ? ` ${kept} hielden hun oude foto.` : ""}${spend.calls ? ` AI-kosten: ~$${spend.usd.toFixed(2)}.` : ""}`);

// Foto's die door het vervangen niet meer gebruikt worden opruimen (alleen onze eigen gedownloade bestanden,
// en alleen als ze ouder zijn dan een uur, zodat een foto die nu net voor een nieuw artikel binnenkomt blijft staan).
if (all) {
  const used = new Set(db.prepare("SELECT image FROM articles WHERE image IS NOT NULL").all().map((r) => r.image.replace(/\.webp$/, "")));
  let removed = 0, bytes = 0;
  for (const f of fs.readdirSync(config.mediaDir)) {
    const m = /^([0-9a-f]{16})(-600)?\.webp$/.exec(f);
    if (!m || used.has(m[1])) continue;
    const full = path.join(config.mediaDir, f);
    const st = fs.statSync(full);
    if (Date.now() - st.mtimeMs < 3600_000) continue;
    bytes += st.size;
    fs.unlinkSync(full);
    removed++;
  }
  if (removed) console.log(`Opgeruimd: ${removed} oude fotobestanden (${Math.round(bytes / 1e6)} MB).`);
}
