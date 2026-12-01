// Bouwt data/places.json en data/nl-map.json uit de open PDOK Locatieserver (BAG + Bestuurlijke Grenzen).
// Draai opnieuw als er gemeentelijke herindelingen zijn:  npm run build:places
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { slugify } from "../src/util.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const OUT_DIR = path.join(here, "..", "data");
const BASE = "https://api.pdok.nl/bzk/locatieserver/search/v3_1/free";

async function fetchAll(type, fl) {
  const docs = [];
  for (let start = 0; ; start += 100) {
    const url = `${BASE}?q=*&fq=type:${type}&rows=100&start=${start}&fl=${fl}`;
    const res = await fetch(url);
    if (!res.ok) throw new Error(`PDOK ${type} ${res.status}`);
    const json = await res.json();
    docs.push(...json.response.docs);
    if (start + 100 >= json.response.numFound) break;
  }
  return docs;
}

function parsePoint(wkt) {
  const m = /POINT\(([-\d.]+) ([-\d.]+)\)/.exec(wkt || "");
  return m ? { lon: +(+m[1]).toFixed(5), lat: +(+m[2]).toFixed(5) } : null;
}

// Namen zoals jongeren ze gebruiken, in plaats van de officiële.
const DISPLAY = {
  "'s-Gravenhage": "Den Haag",
  "'s-Hertogenbosch": "Den Bosch",
  "Fryslân": "Friesland",
  "Hengelo (O)": "Hengelo",
};
const EXTRA_ALIASES = {
  "s-gravenhage": "den-haag",
  "s-hertogenbosch": "den-bosch",
  "fryslan": "friesland",
  "hertogenbosch": "den-bosch",
  "the-hague": "den-haag",
};

const PROVINCE_ABBR = {
  Groningen: "GR", Friesland: "FR", Drenthe: "DR", Overijssel: "OV", Flevoland: "FL", Gelderland: "GLD",
  Utrecht: "UT", "Noord-Holland": "NH", "Zuid-Holland": "ZH", Zeeland: "ZL", "Noord-Brabant": "NB", Limburg: "LB",
};

