// De nieuwsmachine: bronnen ophalen → herschrijven → koppelen aan plaatsen → foto → opslaan.
import { config } from "./config.js";
import { db, getSetting, setSetting, tx } from "./db.js";
import { SOURCES, ALL_SOURCES } from "./sources/index.js";
import { rewrite } from "./writer.js";
import { photoFor, setPhoto } from "./images.js";
import { resolveName, reverseGeocode, findInText, expand, bySlug, byId } from "./places.js";
import { slugify, nlDay } from "./util.js";
import { notifyEditor, onPublished } from "./notify.js";
import { findDuplicate } from "./dedupe.js";
import { isNewsworthy } from "./prefilter.js";
import { overBudget, BUDGET_MSG } from "./ai-usage.js";
import { notifyRedactie } from "./notify.js";

const log = (...a) => console.log(new Date().toISOString(), ...a);

// ---------- 1. Ophalen ----------
export function activeSources() {
  return config.sources.includes("alles") ? ALL_SOURCES : config.sources;
}

// Deze bronnen zijn altijd "snel" (elke paar minuten): waarschuwingen en storingen zijn alleen vers nieuws
const ALWAYS_FAST = ["nlalert", "aardbeving", "ns"];
export function isFast(name) {
  return config.fastSources.includes(name) || ALWAYS_FAST.includes(name);
}

/** Haalt nieuwe berichten op uit de opgegeven bronnen (standaard: alle actieve bronnen). */
export async function ingest(names = activeSources()) {
  const known = db.prepare("SELECT 1 FROM source_items WHERE source = ? AND source_uid = ?");
  const insert = db.prepare(`INSERT OR IGNORE INTO source_items (source, source_uid, url, title, text, area, lat, lon, published_at, credit, org)
    VALUES (?,?,?,?,?,?,?,?,?,?,?)`);
  let added = 0;
  for (const name of names) {
    const src = SOURCES[name];
    if (!src) { log(`onbekende bron: ${name}`); continue; }
    try {
      const items = await src.fetchLatest({ isKnown: (i) => !!known.get(i.source, i.source_uid), maxAgeHours: config.maxItemAgeHours });
      for (const i of items) {
        const r = insert.run(i.source, i.source_uid, i.url, i.title, i.text, i.area ?? null, i.lat ?? null, i.lon ?? null, i.published_at, i.credit || null, i.org || null);
        added += Number(r.changes);
        // Bronnen met veel ruis: eerst een goedkope check of het nieuws is
        if (r.changes && src.prefilter) {
          const ok = await isNewsworthy(i).catch(() => null);
          if (ok === false) db.prepare("UPDATE source_items SET status = 'skipped', note = 'geen nieuws (voorfilter)' WHERE id = ?").run(Number(r.lastInsertRowid));
        }
      }
      if (items.length) log(`bron ${name}: ${items.length} nieuw`);
    } catch (e) {
      log(`bron ${name} mislukt: ${e.message}`);
    }
  }
  return added;
}

// ---------- 2. Hoeveel vandaag? (groeit elke dag) ----------
export function quota(now = new Date()) {
  const today = nlDay(now);
  let launch = getSetting("launch_day");
  if (!launch) { launch = today; setSetting("launch_day", today); }
  const days = Math.max(0, Math.round((Date.parse(today) - Date.parse(launch)) / 86400000));
  const perDay = Math.min(config.maxPerDay, config.startPerDay + config.growthPerDay * days);
  const made = db.prepare("SELECT COUNT(*) n FROM articles WHERE demo = 0 AND archive = 0 AND created_at >= ?").get(startOfNlDay(now)).n;
  // Verdeel wat er nog over is netjes over de rest van de dag
  const nlNow = new Date(now.toLocaleString("en-US", { timeZone: "Europe/Amsterdam" }));
  const minutesLeft = 24 * 60 - (nlNow.getHours() * 60 + nlNow.getMinutes());
  const runsLeft = Math.max(1, Math.ceil(minutesLeft / config.spreadEveryMin));
  const remaining = Math.max(0, perDay - made);
  const thisRun = remaining ? Math.min(config.maxPerRun, Math.max(1, Math.ceil(remaining / runsLeft))) : 0;
  return { today, launch, day: days + 1, perDay, made, remaining, thisRun };
}

function startOfNlDay(now) {
  const day = nlDay(now);
  // Middernacht Nederlandse tijd als ISO-tijd in UTC
  for (const off of ["+01:00", "+02:00"]) {
    const d = new Date(`${day}T00:00:00${off}`);
    if (nlDay(d) === day && nlDay(new Date(d.getTime() - 1)) !== day) return d.toISOString();
  }
  return new Date(`${day}T00:00:00+01:00`).toISOString();
}

