// Weerwaarschuwingen van het KNMI (knmi.nl valt onder CC0).
// Er komt alleen een bericht als er echt een code geel/oranje/rood is, en alleen als de tekst verandert.
import crypto from "node:crypto";
import { config } from "../config.js";
import { stripHtml } from "../util.js";

const PAGE = "https://www.knmi.nl/nederland-nu/weer/waarschuwingen";

export const key = "knmi";
export const label = "KNMI-weerwaarschuwingen";

export async function fetchLatest() {
  const res = await fetch(PAGE, { headers: { "user-agent": config.userAgent }, signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw new Error(`KNMI ${res.status}`);
  const h = await res.text();
  const i = h.indexOf("<main"), j = h.indexOf("</main>", i);
  let text = stripHtml(i >= 0 ? h.slice(i, j > i ? j : undefined) : h);
  if (/Er zijn geen waarschuwingen/i.test(text) || !/code\s+(geel|oranje|rood)/i.test(text)) return [];
  // Alleen het stuk over de actuele waarschuwingen, zonder de uitleg-links eronder
  const start = text.search(/code\s+(geel|oranje|rood)/i);
  const end = text.search(/Het KNMI waarschuwt voor gevaarlijk weer|Meer waarschuwingen|Wat kan ik verwachten/i);
  text = text.slice(Math.max(0, start - 300), end > start ? end : start + 3000).trim();
  const code = (/code\s+(rood|oranje|geel)/i.exec(text)?.[1] || "geel").toLowerCase();
  const firstLine = text.split(/\n+/).find((l) => /code/i.test(l)) || `Code ${code}`;
  return [{
    source: key,
    source_uid: crypto.createHash("sha1").update(text.replace(/\s+/g, " ")).digest("hex").slice(0, 20),
    url: PAGE,
    title: `KNMI: ${firstLine.slice(0, 140)}`,
    text,
    area: null, lat: null, lon: null,
    published_at: new Date().toISOString(),
  }];
}
