// Alle provincies, gemeenten en woonplaatsen van Nederland + koppelen van nieuws aan plaatsen.
import fs from "node:fs";
import path from "node:path";
import { ROOT, config } from "./config.js";
import { slugify, haversineKm } from "./util.js";

const data = JSON.parse(fs.readFileSync(path.join(ROOT, "data", "places.json"), "utf8"));
export const NL_MAP = JSON.parse(fs.readFileSync(path.join(ROOT, "data", "nl-map.json"), "utf8"));

export const places = data.places;
export const byId = new Map(places.map((p) => [p.id, p]));
export const bySlug = new Map(places.map((p) => [p.slug, p]));
export const aliases = data.aliases;
const merged = data.merged; // woonplaats-id → gemeente-id

export const provinces = places.filter((p) => p.type === "provincie").sort((a, b) => a.name.localeCompare(b.name, "nl"));
export const gemeenten = places.filter((p) => p.type === "gemeente");
export const woonplaatsen = places.filter((p) => p.type === "woonplaats");
export const woonplaatsTotal = woonplaatsen.length + Object.keys(data.merged).length;

/** Deze plaats en alles eronder (voor "112 in de buurt"). */
export function slugsUnder(p) {
  const out = new Set([p.slug]);
  const gems = p.type === "provincie" ? gemeenten.filter((g) => g.provinceId === p.id) : p.type === "gemeente" ? [p] : [];
  for (const g of gems) { out.add(g.slug); for (const w of woonplaatsen) if (w.gemeenteId === g.id && w.slug) out.add(w.slug); }
  return [...out].filter(Boolean);
}

export function gemeentenOf(provinceId) {
  return gemeenten.filter((g) => g.provinceId === provinceId).sort((a, b) => a.name.localeCompare(b.name, "nl"));
}
export function woonplaatsenOf(gemeenteId) {
  return woonplaatsen.filter((w) => w.gemeenteId === gemeenteId).sort((a, b) => a.name.localeCompare(b.name, "nl"));
}
export function parentsOf(p) {
  const out = [];
  if (p.type === "woonplaats") {
    const g = byId.get(p.gemeenteId);
    if (g) out.push(byId.get(g.provinceId), g);
  } else if (p.type === "gemeente") out.push(byId.get(p.provinceId));
  return out.filter(Boolean);
}

/** Alle plaats-id's waarop een artikel over deze plek moet verschijnen (plek + gemeente + provincie). */
export function expand(placeId) {
  const p = byId.get(merged[placeId] || placeId);
  if (!p) return [];
  return [p.id, ...parentsOf(p).map((x) => x.id)];
}

export function nearby(p, n = 8) {
  if (p.lat == null) return [];
  const pool = p.type === "provincie" ? provinces : p.type === "gemeente" ? gemeenten : woonplaatsen.concat(gemeenten);
  return pool
    .filter((x) => x.id !== p.id && x.lat != null)
    .map((x) => [x, haversineKm(p, x)])
    .sort((a, b) => a[1] - b[1])
    .slice(0, n)
    .map(([x]) => x);
}

// ---------- Namen herkennen ----------
// Namen die ook gewone woorden zijn: alleen gebruiken als de AI ze expliciet als plaats noemt.
const AMBIGUOUS = new Set(["nederland", "holland", "europa", "best", "born", "ee", "een", "echt", "lent", "nes", "goor", "heel", "hall", "haren", "elst", "epe", "mill",
  "wijk", "oost", "west", "noord", "zuid", "beek", "bunde", "doorn", "dongen", "kerk", "loo", "meer", "mijl", "rijs", "stad", "tuk", "ulft", "venhuizen", "vries", "weert", "wouw", "hoek", "laren", "putten", "baarn", "zelhem", "kamp", "molen", "plaats", "strand", "brug", "dijk", "veen", "horn", "ens"]);

/** Is deze plaatsnaam ook een gewoon woord (of dubbelzinnig)? */
export const isAmbiguous = (name) => AMBIGUOUS.has(slugify(String(name || "").replace(/\s*\(.*\)$/, "")));

const nameIndex = new Map(); // genormaliseerde naam → [place]
function addName(name, p) {
  const k = slugify(name);
  if (!k) return;
  const arr = nameIndex.get(k) || [];
  if (!arr.includes(p)) arr.push(p);
  nameIndex.set(k, arr);
}
for (const p of places) {
  addName(p.name, p);
  if (p.official) addName(p.official, p);
  addName(p.name.replace(/\s*\(.*\)$/, ""), p);
}
for (const [wid, gid] of Object.entries(merged)) {
  const g = byId.get(gid);
  if (g) addName(g.name, g);
}
addName("Den Haag", bySlug.get("den-haag"));
addName("Den Bosch", bySlug.get("den-bosch"));
addName("Friesland", bySlug.get("friesland"));
addName("Fryslân", bySlug.get("friesland"));

