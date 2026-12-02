// Extra vrije bronnen. Per bron staat waarom hergebruik mag.
//  - CBS (CC BY 4.0), Europese Commissie en Europees Parlement (hergebruik toegestaan met bronvermelding),
//    RIVM en KNMI (overheid; naamsvermelding in de tekst): de schrijver noemt hen één keer in de tekst
//    ("volgens het CBS"), zoals in gewone journalistiek. Dat is de voorwaarde voor hergebruik.
//  - Rechtspraak: uitspraken hebben geen auteursrecht (art. 11 Auteurswet).
//  - Tweede Kamer: open data (stemmingen).
//  - NL-Alert: waarschuwingen van de overheid.
//  - NS: officiële reisinformatie-API (gratis sleutel nodig: NS_API_KEY).
// Bronnen met veel ruis hebben een voorfilter (prefilter: true): eerst een goedkope check of het nieuws is.
import { XMLParser } from "fast-xml-parser";
import { config } from "../config.js";
import { stripHtml, sleep } from "../util.js";

const UA = () => ({ "user-agent": config.userAgent });
const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: "@" });
const txt = (v) => (v == null ? "" : typeof v === "object" ? String(v["#text"] ?? v["@href"] ?? "") : String(v));
const recent = (iso, hours) => Date.now() - Date.parse(iso) < hours * 3600_000;

/** Leesbare tekst uit een willekeurige nieuwspagina (de main- of article-tag, zonder menu's). */
export async function pageText(url) {
  const res = await fetch(url, { headers: UA(), signal: AbortSignal.timeout(20000) });
  if (!res.ok) return null;
  let h = await res.text();
  h = h.replace(/<(script|style|nav|header|footer|aside|form|noscript)[\s\S]*?<\/\1>/gi, " ");
  const pick = (tag) => { const i = h.search(new RegExp(`<${tag}[\\s>]`, "i")); const j = h.lastIndexOf(`</${tag}>`); return i >= 0 && j > i ? h.slice(i, j) : null; };
  const main = pick("article") || pick("main") || h;
  return stripHtml(main).slice(0, 9000);
}

/** Algemene RSS/Atom-bron. */
export function feedSource({ key, label, url, credit = null, org = null, prefilter = false, fullText = true, maxItems = 20 }) {
  return {
    key, label, prefilter,
    async fetchLatest({ isKnown = () => false, maxAgeHours = config.maxItemAgeHours } = {}) {
      const res = await fetch(url, { headers: UA(), signal: AbortSignal.timeout(20000) });
      if (!res.ok) throw new Error(`${key} ${res.status}`);
      const x = parser.parse(await res.text());
      let items = x?.rss?.channel?.item || x?.feed?.entry || [];
      if (!Array.isArray(items)) items = [items];
      const out = [];
      for (const it of items.slice(0, maxItems)) {
        const link = txt(it.link?.["@href"] ? it.link : it.link) || txt(it.guid);
        const published = new Date(txt(it.pubDate || it.published || it.updated || it["dc:date"]) || Date.now());
        const item = {
          source: key, source_uid: txt(it.guid) || link, url: link, title: stripHtml(txt(it.title)),
          text: stripHtml(txt(it.description || it.summary || it.content)), area: null, lat: null, lon: null,
          published_at: (isNaN(published) ? new Date() : published).toISOString(), credit, org: org || label,
        };
        if (!item.title || isKnown(item) || !recent(item.published_at, maxAgeHours)) continue;
        if (fullText && link) { try { const t = await pageText(link); if (t && t.length > item.text.length) item.text = t; } catch { /* samenvatting is genoeg */ } await sleep(300); }
        out.push(item);
      }
      return out;
    },
  };
}

