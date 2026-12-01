// Algemene bron voor websites op het platform van de Rijksoverheid (rijksoverheid.nl, om.nl, nvwa.nl, ...).
// Al deze sites vallen onder de Creative Commons Zero-verklaring (CC0): hergebruik mag, bronvermelding hoeft niet.
// Ze hebben allemaal dezelfde RSS-API en dezelfde paginaopbouw.
import { XMLParser } from "fast-xml-parser";
import { config } from "../config.js";
import { stripHtml, sleep } from "../util.js";

const parser = new XMLParser({ ignoreAttributes: true });
const QUERY = encodeURIComponent(JSON.stringify({ filters: [{ field: "content_type", values: ["pro:newsDocument"], type: "all" }], resultSearchTerm: "", pageTitle: "Nieuws" }));

export async function fullText(url) {
  const res = await fetch(url, { headers: { "user-agent": config.userAgent }, signal: AbortSignal.timeout(20000) });
  if (!res.ok) return null;
  return extractText(await res.text());
}

/** Haalt de artikeltekst uit een pagina van het Rijksoverheid-platform. */
export function extractText(h) {
  const i = h.indexOf("<main"), j = h.indexOf("</main>", i);
  if (i < 0) return null;
  let main = h.slice(i, j > i ? j : undefined).replace(/<div class="meta-data">[\s\S]*?<\/div>/, "");
  let text = stripHtml(main);
  const cut = text.search(/Heeft deze informatie u geholpen\?|Was deze informatie nuttig\?/);
  if (cut > 0) text = text.slice(0, cut).trim();
  return text;
}

/**
 * @param {{ key: string, host: string, label: string }} opts
 */
export function rijksSource({ key, host, label }) {
  const feed = `https://${host}/api/rss?query=${QUERY}`;
  return {
    key, label, license: "CC0",
    async fetchLatest({ isKnown = () => false, max = 25, maxAgeHours = config.maxItemAgeHours } = {}) {
      const res = await fetch(feed, { headers: { "user-agent": config.userAgent }, signal: AbortSignal.timeout(20000) });
      if (!res.ok) throw new Error(`${host} RSS ${res.status}`);
      const xml = parser.parse(await res.text());
      let items = xml?.rss?.channel?.item || [];
      if (!Array.isArray(items)) items = [items];
      const cutoff = Date.now() - maxAgeHours * 3600_000;
      const out = [];
      for (const it of items.slice(0, max)) {
        const published = new Date(it.pubDate || Date.now());
        const item = {
          source: key,
          source_uid: String(it.guid || it.link),
          url: it.link,
          title: stripHtml(it.title),
          text: stripHtml(it.description),
          area: null, lat: null, lon: null,
          published_at: published.toISOString(),
        };
        if (isKnown(item)) continue;
        // Volledige tekst alleen ophalen voor berichten die nog nieuw genoeg zijn
        if (published.getTime() >= cutoff) {
          try {
            const t = await fullText(item.url);
            if (t && t.length > item.text.length) item.text = t;
          } catch { /* samenvatting uit de feed is dan genoeg */ }
          await sleep(400); // vriendelijk voor hun server
        }
        out.push(item);
      }
      return out;
    },
  };
}
