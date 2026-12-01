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
        title: `${breaking ? "🔴 Vers: " : ""}${review ? "Klaar om te keuren" : "Nu online"}`,
        message: `${article.emoji ? article.emoji + " " : ""}${article.title}\n${article.dek}`,
        click: review ? `${config.siteUrl}/redactie/artikel/${article.id}` : `${config.siteUrl}/nieuws/${article.slug}`,
        priority: breaking ? 4 : 3,
        tags: ["newspaper"],
      }),
      signal: AbortSignal.timeout(8000),
    });
  } catch (e) {
    console.error("melding mislukt:", e.message);
  }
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
