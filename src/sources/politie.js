// Nieuwsberichten van de politie via de open-data-API (api.politie.nl, CC0).
// Let op: foto's van de politie mogen niet voor promotie gebruikt worden; die nemen we dus niet over.
import { config } from "../config.js";
import { stripHtml } from "../util.js";

const API = "https://api.politie.nl/v4/nieuws";

export function toItem(n) {
  const paragraphs = (n.alineas || [])
    .map((a) => [a.titel ? `## ${stripHtml(a.titel)}` : "", stripHtml(a.opgemaaktetekst)].filter(Boolean).join("\n"))
    .filter(Boolean);
  const text = [stripHtml(n.introductie), ...paragraphs].filter(Boolean).join("\n\n");
  const loc = (n.locaties || []).find((l) => l && l.latitude && l.longitude);
  return {
    source: "politie",
    source_uid: n.uid,
    url: n.url,
    title: stripHtml(n.titel),
    text,
    area: n.gebied || null,
    lat: loc ? Number(loc.latitude) : null,
    lon: loc ? Number(loc.longitude) : null,
    // De API geeft Nederlandse tijd zonder tijdzone
    published_at: n.publicatiedatum ? new Date(n.publicatiedatum.replace(" ", "T") + nlOffset(n.publicatiedatum)).toISOString() : new Date().toISOString(),
  };
}

// Zomertijd/wintertijd voor de opgegeven lokale datum
function nlOffset(local) {
  const d = new Date(local.replace(" ", "T") + "Z");
  const s = d.toLocaleString("en-US", { timeZone: "Europe/Amsterdam", timeZoneName: "shortOffset" });
  const m = /GMT([+-]\d+)/.exec(s);
  const h = m ? Number(m[1]) : 1;
  return `${h >= 0 ? "+" : "-"}${String(Math.abs(h)).padStart(2, "0")}:00`;
}

/** Haalt de nieuwste berichten op (meerdere pagina's), stopt bij berichten die we al kennen. */
export async function fetchLatest({ pages = 5, isKnown = () => false } = {}) {
  const out = [];
  for (let page = 0; page < pages; page++) {
    const url = `${API}?language=nl&offset=${page * 10}`;
    const res = await fetch(url, { headers: { "user-agent": config.userAgent, accept: "application/json" }, signal: AbortSignal.timeout(20000) });
    if (!res.ok) throw new Error(`politie.nl API ${res.status}`);
    const json = await res.json();
    const items = (json.nieuwsberichten || []).map(toItem).filter((i) => i.source_uid && i.title);
    out.push(...items);
    if (!items.length || items.some((i) => isKnown(i)) || json.iterator?.last) break;
  }
  return out;
}
