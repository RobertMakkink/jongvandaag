// Snelheid: melding op je telefoon bij nieuwe artikelen (ntfy) en zoekmachines direct inseinen (IndexNow).
import crypto from "node:crypto";
import { config } from "./config.js";

// ---------- Keuren vanuit de melding ----------
// Elke knop krijgt een ondertekende link (geheim van de server), 24 uur geldig. Zonder geldige handtekening gebeurt er niets.
export function signAction(id, action, exp) {
  return crypto.createHmac("sha256", `keur:${config.adminPassword}`).update(`${id}:${action}:${exp}`).digest("hex").slice(0, 40);
}
export function actionUrl(id, action) {
  const exp = Date.now() + 24 * 3600_000;
  return `${config.siteUrl}/api/keur/${id}/${action}?exp=${exp}&t=${signAction(id, action, exp)}`;
}
export function validAction(id, action, exp, t) {
  if (!config.adminPassword || !t || Number(exp) < Date.now()) return false;
  const want = signAction(id, action, Number(exp));
  return t.length === want.length && crypto.timingSafeEqual(Buffer.from(t), Buffer.from(want));
}
// Tekst van het artikel als platte tekst, voor in de melding (max ~3500 tekens)
const plain = (md) => String(md || "").replace(/^#+\s*/gm, "").replace(/\*\*(.+?)\*\*/g, "$1").replace(/^- /gm, "• ").replace(/\n{3,}/g, "\n\n").trim();

/**
 * Pushmelding via ntfy (gratis app voor iPhone/Android, https://ntfy.sh).
 * Zet NTFY_URL=https://ntfy.sh/<een-lange-geheime-naam> en abonneer je in de app op dezelfde naam.
 */
export async function notifyEditor(article, { breaking = false } = {}) {
  if (!config.ntfyUrl) return;
  try {
    const u = new URL(config.ntfyUrl);
    const topic = u.pathname.replace(/^\/+|\/+$/g, "");
    const review = article.status === "review";
    const todo = review || (article.status === "published" && article.ai_label);
    // Hele artikel in de melding, zodat je het kunt lezen en meteen kunt keuren met één tik
    const full = `${article.emoji ? article.emoji + " " : ""}${article.title}\n\n${article.dek}\n\n${plain(article.body)}`;
    const message = full.length > 3500 ? full.slice(0, 3500).replace(/\s+\S*$/, "") + " …" : full;
    await fetch(u.origin, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        topic,
        title: `${breaking ? "🔴 Vers: " : ""}${review ? "Klaar om te keuren" : "Online, nog keuren"}`,
        message,
        click: `${config.siteUrl}/redactie/snel?id=${article.id}`,
        priority: breaking ? 4 : 3,
        tags: ["newspaper"],
        actions: todo ? [
          { action: "http", label: "✓ Online", url: actionUrl(article.id, "online"), method: "POST", clear: true },
          { action: "http", label: "✗ Weg", url: actionUrl(article.id, "weg"), method: "POST", clear: true },
          { action: "view", label: "Bewerk", url: `${config.siteUrl}/redactie/artikel/${article.id}` },
        ] : undefined,
      }),
      signal: AbortSignal.timeout(8000),
    });
  } catch (e) {
    console.error("melding mislukt:", e.message);
  }
}

/** Algemene melding aan de redactie (bv. onderzoek klaar, Woo-termijn verlopen). */
export async function notifyRedactie({ title, message, click = null, priority = 3 }) {
  if (!config.ntfyUrl) return;
  try {
    const u = new URL(config.ntfyUrl);
    await fetch(u.origin, { method: "POST", headers: { "content-type": "application/json" }, signal: AbortSignal.timeout(8000),
      body: JSON.stringify({ topic: u.pathname.replace(/^\/+|\/+$/g, ""), title, message, click: click || undefined, priority, tags: ["mag"] }) });
  } catch (e) { console.error("melding mislukt:", e.message); }
}

/** Ernstige P2000-alarmering: meteen een melding, met hoogste prioriteit. */
export async function notifyIncident(inc) {
  if (!config.ntfyUrl) return;
  try {
    const u = new URL(config.ntfyUrl);
    await fetch(u.origin, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({
        topic: u.pathname.replace(/^\/+|\/+$/g, ""),
        title: `🚨 ${inc.kind} in ${inc.town}`,
        message: `${inc.summary || ""}\nLive alarmering (P2000). Er wordt meteen een kort bericht geschreven; check het in Snel keuren.`,
        click: `${config.siteUrl}/redactie/radar#p${inc.id}`, priority: 5, tags: ["rotating_light"],
      }),
      signal: AbortSignal.timeout(8000),
    });
  } catch (e) { console.error("P2000-melding mislukt:", e.message); }
}

/**
 * IndexNow: vertelt Bing, Yandex, Seznam en Naver meteen dat er een nieuwe pagina is.
 * (Google gebruikt de nieuws-sitemap; meld die aan in Google Search Console.)
 */
export async function pingSearchEngines(urls) {
  if (!config.indexNowKey || !config.siteUrl.startsWith("https://")) return;
  try {
    const host = new URL(config.siteUrl).host;
    await fetch("https://api.indexnow.org/indexnow", {
      method: "POST",
      headers: { "content-type": "application/json; charset=utf-8" },
      body: JSON.stringify({ host, key: config.indexNowKey, keyLocation: `${config.siteUrl}/${config.indexNowKey}.txt`, urlList: urls.map((p) => (p.startsWith("http") ? p : config.siteUrl + p)) }),
      signal: AbortSignal.timeout(8000),
    });
  } catch (e) {
    console.error("IndexNow mislukt:", e.message);
  }
}

/** Alles wat er moet gebeuren zodra een artikel echt online staat. */
export function onPublished(article, placeSlugs = []) {
  return pingSearchEngines([`/nieuws/${article.slug}`, "/", ...placeSlugs.slice(0, 3).map((s) => `/${s}`)]);
}