// ---------- 3. Plaatsen bepalen ----------
export async function locate(item, article) {
  const ids = new Set();
  let primary = null;
  let hint = null;
  if (item.lat != null && item.lon != null) {
    const p = await reverseGeocode(item.lat, item.lon);
    if (p) { primary = p; hint = p; }
  }
  const names = [...(article.places || [])];
  if (!names.length && !article.is_national) {
    names.push(...findInText(`${item.title}. ${article.title}. ${article.dek}`));
    if (!names.length && item.area) names.push(item.area);
    if (!names.length) names.push(...findInText(String(item.text || "").slice(0, 600)).slice(0, 2));
  }
  for (const n of names) {
    const p = resolveName(n, hint || (item.lat != null ? { lat: item.lat, lon: item.lon } : null));
    if (p) { primary ||= p; for (const id of expand(p.id)) ids.add(id); }
  }
  if (primary) for (const id of expand(primary.id)) ids.add(id);
  return { ids: [...ids], primary: primary ? (expand(primary.id)[0]) : null };
}

function uniqueSlug(title) {
  let base = slugify(title);
  if (base.length > 75) base = base.slice(0, 75).replace(/-[^-]*$/, "");
  base ||= "nieuws";
  let slug = base, n = 2;
  while (db.prepare("SELECT 1 FROM articles WHERE slug = ?").get(slug) || bySlug.has(slug)) slug = `${base}-${n++}`;
  return slug;
}

