// Snelheid: melding op je telefoon bij nieuwe artikelen (ntfy) en zoekmachines direct inseinen (IndexNow).
import { config } from "./config.js";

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
    await fetch(u.origin, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        topic,
        title: `${breaking ? "🔴 Vers: " : ""}${review ? "Klaar om te keuren" : "Online, nog keuren"}`,
        message: `${article.emoji ? article.emoji + " " : ""}${article.title}\n${article.dek}`,
        click: `${config.siteUrl}/redactie/snel?id=${article.id}`,
        priority: breaking ? 4 : 3,
        tags: ["newspaper"],
      }),
      signal: AbortSignal.timeout(8000),
    });
  } catch (e) {
    console.error("melding mislukt:", e.message);
  }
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