export const cbs = feedSource({ key: "cbs", label: "CBS", url: "https://www.cbs.nl/nl-nl/rss-feeds/alle-nieuwsberichten", credit: "het CBS", prefilter: true });
export const rivm = feedSource({ key: "rivm", label: "RIVM", url: "https://www.rivm.nl/nieuws/rss.xml", credit: "het RIVM", prefilter: true });
export const eu = feedSource({ key: "eu", label: "Europese Commissie", url: "https://ec.europa.eu/commission/presscorner/api/rss?language=nl", credit: "de Europese Commissie", prefilter: true });
export const europarl = feedSource({ key: "europarl", label: "Europees Parlement", url: "https://www.europarl.europa.eu/rss/doc/press-releases/nl.xml", credit: "het Europees Parlement", prefilter: true });

// ---------- Rechtspraak: strafzaken (open data; uitspraken hebben geen auteursrecht) ----------
export const rechtspraak = {
  key: "rechtspraak", label: "Rechtspraak", prefilter: true,
  async fetchLatest({ isKnown = () => false, maxAgeHours = 72 } = {}) {
    // Nieuwste uitspraken; strafzaken herkennen we aan het parketnummer (bv. 21-000037-22 of 08/123456-25)
    const url = "https://data.rechtspraak.nl/uitspraken/zoeken?type=Uitspraak&max=200&sort=DESC";
    const res = await fetch(url, { headers: UA(), signal: AbortSignal.timeout(20000) });
    if (!res.ok) throw new Error(`rechtspraak ${res.status}`);
    const x = parser.parse(await res.text());
    let entries = x?.feed?.entry || [];
    if (!Array.isArray(entries)) entries = [entries];
    const out = [];
    let fetched = 0;
    for (const e of entries) {
      if (fetched >= 15) break;
      if (!/\b\d{2}[\/-]\d{6}-\d{2}\b/.test(txt(e.title))) continue; // geen strafzaak
      const ecli = txt(e.id);
      const published = new Date(txt(e.updated) || Date.now()).toISOString();
      const item = { source: "rechtspraak", source_uid: ecli, url: `https://uitspraken.rechtspraak.nl/details?id=${encodeURIComponent(ecli)}`, title: stripHtml(txt(e.title)), text: stripHtml(txt(e.summary)), area: null, lat: null, lon: null, published_at: published, org: "Rechtspraak" };
      if (!ecli || isKnown(item) || !recent(published, maxAgeHours)) continue;
      fetched++;
      // Volledige uitspraak (eerste deel) voor de feiten
      try {
        const c = await fetch(`https://data.rechtspraak.nl/uitspraken/content?id=${encodeURIComponent(ecli)}`, { headers: UA(), signal: AbortSignal.timeout(20000) });
        if (c.ok) {
          const raw = (await c.text()).replace(/<rdf:RDF[\s\S]*?<\/rdf:RDF>/gi, " ");
          const summary = stripHtml((/<inhoudsindicatie[^>]*>([\s\S]*?)<\/inhoudsindicatie>/.exec(raw) || [])[1] || "");
          const body = stripHtml((/<uitspraak[^>]*>([\s\S]*)<\/uitspraak>/.exec(raw) || [])[1] || raw.replace(/<\?xml[^>]*>/, ""));
          item.text = `${summary ? `Samenvatting van de rechtbank: ${summary}\n\n` : ""}${body.slice(0, 8000)}`;
        }
      } catch { /* samenvatting is genoeg */ }
      const court = /,\s*(Rechtbank [^,]+|Gerechtshof [^,]+|Hoge Raad)/.exec(item.title)?.[1];
      if (court) item.org = court;
      if (item.text.length < 200) continue;
      out.push(item);
      await sleep(300);
    }
    return out;
  },
};