export function saveArticle(a, { itemId = null, image = null, places = { ids: [], primary: null }, demo = false, archive = false, newsDate = null } = {}) {
  // Zonder goedkeuring online = met AI-melding (auto). In de redactiestand wacht alles, ook het archief.
  const auto = config.publishMode === "auto";
  const now = new Date().toISOString();
  const id = tx(() => {
    const r = db.prepare(`INSERT INTO articles (slug, source_item_id, title, dek, body, category, emoji, tags, is_national, image, image_alt, image_meta, image_query, status, ai_label, demo, published_at, updated_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
      uniqueSlug(a.title), itemId, a.title, a.dek, a.body, a.category, a.emoji || "", JSON.stringify(a.tags || []), a.is_national ? 1 : 0,
      image?.file || null, a.image_alt || null, image?.meta || null, a.image_query || null,
      demo || auto ? "published" : "review", auto && !demo ? 1 : 0, demo ? 1 : 0, demo || auto ? now : null, now,
    );
    const id = Number(r.lastInsertRowid);
    const ins = db.prepare("INSERT OR IGNORE INTO article_places (article_id, place_id, primary_place) VALUES (?,?,?)");
    for (const pid of places.ids) ins.run(id, pid, pid === places.primary ? 1 : 0);
    return id;
  });
  if (archive) db.prepare("UPDATE articles SET archive = 1, news_date = ? WHERE id = ?").run(newsDate, id);
  if (a.photo_subject) db.prepare("UPDATE articles SET photo_subject = ?, photo_search = ?, photo_place = ? WHERE id = ?").run(a.photo_subject, a.photo_search || "", a.photo_place ? 1 : 0, id);
  if (image) setPhoto(id, image);
  return id;
}

// ---------- 4. Verwerken ----------
const cutoffIso = () => new Date(Date.now() - config.maxItemAgeHours * 3600_000).toISOString();

/** Aantal verse berichten (nog niet verwerkt) die voorrang krijgen. */
export function freshCount() {
  const since = new Date(Date.now() - config.breakingMinutes * 60_000).toISOString();
  // Vers nieuws, of nieuws dat op 3+ andere sites staat: meteen schrijven
  return db.prepare("SELECT COUNT(*) n FROM source_items WHERE status = 'new' AND attempts < 3 AND (published_at >= ? OR priority >= 3)").get(since).n;
}

async function processOne(item) {
  const fresh = Date.now() - new Date(item.published_at).getTime() < config.breakingMinutes * 60_000;
  // Staat dit nieuws er al (bv. politie én OM over dezelfde aanhouding)? Dan geen tweede artikel.
  const dupBefore = await findDuplicate({ title: item.title, text: item.text }).catch(() => null);
  if (dupBefore) {
    db.prepare("UPDATE source_items SET status = 'skipped', note = ? WHERE id = ?").run(`dubbel met artikel ${dupBefore.id}`, item.id);
    // Loopt er een liveblog over dit nieuws? Dan het nieuwe bericht als voorstel voor een update (redactie herschrijft het)
    const { suggest } = await import("./live.js");
    suggest(dupBefore.id, `${item.title}\n\n${String(item.text || "").replace(/\s+/g, " ").slice(0, 500)}`, `${item.org || item.source} (intern: herschrijf voor plaatsen)`);
    log(`  = dubbel, overgeslagen: ${item.title.slice(0, 70)} (al artikel ${dupBefore.id})`);
    return { made: 0 };
  }
  let res;
  try {
    res = await rewrite(item);
  } catch (e) {
    db.prepare("UPDATE source_items SET status = 'new', note = ? WHERE id = ?").run(e.message, item.id);
    throw e;
  }
  if (!res.ok) {
    db.prepare("UPDATE source_items SET status = ?, note = ? WHERE id = ?").run(res.retry ? "new" : "skipped", res.reason, item.id);
    log(`  – ${item.title.slice(0, 70)}: ${res.reason}`);
    return { made: 0, stop: !!res.stop };
  }
  const a = res.article;
  // Nog een keer, met de nieuwe kop: misschien kwam er tegelijk een bericht over hetzelfde binnen
  const dupAfter = await findDuplicate({ title: a.title, text: `${a.dek} ${a.body}` }).catch(() => null);
  if (dupAfter) {
    db.prepare("UPDATE source_items SET status = 'skipped', note = ? WHERE id = ?").run(`dubbel met artikel ${dupAfter.id}`, item.id);
    log(`  = dubbel na schrijven, niet opgeslagen: ${a.title.slice(0, 70)} (al artikel ${dupAfter.id})`);
    return { made: 0 };
  }
  const places = await locate(item, a);
  let image = null;
  try { image = await photoFor(a, places.primary); } catch { image = null; }
  const id = saveArticle(a, { itemId: item.id, image, places });
  db.prepare("UPDATE source_items SET status = 'done', note = ? WHERE id = ?").run(`artikel ${id}`, item.id);
  const saved = db.prepare("SELECT * FROM articles WHERE id = ?").get(id);
  const delay = Math.round((Date.now() - new Date(item.published_at).getTime()) / 60000);
  const where = places.primary ? byId.get(places.primary)?.name : a.is_national ? "landelijk" : "-";
  log(`  + [${a.category}] ${a.title} (${where}) ${delay} min na bron${res.usage ? `, ${res.usage.input_tokens}/${res.usage.output_tokens} tokens` : ""}`);
  notifyEditor(saved, { breaking: fresh });
  if (saved.status === "published") onPublished(saved, places.ids.map((pid) => byId.get(pid)?.slug).filter(Boolean));
  return { made: 1 };
}

/** Ernstige P2000-alarmering: als bronbericht opslaan en meteen een kort breaking-artikel laten schrijven. */
export async function breakingFromIncident(inc, { write = true } = {}) {
  const { incidentAsSourceItem } = await import("./p2000.js");
  const it = incidentAsSourceItem(inc);
  const r = db.prepare(`INSERT OR IGNORE INTO source_items (source, source_uid, url, title, text, area, lat, lon, published_at)
    VALUES (?,?,?,?,?,?,NULL,NULL,?)`).run(it.source, it.source_uid, it.url, it.title, it.text, it.area, it.published_at);
  const row = db.prepare("SELECT id FROM source_items WHERE source = ? AND source_uid = ?").get(it.source, it.source_uid);
  db.prepare("UPDATE p2000_incidents SET source_item_id = ? WHERE id = ?").run(row.id, inc.id);
  if (r.changes && write && config.anthropicKey) return processItemNow(row.id);
  return { made: 0 };
}

/** Nieuw concept dat de redactie zelf schrijft (komt pas online als de redacteur het goedkeurt). */
export function createDraft({ title, category = "binnenland", body = "", dek = "" }) {
  const now = new Date().toISOString();
  const r = db.prepare(`INSERT INTO articles (slug, title, dek, body, category, status, ai_label, updated_at) VALUES (?,?,?,?,?, 'draft', 0, ?)`)
    .run(uniqueSlug(title || "concept"), String(title || "Nieuw artikel").slice(0, 140), dek, body, category, now);
  return Number(r.lastInsertRowid);
}

/**
 * De redacteur geeft eigen aantekeningen (feiten die hij/zij zelf weet of heeft nagevraagd);
 * de AI maakt daar een artikel van in de stijl van de site. Wordt een concept: de redacteur leest het na.
 */
export async function draftFromNotes({ title, notes, category = null, place = "", editor = "" }) {
  const item = { source: "redactie", title: title || "Aantekeningen van de redactie", text: `${notes}${place ? `\n\nPlaats: ${place}` : ""}`, area: place || null, published_at: new Date().toISOString(), org: `Redactie ${config.siteName}${editor ? ` (${editor})` : ""}` };
  const res = await rewrite(item);
  if (!res.ok) return { error: res.reason };
  const a = res.article;
  const id = createDraft({ title: a.title, category: category || a.category, body: a.body, dek: a.dek });
  db.prepare("UPDATE articles SET emoji = ?, tags = ?, is_national = ?, image_query = ?, image_alt = ?, photo_subject = ?, photo_search = ?, photo_place = ? WHERE id = ?")
    .run(a.emoji || "", JSON.stringify(a.tags || []), a.is_national ? 1 : 0, a.image_query || null, a.image_alt || null, a.photo_subject || null, a.photo_search || "", a.photo_place ? 1 : 0, id);
  const places = await locate(item, a).catch(() => ({ ids: [], primary: null }));
  const ins = db.prepare("INSERT OR IGNORE INTO article_places (article_id, place_id, primary_place) VALUES (?,?,?)");
  for (const pid of places.ids) ins.run(id, pid, pid === places.primary ? 1 : 0);
  try { const image = await photoFor({ ...a, id }, places.primary); if (image) setPhoto(id, image); } catch { /* foto later */ }
  return { id };
}

/** Een bericht uit een vrije bron (politie, OM, overheid) nu meteen laten schrijven, bv. vanuit de nieuwsradar. */
export async function processItemNow(itemId) {
  const item = db.prepare("SELECT * FROM source_items WHERE id = ?").get(itemId);
  if (!item || ["processing", "done", "archive-busy"].includes(item.status)) return { made: 0 };
  db.prepare("UPDATE source_items SET status = 'processing', attempts = attempts + 1 WHERE id = ?").run(item.id);
  try { return await processOne(item); } catch (e) { log(`radar: schrijven mislukt: ${e.message}`); return { made: 0 }; }
}

/** Verwerkt maximaal `limit` berichten, nieuwste eerst, met AI_CONCURRENCY tegelijk. */
export async function processBatch(limit) {
  if (limit <= 0) return { made: 0 };
  const items = db.prepare(`SELECT * FROM source_items WHERE status = 'new' AND attempts < 3 AND (published_at >= ? OR priority >= 2)
    ORDER BY priority DESC, published_at DESC LIMIT ?`).all(cutoffIso(), limit);
  for (const it of items) db.prepare("UPDATE source_items SET status = 'processing', attempts = attempts + 1 WHERE id = ?").run(it.id);
  let made = 0, stop = false, fatal = null;
  const queue = [...items];
  const workers = Array.from({ length: Math.min(config.concurrency, queue.length) }, async () => {
    while (queue.length && !stop && !fatal) {
      if (overBudget(0.9)) { stop = true; break; } // dagbudget: de rest wacht tot morgen
      const item = queue.shift();
      try {
        const r = await processOne(item);
        made += r.made;
        if (r.stop) stop = true;
      } catch (e) { fatal = e; }
    }
  });
  await Promise.all(workers);
  // Wat niet aan de beurt kwam, gaat terug in de rij
  for (const it of queue) db.prepare("UPDATE source_items SET status = 'new', attempts = attempts - 1 WHERE id = ? AND status = 'processing'").run(it.id);
  db.prepare("UPDATE source_items SET status = 'skipped', note = 'te oud' WHERE status = 'new' AND published_at < ?").run(cutoffIso());
  if (fatal) { log(`STOP: ${fatal.message}`); throw fatal; }
  return { made };
}

/**
 * Eén ronde: verse berichten krijgen voorrang (meteen verwerken), de rest wordt over de dag verspreid.
 * @param {{ spread?: boolean }} opts  spread = ook het verspreide deel doen (elke SPREAD_EVERY_MIN)
 */
export async function processDue({ spread = true } = {}) {
  if (!config.anthropicKey) return { made: 0 };
  if (overBudget(0.9)) { budgetNotice(); return { made: 0 }; }
  const q = quota();
  if (!q.remaining) return { made: 0 };
  const fresh = freshCount();
  const n = Math.min(q.remaining, Math.max(fresh, spread ? q.thisRun : 0), config.maxPerRun);
  if (!n) return { made: 0 };
  log(`dag ${q.day}: ${q.made}/${q.perDay} vandaag, nu ${n} verwerken (${fresh} vers)`);
  const r = await processBatch(n);
  setSetting("last_run", new Date().toISOString());
  return r;
}

/** Eén keer per dag melden dat het AI-budget op is. */
function budgetNotice() {
  const day = new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Amsterdam" });
  if (getSetting("ai_budget_notice") === day) return;
  setSetting("ai_budget_notice", day);
  log(BUDGET_MSG);
  notifyRedactie({ title: "AI-budget voor vandaag op", message: `${BUDGET_MSG}. Nieuwe berichten blijven in de rij staan. Breaking nieuws en jullie eigen acties gaan door tot het budget van vandaag helemaal op is.` }).catch(() => {});
}

/** Alles in één keer (voor `npm run worker:once` en tests). */
export async function tick() {
  const added = await ingest();
  if (!config.anthropicKey) { log(`${added} nieuwe bronberichten; geen ANTHROPIC_API_KEY, dus niet schrijven`); return { added, made: 0 }; }
  const { made } = await processDue({ spread: true });
  setSetting("last_run", new Date().toISOString());
  return { added, made };
}