// ---------- kaart: versimpelde provinciegrenzen als SVG-paden ----------
function parseMultiPolygon(wkt) {
  const body = wkt.replace(/^MULTIPOLYGON\s*\(\(\(/, "").replace(/\)\)\)\s*$/, "");
  return body.split(/\)\)\s*,\s*\(\(/).map((poly) =>
    poly.split(/\)\s*,\s*\(/).map((ring) =>
      ring.split(",").map((pt) => pt.trim().split(/\s+/).map(Number)),
    ),
  );
}
function simplify(points, tol) {
  if (points.length < 4) return points;
  const sqTol = tol * tol;
  const keep = new Uint8Array(points.length);
  keep[0] = keep[points.length - 1] = 1;
  const stack = [[0, points.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    let maxD = 0, idx = -1;
    const [ax, ay] = points[a], [bx, by] = points[b];
    const dx = bx - ax, dy = by - ay, len = dx * dx + dy * dy;
    for (let i = a + 1; i < b; i++) {
      const [px, py] = points[i];
      let t = len ? ((px - ax) * dx + (py - ay) * dy) / len : 0;
      t = Math.max(0, Math.min(1, t));
      const ex = ax + t * dx - px, ey = ay + t * dy - py;
      const d = ex * ex + ey * ey;
      if (d > maxD) { maxD = d; idx = i; }
    }
    if (maxD > sqTol && idx > 0) { keep[idx] = 1; stack.push([a, idx], [idx, b]); }
  }
  return points.filter((_, i) => keep[i]);
}
// Equirectangulaire projectie, gecorrigeerd voor 52° NB, geschaald naar een viewBox van 600 breed.
const LON0 = 3.3, LAT0 = 53.56, KX = Math.cos((52.2 * Math.PI) / 180);
const project = ([lon, lat]) => [(lon - LON0) * KX * 160, (LAT0 - lat) * 160];

// Landgrenzen zonder water (CBS gebiedsindelingen, gegeneraliseerd), zodat IJsselmeer en Waddenzee zichtbaar zijn.
async function landShapes() {
  for (const y of [new Date().getFullYear(), new Date().getFullYear() - 1, 2025, 2024]) {
    try {
      const url = `https://service.pdok.nl/cbs/gebiedsindelingen/${y}/wfs/v1_0?service=WFS&version=2.0.0&request=GetFeature&typeNames=gebiedsindelingen:provincie_gegeneraliseerd&outputFormat=application/json&srsName=EPSG:4326`;
      const res = await fetch(url);
      if (!res.ok) continue;
      const json = await res.json();
      if (json.features?.length === 12) return new Map(json.features.map((f) => [f.properties.statcode, f.geometry]));
    } catch { /* volgend jaar proberen */ }
  }
  return null;
}

async function buildMap(provinces) {
  const out = [];
  const land = await landShapes();
  for (const p of provinces) {
    let polys = null;
    const geom = land?.get(p.code);
    if (geom) {
      polys = geom.type === "Polygon" ? [geom.coordinates] : geom.coordinates;
    } else {
      const url = `${BASE}?q=*&fq=type:provincie&fq=identificatie:${p.code}&rows=1&fl=geometrie_ll`;
      const json = await (await fetch(url)).json();
      const wkt = json.response.docs[0]?.geometrie_ll;
      if (!wkt) continue;
      polys = parseMultiPolygon(wkt);
    }
    let d = "";
    for (const poly of polys) {
      const outer = poly[0];
      const pts = simplify(outer.map(project), 0.9);
      if (pts.length < 4) continue;
      // Kleine eilandjes weglaten
      const xs = pts.map((q) => q[0]), ys = pts.map((q) => q[1]);
      if (Math.max(...xs) - Math.min(...xs) < 3 && Math.max(...ys) - Math.min(...ys) < 3) continue;
      d += "M" + pts.map((q) => `${q[0].toFixed(1)},${q[1].toFixed(1)}`).join("L") + "Z";
    }
    out.push({ slug: p.slug, name: p.name, d });
  }
  // Alles netjes in een viewBox zetten met een kleine marge
  const nums = out.flatMap((o) => [...o.d.matchAll(/(-?[\d.]+),(-?[\d.]+)/g)].map((m) => [+m[1], +m[2]]));
  const minX = Math.min(...nums.map((n) => n[0])), minY = Math.min(...nums.map((n) => n[1]));
  const maxX = Math.max(...nums.map((n) => n[0])), maxY = Math.max(...nums.map((n) => n[1]));
  const pad = 6;
  for (const o of out) o.d = o.d.replace(/(-?[\d.]+),(-?[\d.]+)/g, (_, x, y) => `${(+x - minX + pad).toFixed(1)},${(+y - minY + pad).toFixed(1)}`);
  return { viewBox: `0 0 ${Math.ceil(maxX - minX + pad * 2)} ${Math.ceil(maxY - minY + pad * 2)}`, provinces: out };
}

async function main() {
  console.log("Provincies ophalen…");
  const provDocs = await fetchAll("provincie", "identificatie,provincienaam,centroide_ll");
  console.log("Gemeenten ophalen…");
  const gemDocs = await fetchAll("gemeente", "identificatie,gemeentenaam,provincienaam,provinciecode,centroide_ll");
  console.log("Woonplaatsen ophalen…");
  const wpDocs = await fetchAll("woonplaats", "identificatie,woonplaatsnaam,gemeentenaam,gemeentecode,provincienaam,centroide_ll");
  console.log(`→ ${provDocs.length} provincies, ${gemDocs.length} gemeenten, ${wpDocs.length} woonplaatsen`);

  const used = new Map(); // slug -> place id
  const places = [];
  const aliases = {};

  // 1) Gemeenten (namen zijn landelijk uniek, bv. "Bergen (NH)")
  const gemeenten = gemDocs.map((g) => {
    const official = g.gemeentenaam;
    const name = DISPLAY[official] || official;
    return {
      id: `g${g.identificatie}`, type: "gemeente", code: g.identificatie, name, official,
      province: DISPLAY[g.provincienaam] || g.provincienaam, ...parsePoint(g.centroide_ll),
    };
  });
  for (const g of gemeenten) {
    g.slug = slugify(g.name.replace(/\s*\((NH|L|LB|Z|ZH|GLD|NB)\)\s*$/i, (_, a) => ` ${a}`));
    used.set(g.slug, g.id);
    places.push(g);
  }

  // 2) Provincies (bij botsing met een stad, bv. Utrecht/Groningen: "provincie-utrecht")
  const provinces = provDocs.map((p) => {
    const name = DISPLAY[p.provincienaam] || p.provincienaam;
    let slug = slugify(name);
    if (used.has(slug)) slug = `provincie-${slug}`;
    used.set(slug, `p${p.identificatie}`);
    return { id: `p${p.identificatie}`, type: "provincie", code: p.identificatie, name, slug, abbr: PROVINCE_ABBR[name] || "", ...parsePoint(p.centroide_ll) };
  });
  places.push(...provinces);
  const provBySlugName = new Map(provinces.map((p) => [p.name, p]));
  for (const g of gemeenten) g.provinceId = provBySlugName.get(g.province)?.id;
  const gemByCode = new Map(gemeenten.map((g) => [g.code, g]));

  // 3) Woonplaatsen
  const norm = (s) => slugify(s);
  const wps = wpDocs.map((w) => {
    const gem = gemByCode.get(w.gemeentecode);
    const name = DISPLAY[w.woonplaatsnaam] || w.woonplaatsnaam;
    return {
      id: `w${w.identificatie}`, type: "woonplaats", code: w.identificatie, name, official: w.woonplaatsnaam,
      gemeenteId: gem?.id, provinceId: gem?.provinceId, ...parsePoint(w.centroide_ll),
    };
  });
  // Woonplaats met dezelfde naam als de eigen gemeente → valt samen met de gemeentepagina
  const merged = {};
  const rest = [];
  for (const w of wps) {
    const gem = places.find((p) => p.id === w.gemeenteId);
    if (gem && norm(gem.name.replace(/\s*\(.*\)$/, "")) === norm(w.name)) {
      merged[w.id] = gem.id;
      gem.mainWoonplaats = w.id;
    } else rest.push(w);
  }
  // Tel basis-slugs om dubbele namen te vinden
  const count = new Map();
  for (const w of rest) count.set(norm(w.name), (count.get(norm(w.name)) || 0) + 1);
  const disambig = {};
  for (const w of rest) {
    const base = norm(w.name);
    const gem = places.find((p) => p.id === w.gemeenteId);
    let slug = base;
    if (count.get(base) > 1 || used.has(base)) {
      slug = `${base}-${norm(gem?.name || "nl")}`;
      if (!used.has(base)) (disambig[base] ||= []).push(w.id);
    }
    let n = 2;
    while (used.has(slug)) slug = `${slug}-${n++}`;
    w.slug = slug;
    used.set(slug, w.id);
    places.push(w);
  }
  for (const [base, ids] of Object.entries(disambig)) {
    if (!used.has(base)) aliases[base] = { choose: ids };
  }
  // Gemeenten met dezelfde naam (Bergen NH / Bergen L) → keuzepagina
  const gemBase = new Map();
  for (const g of gemeenten) {
    const b = slugify(g.name.replace(/\s*\(.*\)$/, ""));
    if (b !== g.slug) (gemBase.get(b) || gemBase.set(b, []).get(b)).push(g.id);
  }
  for (const [b, ids] of gemBase) if (!used.has(b)) aliases[b] = { choose: [...ids, ...(aliases[b]?.choose || [])] };
  for (const [from, to] of Object.entries(EXTRA_ALIASES)) {
    if (!used.has(from) && used.has(to)) aliases[from] = { slug: to };
  }
  for (const g of gemeenten) {
    const officialSlug = slugify(g.official);
    if (officialSlug !== g.slug && !used.has(officialSlug) && !aliases[officialSlug]) aliases[officialSlug] = { slug: g.slug };
  }

  const out = {
    generated: new Date().toISOString(),
    source: "PDOK Locatieserver (BAG, Bestuurlijke Grenzen) - CC0",
    places,
    merged, // woonplaats-id -> gemeente-id
    aliases,
  };
  fs.mkdirSync(OUT_DIR, { recursive: true });
  fs.writeFileSync(path.join(OUT_DIR, "places.json"), JSON.stringify(out));
  console.log(`places.json: ${places.length} pagina's, ${Object.keys(merged).length} samengevoegd, ${Object.keys(aliases).length} aliassen`);

  console.log("Kaart maken…");
  const map = await buildMap(provinces);
  fs.writeFileSync(path.join(OUT_DIR, "nl-map.json"), JSON.stringify(map));
  console.log(`nl-map.json: ${map.provinces.length} provincies, ${JSON.stringify(map).length} bytes`);
}

main().catch((e) => { console.error(e); process.exit(1); });
