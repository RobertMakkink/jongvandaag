// Nieuws van gemeenten, provincies, veiligheidsregio's en GGD'en.
//
// Waarom dit mag: wat de overheid zelf publiceert, mag iedereen overnemen, tenzij de overheid het auteursrecht
// uitdrukkelijk heeft voorbehouden (art. 15b Auteurswet). Persberichten zijn bovendien bedoeld voor de media.
// Daarom controleert `npm run overheidsfeeds` per site de copyright-/disclaimerpagina:
//   - "vrij"            → hergebruik uitdrukkelijk toegestaan
//   - "bron"            → toegestaan met bronvermelding: de schrijver noemt de organisatie in de tekst
//   - "geen-voorbehoud" → niets gevonden: toegestaan volgens art. 15b
//   - "voorbehoud"      → overnemen zonder toestemming verboden: deze site slaan we over
// De websites komen uit het officiële register organisaties.overheid.nl.
import { XMLParser } from "fast-xml-parser";
import { config } from "../config.js";
import { db } from "../db.js";
import { stripHtml, sleep } from "../util.js";
import { resolveName } from "../places.js";
import { pageText } from "./extra.js";

db.exec(`
CREATE TABLE IF NOT EXISTS gov_feeds (
  id INTEGER PRIMARY KEY,
  org TEXT NOT NULL UNIQUE,
  kind TEXT NOT NULL,            -- gemeente | provincie | veiligheidsregio | ggd
  place_name TEXT,
  site TEXT,
  feed_url TEXT,
  license TEXT,                  -- vrij | bron | geen-voorbehoud | voorbehoud
  license_note TEXT,
  enabled INTEGER NOT NULL DEFAULT 1,
  etag TEXT, modified TEXT,
  last_ok TEXT, last_error TEXT,
  checked_at TEXT
);
`);
if (!new Set(db.prepare("PRAGMA table_info(gov_feeds)").all().map((c) => c.name)).has("woo_url")) db.exec("ALTER TABLE gov_feeds ADD COLUMN woo_url TEXT");

const UA = () => ({ "user-agent": config.userAgent, accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8" });
const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: "@" });
const txt = (v) => (v == null ? "" : typeof v === "object" ? String(v["#text"] ?? v["@href"] ?? "") : String(v));
const get = (url, ms = 15000) => fetch(url, { headers: UA(), redirect: "follow", signal: AbortSignal.timeout(ms) });

