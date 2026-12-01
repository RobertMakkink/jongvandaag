// Rechtenvrije foto's zoeken (Pexels en Pixabay: gratis te gebruiken, naamsvermelding niet verplicht)
// en lokaal opslaan. Zonder API-sleutels of zonder resultaat maakt de site zelf een kleurrijke cover.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { config } from "./config.js";
import { db } from "./db.js";
import { cat } from "./categories.js";
import { esc } from "./util.js";

const recentlyUsed = (provider, id) =>
  !!db.prepare("SELECT 1 FROM used_photos WHERE provider = ? AND photo_id = ? AND used_at > datetime('now','-30 days')").get(provider, String(id));
const markUsed = (provider, id) =>
  db.prepare("INSERT INTO used_photos(provider, photo_id, used_at) VALUES(?,?,datetime('now')) ON CONFLICT DO UPDATE SET used_at = excluded.used_at").run(provider, String(id));

async function pexels(query) {
  if (!config.pexelsKey) return [];
  const url = `https://api.pexels.com/v1/search?query=${encodeURIComponent(query)}&per_page=15&orientation=landscape`;
  const res = await fetch(url, { headers: { Authorization: config.pexelsKey }, signal: AbortSignal.timeout(15000) });
  if (!res.ok) return [];
  const json = await res.json();
  return (json.photos || []).map((p) => ({
    provider: "pexels", id: p.id, url: p.src?.landscape || p.src?.large,
    meta: `Pexels #${p.id}, ${p.photographer} (${p.url})`,
  }));
}

async function pixabay(query) {
  if (!config.pixabayKey) return [];
  const url = `https://pixabay.com/api/?key=${encodeURIComponent(config.pixabayKey)}&q=${encodeURIComponent(query)}&image_type=photo&orientation=horizontal&safesearch=true&per_page=20&min_width=1200`;
  const res = await fetch(url, { signal: AbortSignal.timeout(15000) });
  if (!res.ok) return [];
  const json = await res.json();
  return (json.hits || []).map((h) => ({
    provider: "pixabay", id: h.id, url: h.largeImageURL || h.webformatURL,
    meta: `Pixabay #${h.id}, ${h.user} (${h.pageURL})`,
  }));
}

async function download(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(30000) });
  if (!res.ok) throw new Error(`download ${res.status}`);
  const type = res.headers.get("content-type") || "";
  const ext = type.includes("png") ? "png" : type.includes("webp") ? "webp" : "jpg";
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length < 5000) throw new Error("afbeelding te klein");
  const name = `${crypto.createHash("sha1").update(buf).digest("hex").slice(0, 16)}.${ext}`;
  fs.writeFileSync(path.join(config.mediaDir, name), buf);
  return name;
}

/** Zoekt een passende foto. Geeft {file, meta} of null. */
export async function findPhoto(query) {
  if (!query) return null;
  const queries = [query, query.split(/\s+/).slice(0, 2).join(" ")];
  for (const q of queries) {
    let cands = [];
    try { cands = [...(await pexels(q)), ...(await pixabay(q))]; } catch { cands = []; }
    cands = cands.filter((c) => c.url && !recentlyUsed(c.provider, c.id));
    // Niet altijd de eerste, zodat de site er niet steeds hetzelfde uitziet
    const pick = cands.slice(0, 6)[Math.floor(Math.random() * Math.min(6, cands.length))];
    if (!pick) continue;
    try {
      const file = await download(pick.url);
      markUsed(pick.provider, pick.id);
      return { file, meta: pick.meta };
    } catch { /* volgende proberen */ }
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