// ---------- KNMI: aardbevingen in Nederland (open data, CC BY 4.0) ----------
export const aardbeving = {
  key: "aardbeving", label: "KNMI-aardbevingen",
  async fetchLatest({ isKnown = () => false } = {}) {
    const start = new Date(Date.now() - 2 * 86400_000).toISOString().slice(0, 19);
    const url = `https://rdsa.knmi.nl/fdsnws/event/1/query?format=text&starttime=${start}&minmagnitude=2.0&minlatitude=50.7&maxlatitude=53.7&minlongitude=3.3&maxlongitude=7.3`;
    const res = await fetch(url, { headers: UA(), signal: AbortSignal.timeout(20000) });
    if (res.status === 204) return [];
    if (!res.ok) throw new Error(`aardbeving ${res.status}`);
    const out = [];
    for (const line of (await res.text()).split("\n")) {
      if (!line || line.startsWith("#")) continue;
      const [id, time, lat, lon, depth, , , , , , mag, , place, type] = line.split("|");
      const m = Number(mag);
      if (!id || !(m >= 2.0)) continue;
      const item = {
        source: "aardbeving", source_uid: id, url: null,
        title: `Aardbeving met een kracht van ${m.toFixed(1).replace(".", ",")}${place ? ` bij ${place}` : ""}`,
        text: `Het KNMI heeft een ${type === "induced or triggered event" ? "(door gaswinning veroorzaakte) " : ""}aardbeving geregistreerd.\nTijd: ${new Date(time + "Z").toLocaleString("nl-NL", { timeZone: "Europe/Amsterdam" })}\nKracht (magnitude): ${m.toFixed(1)}\nDiepte: ${Number(depth).toFixed(1)} km\nPlaats: ${place || "onbekend"}\nBevingen vanaf kracht 2,0 kunnen mensen voelen; vanaf ongeveer 2,5 kan er schade aan huizen ontstaan.`,
        area: place || null, lat: Number(lat), lon: Number(lon), published_at: new Date(time + "Z").toISOString(), credit: "het KNMI", org: "KNMI",
      };
      if (!isKnown(item)) out.push(item);
    }
    return out;
  },
};

// ---------- NL-Alert: waarschuwingen van de overheid ----------
export const nlalert = {
  key: "nlalert", label: "NL-Alert",
  async fetchLatest({ isKnown = () => false } = {}) {
    const res = await fetch("https://api.public-warning.app/api/v1/providers/nl-alert/alerts", { headers: UA(), signal: AbortSignal.timeout(20000) });
    if (!res.ok) throw new Error(`nlalert ${res.status}`);
    const out = [];
    for (const a of (await res.json()).data || []) {
      if (!a.id || !a.message || !recent(a.start_at, 12)) continue;
      const nl = String(a.message).split("***")[0].replace(/\s*\/\s*\/\s*$/, "").trim();
      // Midden van het gebied, om de plaats te vinden
      const pts = String(a.area?.[0] || "").split(" ").map((p) => p.split(",").map(Number)).filter((p) => p.length === 2 && !isNaN(p[0]));
      const lat = pts.length ? pts.reduce((s, p) => s + p[0], 0) / pts.length : null;
      const lon = pts.length ? pts.reduce((s, p) => s + p[1], 0) / pts.length : null;
      const item = { source: "nlalert", source_uid: a.id, url: null, title: `NL-Alert: ${nl.slice(0, 90)}`, text: `NL-Alert (waarschuwing van de overheid via je telefoon), verstuurd ${new Date(a.start_at).toLocaleString("nl-NL", { timeZone: "Europe/Amsterdam" })}:\n\n${nl}`, area: null, lat, lon, published_at: a.start_at, org: "NL-Alert" };
      if (!isKnown(item)) out.push(item);
    }
    return out;
  },
};

