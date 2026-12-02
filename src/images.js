// Rechtenvrije foto's zoeken en lokaal opslaan.
//  - Zonder sleutel: Openverse (CC0 / publiek domein, o.a. Flickr) en Wikimedia Commons (alleen CC0 / publiek domein).
//    Bij deze licenties is naamsvermelding niet verplicht.
//  - Met sleutel (optioneel, vaak mooiere foto's): Pexels en Pixabay.
// Herkomst en licentie worden intern bewaard (image_meta), voor het geval iemand vragen heeft.
// Zonder resultaat maakt de site zelf een kleurrijke cover.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { config } from "./config.js";
import { db } from "./db.js";
import { cat } from "./categories.js";
import sharp from "sharp";
import { esc, sleep } from "./util.js";

const UA = { "user-agent": config.userAgent };

// Wanneer is een foto voor het laatst gebruikt? (null = nooit). Liever een foto die lang niet gebruikt is.
const lastUsed = (provider, id) =>
  db.prepare("SELECT used_at FROM used_photos WHERE provider = ? AND photo_id = ?").get(provider, String(id))?.used_at || null;
const markUsed = (provider, id) =>
  db.prepare("INSERT INTO used_photos(provider, photo_id, used_at) VALUES(?,?,datetime('now')) ON CONFLICT DO UPDATE SET used_at = excluded.used_at").run(provider, String(id));

// Zoekresultaten 14 dagen onthouden: dezelfde zoekterm komt vaak terug ("police car night"),
// en zo belasten we de gratis fotodiensten niet onnodig.
db.exec("CREATE TABLE IF NOT EXISTS photo_cache (provider TEXT, query TEXT, results TEXT, fetched_at TEXT, PRIMARY KEY (provider, query))");
async function cached(provider, query, fn) {
  const row = db.prepare("SELECT results FROM photo_cache WHERE provider = ? AND query = ? AND fetched_at > datetime('now','-14 days')").get(provider, query);
  if (row) return JSON.parse(row.results);
  const results = await fn(query);
  db.prepare("INSERT INTO photo_cache(provider, query, results, fetched_at) VALUES(?,?,?,datetime('now')) ON CONFLICT DO UPDATE SET results = excluded.results, fetched_at = excluded.fetched_at")
    .run(provider, query, JSON.stringify(results));
  return results;
}

// Even pauzeren bij een dienst die "te veel verzoeken" (429) terugstuurt
const pausedUntil = new Map();
async function politeFetch(provider, url, opts = {}) {
  if ((pausedUntil.get(provider) || 0) > Date.now()) return null;
  const res = await fetch(url, { ...opts, signal: AbortSignal.timeout(15000) });
  if (res.status === 429) { pausedUntil.set(provider, Date.now() + 15 * 60_000); return null; }
  return res.ok ? res : null;
}

// Geen herkenbare personen: een willekeurig gezicht naast een nieuwsbericht kan iemand ten onrechte ergens bij betrekken.
const PEOPLE = /\b(portrait|portret|selfie|face|faces|headshot|child|children|kid|kids|girl|girls|boy|boys|baby|man|men|woman|women|lady|guy|people|person|persons|human|humans|model|bride|groom|family|couple|smiling|smile|nude|naked|bikini|lingerie|visitors|students|crowd)\b/i;
const BAD = /\b(logo|icon|clipart|clip art|illustration|drawing|diagram|map|chart|screenshot|poster|text|sign language|meme|cartoon|vintage|antique|1[89]\d\d|old photo|black and white|monochrome|painting|artwork|engraving|lithograph|watercolou?r|fresco|sculpture|statue|museum|governor|president|senator|minister|mayor|official|officials|ceremony|visit|visits|meeting|conference|award|wikipedia|facebook|twitter|instagram|banner|krishna|jesus|god|caricature|satire|satirical|etching|print|prints|cartoon|comic|manuscript)\b/i;
const STOP = new Set(["the", "and", "with", "for", "night", "day", "dutch", "netherlands", "holland", "city", "street", "close", "view", "photo", "image"]);

function relevant(c, query) {
  const hay = `${c.title || ""} ${(c.tags || []).join(" ")}`.toLowerCase();
  const words = query.toLowerCase().split(/\s+/).filter((w) => w.length >= 3 && !STOP.has(w));
  if (!words.length) return true;
  // Minstens één echt zoekwoord moet in de titel of tags staan (ook als stam: "turbine" ~ "turbines")
  return words.some((w) => hay.includes(w.replace(/s$/, "")));
}

