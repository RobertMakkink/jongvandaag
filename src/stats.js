// Bezoekersstatistieken en beveiliging.
//
// Statistieken (zonder cookies, privacyvriendelijk):
//   - De pagina stuurt na het laden een klein seintje naar /api/hit (bots zonder JavaScript tellen zo niet mee).
//   - We bewaren pagina, tijd, verwijzer (alleen de site, bv. google.com), soort apparaat en browser.
//   - Unieke bezoekers tellen we met een code die elke dag verandert (hash van IP + browser + geheim van vandaag).
//     Zo is iemand niet over meerdere dagen te volgen en staat er geen IP-adres in de statistieken.
//
// Beveiliging:
//   - Toegangslog met IP-adressen, 7 dagen bewaard (gerechtvaardigd belang: misbruik tegengaan).
//   - Blokkeren: IP-adres, IP-reeks (netwerk), apparaat (IP + browser samen) of programma/bot (tekst in de browsernaam).
//   - Automatisch: te veel verzoeken per minuut, of te vaak een fout wachtwoord voor de redactie → tijdelijk geblokkeerd.
import crypto from "node:crypto";
import { db, getSetting, setSetting } from "./db.js";

db.exec(`
CREATE TABLE IF NOT EXISTS hits (
  id INTEGER PRIMARY KEY,
  ts TEXT NOT NULL,                -- UTC
  day TEXT NOT NULL,               -- Nederlandse datum (JJJJ-MM-DD)
  hour INTEGER NOT NULL,           -- Nederlands uur (0-23)
  dow INTEGER NOT NULL,            -- dag van de week (0 = maandag)
  path TEXT NOT NULL,
  article_id INTEGER,
  ref TEXT,                        -- alleen de site, bv. google.com
  device TEXT, browser TEXT, os TEXT,
  visitor TEXT                     -- dagcode, niet terug te rekenen naar een IP
);
CREATE INDEX IF NOT EXISTS idx_hits_ts ON hits(ts);
CREATE INDEX IF NOT EXISTS idx_hits_day ON hits(day, hour);
CREATE INDEX IF NOT EXISTS idx_hits_article ON hits(article_id, day);
CREATE TABLE IF NOT EXISTS stats_daily (day TEXT PRIMARY KEY, views INTEGER NOT NULL, visitors INTEGER NOT NULL);

CREATE TABLE IF NOT EXISTS access_log (
  id INTEGER PRIMARY KEY,
  ts TEXT NOT NULL,
  ip TEXT NOT NULL,
  method TEXT, path TEXT, status INTEGER,
  ua TEXT, device TEXT,
  blocked INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_access_ts ON access_log(ts);
CREATE INDEX IF NOT EXISTS idx_access_ip ON access_log(ip, ts);

CREATE TABLE IF NOT EXISTS blocks (
  id INTEGER PRIMARY KEY,
  kind TEXT NOT NULL,              -- ip | net | device | ua
  value TEXT NOT NULL,
  note TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  expires_at TEXT,                 -- leeg = voor altijd
  hits INTEGER NOT NULL DEFAULT 0,
  last_hit TEXT,
  auto INTEGER NOT NULL DEFAULT 0,
  UNIQUE(kind, value)
);
`);

// ---------- Hulpjes ----------
const TZ = "Europe/Amsterdam";
const partsFmt = new Intl.DateTimeFormat("en-GB", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23", weekday: "short" });
const DOW = { Mon: 0, Tue: 1, Wed: 2, Thu: 3, Fri: 4, Sat: 5, Sun: 6 };
/** Nederlandse datum, uur en weekdag van een moment. */
export function local(date = new Date()) {
  const p = Object.fromEntries(partsFmt.formatToParts(date).map((x) => [x.type, x.value]));
  return { day: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour) % 24, dow: DOW[p.weekday] ?? 0 };
}
export const isBot = (ua = "") => /bot|crawl|spider|slurp|preview|facebookexternalhit|whatsapp|telegram|discord|curl|wget|python|java\/|go-http|okhttp|axios|node-fetch|headless|lighthouse|pingdom|uptime|monitor|scan|semrush|ahrefs|mj12|dotbot|petal|bytespider|gptbot|ccbot|claude|perplexity/i.test(ua);

