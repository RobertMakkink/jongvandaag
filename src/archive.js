// Archief: nieuws van eerder dit jaar ophalen en herschrijven.
// - De datum van het nieuws wordt apart bewaard en getoond ("Archief · nieuws van 14 maart 2026").
// - Niet nagelezen door de redactie, dus met AI-melding (verplicht onder de EU AI-verordening).
// - Harde budgetgrens: stopt zodra de geschatte kosten het budget bereiken.
import { config } from "./config.js";
import { db, getSetting, setSetting } from "./db.js";
import { toItem } from "./sources/politie.js";
import { extractText } from "./sources/rijksplatform.js";
import { RIJKS_HOSTS } from "./sources/index.js";
import { rewrite } from "./writer.js";
import { locate, saveArticle } from "./pipeline.js";
import { photoFor } from "./images.js";
import { findDuplicate } from "./dedupe.js";
import { stripHtml, sleep } from "./util.js";

const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const UA = { "user-agent": config.userAgent };

// Prijzen in dollar per miljoen tokens (invoer, uitvoer)
const PRICES = {
  "claude-haiku-5-5": [0.1, 0.5],
  "claude-sonnet-5-5": [2, 10],
  "claude-opus-5-5": [4, 20],
};
export function costUsd(model, u) {
  if (!u) return 0;
  const [pin, pout] = PRICES[model] || [4, 20];
  const input = (u.input_tokens || 0) + 1.25 * (u.cache_creation_input_tokens || 0) + 0.1 * (u.cache_read_input_tokens || 0);
  return (input * pin + (u.output_tokens || 0) * pout) / 1e6;
}

const insert = () => db.prepare(`INSERT OR IGNORE INTO source_items (source, source_uid, url, title, text, area, lat, lon, published_at, status, note)
  VALUES (?,?,?,?,?,?,?,?,?, 'archive', 'archief')`);
const knownUrl = () => db.prepare("SELECT 1 FROM source_items WHERE url = ?");

function* days(from, to) {
  const d = new Date(`${from}T12:00:00Z`), end = new Date(`${to}T12:00:00Z`);
  while (d <= end) { yield d.toISOString().slice(0, 10); d.setUTCDate(d.getUTCDate() + 1); }
}

// ---------- Ophalen: politie (per dag via de API) ----------
async function ingestPolitie(from, to) {
  const ins = insert();
  let n = 0;
  for (const day of days(from, to)) {
    const ymd = day.replace(/-/g, "");
    for (let off = 0; off < 200; off += 10) {
      const res = await fetch(`https://api.politie.nl/v4/nieuws?language=nl&fromdate=${ymd}&todate=${ymd}&offset=${off}`, { headers: UA, signal: AbortSignal.timeout(20000) });
      if (res.status === 204) break;
      if (!res.ok) { log(`politie ${day}: ${res.status}`); break; }
      const json = await res.json();
      const items = (json.nieuwsberichten || []).map(toItem).filter((i) => i.source_uid && i.title);
      for (const i of items) n += Number(ins.run("politie", i.source_uid, i.url, i.title, i.text, i.area, i.lat, i.lon, i.published_at).changes);
      if (json.iterator?.last || items.length < 10) break;
      await sleep(250);
    }
    await sleep(150);
    if (day.endsWith("-01")) log(`politie: ${day} ... (${n} nieuw)`);
  }
  log(`politie: ${n} archiefberichten opgehaald`);
  return n;
}

// ---------- Ophalen: overheidssites (via hun sitemap) ----------
async function sitemapNewsUrls(host) {
  const get = async (u) => { const r = await fetch(u, { headers: UA, signal: AbortSignal.timeout(30000) }); return r.ok ? r.text() : ""; };
  const locs = (xml) => [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1].trim());
  const root = locs(await get(`https://${host}/sitemap.xml`));
  const urls = [];
  for (const loc of root) {
    if (/\.xml(\?|$)/.test(loc)) { urls.push(...locs(await get(loc))); await sleep(200); } else urls.push(loc);
  }
  return [...new Set(urls)].filter((u) => /\/actueel\/nieuws\/\d{4}\/\d{2}\/\d{2}\//.test(u));
}