function acceptable(c, query) {
  const words = `${c.title || ""} ${(c.tags || []).join(" ")}`;
  if (PEOPLE.test(words) || BAD.test(words)) return false;
  if (!relevant(c, query)) return false;
  if (c.width && c.width < 900) return false;
  if (c.width && c.height) { const r = c.width / c.height; if (r < 1.25 || r > 2.4) return false; }
  return true;
}

async function pexels(query) {
  if (!config.pexelsKey) return [];
  const url = `https://api.pexels.com/v1/search?query=${encodeURIComponent(query)}&per_page=15&orientation=landscape`;
  const res = await politeFetch("pexels", url, { headers: { Authorization: config.pexelsKey } });
  if (!res) return [];
  const json = await res.json();
  return (json.photos || []).map((p) => ({
    provider: "pexels", id: p.id, url: p.src?.landscape || p.src?.large, title: p.alt, width: p.width, height: p.height,
    meta: `Pexels-licentie, foto #${p.id} door ${p.photographer} (${p.url})`,
  }));
}

async function pixabay(query) {
  if (!config.pixabayKey) return [];
  const url = `https://pixabay.com/api/?key=${encodeURIComponent(config.pixabayKey)}&q=${encodeURIComponent(query)}&image_type=photo&orientation=horizontal&safesearch=true&per_page=20&min_width=1200`;
  const res = await politeFetch("pixabay", url);
  if (!res) return [];
  const json = await res.json();
  return (json.hits || []).map((h) => ({
    provider: "pixabay", id: h.id, url: h.largeImageURL || h.webformatURL, title: h.tags, width: h.imageWidth, height: h.imageHeight,
    meta: `Pixabay-licentie, foto #${h.id} door ${h.user} (${h.pageURL})`,
  }));
}

// Openverse: zoekmachine voor open beelden. Alleen CC0 en Public Domain Mark.
// Eerst StockSnap (professionele stockfoto's, CC0), daarna alle bronnen (vooral Flickr).
const openverseStock = (q) => openverse(q, "&source=stocksnap");
async function openverse(query, extra = "") {
  const url = `https://api.openverse.org/v1/images/?q=${encodeURIComponent(query)}&license=cc0,pdm&category=photograph&aspect_ratio=wide&mature=false&page_size=20${extra}`;
  const res = await politeFetch("openverse", url, { headers: UA });
  if (!res) return [];
  const json = await res.json();
  return (json.results || []).map((r) => ({
    provider: "openverse", id: r.id, url: r.url, title: r.title, tags: (r.tags || []).map((t) => t.name), width: r.width, height: r.height,
    meta: `${String(r.license).toUpperCase()} via Openverse/${r.source}: ${r.title || ""} door ${r.creator || "onbekend"} (${r.foreign_landing_url})`,
  }));
}

// Wikimedia Commons: veel Nederlandse foto's, maar we nemen alleen CC0 / publiek domein.
const FREE_COMMONS = /^(cc0|public domain|pd|pdm)/i;
async function commons(query) {
  const url = `https://commons.wikimedia.org/w/api.php?action=query&format=json&generator=search&gsrsearch=${encodeURIComponent(query + " filetype:bitmap")}&gsrnamespace=6&gsrlimit=40&prop=imageinfo&iiprop=url|size|extmetadata&iiurlwidth=1400`;
  const res = await politeFetch("commons", url, { headers: UA });
  if (!res) return [];
  const json = await res.json();
  return Object.values(json.query?.pages || {}).flatMap((p) => {
    const ii = p.imageinfo?.[0];
    const md = ii?.extmetadata || {};
    const lic = md.LicenseShortName?.value || "";
    if (!ii || !FREE_COMMONS.test(lic) || !/\.(jpe?g)$/i.test(p.title)) return [];
    // Alleen echte, recente foto's (geen oude prenten of schilderijen)
    const year = Number((/(19|20)\d\d/.exec(String(md.DateTimeOriginal?.value || md.DateTime?.value || "")) || [])[0]);
    if (!year || year < 2000) return [];
    const desc = String(md.ImageDescription?.value || "").replace(/<[^>]+>/g, " ");
    return [{
      provider: "commons", id: p.pageid, url: ii.thumburl || ii.url, title: p.title.replace(/^File:|\.[a-z]+$/gi, ""),
      tags: [String(md.Categories?.value || "").replace(/\|/g, " "), desc.slice(0, 600)], width: ii.width, height: ii.height,
      meta: `${lic} via Wikimedia Commons: ${p.title} (${ii.descriptionurl})`,
    }];
  });
}

