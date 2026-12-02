// De webserver: alle pagina's, feeds, sitemap en het redactiescherm.
import express from "express";
import crypto from "node:crypto";
import path from "node:path";
import { config, ROOT } from "./config.js";
import * as DB from "./db.js";
import { db, setSetting } from "./db.js";
import * as V from "./views/pages.js";
import * as A from "./views/admin.js";
import * as P from "./places.js";
import { CATEGORIES } from "./categories.js";
import { coverSvg, findPhoto, photoForArticle, setPhoto } from "./images.js";
import { esc } from "./util.js";
import { onPublished, validAction } from "./notify.js";
import { imgSrc, card } from "./views/components.js";
import * as ST from "./stats.js";
import * as AS from "./views/admin-stats.js";
import * as R from "./radar.js";
import { writeFromCluster } from "./radar-write.js";
import { createDraft, processItemNow, draftFromNotes } from "./pipeline.js";
import * as P2K from "./p2000.js";
import { onSevereIncident, onIncidentUpdate } from "./breaking.js";
import * as U from "./users.js";
import * as RS from "./research.js";
import * as LIVE from "./live.js";
import * as AR from "./views/admin-research.js";

const app = express();
app.disable("x-powered-by");
app.set("trust proxy", 1);
app.use(express.urlencoded({ extended: false, limit: "200kb" }));

// Beveiligingsheaders
app.use((req, res, next) => {
  res.set({
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "X-Frame-Options": "SAMEORIGIN",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
    "Content-Security-Policy": "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'; font-src 'self'; connect-src 'self'; frame-ancestors 'self'; base-uri 'self'; form-action 'self'",
  });
  next();
});