async function ingestRijks(key, host, from, to) {
  const ins = insert(), seen = knownUrl();
  let n = 0;
  let urls = [];
  try { urls = await sitemapNewsUrls(host); } catch (e) { log(`${key}: sitemap mislukt (${e.message})`); return 0; }
  const inRange = urls.filter((u) => { const d = /\/(\d{4})\/(\d{2})\/(\d{2})\//.exec(u); const day = `${d[1]}-${d[2]}-${d[3]}`; return day >= from && day <= to; });
  for (const url of inRange) {
    if (seen.get(url)) continue;
    try {
      const res = await fetch(url, { headers: UA, signal: AbortSignal.timeout(20000) });
      if (!res.ok) continue;
      const html = await res.text();
      const title = stripHtml(/<h1[^>]*>([\s\S]*?)<\/h1>/.exec(html)?.[1] || "");
      const text = extractText(html);
      if (!title || !text || text.length < 150) continue;
      const d = /\/(\d{4})\/(\d{2})\/(\d{2})\//.exec(url);
      const published = new Date(`${d[1]}-${d[2]}-${d[3]}T11:00:00Z`).toISOString();
      n += Number(ins.run(key, url, url, title, text, null, null, null, published).changes);
    } catch { /* volgende */ }
    await sleep(350);
  }
  log(`${key}: ${n} archiefberichten opgehaald (${inRange.length} in de periode)`);
  return n;
}

export async function ingestArchive({ from, to, sources = null }) {
  let total = 0;
  const want = (k) => !sources || sources.includes(k);
  if (want("politie")) total += await ingestPolitie(from, to);
  for (const [key, host] of RIJKS_HOSTS) if (want(key)) total += await ingestRijks(key, host, from, to);
  return total;
}

// ---------- Schrijven ----------
export async function processArchive({ model = "claude-haiku-5-5", budget = 45, concurrency = 4, photos = false, effort = "medium" } = {}) {
  if (!config.anthropicKey) throw new Error("ANTHROPIC_API_KEY ontbreekt");
  // Berichten die bij een eerdere (afgebroken) ronde half bezig waren, gaan terug in de rij
  db.prepare("UPDATE source_items SET status = 'archive' WHERE status = 'archive-busy'").run();
  let spent = Number(getSetting("archive_spent_usd", "0"));
  let made = 0, skipped = 0, badRequests = 0, stop = null;
  const left = () => db.prepare("SELECT COUNT(*) n FROM source_items WHERE status = 'archive'").get().n;
  log(`archief schrijven met ${model}: ${left()} berichten in de rij, budget ${budget} (al uitgegeven: ${spent.toFixed(2)})`);

  while (!stop) {
    if (spent >= budget) { stop = `budget van ${budget} bereikt`; break; }
    const batch = db.prepare("SELECT * FROM source_items WHERE status = 'archive' ORDER BY published_at DESC LIMIT ?").all(concurrency * 5);
    if (!batch.length) break;
    for (const it of batch) db.prepare("UPDATE source_items SET status = 'archive-busy', attempts = attempts + 1 WHERE id = ?").run(it.id);
    const queue = [...batch];
    await Promise.all(Array.from({ length: concurrency }, async () => {
      while (queue.length && !stop) {
        const item = queue.shift();
        if (spent >= budget) { stop = `budget van ${budget} bereikt`; break; }
        let res;
        try {
          res = await rewrite(item, { model, effort, fallbacks: false, archive: true });
        } catch (e) { stop = e.message; break; }
        spent += costUsd(model, res.usage);
        setSetting("archive_spent_usd", spent.toFixed(4));
        if (!res.ok) {
          if (res.badRequest && ++badRequests >= 5) stop = `het model weigert de verzoeken: ${res.reason}`;
          const again = res.retry && item.attempts < 3;
          db.prepare("UPDATE source_items SET status = ?, note = ? WHERE id = ?").run(again ? "archive" : "skipped", res.reason, item.id);
          if (res.stop) { stop = res.reason; break; }
          skipped++;
          continue;
        }
        badRequests = 0;
        const a = res.article;
        const dup = await findDuplicate({ title: a.title, text: `${a.dek} ${a.body}` }).catch(() => null);
        if (dup) { db.prepare("UPDATE source_items SET status = 'skipped', note = ? WHERE id = ?").run(`dubbel met artikel ${dup.id}`, item.id); skipped++; continue; }
        const places = await locate(item, a).catch(() => ({ ids: [], primary: null }));
        const image = photos ? await photoFor(a, places.primary).catch(() => null) : null;
        const id = saveArticle(a, { itemId: item.id, image, places, archive: true, newsDate: item.published_at });
        db.prepare("UPDATE source_items SET status = 'done', note = ? WHERE id = ?").run(`archief ${id}`, item.id);
        made++;
        if (made % 25 === 0) log(`… ${made} geschreven, ${skipped} overgeslagen, nog ${left()}, kosten ~$${spent.toFixed(2)}`);
      }
    }));
    // Wat niet aan de beurt kwam terug in de rij
    for (const it of queue) db.prepare("UPDATE source_items SET status = 'archive', attempts = attempts - 1 WHERE id = ? AND status = 'archive-busy'").run(it.id);
  }
  db.prepare("UPDATE source_items SET status = 'archive' WHERE status = 'archive-busy'").run();
  log(`klaar: ${made} archiefartikelen online, ${skipped} overgeslagen, nog ${left()} in de rij, kosten ~$${spent.toFixed(2)}${stop ? ` (gestopt: ${stop})` : ""}`);
  return { made, skipped, spent, stop };
}