export function deviceOf(ua = "") {
  if (!ua) return "onbekend";
  if (isBot(ua)) return "bot";
  if (/ipad|tablet|kindle|silk|(android(?!.*mobile))/i.test(ua)) return "tablet";
  if (/mobi|iphone|ipod|android|windows phone/i.test(ua)) return "mobiel";
  return "computer";
}
export function browserOf(ua = "") {
  if (/edg\//i.test(ua)) return "Edge";
  if (/opr\/|opera/i.test(ua)) return "Opera";
  if (/samsungbrowser/i.test(ua)) return "Samsung Internet";
  if (/firefox|fxios/i.test(ua)) return "Firefox";
  if (/crios|chrome/i.test(ua)) return "Chrome";
  if (/safari/i.test(ua)) return "Safari";
  return "Anders";
}
export function osOf(ua = "") {
  if (/iphone|ipad|ipod/i.test(ua)) return "iOS";
  if (/android/i.test(ua)) return "Android";
  if (/windows/i.test(ua)) return "Windows";
  if (/mac os x|macintosh/i.test(ua)) return "macOS";
  if (/cros/i.test(ua)) return "ChromeOS";
  if (/linux/i.test(ua)) return "Linux";
  return "Anders";
}
/** Korte omschrijving van een apparaat, bv. "iPhone · Safari" */
export function describeUa(ua = "") {
  if (!ua) return "onbekend";
  if (isBot(ua)) return `bot/programma (${ua.slice(0, 40)})`;
  const model = /iphone/i.test(ua) ? "iPhone" : /ipad/i.test(ua) ? "iPad" : /android/i.test(ua) ? "Android" : osOf(ua);
  return `${model} · ${browserOf(ua)} · ${deviceOf(ua)}`;
}

// Geheim dat elke dag verandert, zodat de bezoekerscode niet over dagen heen te volgen is
let salt = { day: "", value: "" };
function daySalt(day) {
  if (salt.day === day) return salt.value;
  const stored = getSetting("visitor_salt");
  let s = stored ? JSON.parse(stored) : null;
  if (!s || s.day !== day) { s = { day, value: crypto.randomBytes(16).toString("hex") }; setSetting("visitor_salt", JSON.stringify(s)); }
  salt = s;
  return s.value;
}

/** Nette naam bij een verwijzende site. */
export function refName(host) {
  if (!host) return "Direct / app";
  const h = host.replace(/^www\.|^m\.|^l\.|^lm\./, "");
  if (/^news\.google\./.test(h)) return "Google Nieuws";
  if (/googlequicksearchbox|discover/.test(h)) return "Google Discover";
  if (/(^|\.)google\./.test(h)) return "Google";
  if (/bing\.com$/.test(h)) return "Bing";
  if (/duckduckgo\.com$/.test(h)) return "DuckDuckGo";
  if (/ecosia\.org$/.test(h)) return "Ecosia";
  if (/instagram\.com$/.test(h)) return "Instagram";
  if (/tiktok\.com$/.test(h)) return "TikTok";
  if (/(facebook\.com|fb\.me)$/.test(h)) return "Facebook";
  if (/^t\.co$|twitter\.com$|x\.com$/.test(h)) return "X / Twitter";
  if (/snapchat\.com$/.test(h)) return "Snapchat";
  if (/whatsapp/.test(h)) return "WhatsApp";
  if (/reddit\.com$/.test(h)) return "Reddit";
  if (/youtube\.com$/.test(h)) return "YouTube";
  if (/linkedin\.com$|lnkd\.in$/.test(h)) return "LinkedIn";
  return h;
}

// ---------- Bezoek tellen ----------
const insertHit = db.prepare("INSERT INTO hits (ts, day, hour, dow, path, article_id, ref, device, browser, os, visitor) VALUES (?,?,?,?,?,?,?,?,?,?,?)");
/** Telt een paginaweergave (vanuit /api/hit). */
export function recordHit({ ip, ua, path, ref, ownHost, articleId = null }) {
  if (!path || isBot(ua)) return;
  const now = new Date();
  const { day, hour, dow } = local(now);
  let refHost = null;
  try { refHost = ref ? new URL(ref).host.toLowerCase() : null; } catch { refHost = null; }
  if (refHost && ownHost && refHost === ownHost.toLowerCase()) refHost = "";
  const visitor = crypto.createHash("sha256").update(`${daySalt(day)}|${ip}|${ua}`).digest("hex").slice(0, 16);
  insertHit.run(now.toISOString(), day, hour, dow, String(path).slice(0, 200), articleId, refHost, deviceOf(ua), browserOf(ua), osOf(ua), visitor);
}

// ---------- Toegangslog ----------
const insertAccess = db.prepare("INSERT INTO access_log (ts, ip, method, path, status, ua, device, blocked) VALUES (?,?,?,?,?,?,?,?)");
export function logAccess({ ip, method, path, status, ua, blocked = 0 }) {
  insertAccess.run(new Date().toISOString(), ip, method, String(path).slice(0, 200), status, String(ua || "").slice(0, 300), deviceOf(ua), blocked ? 1 : 0);
}

// Opruimen: IP-log na 7 dagen weg; losse bezoeken na 120 dagen (dagtotalen blijven bewaard)
export function cleanup() {
  db.prepare("DELETE FROM access_log WHERE ts < ?").run(new Date(Date.now() - 7 * 86400000).toISOString());
  const old = new Date(Date.now() - 120 * 86400000).toISOString();
  db.prepare(`INSERT OR REPLACE INTO stats_daily (day, views, visitors)
    SELECT day, COUNT(*), COUNT(DISTINCT visitor) FROM hits WHERE ts < ? GROUP BY day`).run(old);
  db.prepare("DELETE FROM hits WHERE ts < ?").run(old);
  db.prepare("DELETE FROM blocks WHERE expires_at IS NOT NULL AND expires_at < ?").run(new Date().toISOString());
}

// ---------- Blokkeren ----------
/** IP-adres als getal (IPv4 en IPv6), voor het vergelijken van reeksen. */
function ipToBig(ip) {
  ip = String(ip || "").trim().replace(/^::ffff:(?=\d+\.)/i, "");
  if (/^\d+\.\d+\.\d+\.\d+$/.test(ip)) {
    const p = ip.split(".").map(Number);
    if (p.some((n) => n > 255)) return null;
    return { v: 4, n: p.reduce((a, b) => (a << 8n) + BigInt(b), 0n) };
  }
  if (!ip.includes(":") || !/^[0-9a-f:]+$/i.test(ip)) return null;
  const [head, tail = ""] = ip.split("::");
  const h = head ? head.split(":") : [], t = tail ? tail.split(":") : [];
  if (!ip.includes("::") && h.length !== 8) return null;
  const groups = [...h, ...Array(8 - h.length - t.length).fill("0"), ...t];
  if (groups.length !== 8) return null;
  return { v: 6, n: groups.reduce((a, g) => (a << 16n) + BigInt(parseInt(g || "0", 16)), 0n) };
}
export const normIp = (ip) => String(ip || "").trim().replace(/^::ffff:(?=\d+\.)/i, "");

/** "1.2.3.0/24" of "2a02:a400::/32" → test-functie; null als het geen geldige reeks is. */
function netMatcher(cidr) {
  const [addr, bitsS] = String(cidr).split("/");
  const a = ipToBig(addr);
  if (!a) return null;
  const max = a.v === 4 ? 32 : 128;
  const bits = bitsS === undefined ? max : Number(bitsS);
  if (!Number.isInteger(bits) || bits < (a.v === 4 ? 8 : 16) || bits > max) return null;
  const shift = BigInt(max - bits);
  const base = a.n >> shift;
  return (ip) => { const b = ipToBig(ip); return !!b && b.v === a.v && (b.n >> shift) === base; };
}

/** Controleert een blokkade voordat hij wordt opgeslagen. Geeft een foutmelding of null. */
export function validateBlock(kind, value) {
  value = String(value || "").trim();
  if (!value) return "Vul iets in.";
  if (kind === "ip" && !ipToBig(value)) return "Dit is geen geldig IP-adres.";
  if (kind === "net" && !netMatcher(value)) return "Gebruik de vorm 1.2.3.0/24 (IPv4, minimaal /8) of 2a02:a400::/32 (IPv6, minimaal /16).";
  if (kind === "ua" && value.length < 4) return "Gebruik minimaal 4 tekens, anders blokkeer je te veel bezoekers.";
  if (kind === "device" && !value.includes("|")) return "Ongeldig apparaat.";
  if (!["ip", "net", "device", "ua"].includes(kind)) return "Onbekende soort.";
  return null;
}

let cache = { at: 0, ips: new Map(), nets: [], devices: new Map(), uas: [] };
export function reloadBlocks() {
  const now = new Date().toISOString();
  const rows = db.prepare("SELECT * FROM blocks WHERE expires_at IS NULL OR expires_at > ?").all(now);
  const c = { at: Date.now(), ips: new Map(), nets: [], devices: new Map(), uas: [] };
  for (const r of rows) {
    if (r.kind === "ip") c.ips.set(normIp(r.value), r);
    else if (r.kind === "net") { const m = netMatcher(r.value); if (m) c.nets.push([m, r]); }
    else if (r.kind === "device") c.devices.set(r.value, r);
    else if (r.kind === "ua") c.uas.push([r.value.toLowerCase(), r]);
  }
  cache = c;
}
reloadBlocks();

/** Welke blokkade geldt voor deze bezoeker? (of null) */
export function findBlock(ip, ua = "") {
  if (Date.now() - cache.at > 30_000) reloadBlocks();
  ip = normIp(ip);
  let hit = cache.ips.get(ip) || cache.devices.get(`${ip}|${ua}`) || null;
  if (!hit) for (const [m, r] of cache.nets) if (m(ip)) { hit = r; break; }
  if (!hit && ua) { const low = ua.toLowerCase(); for (const [t, r] of cache.uas) if (low.includes(t)) { hit = r; break; } }
  if (hit && hit.expires_at && hit.expires_at < new Date().toISOString()) return null;
  return hit;
}
const bumpBlock = db.prepare("UPDATE blocks SET hits = hits + 1, last_hit = ? WHERE id = ?");
export const countBlocked = (b) => bumpBlock.run(new Date().toISOString(), b.id);

export function addBlock({ kind, value, note = "", hours = null, auto = false }) {
  value = kind === "ip" ? normIp(value) : String(value).trim();
  const expires = hours ? new Date(Date.now() + hours * 3600_000).toISOString() : null;
  db.prepare(`INSERT INTO blocks (kind, value, note, expires_at, auto) VALUES (?,?,?,?,?)
    ON CONFLICT(kind, value) DO UPDATE SET note = excluded.note, expires_at = excluded.expires_at, auto = excluded.auto`)
    .run(kind, value, String(note).slice(0, 200), expires, auto ? 1 : 0);
  reloadBlocks();
}
export function removeBlock(id) {
  db.prepare("DELETE FROM blocks WHERE id = ?").run(id);
  reloadBlocks();
}

// Automatische bescherming (in het geheugen, per minuut)
const LIMIT_PER_MIN = 600;      // pagina's per minuut per IP (scholen delen vaak één IP, dus ruim)
const LOGIN_FAILS = 20;         // foute redactie-inlogs per 15 minuten
const counters = new Map();
function bump(key, windowMs) {
  const now = Date.now();
  let c = counters.get(key);
  if (!c || now - c.start > windowMs) { c = { start: now, n: 0 }; counters.set(key, c); }
  return ++c.n;
}
setInterval(() => { const now = Date.now(); for (const [k, c] of counters) if (now - c.start > 20 * 60_000) counters.delete(k); }, 5 * 60_000).unref();

// IP-adressen waar de redactie de afgelopen 24 uur heeft ingelogd: nooit automatisch blokkeren
const trusted = new Map();
export const trustIp = (ip) => trusted.set(ip, Date.now());
const isTrusted = (ip) => { const t = trusted.get(ip); return !!t && Date.now() - t < 86400_000; };

/** Telt een verzoek; geeft true als dit IP nu automatisch geblokkeerd is. */
export function rateCheck(ip) {
  if (isTrusted(ip)) return false;
  if (bump(`r:${ip}`, 60_000) === LIMIT_PER_MIN) {
    addBlock({ kind: "ip", value: ip, note: `Automatisch: meer dan ${LIMIT_PER_MIN} verzoeken per minuut`, hours: 1, auto: true });
    console.log(`beveiliging: ${ip} 1 uur geblokkeerd (te veel verzoeken)`);
    return true;
  }
  return false;
}
/** Telt een fout wachtwoord voor de redactie. */
export function loginFailed(ip) {
  if (bump(`l:${ip}`, 15 * 60_000) === LOGIN_FAILS) {
    addBlock({ kind: "ip", value: ip, note: `Automatisch: ${LOGIN_FAILS} keer fout wachtwoord voor de redactie`, hours: 1, auto: true });
    console.log(`beveiliging: ${ip} 1 uur geblokkeerd (te vaak fout wachtwoord)`);
  }
}

// ---------- Cijfers voor de redactie ----------
export function overview() {
  const now = new Date();
  const today = local(now).day;
  const yesterday = local(new Date(now.getTime() - 86400000)).day;
  const since = (days) => local(new Date(now.getTime() - (days - 1) * 86400000)).day;
  const one = (sql, ...a) => db.prepare(sql).get(...a);
  const all = (sql, ...a) => db.prepare(sql).all(...a);
  const range = (from) => one("SELECT COUNT(*) views, COUNT(DISTINCT day || visitor) visitors FROM hits WHERE day >= ?", from);
  const day = (d) => one("SELECT COUNT(*) views, COUNT(DISTINCT visitor) visitors FROM hits WHERE day = ?", d);
  const fiveMin = new Date(now.getTime() - 5 * 60_000).toISOString();

  const hoursToday = Array.from({ length: 24 }, (_, h) => ({ h, views: 0, visitors: 0 }));
  for (const r of all("SELECT hour, COUNT(*) views, COUNT(DISTINCT visitor) visitors FROM hits WHERE day = ? GROUP BY hour", today)) hoursToday[r.hour] = { h: r.hour, views: r.views, visitors: r.visitors };

  // Laatste 30 dagen per dag (ook dagen zonder bezoek)
  const days = [];
  const perDay = new Map(all("SELECT day, COUNT(*) views, COUNT(DISTINCT visitor) visitors FROM hits WHERE day >= ? GROUP BY day", since(30)).map((r) => [r.day, r]));
  for (const r of all("SELECT * FROM stats_daily WHERE day >= ?", since(30))) if (!perDay.has(r.day)) perDay.set(r.day, r);
  for (let i = 29; i >= 0; i--) { const d = local(new Date(now.getTime() - i * 86400000)).day; days.push({ day: d, views: perDay.get(d)?.views || 0, visitors: perDay.get(d)?.visitors || 0 }); }

  // Wanneer is het druk? Gemiddeld aantal weergaven per weekdag en uur (4 weken)
  const heat = Array.from({ length: 7 }, () => Array(24).fill(0));
  for (const r of all("SELECT dow, hour, COUNT(*) n FROM hits WHERE day >= ? AND day < ? GROUP BY dow, hour", since(28), today)) heat[r.dow][r.hour] = Math.round((r.n / 4) * 10) / 10;

  const topArticles = (from) => all(`SELECT h.article_id id, a.title, a.slug, COUNT(*) views, COUNT(DISTINCT h.day || h.visitor) visitors
    FROM hits h JOIN articles a ON a.id = h.article_id WHERE h.day >= ? GROUP BY h.article_id ORDER BY views DESC LIMIT 15`, from);
  const topPages = all(`SELECT path, COUNT(*) views FROM hits WHERE day >= ? AND article_id IS NULL GROUP BY path ORDER BY views DESC LIMIT 15`, since(7));
  const refsRaw = all("SELECT ref, COUNT(*) views FROM hits WHERE day >= ? AND (ref IS NULL OR ref != '') GROUP BY ref ORDER BY views DESC LIMIT 60", since(7));
  const refs = new Map();
  for (const r of refsRaw) { const n = refName(r.ref); refs.set(n, (refs.get(n) || 0) + r.views); }
  const devices = all("SELECT device k, COUNT(DISTINCT day || visitor) n FROM hits WHERE day >= ? GROUP BY device ORDER BY n DESC", since(7));
  const browsers = all("SELECT browser k, COUNT(DISTINCT day || visitor) n FROM hits WHERE day >= ? GROUP BY browser ORDER BY n DESC", since(7));
  const systems = all("SELECT os k, COUNT(DISTINCT day || visitor) n FROM hits WHERE day >= ? GROUP BY os ORDER BY n DESC", since(7));
  const total = one("SELECT COUNT(*) views FROM hits").views + (one("SELECT COALESCE(SUM(views),0) v FROM stats_daily").v || 0);

  return {
    now: one("SELECT COUNT(DISTINCT visitor) n FROM hits WHERE ts >= ?", fiveMin).n,
    today: day(today), yesterday: day(yesterday), week: range(since(7)), month: range(since(30)), total,
    hourNow: local(now).hour, hoursToday, days, heat,
    topToday: topArticles(today), topWeek: topArticles(since(7)), topPages,
    refs: [...refs.entries()].map(([k, n]) => ({ k, n })).sort((a, b) => b.n - a.n).slice(0, 12),
    devices, browsers, systems,
  };
}

/** Bezoekers per IP (laatste 24 uur) voor de beveiligingspagina. */
export function visitorsByIp({ hours = 24, q = "" } = {}) {
  const from = new Date(Date.now() - hours * 3600_000).toISOString();
  const like = q ? `%${q}%` : null;
  const rows = db.prepare(`SELECT ip, COUNT(*) n, MAX(ts) last, MIN(ts) first,
      SUM(status = 404) notfound, SUM(status = 401) unauth, SUM(method = 'POST') posts, SUM(blocked) blocked,
      (SELECT ua FROM access_log b WHERE b.ip = a.ip AND b.ts >= ? ORDER BY ts DESC LIMIT 1) ua,
      COUNT(DISTINCT ua) uas
    FROM access_log a WHERE ts >= ? ${like ? "AND (ip LIKE ? OR ua LIKE ? OR path LIKE ?)" : ""}
    GROUP BY ip ORDER BY n DESC LIMIT 100`).all(...[from, from, ...(like ? [like, like, like] : [])]);
  return rows.map((r) => ({ ...r, device: describeUa(r.ua), block: findBlock(r.ip, r.ua) }));
}
export function ipDetail(ip) {
  return db.prepare("SELECT ts, method, path, status, ua, blocked FROM access_log WHERE ip = ? ORDER BY ts DESC LIMIT 200").all(normIp(ip));
}
export function listBlocks() {
  return db.prepare("SELECT * FROM blocks WHERE expires_at IS NULL OR expires_at > ? ORDER BY auto ASC, created_at DESC").all(new Date().toISOString());
}