// Beveiliging: geblokkeerde IP's/apparaten tegenhouden, te veel verzoeken afremmen, toegangslog bijhouden
const QUIET = /^\/(static|media)\/|^\/api\/(hit|p2000)$|^\/favicon|^\/healthz$/;
app.use((req, res, next) => {
  const ip = ST.normIp(req.ip);
  const ua = req.get("user-agent") || "";
  const quiet = QUIET.test(req.path);
  const isAdmin = req.path.startsWith("/redactie");
  // De redactie met het juiste wachtwoord wordt nooit geblokkeerd (zo kun je jezelf niet buitensluiten)
  const editor = isAdmin && validAdminHeader(req);
  if (!editor) {
    const block = ST.findBlock(ip, ua);
    // Op /redactie zonder inloggegevens: gewoon om het wachtwoord vragen, zodat een redacteur er altijd in kan
    const askLogin = block && isAdmin && !req.get("authorization");
    if (block && !askLogin) {
      ST.countBlocked(block);
      if (!quiet) ST.logAccess({ ip, method: req.method, path: req.originalUrl, status: 403, ua, blocked: 1 });
      return res.status(403).set("Cache-Control", "no-store").type("html")
        .send(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Geen toegang</title><body style="font:18px system-ui;padding:24px;max-width:560px"><h1>Geen toegang</h1><p>Je hebt op dit moment geen toegang tot deze site.</p>`);
    }
    if (!quiet && ST.rateCheck(ip)) return res.status(429).set("Retry-After", "3600").send("Te veel verzoeken. Probeer het later opnieuw.");
  }
  if (!quiet) res.on("finish", () => { try { ST.logAccess({ ip, method: req.method, path: req.originalUrl, status: res.statusCode, ua }); } catch { /* log mag nooit de site breken */ } });
  next();
});
// Opruimen: IP-log na 7 dagen, losse bezoeken na 120 dagen, verlopen blokkades
setInterval(() => { try { ST.cleanup(); } catch (e) { console.error("opruimen:", e.message); } }, 3600_000).unref();
setTimeout(() => { try { ST.cleanup(); } catch { /* volgende keer */ } }, 10_000).unref();

app.use((req, res, next) => {
  if (req.method !== "GET" || /^\/(static|media|redactie|api)\//.test(req.path)) return next();
  let p = req.path;
  if (p.length > 1 && p.endsWith("/")) p = p.replace(/\/+$/, "");
  if (/^\/(nieuws|rubriek)?\/?[^.]*$/.test(p) && /[A-Z]/.test(p)) p = p.toLowerCase();
  if (p !== req.path) return res.redirect(301, p + (req.url.slice(req.path.length) || ""));
  next();
});

const STATIC_OPTS = {
  maxAge: "7d",
  setHeaders(res, file) {
    // CSS en JS hebben een versienummer in de link; zonder dat nummer maar kort bewaren
    if (/\.(css|js)$/.test(file) && !res.req.query.v) res.set("Cache-Control", "public, max-age=300");
  },
};
app.use("/static", express.static(path.join(ROOT, "public"), STATIC_OPTS));
app.use("/media", express.static(config.mediaDir, { maxAge: "30d", immutable: true }));

const send = (res, page, status = 200, maxAge = 60) => {
  res.status(status).set("Cache-Control", `public, max-age=${maxAge}`).type("html").send(page);
};
const pageNum = (req) => Math.max(1, Math.min(500, parseInt(req.query.pagina, 10) || 1));

// ---------- Publiek ----------
app.get("/", (req, res) => {
  // Oude paginanummers van de voorpagina: al het nieuws staat nu op /net-binnen
  if (pageNum(req) > 1) return res.redirect(301, `/net-binnen?pagina=${pageNum(req)}`);
  send(res, V.home());
});
app.get("/net-binnen", (req, res) => send(res, V.latestPage(pageNum(req)), 200, 60));

app.get("/nieuws/:slug", (req, res, next) => {
  const a = DB.articleBySlug(req.params.slug);
  if (!a || a.status !== "published") return next();
  send(res, V.article(a));
});

// Pagina's live bijwerken: nieuwe artikelen sinds een tijdstip (elke 10 seconden opgevraagd)
app.get("/api/nieuw", (req, res) => {
  const [scope, value] = String(req.query.lijst || "alles:").split(":");
  const since = /^\d{4}-\d\d-\d\dT/.test(String(req.query.sinds || "")) ? String(req.query.sinds) : new Date(Date.now() - 600_000).toISOString();
  const variant = req.query.vorm === "mini" ? "mini" : "row";
  let items = [];
  if (scope === "plek") { const p = P.bySlug.get(value); if (p) items = DB.newSince(since, { scope: "plek", placeId: p.id }); }
  else if (scope === "rubriek" && CATEGORIES[value]) items = DB.newSince(since, { scope: "rubriek", category: value });
  else if (scope === "home") items = DB.newSince(since, { scope: "home" });
  else items = DB.newSince(since, { scope: "alles" });
  const out = { now: new Date().toISOString(), items: items.map((a) => ({ id: a.id, at: a.published_at, html: String(card(a, variant)) })) };
  if (req.query.buurt) { const p = P.bySlug.get(String(req.query.buurt)); if (p) out.incidents = String(V.incidentsHtml(DB.publicIncidents(P.slugsUnder(p)))); }
  res.set("Cache-Control", "public, max-age=5").json(out);
});

// Liveblog: nieuwe updates voor lezers (wordt elke 20 seconden opgevraagd)
app.get("/api/live/:id", (req, res) => {
  const a = DB.articleById(Number(req.params.id));
  if (!a || a.status !== "published" || !a.live) return res.status(404).json({ updates: [] });
  const ups = LIVE.updatesFor(a.id, { afterId: Number(req.query.na) || 0 }).slice(0, 50);
  res.set("Cache-Control", "public, max-age=10").json({
    ended: a.live === 2,
    last: ups[0] ? new Date(ups[0].created_at).toLocaleTimeString("nl-NL", { timeZone: "Europe/Amsterdam", hour: "2-digit", minute: "2-digit" }) : null,
    updates: ups.map((u) => ({ id: u.id, html: String(V.liveUpdateHtml(u)) })),
  });
});

// Keuren vanuit de telefoonmelding (ondertekende link, 24 uur geldig)
app.post("/api/keur/:id/:action", (req, res) => {
  const id = Number(req.params.id), action = req.params.action;
  if (!["online", "weg"].includes(action) || !validAction(id, action, req.query.exp, String(req.query.t || ""))) return res.status(403).type("text").send("Ongeldige of verlopen link. Keur dit artikel in de redactie.");
  const a = DB.articleById(id);
  if (!a) return res.status(404).type("text").send("Artikel bestaat niet meer.");
  const now = new Date().toISOString();
  const who = `${config.editorName || config.adminUser} (telefoon)`;
  if (action === "online") {
    if (a.status === "published" && !a.ai_label) return res.type("text").send("Stond al online.");
    if (a.status === "rejected") return res.status(409).type("text").send("Dit artikel was al afgewezen.");
    const wasOnline = a.status === "published";
    db.prepare("UPDATE articles SET status = 'published', ai_label = 0, published_at = COALESCE(published_at, created_at), reviewed_by = ?, updated_at = ? WHERE id = ?").run(who, now, id);
    if (!wasOnline) onPublished(DB.articleById(id), DB.placesOf(id).map((r) => P.byId.get(r.place_id)?.slug).filter(Boolean));
    console.log(`keuren via telefoon: online ${id} ${a.title.slice(0, 60)}`);
    return res.type("text").send("✓ Staat online");
  }
  db.prepare("UPDATE articles SET status = 'rejected', reviewed_by = ?, updated_at = ? WHERE id = ?").run(who, now, id);
  console.log(`keuren via telefoon: weg ${id} ${a.title.slice(0, 60)}`);
  res.type("text").send("✗ Afgewezen");
});

// P2000: de eigen ontvanger stuurt hier elke melding heen (met de geheime sleutel P2000_TOKEN uit .env)
app.post("/api/p2000", express.text({ type: () => true, limit: "64kb" }), async (req, res) => {
  const token = process.env.P2000_TOKEN || "";
  const given = String(req.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (token.length < 20 || !safeEq(given, token)) return res.status(401).send("ongeldige sleutel");
  res.status(204).end();
  try {
    await P2K.handleMessages(P2K.parseReceiverLines(req.body), { onSevere: onSevereIncident, onUpdate: onIncidentUpdate, log: (m) => console.log(m) });
    setSetting("p2000_last_scan", new Date().toISOString());
  } catch (e) { console.error("P2000-ontvanger:", e.message); }
});

// Statistieken: de pagina stuurt na het laden een seintje (geen cookies; bots zonder JavaScript tellen niet mee)
app.post("/api/hit", express.text({ type: () => true, limit: "2kb" }), (req, res) => {
  res.status(204).end();
  try {
    const d = JSON.parse(String(req.body || "{}"));
    const p = String(d.p || "");
    if (!p.startsWith("/") || p.startsWith("/redactie") || p.length > 200) return;
    const ua = req.get("user-agent") || "";
    let articleId = null;
    const m = /^\/nieuws\/([a-z0-9-]+)$/.exec(p);
    if (m) {
      const a = DB.articleBySlug(m[1]);
      if (!a || a.status !== "published") return;
      articleId = a.id;
      if (!ST.isBot(ua)) DB.addView(a.id);
    }
    ST.recordHit({ ip: ST.normIp(req.ip), ua, path: p, ref: String(d.r || "").slice(0, 300), ownHost: req.get("host"), articleId });
  } catch { /* ongeldig seintje negeren */ }
});

const CAT_ALIASES = { nederland: "binnenland", buitenland: "internationaal", school: "onderwijs", ov: "verkeer", gezondheid: "zorg" };
app.get("/rubriek/:key", (req, res, next) => {
  if (CAT_ALIASES[req.params.key]) return res.redirect(301, `/rubriek/${CAT_ALIASES[req.params.key]}`);
  if (!CATEGORIES[req.params.key]) return next();
  const prov = req.query.provincie ? String(req.query.provincie).toLowerCase().replace(/[^a-z0-9-]/g, "") : null;
  send(res, V.category(req.params.key, pageNum(req), prov));
});

app.get("/zoeken", (req, res) => send(res, V.searchPage(req.query.q), 200, 30));
app.get("/plaatsen", (req, res) => send(res, V.directory(), 200, 300));
app.get("/over-ons", (req, res) => send(res, V.about(), 200, 600));
app.get("/privacy", (req, res) => send(res, V.privacy(), 200, 600));
app.get("/colofon", (req, res) => send(res, V.colofon(), 200, 600));
app.get("/archief", (req, res) => send(res, V.archive(pageNum(req)), 200, 300));

// Tips (door jongeren)
const tipLimiter = new Map();
app.get("/tip", (req, res) => send(res, V.tipPage({ values: { place: req.query.plaats || "", over: req.query.over || "" } }), 200, 0));
app.post("/tip", (req, res) => {
  const b = req.body || {};
  const values = { message: b.message, place: b.place, name: b.name, contact: b.contact, over: b.over };
  const tooFast = Date.now() - Number(b.t || 0) < 3000;
  if (b.website || tooFast) return send(res, V.tipPage({ sent: true }), 200, 0); // stilletjes negeren (spam)
  const ip = req.ip || "x";
  const hits = (tipLimiter.get(ip) || []).filter((t) => Date.now() - t < 3600_000);
  if (hits.length >= 5) return send(res, V.tipPage({ error: "Je hebt al een paar tips gestuurd. Probeer het later nog eens.", values }), 429, 0);
  const message = String(b.message || "").trim();
  if (message.length < 10) return send(res, V.tipPage({ error: "Vertel iets meer, minimaal een zin.", values }), 400, 0);
  hits.push(Date.now());
  tipLimiter.set(ip, hits);
  const over = b.over ? `\n\n(Over artikel: ${config.siteUrl}/nieuws/${String(b.over).slice(0, 120)})` : "";
  db.prepare("INSERT INTO tips (name, contact, place, message) VALUES (?,?,?,?)").run(
    String(b.name || "").slice(0, 80), String(b.contact || "").slice(0, 120), String(b.place || "").slice(0, 120), message.slice(0, 4000) + over,
  );
  send(res, V.tipPage({ sent: true }), 200, 0);
});

// Cover-afbeelding als er geen foto is
app.get("/cover/:id.svg", (req, res) => {
  const a = DB.articleById(Number(req.params.id));
  if (!a) return res.status(404).end();
  res.set("Cache-Control", "public, max-age=86400").type("image/svg+xml").send(coverSvg(a));
});

// Gegevens voor de plaatsenzoeker en "jouw plek"
const placeIndexJson = JSON.stringify(P.searchIndex());
app.get("/api/places.json", (req, res) => res.set("Cache-Control", "public, max-age=86400").type("json").send(placeIndexJson));
app.get("/api/plek/:slug.json", (req, res) => {
  const r = P.resolveSlug(req.params.slug);
  if (!r?.place) return res.status(404).json({ error: "onbekend" });
  const p = r.place;
  const items = DB.byPlace([p.id], { limit: 4 });
  res.set("Cache-Control", "public, max-age=60").json({
    name: p.name, slug: p.slug,
    items: items.map((a) => ({ title: a.title, url: `/nieuws/${a.slug}`, img: imgSrc(a), emoji: a.emoji, date: a.published_at, category: a.category })),
  });
});

// RSS
function rss(title, link, items) {
  const it = items.map((a) => `<item><title>${esc(a.title)}</title><link>${config.siteUrl}/nieuws/${a.slug}</link><guid isPermaLink="true">${config.siteUrl}/nieuws/${a.slug}</guid><pubDate>${new Date(a.published_at).toUTCString()}</pubDate><category>${esc(CATEGORIES[a.category]?.long || a.category)}</category><description>${esc(a.dek)}</description>${a.image ? `<enclosure url="${config.siteUrl}/media/${a.image}" type="image/jpeg" length="0"/>` : ""}</item>`).join("");
  return `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>${esc(title)}</title><link>${link}</link><description>${esc(config.tagline)}</description><language>nl-nl</language>${it}</channel></rss>`;
}
app.get("/feed.xml", (req, res) => res.set("Cache-Control", "public, max-age=300").type("application/rss+xml").send(rss(config.siteName, config.siteUrl, DB.latest({ limit: 50 }))));
app.get("/rubriek/:key/feed.xml", (req, res, next) => {
  const c = CATEGORIES[req.params.key];
  if (!c) return next();
  res.set("Cache-Control", "public, max-age=300").type("application/rss+xml").send(rss(`${config.siteName}: ${c.long}`, `${config.siteUrl}/rubriek/${req.params.key}`, DB.latest({ limit: 50, category: req.params.key })));
});
app.get("/:slug/feed.xml", (req, res, next) => {
  const p = P.bySlug.get(req.params.slug);
  if (!p) return next();
  res.set("Cache-Control", "public, max-age=300").type("application/rss+xml").send(rss(`${config.siteName}: ${p.name}`, `${config.siteUrl}/${p.slug}`, DB.byPlace([p.id], { limit: 50 })));
});

// SEO
app.get("/robots.txt", (req, res) => res.type("text").send(`User-agent: *\nAllow: /\nDisallow: /redactie\nDisallow: /zoeken\nDisallow: /api/\n\nSitemap: ${config.siteUrl}/sitemap.xml\nSitemap: ${config.siteUrl}/sitemap-news.xml\n`));
const xml = (res, body, maxAge = 600) => res.set("Cache-Control", `public, max-age=${maxAge}`).type("application/xml").send(`<?xml version="1.0" encoding="UTF-8"?>${body}`);
const urlTag = (loc, lastmod = null, extra = "") => `<url><loc>${esc(loc)}</loc>${lastmod ? `<lastmod>${esc(lastmod)}</lastmod>` : ""}${extra}</url>`;
// Overzicht van alle sitemaps
app.get("/sitemap.xml", (req, res) => {
  const months = db.prepare("SELECT DISTINCT substr(published_at, 1, 7) m FROM articles WHERE status = 'published' AND published_at IS NOT NULL ORDER BY m DESC").all().map((r) => r.m);
  const now = new Date().toISOString();
  const maps = ["pages", "plaatsen", ...months.map((m) => `artikelen-${m}`), "news"];
  xml(res, `<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${maps.map((m) => `<sitemap><loc>${config.siteUrl}/sitemap-${m}.xml</loc><lastmod>${now}</lastmod></sitemap>`).join("")}</sitemapindex>`);
});
app.get("/sitemap-pages.xml", (req, res) => {
  const urls = ["/", "/net-binnen", "/plaatsen", "/archief", "/over-ons", "/colofon", ...Object.keys(CATEGORIES).map((k) => `/rubriek/${k}`)].map((p) => urlTag(config.siteUrl + p));
  xml(res, `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls.join("")}</urlset>`);
});
app.get("/sitemap-plaatsen.xml", (req, res) => {
  const urls = [];
  for (const [id, c] of DB.placeCounts()) { const p = P.byId.get(id); if (p?.slug) urls.push(urlTag(`${config.siteUrl}/${p.slug}`, c.last)); }
  for (const r of DB.placeCategoryPairs(2)) { const p = P.byId.get(r.id); if (p?.slug && CATEGORIES[r.c]) urls.push(urlTag(`${config.siteUrl}/${p.slug}/${r.c}`, r.last)); }
  xml(res, `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls.slice(0, 50000).join("")}</urlset>`);
});
app.get("/sitemap-artikelen-:m.xml", (req, res, next) => {
  if (!/^\d{4}-\d{2}$/.test(req.params.m)) return next();
  const rows = db.prepare("SELECT slug, image, image_alt, COALESCE(updated_at, published_at) m FROM articles WHERE status = 'published' AND substr(published_at, 1, 7) = ? ORDER BY published_at DESC LIMIT 50000").all(req.params.m);
  const urls = rows.map((a) => urlTag(`${config.siteUrl}/nieuws/${a.slug}`, a.m, a.image ? `<image:image><image:loc>${esc(config.siteUrl + "/media/" + a.image)}</image:loc></image:image>` : ""));
  xml(res, `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">${urls.join("")}</urlset>`, 1800);
});
app.get("/sitemap-news.xml", (req, res) => {
  const rows = db.prepare("SELECT slug, title, published_at FROM articles WHERE status = 'published' AND archive = 0 AND published_at > datetime('now','-2 days') ORDER BY published_at DESC LIMIT 1000").all();
  const urls = rows.map((a) => `<url><loc>${config.siteUrl}/nieuws/${a.slug}</loc><news:news><news:publication><news:name>${esc(config.siteName)}</news:name><news:language>nl</news:language></news:publication><news:publication_date>${a.published_at}</news:publication_date><news:title>${esc(a.title)}</news:title></news:news></url>`);
  res.type("application/xml").send(`<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:news="http://www.google.com/schemas/sitemap-news/0.9">${urls.join("")}</urlset>`);
});
app.get("/manifest.webmanifest", (req, res) => res.type("application/manifest+json").send(JSON.stringify({
  name: config.siteName, short_name: config.siteName, start_url: "/", display: "standalone", background_color: "#F7F4EE", theme_color: "#FF4F1F",
  icons: [{ src: "/static/img/icon-192.png", sizes: "192x192", type: "image/png" }, { src: "/static/img/icon-512.png", sizes: "512x512", type: "image/png" }],
})));
app.get("/healthz", (req, res) => res.type("text").send("ok"));
if (config.indexNowKey) app.get(`/${config.indexNowKey}.txt`, (req, res) => res.type("text").send(config.indexNowKey));

// ---------- Redactie (wachtwoord) ----------
function safeEq(a, b) {
  const x = Buffer.from(String(a)), y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}
// Beveiligingscode voor redactieformulieren (tegen formulieren van andere sites), geldig vandaag en gisteren
function formToken(user, daysAgo = 0) {
  const day = Math.floor(Date.now() / 86400000) - daysAgo;
  return crypto.createHmac("sha256", config.adminPassword).update(`${user}:${day}`).digest("hex").slice(0, 32);
}
function validFormToken(user, t) {
  return typeof t === "string" && (safeEq(t, formToken(user)) || safeEq(t, formToken(user, 1)));
}
/** Redactiepagina versturen, met de beveiligingscode in elk formulier. */
function sendAdmin(req, res, page) {
  // (de pagina is al opgebouwd; viewer wordt vóór het opbouwen gezet in de auth-stap)
  const token = formToken(req.editor);
  res.type("html").send(String(page).replace(/<form([^>]*method="post"[^>]*)>/g, `<form$1><input type="hidden" name="_t" value="${token}">`));
}
function forbidden(res) {
  res.status(403).type("html").send(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><body style="font:18px system-ui;padding:24px;max-width:560px"><h1>Even opnieuw</h1><p>Dit formulier is verlopen of kwam niet van de site. Ga terug, ververs de pagina (F5) en probeer het opnieuw.</p><p><a href="/redactie/snel">Naar Snel keuren</a></p>`);
}

/** Wie is er ingelogd? (hoofdaccount uit .env of een redactielid) Geeft de gebruiker of null. */
function loginFromHeader(req) {
  if (!config.adminPassword) return null;
  const [type, val] = String(req.get("authorization") || "").split(" ");
  if (type !== "Basic" || !val) return null;
  const [u, ...rest] = Buffer.from(val, "base64").toString().split(":");
  return U.checkLogin(u, rest.join(":"));
}
const validAdminHeader = (req) => !!loginFromHeader(req);

function auth(req, res, next) {
  if (!config.adminPassword) return res.status(503).type("html").send(A.setupNeeded());
  const [type, val] = String(req.get("authorization") || "").split(" ");
  if (type === "Basic" && val && !validAdminHeader(req)) {
    // Fout wachtwoord: tellen (te vaak = tijdelijk geblokkeerd) en even wachten, zodat raden traag gaat
    ST.loginFailed(ST.normIp(req.ip));
    return setTimeout(() => res.set("WWW-Authenticate", 'Basic realm="Redactie", charset="UTF-8"').status(401).send("Inloggen vereist"), 800);
  }
  if (type === "Basic" && val) {
    const who = loginFromHeader(req);
    const u = who.username;
    // Formulieren alleen vanaf onze eigen site: geldige beveiligingscode, of anders dezelfde herkomst
    if (req.method === "POST" && !validFormToken(u, req.body?._t)) {
      const origin = req.get("origin") || req.get("referer") || "";
      let sameSite = false;
      try { sameSite = !!origin && origin !== "null" && new URL(origin).host === req.get("host"); } catch { sameSite = false; }
      if (!sameSite) { console.log(`redactie: formulier geweigerd (herkomst ${origin || "leeg"})`); return forbidden(res); }
    }
    req.editor = u;
    req.editorName = who.name;
    req.role = who.role;
    A.viewer.name = who.name;
    A.viewer.role = who.role;
    ST.trustIp(ST.normIp(req.ip)); // eigen netwerk van de redactie niet automatisch blokkeren
    res.set("Cache-Control", "no-store");
    return next();
  }
  res.set("WWW-Authenticate", 'Basic realm="Redactie", charset="UTF-8"').status(401).send("Inloggen vereist");
}
app.use("/redactie", auth);

// ---------- Redactie: liveblog ----------
app.get("/redactie/live/:id", (req, res, next) => {
  const a = DB.articleById(Number(req.params.id));
  if (!a) return next();
  sendAdmin(req, res, AS.livePage(a, { updates: LIVE.updatesFor(a.id), suggestions: LIVE.updatesFor(a.id, { suggested: true }), msg: String(req.query.msg || "") }));
});
app.post("/redactie/live/:id", (req, res, next) => {
  const a = DB.articleById(Number(req.params.id));
  if (!a) return next();
  const b = req.body;
  const back = (msg = "") => res.redirect(303, `/redactie/live/${a.id}${msg ? `?msg=${encodeURIComponent(msg)}` : ""}`);
  if (b.action === "start") { LIVE.startLive(a.id); return back("Liveblog gestart. Plaats hieronder de eerste update."); }
  if (b.action === "stop") { LIVE.endLive(a.id); return back("Liveblog afgesloten. Het blijft staan als afgelopen liveblog."); }
  if (b.action === "add" && String(b.body || "").trim()) { LIVE.addUpdate({ articleId: a.id, body: b.body, important: !!b.important, author: req.editor }); if (!a.live) LIVE.startLive(a.id); return back("Update geplaatst."); }
  if (b.action === "publish") { LIVE.publishUpdate(Number(b.update), { body: String(b.body || "").trim() || null, important: !!b.important, author: req.editor }); return back("Voorstel geplaatst."); }
  if (b.action === "delete") { LIVE.deleteUpdate(Number(b.update)); return back("Verwijderd."); }
  back();
});

// ---------- Redactie: onderzoek ----------
const researchBusy = new Map(); // wat de AI nu doet (bedenken / onderzoeken)
app.get("/redactie/onderzoek", (req, res) => {
  const all = db.prepare("SELECT * FROM research_topics ORDER BY score DESC, id DESC").all();
  const ideas = all.filter((t) => t.status === "idee" && !t.claimed_by);
  sendAdmin(req, res, AR.researchPage({
    best: ideas.slice(0, 5), more: ideas.slice(5),
    active: all.filter((t) => !["gepubliceerd", "gestopt"].includes(t.status) && !(t.status === "idee" && !t.claimed_by)).sort((a, b) => (b.updated_at || b.created_at).localeCompare(a.updated_at || a.created_at)),
    done: all.filter((t) => ["gepubliceerd", "gestopt"].includes(t.status)),
    me: req.editor, msg: String(req.query.msg || ""), busy: [...researchBusy.values()].join(", "),
  }));
});
app.post("/redactie/onderzoek/bedenk", (req, res) => {
  if (!config.anthropicKey) return res.redirect(303, `/redactie/onderzoek?msg=${encodeURIComponent("Daarvoor is ANTHROPIC_API_KEY nodig.")}`);
  if (!researchBusy.has("bedenk")) {
    researchBusy.set("bedenk", "onderwerpen bedenken");
    RS.generateTopics().then((n) => console.log(`onderzoek: ${n} onderwerpen bedacht`)).catch((e) => console.error("onderwerpen:", e.message)).finally(() => researchBusy.delete("bedenk"));
  }
  res.redirect(303, "/redactie/onderzoek");
});
app.post("/redactie/onderzoek/nieuw", (req, res) => {
  const r = db.prepare("INSERT INTO research_topics (title, why, approach, created_by, claimed_by, claimed_at, status, updated_at) VALUES (?,?,?,?,?,?, 'bezig', ?)")
    .run(String(req.body.title || "").trim().slice(0, 200), String(req.body.why || "").trim().slice(0, 1000), ["data", "woo", "beide", "rondvraag"].includes(req.body.approach) ? req.body.approach : "data", req.editor, req.editor, new Date().toISOString(), new Date().toISOString());
  res.redirect(303, `/redactie/onderzoek/${r.lastInsertRowid}`);
});
app.get("/redactie/onderzoek/:id", (req, res, next) => {
  const t = db.prepare("SELECT * FROM research_topics WHERE id = ?").get(Number(req.params.id));
  if (!t) return next();
  sendAdmin(req, res, AR.researchDetailPage(t, { me: req.editor, msg: String(req.query.msg || "") }));
});
app.post("/redactie/onderzoek/:id", (req, res, next) => {
  const t = db.prepare("SELECT * FROM research_topics WHERE id = ?").get(Number(req.params.id));
  if (!t) return next();
  const now = new Date().toISOString();
  const b = req.body;
  const back = (msg = "", toList = false) => res.redirect(303, `${toList ? "/redactie/onderzoek" : `/redactie/onderzoek/${t.id}`}${msg ? `?msg=${encodeURIComponent(msg)}` : ""}`);
  switch (b.action) {
    case "claim":
      db.prepare("UPDATE research_topics SET claimed_by = ?, claimed_at = ?, status = CASE WHEN status = 'idee' THEN 'bezig' ELSE status END, updated_at = ? WHERE id = ?").run(req.editor, now, now, t.id);
      return back(`Je hebt "${t.title}" opgepakt.`, true);
    case "unclaim":
      db.prepare("UPDATE research_topics SET claimed_by = NULL, claimed_at = NULL, status = CASE WHEN status = 'bezig' THEN 'idee' ELSE status END, updated_at = ? WHERE id = ?").run(now, t.id);
      return back("", true);
    case "ai":
      if (!config.anthropicKey) return back("Daarvoor is ANTHROPIC_API_KEY nodig.", true);
      if (!researchBusy.has(`t${t.id}`)) {
        researchBusy.set(`t${t.id}`, `onderzoekt "${t.title.slice(0, 50)}"`);
        RS.runResearch(t.id).then((r) => console.log(`onderzoek ${t.id}: ${r.ok ? `concept ${r.articleId}` : "geen artikel"}`)).catch((e) => console.error(`onderzoek ${t.id}:`, e.message)).finally(() => researchBusy.delete(`t${t.id}`));
      }
      return back("De AI is begonnen. Dat duurt een paar minuten; je krijgt een melding als het concept klaar is.", true);
    case "save":
      db.prepare("UPDATE research_topics SET status = ?, plan = ?, notes = ?, updated_at = ? WHERE id = ?").run(RS.STATUSES[b.status] ? b.status : t.status, String(b.plan || "").slice(0, 3000), String(b.notes || "").slice(0, 20000), now, t.id);
      return back("Opgeslagen.");
    case "woo-org":
      db.prepare("UPDATE research_topics SET woo_org = ?, woo_docs = ?, woo_letter = NULL, updated_at = ? WHERE id = ?").run(String(b.woo_org || "").slice(0, 200), String(b.woo_docs || "").slice(0, 3000), now, t.id);
      return back("Brief bijgewerkt.");
    case "woo-sent": {
      const sent = new Date(`${String(b.sent || now.slice(0, 10))}T12:00:00Z`);
      const deadline = new Date(sent.getTime() + 28 * 86400_000);
      db.prepare("UPDATE research_topics SET status = 'woo-verstuurd', woo_sent_at = ?, woo_deadline = ?, woo_reminded = 0, claimed_by = COALESCE(claimed_by, ?), updated_at = ? WHERE id = ?").run(sent.toISOString(), deadline.toISOString(), req.editor, now, t.id);
      return back(`Termijn loopt tot ${deadline.toLocaleDateString("nl-NL")}. Je krijgt een melding als die verloopt.`);
    }
    case "woo-extend":
      db.prepare("UPDATE research_topics SET woo_deadline = ?, woo_reminded = 0, updated_at = ? WHERE id = ?").run(new Date(Date.parse(t.woo_deadline || now) + 14 * 86400_000).toISOString(), now, t.id);
      return back("Termijn met 2 weken verlengd.");
    default:
      return back();
  }
});

// ---------- Redactie: gebruikers ----------
const onlyAdmin = (req, res, next) => (req.role === "beheerder" ? next() : res.status(403).type("html").send("Alleen voor beheerders."));
app.get("/redactie/gebruikers", onlyAdmin, (req, res) => sendAdmin(req, res, AS.usersPage({ users: U.listEditors(), me: req.editor, msg: String(req.query.msg || ""), suggestion: U.suggestPassword() })));
app.post("/redactie/gebruikers/nieuw", onlyAdmin, (req, res) => {
  const err = U.addEditor({ username: req.body.username, name: req.body.name, role: req.body.role, password: req.body.password, by: req.editor });
  if (!err) console.log(`gebruikers: ${req.editor} maakt account ${req.body.username} (${req.body.role})`);
  res.redirect(303, `/redactie/gebruikers?msg=${encodeURIComponent(err || `Account ${req.body.username} aangemaakt. Geef de gebruikersnaam en het wachtwoord persoonlijk door (niet via een groepsapp).`)}`);
});
app.post("/redactie/gebruikers/:id", onlyAdmin, (req, res) => {
  const id = Number(req.params.id);
  const row = U.listEditors().find((x) => x.id === id);
  if (!row) return res.redirect(303, "/redactie/gebruikers");
  let msg = "Opgeslagen.";
  if (req.body.action === "wachtwoord") msg = U.setPassword(row.username, req.body.password) || `Nieuw wachtwoord ingesteld voor ${row.username}.`;
  else if (req.body.action === "rol") U.updateEditor(id, { role: req.body.role });
  else if (req.body.action === "uit") U.updateEditor(id, { active: false });
  else if (req.body.action === "aan") U.updateEditor(id, { active: true });
  else if (req.body.action === "verwijder") { U.removeEditor(id); msg = `Account ${row.username} verwijderd.`; }
  console.log(`gebruikers: ${req.editor} → ${req.body.action} ${row.username}`);
  res.redirect(303, `/redactie/gebruikers?msg=${encodeURIComponent(msg)}`);
});
app.get("/redactie/account", (req, res) => sendAdmin(req, res, AS.accountPage({ me: req.editor, name: req.editorName, role: req.role, root: req.editor.toLowerCase() === config.adminUser.toLowerCase(), msg: String(req.query.msg || "") })));
app.post("/redactie/account", (req, res) => {
  if (!U.checkLogin(req.editor, req.body.current)) return res.redirect(303, `/redactie/account?msg=${encodeURIComponent("Je huidige wachtwoord klopt niet.")}`);
  if (req.body.password !== req.body.password2) return res.redirect(303, `/redactie/account?msg=${encodeURIComponent("De twee nieuwe wachtwoorden zijn niet hetzelfde.")}`);
  const err = U.setPassword(req.editor, req.body.password);
  res.redirect(303, `/redactie/account?msg=${encodeURIComponent(err || "Wachtwoord gewijzigd. Je browser vraagt zo opnieuw om in te loggen.")}`);
});

// ---------- Redactie: nieuwsradar ----------
app.get("/redactie/radar", (req, res) => {
  const filter = ["alles", "missen", "groot"].includes(req.query.f) ? req.query.f : "missen";
  const hours = [3, 12, 24].includes(Number(req.query.uren)) ? Number(req.query.uren) : 12;
  sendAdmin(req, res, AS.radarPage({ clusters: R.clustersForAdmin({ hours, filter }), feeds: R.feedStatus(), filter, hours, lastScan: R.lastScan(), msg: String(req.query.msg || ""), incidents: P2K.incidentsForAdmin({ hours: 6 }), p2000Scan: P2K.lastP2000Scan() }));
});
app.post("/redactie/radar/weg", (req, res) => { R.dismissCluster(Number(req.body.id)); res.redirect(303, "/redactie/radar"); });
app.post("/redactie/radar/p2000", async (req, res) => {
  const inc = db.prepare("SELECT * FROM p2000_incidents WHERE id = ?").get(Number(req.body.id));
  if (inc && req.body.action === "weg") P2K.dismissIncident(inc.id);
  if (inc && req.body.action === "schrijf") { const { breakingFromIncident } = await import("./pipeline.js"); breakingFromIncident(inc).catch(() => {}); }
  res.redirect(303, `/redactie/radar${req.body.action === "schrijf" ? `?msg=${encodeURIComponent("Breaking-bericht wordt geschreven; over een minuut in Snel keuren.")}` : ""}`);
});
// 🤖 Schrijf nu met AI: vrije bron meteen schrijven, of zelf de officiële bron zoeken en dan schrijven
const radarBusy = new Set();
app.post("/redactie/radar/ai", (req, res) => {
  const id = Number(req.body.id);
  if (!radarBusy.has(id)) {
    radarBusy.add(id);
    writeFromCluster(id).then((r) => console.log(`radar ${id}: ${r.ok ? `artikel ${r.articleId}` : r.reason || "niet geschreven"}`)).finally(() => radarBusy.delete(id));
  }
  res.redirect(303, `/redactie/radar?f=${encodeURIComponent(req.body.f || "missen")}#c${id}`);
});
// Vrije bron (politie, OM, overheid) nu laten schrijven: komt in Snel keuren
app.post("/redactie/radar/schrijf", (req, res) => {
  const id = Number(req.body.item);
  processItemNow(id).catch(() => {});
  res.redirect(303, `/redactie/radar?msg=${encodeURIComponent("Wordt geschreven. Over ongeveer een minuut staat het in Snel keuren (je krijgt een melding).")}`);
});
// Zelf een artikel maken: helemaal zelf schrijven, of eigen aantekeningen laten uitwerken door de AI
app.get("/redactie/nieuw", (req, res) => sendAdmin(req, res, AS.newArticlePage({ msg: String(req.query.msg || ""), title: String(req.query.title || "").slice(0, 140) })));
app.post("/redactie/nieuw", async (req, res) => {
  const category = CATEGORIES[req.body.category] ? req.body.category : "binnenland";
  const title = String(req.body.title || "").trim().slice(0, 140);
  const notes = String(req.body.notes || "").replace(/\r/g, "").trim().slice(0, 12000);
  if (req.body.mode === "ai" && notes.length >= 30) {
    if (!config.anthropicKey) return res.redirect(303, `/redactie/nieuw?msg=${encodeURIComponent("Uitwerken met AI kan pas als ANTHROPIC_API_KEY in .env staat.")}`);
    const r = await draftFromNotes({ title, notes, category: req.body.category === "auto" ? null : category, place: String(req.body.place || "").trim().slice(0, 80), editor: req.editor }).catch((e) => ({ error: e.message }));
    if (r.error) return res.redirect(303, `/redactie/nieuw?msg=${encodeURIComponent(`Uitwerken lukte niet: ${r.error}`)}`);
    return res.redirect(303, `/redactie/artikel/${r.id}`);
  }
  const id = createDraft({ title: title || "Nieuw artikel", category, body: notes });
  res.redirect(303, `/redactie/artikel/${id}`);
});

// ---------- Redactie: statistieken en beveiliging ----------
app.get("/redactie/statistieken", (req, res) => sendAdmin(req, res, AS.statsPage(ST.overview())));
app.get("/redactie/beveiliging", (req, res) => {
  const q = String(req.query.q || "").trim().slice(0, 80);
  const hours = [1, 24, 168].includes(Number(req.query.uren)) ? Number(req.query.uren) : 24;
  const prefill = { kind: String(req.query.soort || ""), value: String(req.query.waarde || "").slice(0, 400), note: String(req.query.reden || "").slice(0, 200) };
  sendAdmin(req, res, AS.securityPage({ blocks: ST.listBlocks(), visitors: ST.visitorsByIp({ hours, q }), q, hours, prefill, myIp: ST.normIp(req.ip), msg: String(req.query.msg || "") }));
});
app.get("/redactie/beveiliging/ip/:ip", (req, res) => {
  const ip = ST.normIp(req.params.ip);
  sendAdmin(req, res, AS.ipPage(ip, ST.ipDetail(ip), ST.findBlock(ip, "")));
});
app.post("/redactie/beveiliging/blok", (req, res) => {
  const kind = String(req.body.kind || "");
  const value = String(req.body.value || "").trim();
  const err = ST.validateBlock(kind, value);
  if (err) return res.redirect(303, `/redactie/beveiliging?msg=${encodeURIComponent(err)}&soort=${encodeURIComponent(kind)}&waarde=${encodeURIComponent(value)}`);
  // Jezelf niet per ongeluk buitensluiten van de site
  const me = ST.normIp(req.ip);
  if ((kind === "ip" && ST.normIp(value) === me) || (kind === "device" && value.startsWith(me + "|"))) {
    return res.redirect(303, `/redactie/beveiliging?msg=${encodeURIComponent("Dat is je eigen IP-adres. Die blokkeren we niet.")}`);
  }
  const hours = { "1": 1, "24": 24, "168": 168, "720": 720 }[String(req.body.hours)] || null;
  ST.addBlock({ kind, value, note: `${String(req.body.note || "").trim() || "Handmatig"} (door ${req.editor})`, hours });
  console.log(`beveiliging: ${req.editor} blokkeert ${kind} ${value.slice(0, 80)}${hours ? ` voor ${hours} uur` : ""}`);
  res.redirect(303, `/redactie/beveiliging?msg=${encodeURIComponent("Geblokkeerd.")}`);
});
app.post("/redactie/beveiliging/weg", (req, res) => {
  ST.removeBlock(Number(req.body.id));
  res.redirect(303, `/redactie/beveiliging?msg=${encodeURIComponent("Blokkade opgeheven.")}`);
});

app.get("/redactie", (req, res) => {
  const status = ["review", "published", "rejected", "archief", "draft"].includes(req.query.status) ? req.query.status : "review";
  sendAdmin(req, res, A.list(status, pageNum(req)));
});
app.get("/redactie/artikel/:id", (req, res, next) => {
  const a = DB.articleById(Number(req.params.id));
  if (!a) return next();
  sendAdmin(req, res, A.edit(a, { saved: req.query.ok === "1" }));
});
app.get("/redactie/voorbeeld/:id", (req, res, next) => {
  const a = DB.articleById(Number(req.params.id));
  if (!a) return next();
  res.type("html").send(V.article(a, { preview: a.status !== "published" }));
});

app.post("/redactie/artikel/:id", async (req, res, next) => {
  const a = DB.articleById(Number(req.params.id));
  if (!a) return next();
  const b = req.body || {};
  const now = new Date().toISOString();
  if (b.title !== undefined) {
    // Bewerkformulier
    const category = CATEGORIES[b.category] ? b.category : a.category;
    db.prepare("UPDATE articles SET title = ?, dek = ?, body = ?, category = ?, emoji = ?, image_alt = ?, updated_at = ? WHERE id = ?")
      .run(String(b.title).trim(), String(b.dek || "").trim(), String(b.body || "").replace(/\r/g, "").trim(), category, String(b.emoji || "").trim(), String(b.image_alt || "").trim(), now, a.id);
    // Plaatsen
    const names = String(b.places || "").split(",").map((s) => s.trim()).filter(Boolean);
    const ids = new Set();
    let primary = null;
    for (const n of names) {
      const p = P.bySlug.get(n) || P.resolveName(n);
      if (p) { primary ||= p.id; for (const id of P.expand(p.id)) ids.add(id); }
    }
    DB.tx(() => {
      db.prepare("DELETE FROM article_places WHERE article_id = ?").run(a.id);
      const ins = db.prepare("INSERT OR IGNORE INTO article_places (article_id, place_id, primary_place) VALUES (?,?,?)");
      for (const id of ids) ins.run(a.id, id, id === P.expand(primary)[0] ? 1 : 0);
    });
    if (b.no_image) db.prepare("UPDATE articles SET image = NULL, image_meta = NULL, image_credit = NULL, image_credit_url = NULL WHERE id = ?").run(a.id);
    else if (String(b.image_query || "").trim()) {
      // Zelf zoeken: liefst een Nederlandse foto (Wikimedia Commons), anders een stockfoto
      const term = String(b.image_query).trim().slice(0, 80);
      const photo = await findPhoto({ search: term, category: b.category || a.category }).catch(() => null);
      if (photo) setPhoto(a.id, photo);
    } else if (b.new_photo) {
      // Automatisch een andere Nederlandse foto zoeken bij dit artikel
      const fresh = DB.articleById(a.id);
      const prim = DB.placesOf(a.id).find((r) => r.primary_place)?.place_id || null;
      const photo = await photoForArticle(fresh, prim).catch(() => null);
      if (photo) setPhoto(a.id, photo);
    }
  }
  if (b.action === "approve") {
    db.prepare("UPDATE articles SET status = 'published', ai_label = 0, published_at = COALESCE(published_at, created_at), reviewed_by = ?, updated_at = ? WHERE id = ?").run(req.editor, now, a.id);
    const fresh = DB.articleById(a.id);
    onPublished(fresh, DB.placesOf(a.id).map((r) => P.byId.get(r.place_id)?.slug).filter(Boolean));
  } else if (b.action === "reject") {
    db.prepare("UPDATE articles SET status = 'rejected', reviewed_by = ?, updated_at = ? WHERE id = ?").run(req.editor, now, a.id);
  } else if (b.action === "unpublish") {
    db.prepare("UPDATE articles SET status = 'review', updated_at = ? WHERE id = ?").run(now, a.id);
  }
  if (b.action === "save") return res.redirect(303, `/redactie/artikel/${a.id}?ok=1`);
  const back = req.get("referer") && /\/redactie(\?|$)/.test(req.get("referer")) ? req.get("referer") : "/redactie";
  res.redirect(303, back);
});

// Snel keuren: eerst vers nieuws, daarna archief. "Later" zet een artikel achteraan voor deze ronde.
function nextForReview(skipIds = []) {
  const ex = skipIds.length ? `AND id NOT IN (${skipIds.map(Number).filter(Boolean).join(",") || 0})` : "";
  return db.prepare(`SELECT * FROM articles WHERE (status = 'review' OR (status = 'published' AND ai_label = 1)) ${ex} ORDER BY archive ASC, heat DESC, created_at DESC LIMIT 1`).get();
}
const parseSkip = (s) => String(s || "").split(",").map(Number).filter(Boolean).slice(-200);
// Lijst keuren
function listFilter(q) {
  const f = { soort: ["vers", "archief"].includes(q.soort) ? q.soort : "", rubriek: CATEGORIES[q.rubriek] ? q.rubriek : "", maand: /^\d{4}-\d{2}$/.test(q.maand || "") ? q.maand : "", per: [25, 50, 100].includes(Number(q.per)) ? Number(q.per) : 50 };
  const where = ["(status = 'review' OR (status = 'published' AND ai_label = 1))"], args = [];
  if (f.soort === "vers") where.push("archive = 0");
  if (f.soort === "archief") where.push("archive = 1");
  if (f.rubriek) { where.push("category = ?"); args.push(f.rubriek); }
  if (f.maand) { where.push("substr(COALESCE(news_date, created_at), 1, 7) = ?"); args.push(f.maand); }
  return { f, sql: where.join(" AND "), args };
}
app.get("/redactie/lijst", (req, res) => {
  const { f, sql, args } = listFilter(req.query);
  const items = db.prepare(`SELECT * FROM articles WHERE ${sql} ORDER BY archive ASC, COALESCE(news_date, created_at) DESC LIMIT ?`).all(...args, f.per);
  const total = db.prepare(`SELECT COUNT(*) n FROM articles WHERE ${sql}`).get(...args).n;
  // Aantallen per maand en rubriek (binnen de gekozen soort), voor de filterknoppen
  const base = "(status = 'review' OR (status = 'published' AND ai_label = 1))" + (f.soort === "vers" ? " AND archive = 0" : f.soort === "archief" ? " AND archive = 1" : "");
  const months = db.prepare(`SELECT substr(COALESCE(news_date, created_at), 1, 7) m, COUNT(*) n FROM articles WHERE ${base} GROUP BY m ORDER BY m DESC`).all();
  const cats = Object.fromEntries(db.prepare(`SELECT category c, COUNT(*) n FROM articles WHERE ${base} GROUP BY category`).all().map((r) => [r.c, r.n]));
  const kinds = Object.fromEntries(db.prepare("SELECT archive a, COUNT(*) n FROM articles WHERE (status = 'review' OR (status = 'published' AND ai_label = 1)) GROUP BY archive").all().map((r) => [r.a ? "archief" : "vers", r.n]));
  sendAdmin(req, res, A.listReview(items, { total, f, months, cats, kinds }));
});
app.post("/redactie/lijst", (req, res) => {
  const now = new Date().toISOString();
  let ok = 0, weg = 0;
  DB.tx(() => {
    for (const [k, v] of Object.entries(req.body || {})) {
      const id = Number(/^d_(\d+)$/.exec(k)?.[1]);
      if (!id) continue;
      const a = DB.articleById(id);
      if (!a || !(a.status === "review" || (a.status === "published" && a.ai_label))) continue;
      if (v === "ok") { db.prepare("UPDATE articles SET status = 'published', ai_label = 0, published_at = COALESCE(published_at, created_at), reviewed_by = ?, updated_at = ? WHERE id = ?").run(req.editor, now, id); ok++; }
      else if (v === "weg") { db.prepare("UPDATE articles SET status = 'rejected', reviewed_by = ?, updated_at = ? WHERE id = ?").run(req.editor, now, id); weg++; }
    }
  });
  console.log(`lijst keuren door ${req.editor}: ${ok} online, ${weg} weg`);
  res.redirect(303, `/redactie/lijst?${new URLSearchParams(req.query).toString()}`);
});
app.post("/redactie/lijst/weg", (req, res) => {
  const { sql, args } = listFilter(req.query);
  const r = db.prepare(`UPDATE articles SET status = 'rejected', reviewed_by = ?, updated_at = ? WHERE ${sql}`).run(req.editor, new Date().toISOString(), ...args);
  console.log(`lijst afwijzen door ${req.editor}: ${r.changes} artikelen`);
  res.redirect(303, `/redactie/lijst?${new URLSearchParams(req.query).toString()}`);
});

app.get("/redactie/snel", (req, res) => {
  const skip = parseSkip(req.query.skip);
  const a = req.query.id ? DB.articleById(Number(req.query.id)) : null;
  const pick = a && (a.status === "review" || (a.status === "published" && a.ai_label)) ? a : nextForReview(skip);
  const left = db.prepare("SELECT COUNT(*) n FROM articles WHERE (status = 'review' OR (status = 'published' AND ai_label = 1)) AND archive = 0").get().n;
  const leftArchive = db.prepare("SELECT COUNT(*) n FROM articles WHERE (status = 'review' OR (status = 'published' AND ai_label = 1)) AND archive = 1").get().n;
  sendAdmin(req, res, A.quick(pick, { left, leftArchive, skip: skip.join(",") }));
});
app.post("/redactie/snel/:id", (req, res) => {
  const id = Number(req.params.id);
  const a = DB.articleById(id);
  const skip = parseSkip(req.body?.skip);
  const now = new Date().toISOString();
  const todo = a && (a.status === "review" || (a.status === "published" && a.ai_label));
  if (todo) {
    if (req.body.action === "approve") {
      const wasOnline = a.status === "published";
      db.prepare("UPDATE articles SET status = 'published', ai_label = 0, published_at = COALESCE(published_at, created_at), reviewed_by = ?, updated_at = ? WHERE id = ?").run(req.editor, now, id);
      if (!wasOnline) onPublished(DB.articleById(id), DB.placesOf(id).map((r) => P.byId.get(r.place_id)?.slug).filter(Boolean));
    } else if (req.body.action === "reject") {
      db.prepare("UPDATE articles SET status = 'rejected', reviewed_by = ?, updated_at = ? WHERE id = ?").run(req.editor, now, id);
    } else if (req.body.action === "later") {
      skip.push(id);
    }
  }
  res.redirect(303, `/redactie/snel${skip.length ? `?skip=${skip.join(",")}` : ""}`);
});

app.get("/redactie/tips", (req, res) => sendAdmin(req, res, A.tips()));
app.post("/redactie/tips/:id", (req, res) => {
  const id = Number(req.params.id), act = req.body?.action;
  if (act === "delete") db.prepare("DELETE FROM tips WHERE id = ?").run(id);
  else db.prepare("UPDATE tips SET handled = ? WHERE id = ?").run(act === "done" ? 1 : 0, id);
  res.redirect(303, "/redactie/tips");
});
app.get("/redactie/status", (req, res) => sendAdmin(req, res, A.status()));
app.post("/redactie/run", (req, res) => { setSetting("run_now", "1"); res.redirect(303, "/redactie/status"); });
app.post("/redactie/demo-weg", (req, res) => { db.prepare("DELETE FROM articles WHERE demo = 1").run(); res.redirect(303, "/redactie/status"); });

// ---------- Plaatspagina's: /almere, /flevoland, /lelystad ... (als laatste) ----------
app.get("/:slug/:rubriek", (req, res, next) => {
  const key = CAT_ALIASES[req.params.rubriek] || req.params.rubriek;
  if (!CATEGORIES[key]) return next();
  const r = P.resolveSlug(String(req.params.slug).toLowerCase());
  if (!r || r.choose) return next();
  if (r.redirect || key !== req.params.rubriek) return res.redirect(301, `/${r.redirect || r.place.slug}/${key}`);
  send(res, V.placeCategory(r.place, key, pageNum(req)), 200, 120);
});

app.get("/:slug", (req, res, next) => {
  const slug = String(req.params.slug).toLowerCase();
  const r = P.resolveSlug(slug);
  if (!r) return next();
  if (r.redirect) return res.redirect(301, `/${r.redirect}`);
  if (r.choose) return send(res, V.choosePlace(slug, r.choose), 200, 3600);
  send(res, V.place(r.place, pageNum(req)), 200, 120);
});

app.use((req, res) => send(res, V.notFound(), 404, 60));
app.use((err, req, res, _next) => {
  console.error(err);
  res.status(500).type("text").send("Er ging iets mis. Probeer het zo nog eens.");
});

app.listen(config.port, () => {
  console.log(`${config.siteName} draait op http://localhost:${config.port}  (modus: ${config.publishMode})`);
  if (!config.adminPassword) console.log("Let op: ADMIN_PASSWORD is niet ingesteld, het redactiescherm is uitgeschakeld.");
});