// Foto downloaden en verkleinen naar een lichte WebP (1200 breed) plus een kleine versie (600 breed) voor kaartjes.
async function download(url) {
  const res = await fetch(url, { headers: UA, signal: AbortSignal.timeout(40000) });
  if (!res.ok) throw new Error(`download ${res.status}`);
  const type = res.headers.get("content-type") || "";
  if (!type.startsWith("image/")) throw new Error(`geen afbeelding (${type})`);
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length < 15000) throw new Error("afbeelding te klein");
  if (buf.length > 25_000_000) throw new Error("afbeelding te groot");
  const name = crypto.createHash("sha1").update(buf).digest("hex").slice(0, 16);
  const file = `${name}.webp`;
  if (!fs.existsSync(path.join(config.mediaDir, file))) {
    const img = sharp(buf, { failOn: "none" }).rotate();
    const meta = await img.metadata();
    if ((meta.width || 0) < 600) throw new Error("afbeelding te klein");
    await img.clone().resize({ width: 1200, withoutEnlargement: true }).webp({ quality: 78 }).toFile(path.join(config.mediaDir, file));
    await img.clone().resize({ width: 600, withoutEnlargement: true }).webp({ quality: 72 }).toFile(path.join(config.mediaDir, `${name}-600.webp`));
  }
  return file;
}

const PROVIDERS = { pexels, pixabay, openverseStock, openverse, commons };

/**
 * Zoekt een passende rechtenvrije foto. Geeft {file, meta} of null.
 * @param {string} query  Engelse zoekterm van de AI
 * @param {string} [fallback]  algemene zoekterm (bijv. van de rubriek) als de eerste niets oplevert
 */
export async function findPhoto(query, fallback = null) {
  if (!query && !fallback) return null;
  const words = String(query || "").trim().split(/\s+/);
  const queries = [...new Set([query, words.slice(0, 2).join(" "), words.slice(-2).join(" "), fallback])].filter((q) => q && q.trim());
  for (const q of queries) {
    for (const [name, provider] of Object.entries(PROVIDERS)) {
      let cands = [];
      try { cands = await cached(name, q, provider); } catch { cands = []; }
      // Nooit gebruikte foto's eerst, daarna de foto die het langst niet gebruikt is
      cands = cands.filter((c) => c.url && acceptable(c, q))
        .map((c) => ({ ...c, last: lastUsed(c.provider, c.id) }))
        .sort((x, y) => (x.last || "") < (y.last || "") ? -1 : (x.last || "") > (y.last || "") ? 1 : 0);
      // Niet altijd de eerste, zodat de site er niet steeds hetzelfde uitziet
      const fresh = cands.filter((c) => !c.last);
      const top = (fresh.length ? fresh : cands).slice(0, 5);
      while (top.length) {
        const pick = top.splice(Math.floor(Math.random() * top.length), 1)[0];
        try {
          const file = await download(pick.url);
          markUsed(pick.provider, pick.id);
          return { file, meta: pick.meta };
        } catch { /* volgende proberen */ }
      }
    }
  }
  return null;
}

/** Zelfgemaakte cover in de kleur van de rubriek, als er geen foto is. */
export function coverSvg(article) {
  const c = cat(article.category);
  const seed = [...String(article.id || article.slug || "x")].reduce((a, ch) => (a * 31 + ch.charCodeAt(0)) >>> 0, 7);
  const rnd = (n) => { const x = Math.sin(seed * 9301 + n * 49297) * 233280; return x - Math.floor(x); };
  const emoji = article.emoji || c.emoji;
  const shapes = Array.from({ length: 7 }, (_, i) => {
    const x = Math.round(rnd(i) * 1200), y = Math.round(rnd(i + 20) * 675), r = Math.round(40 + rnd(i + 40) * 160);
    return `<circle cx="${x}" cy="${y}" r="${r}" fill="#fff" opacity="${(0.05 + rnd(i + 60) * 0.1).toFixed(2)}"/>`;
  }).join("");
  const rot = Math.round(rnd(99) * 24 - 12);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 675" width="1200" height="675" role="img" aria-label="${esc(c.long)}">
<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${c.color}"/><stop offset="1" stop-color="#141218"/></linearGradient>
<pattern id="p" width="40" height="40" patternUnits="userSpaceOnUse"><path d="M40 0H0V40" fill="none" stroke="#fff" stroke-opacity=".07" stroke-width="2"/></pattern></defs>
<rect width="1200" height="675" fill="url(#g)"/><rect width="1200" height="675" fill="url(#p)"/>${shapes}
<text x="600" y="400" font-size="260" text-anchor="middle" transform="rotate(${rot} 600 337)" font-family="Apple Color Emoji,Segoe UI Emoji,Noto Color Emoji,sans-serif">${esc(emoji)}</text>
<text x="48" y="625" font-size="40" font-weight="800" fill="#fff" font-family="system-ui,sans-serif" letter-spacing="-1">${esc(config.siteName.toLowerCase())}</text>
</svg>`;
}