// ---------- NS: storingen (officiële API, gratis sleutel via apiportal.ns.nl) ----------
export const ns = {
  key: "ns", label: "NS-storingen",
  async fetchLatest({ isKnown = () => false } = {}) {
    const key = process.env.NS_API_KEY;
    if (!key) return [];
    const res = await fetch("https://gateway.apiportal.ns.nl/reisinformatie-api/api/v3/disruptions?isActive=true", { headers: { ...UA(), "Ocp-Apim-Subscription-Key": key }, signal: AbortSignal.timeout(20000) });
    if (!res.ok) throw new Error(`ns ${res.status}`);
    const data = await res.json();
    const list = Array.isArray(data) ? data : data.payload || [];
    const out = [];
    for (const d of list) {
      if (!d?.id || !/DISRUPTION|CALAMITY/i.test(d.type || "")) continue;
      const span = (d.timespans || [])[0] || {};
      const parts = [
        d.title && `Traject: ${d.title}`,
        span.situation?.label && `Situatie: ${span.situation.label}`,
        span.cause?.label && `Oorzaak: ${span.cause.label}`,
        span.additionalTravelTime?.label && `Extra reistijd: ${span.additionalTravelTime.label}`,
        d.expectedDuration?.description && `Verwachte duur: ${d.expectedDuration.description}`,
        (span.advices || []).length && `Advies: ${span.advices.join(" ")}`,
        d.start && `Begonnen: ${new Date(d.start).toLocaleString("nl-NL", { timeZone: "Europe/Amsterdam" })}`,
      ].filter(Boolean);
      const item = { source: "ns", source_uid: String(d.id), url: null, title: `${d.type === "CALAMITY" ? "Grote verstoring" : "Treinstoring"}: ${d.title || "onbekend traject"}`, text: parts.join("\n"), area: null, lat: null, lon: null, published_at: new Date(d.start || Date.now()).toISOString(), org: "NS" };
      if (!isKnown(item)) out.push(item);
    }
    return out;
  },
};

// ---------- Tweede Kamer: aangenomen moties en wetten (open data) ----------
export const tweedekamer = {
  key: "tweedekamer", label: "Tweede Kamer", prefilter: true,
  async fetchLatest({ isKnown = () => false } = {}) {
    const since = new Date(Date.now() - 2 * 86400_000).toISOString().slice(0, 19) + "Z";
    const url = "https://gegevensmagazijn.tweedekamer.nl/OData/v4/2.0/Besluit?$filter=" + encodeURIComponent(`Verwijderd eq false and StemmingsSoort ne null and GewijzigdOp ge ${since}`)
      + "&$expand=" + encodeURIComponent("Zaak($select=Titel,Onderwerp,Soort,Nummer)") + "&$select=Id,BesluitTekst,StemmingsSoort,GewijzigdOp&$top=250&$orderby=GewijzigdOp%20desc";
    const res = await fetch(url, { headers: UA(), signal: AbortSignal.timeout(30000) });
    if (!res.ok) throw new Error(`tweedekamer ${res.status}`);
    const out = [];
    for (const b of (await res.json()).value || []) {
      if (!/^Aangenomen/i.test(b.BesluitTekst || "")) continue;
      const z = (b.Zaak || [])[0];
      if (!z || !/Motie|Wetsvoorstel|Amendement/i.test(z.Soort || "")) continue;
      const item = {
        source: "tweedekamer", source_uid: b.Id, url: `https://www.tweedekamer.nl/kamerstukken/detail?id=${encodeURIComponent(z.Nummer || "")}`,
        title: `Tweede Kamer neemt ${z.Soort.toLowerCase()} aan: ${stripHtml(z.Onderwerp || z.Titel).slice(0, 160)}`,
        text: `De Tweede Kamer heeft ${z.Soort.toLowerCase()} ${z.Nummer || ""} aangenomen (${b.StemmingsSoort?.toLowerCase() || "stemming"}).\nOnderwerp: ${stripHtml(z.Onderwerp || "")}\nOver: ${stripHtml(z.Titel || "")}\nBesluit: ${b.BesluitTekst}`,
        area: null, lat: null, lon: null, published_at: new Date(b.GewijzigdOp).toISOString(), org: "Tweede Kamer",
      };
      if (!isKnown(item)) out.push(item);
    }
    return out;
  },
};