/**
 * Zoekt de beste plaats bij een naam. Bij dubbele namen (Hengelo, Bergen) kiest hij
 * de plek die het dichtst bij de hint-coördinaten ligt, of anders de gemeente.
 */
export function resolveName(name, hint = null) {
  const cands = nameIndex.get(slugify(name));
  if (!cands?.length) return null;
  if (cands.length === 1) return cands[0];
  if (hint?.lat != null) {
    return cands.filter((c) => c.lat != null).sort((a, b) => haversineKm(hint, a) - haversineKm(hint, b))[0] || cands[0];
  }
  if (hint?.provinceId) {
    const inProv = cands.filter((c) => (c.provinceId || byId.get(c.gemeenteId)?.provinceId) === hint.provinceId || c.id === hint.provinceId);
    if (inProv.length === 1) return inProv[0];
  }
  const order = { gemeente: 0, provincie: 1, woonplaats: 2 };
  return [...cands].sort((a, b) => order[a.type] - order[b.type])[0];
}

/** Plaatsnamen in een tekst vinden (alleen hoofdletterwoorden, en geen dubbelzinnige woorden). */
export function findInText(text) {
  const found = [];
  const words = String(text || "").match(/\b[A-Z'][\p{L}'’.-]+(?:[ -](?:aan|op|bij|de|den|het|in|en|[A-Z][\p{L}'’.-]+))*/gu) || [];
  for (const w of words) {
    const parts = w.split(/\s+/);
    let i = 0;
    while (i < parts.length) {
      let hit = 0;
      if (/^[A-Z']/.test(parts[i])) {
        // Probeer langste combinatie eerst ("Bergen op Zoom" vóór "Bergen")
        for (let len = parts.length - i; len >= 1; len--) {
          const cand = parts.slice(i, i + len).join(" ").replace(/[.]$/, "");
          const k = slugify(cand);
          if (AMBIGUOUS.has(k) || !/[A-Z']/.test(parts[i + len - 1][0])) continue;
          if (nameIndex.has(k)) { found.push(cand); hit = len; break; }
        }
      }
      i += hit || 1;
    }
  }
  return [...new Set(found)];
}

// ---------- Coördinaten → woonplaats (PDOK, met offline terugval) ----------
const geoCache = new Map();
export async function reverseGeocode(lat, lon) {
  const key = `${lat.toFixed(4)},${lon.toFixed(4)}`;
  if (geoCache.has(key)) return geoCache.get(key);
  let place = null;
  try {
    const url = `https://api.pdok.nl/bzk/locatieserver/search/v3_1/reverse?lat=${lat}&lon=${lon}&type=woonplaats&rows=1&fl=identificatie,woonplaatsnaam`;
    const res = await fetch(url, { headers: { "user-agent": config.userAgent }, signal: AbortSignal.timeout(8000) });
    if (res.ok) {
      const doc = (await res.json()).response?.docs?.[0];
      if (doc) {
        const id = `w${doc.identificatie}`;
        place = byId.get(merged[id] || id) || null;
      }
    }
  } catch { /* offline terugval hieronder */ }
  if (!place) {
    const pt = { lat, lon };
    place = woonplaatsen.concat(gemeenten).filter((p) => p.lat != null).sort((a, b) => haversineKm(pt, a) - haversineKm(pt, b))[0] || null;
    if (place && haversineKm(pt, place) > 15) place = null;
  }
  geoCache.set(key, place);
  if (geoCache.size > 5000) geoCache.clear();
  return place;
}

/** Een alias (oude naam / dubbele naam) omzetten naar een pagina of keuzelijst. */
export function resolveSlug(slug) {
  const p = bySlug.get(slug);
  if (p) return { place: p };
  const a = aliases[slug];
  if (a?.slug) return { redirect: a.slug };
  if (a?.choose) return { choose: a.choose.map((id) => byId.get(id)).filter(Boolean) };
  return null;
}

export function label(p) {
  if (!p) return "";
  if (p.type === "provincie") return `provincie ${p.name}`;
  if (p.type === "gemeente") return `gemeente ${p.name}`;
  const g = byId.get(p.gemeenteId);
  return g ? `${p.name} (gemeente ${g.name})` : p.name;
}

/** Compacte lijst voor de zoekbalk "Jouw plek". */
export function searchIndex() {
  return places.map((p) => {
    const parent = p.type === "woonplaats" ? byId.get(p.gemeenteId)?.name : p.type === "gemeente" ? byId.get(p.provinceId)?.name : "provincie";
    return [p.name, p.slug, p.type[0], parent || ""];
  });
}