// ---------- Register: welke organisaties, met welke website ----------
const REGISTER = "https://organisaties.overheid.nl/archive/exportOO.xml";
export async function loadOrganisations() {
  const res = await fetch(REGISTER, { headers: UA(), signal: AbortSignal.timeout(180000) });
  if (!res.ok) throw new Error(`register ${res.status}`);
  const xml = await res.text();
  const out = [];
  for (const m of xml.matchAll(/<p:organisatie [\s\S]*?<\/p:organisatie>/g)) {
    const o = m[0];
    const name = (/<p:naam>([^<]*)<\/p:naam>/.exec(o) || [])[1]?.replace(/&#39;/g, "'").replace(/&amp;/g, "&");
    const site = (/<p:internetadres><p:url>([^<]*)<\/p:url>/.exec(o) || [])[1];
    const wooUrl = (/<p:wooVerzoek><p:url>([^<]*)<\/p:url>/.exec(o) || [])[1] || null;
    if (!name || !site) continue;
    const head = o.slice(0, 2500);
    let kind = null, place = null;
    if (o.includes("<p:type>Gemeente</p:type>")) {
      const p = resolveName(name.replace(/^Gemeente\s+/i, ""));
      if (p?.type !== "gemeente") continue; // opgeheven of samengevoegd
      kind = "gemeente"; place = p.name;
    } else if (o.includes("<p:type>Provincie</p:type>")) {
      const p = resolveName(name.replace(/^Provincie\s+/i, ""));
      if (!p) continue;
      kind = "provincie"; place = p.name;
    } else if (/^Veiligheidsregio\s(?!&)/.test(name) && !/<p:eindDatum>/.test(head)) kind = "veiligheidsregio";
    else if (/^(GGD\b|Gemeentelijke Gezondheidsdienst)/i.test(name) && !/<p:eindDatum>/.test(head)) kind = "ggd";
    if (kind) out.push({ org: name, kind, place, site: site.replace(/\/+$/, ""), wooUrl });
  }
  return out;
}

// ---------- Feed vinden ----------
const COMMON = ["/nieuws/rss", "/rss", "/rss.xml", "/feed", "/nieuws/feed", "/nieuws.rss", "/actueel/nieuws/rss", "/nieuws/rss.xml", "/rss/nieuws", "/nieuwsberichten/rss", "/actueel/rss", "/nieuws?format=rss", "/feeds/nieuws"];
function alternates(html, base) {
  const out = [];
  for (const m of html.matchAll(/<link[^>]+>/gi)) {
    const tag = m[0];
    if (!/application\/(rss|atom)\+xml/i.test(tag)) continue;
    const href = (/href=["']([^"']+)["']/i.exec(tag) || [])[1];
    if (href) { try { out.push(new URL(href.replace(/&amp;/g, "&"), base).href); } catch { /* ongeldig */ } }
  }
  return out;
}
async function validFeed(url) {
  try {
    const r = await get(url);
    if (!r.ok) return null;
    const body = await r.text();
    if (!/<(rss|feed)[\s>]/i.test(body.slice(0, 2000))) return null;
    const x = parser.parse(body);
    let items = x?.rss?.channel?.item || x?.feed?.entry || [];
    if (!Array.isArray(items)) items = [items];
    items = items.filter((it) => txt(it.title) && (txt(it.link) || txt(it.link?.["@href"] ? it.link : null) || txt(it.guid)));
    if (!items.length) return null;
    const newest = Math.max(...items.map((it) => Date.parse(txt(it.pubDate || it.published || it.updated || it["dc:date"])) || 0));
    if (newest && Date.now() - newest > 365 * 86400_000) return null; // feed ligt al een jaar stil
    const title = txt(x?.rss?.channel?.title || x?.feed?.title);
    return { url, title, items: items.length };
  } catch { return null; }
}
export async function findFeed(site) {
  let home = "", base = site;
  try { const r = await get(site); base = r.url || site; home = await r.text(); } catch { return { error: "site niet bereikbaar" }; }
  const cands = alternates(home, base);
  for (const p of ["/nieuws", "/actueel", "/nieuwsberichten", "/actueel/nieuws"]) {
    if (cands.length >= 3) break;
    try { const r = await get(new URL(p, base).href); if (r.ok) cands.push(...alternates(await r.text(), r.url)); } catch { /* volgende */ }
  }
  for (const p of COMMON) cands.push(new URL(p, base).href);
  // Liefst een nieuwsfeed (niet bijv. vacatures of agenda)
  const ordered = [...new Set(cands)].sort((a, b) => Number(/nieuws|news|actueel|persbericht/i.test(b)) - Number(/nieuws|news|actueel|persbericht/i.test(a)));
  for (const u of ordered.filter((u) => !/vacature|agenda|evenement|bekendmaking|vergunning|comments/i.test(u))) {
    const f = await validFeed(u);
    if (f) return { feed: f.url, base, home };
  }
  return { error: "geen nieuwsfeed gevonden", base, home };
}

// ---------- Mag het? (copyright-/disclaimerpagina) ----------
const FREE = /(cc0|creative commons|public domain|vrij (te )?(hergebruiken|gebruiken|overnemen)|hergebruik (van (de )?informatie )?(is )?(toegestaan|vrij|mag)|mag (vrij(elijk)? )?(worden )?(over(ge)?nomen|hergebruikt)|overname (van [^.]{0,40})?(is )?toegestaan)/i;
const ATTRIBUTION = /(met (duidelijke |volledige )?bronvermelding|onder vermelding van de bron|bron (te )?vermelden|bronvermelding (is )?verplicht|vermeld(ing)? (van )?de bron)/i;
const RESERVED = /(alle rechten (zijn )?voorbehouden|all rights reserved|auteursrecht(en)? (is|zijn|wordt|worden) (uitdrukkelijk )?voorbehouden|behoudt zich (alle |het )?(auteurs)?rechten? voor|niet (worden |zonder )[^.]{0,80}toestemming|zonder (voorafgaande )?(schriftelijke )?toestemming[^.]{0,80}(over(ge)?nomen|verveelvoudig|openbaar))/i;
export async function checkLicense(base, home) {
  const links = [];
  for (const m of String(home).matchAll(/<a[^>]+href=["']([^"'#]+)["'][^>]*>([\s\S]{0,80}?)<\/a>/gi)) {
    if (/copyright|auteursrecht|disclaimer|proclaimer|colofon|hergebruik/i.test(m[1] + " " + m[2])) { try { links.push(new URL(m[1], base).href); } catch { /* ongeldig */ } }
  }
  for (const p of ["/copyright", "/disclaimer", "/proclaimer"]) links.push(new URL(p, base).href);
  let found = null;
  for (const u of [...new Set(links)].slice(0, 5)) {
    let t;
    try { const r = await get(u); if (!r.ok) continue; t = stripHtml(await r.text()).replace(/\s+/g, " "); } catch { continue; }
    const free = FREE.exec(t), attr = ATTRIBUTION.exec(t), reserved = RESERVED.exec(t);
    const around = (m) => t.slice(Math.max(0, m.index - 80), m.index + 120);
    if (attr && (free || !reserved || /overnemen|hergebruik|gebruik/i.test(around(attr)))) return { license: "bron", note: `${u}: …${around(attr)}…` };
    if (free) return { license: "vrij", note: `${u}: …${around(free)}…` };
    if (reserved && !/foto|beeld|logo|afbeelding/i.test(around(reserved))) found ||= { license: "voorbehoud", note: `${u}: …${around(reserved)}…` };
  }
  return found || { license: "geen-voorbehoud", note: "geen voorbehoud gevonden (art. 15b Auteurswet)" };
}

/** Alle organisaties nalopen: feed zoeken en licentie checken. Bewaart alles in gov_feeds. */
export async function discoverAll({ log = console.log, only = null, concurrency = 6 } = {}) {
  let orgs = await loadOrganisations();
  if (only) orgs = orgs.filter((o) => o.kind === only || o.org.toLowerCase().includes(String(only).toLowerCase()));
  log(`${orgs.length} organisaties uit het overheidsregister.`);
  const save = db.prepare(`INSERT INTO gov_feeds (org, kind, place_name, site, feed_url, license, license_note, checked_at, last_error, woo_url) VALUES (?,?,?,?,?,?,?,?,?,?)
    ON CONFLICT(org) DO UPDATE SET kind = excluded.kind, place_name = excluded.place_name, site = excluded.site, feed_url = excluded.feed_url,
      license = excluded.license, license_note = excluded.license_note, checked_at = excluded.checked_at, last_error = excluded.last_error, woo_url = excluded.woo_url`);
  let done = 0;
  const queue = [...orgs];
  await Promise.all(Array.from({ length: concurrency }, async () => {
    while (queue.length) {
      const o = queue.shift();
      const f = await findFeed(o.site);
      const lic = f.feed ? await checkLicense(f.base, f.home) : { license: null, note: null };
      save.run(o.org, o.kind, o.place, o.site, f.feed || null, lic.license, lic.note, new Date().toISOString(), f.error || null, o.wooUrl || null);
      if (++done % 20 === 0) log(`${done}/${orgs.length} nagekeken`);
    }
  }));
  return db.prepare("SELECT kind, license, COUNT(*) n, SUM(feed_url IS NOT NULL) feeds FROM gov_feeds GROUP BY kind, license ORDER BY kind").all();
}

// ---------- De bron zelf: nieuws ophalen uit alle bruikbare feeds ----------
export const key = "overheid";
export const label = "Gemeenten, provincies, veiligheidsregio's en GGD'en";
export const prefilter = true;

export async function fetchLatest({ isKnown = () => false, maxAgeHours = config.maxItemAgeHours } = {}) {
  const feeds = db.prepare("SELECT * FROM gov_feeds WHERE enabled = 1 AND feed_url IS NOT NULL AND license IN ('vrij','bron','geen-voorbehoud')").all();
  const out = [];
  const queue = [...feeds];
  await Promise.all(Array.from({ length: 6 }, async () => {
    while (queue.length) {
      const f = queue.shift();
      try {
        const headers = { ...UA() };
        if (f.etag) headers["if-none-match"] = f.etag;
        if (f.modified) headers["if-modified-since"] = f.modified;
        const r = await fetch(f.feed_url, { headers, signal: AbortSignal.timeout(15000) });
        if (r.status === 304) continue;
        if (!r.ok) throw new Error(`status ${r.status}`);
        const x = parser.parse(await r.text());
        db.prepare("UPDATE gov_feeds SET etag = ?, modified = ?, last_ok = ?, last_error = NULL WHERE id = ?").run(r.headers.get("etag"), r.headers.get("last-modified"), new Date().toISOString(), f.id);
        let items = x?.rss?.channel?.item || x?.feed?.entry || [];
        if (!Array.isArray(items)) items = [items];
        for (const it of items.slice(0, 15)) {
          const link = txt(it.link?.["@href"] ? it.link : it.link) || txt(it.guid);
          const date = new Date(txt(it.pubDate || it.published || it.updated || it["dc:date"]) || 0);
          if (isNaN(date) || Date.now() - date > maxAgeHours * 3600_000) continue;
          const item = {
            source: "overheid", source_uid: `${f.id}:${txt(it.guid) || link}`, url: link, title: stripHtml(txt(it.title)),
            text: stripHtml(txt(it.description || it.summary || it.content)), area: f.place_name, lat: null, lon: null,
            published_at: date.toISOString(), org: f.org, credit: f.license === "bron" ? f.org.replace(/^Gemeente /, "de gemeente ").replace(/^Provincie /, "de provincie ") : null,
          };
          if (!item.title || isKnown(item)) continue;
          if (link) { try { const t = await pageText(link); if (t && t.length > item.text.length) item.text = t; } catch { /* samenvatting is genoeg */ } await sleep(200); }
          out.push(item);
        }
      } catch (e) {
        db.prepare("UPDATE gov_feeds SET last_error = ? WHERE id = ?").run(e.message, f.id);
      }
    }
  }));
  return out;
}
