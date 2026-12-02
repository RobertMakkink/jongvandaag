// Rechtenvrije foto's zoeken en lokaal opslaan.
//  - Eerst Nederlandse foto's van Wikimedia Commons: van de plek zelf (bv. station Lelystad) of van het
//    onderwerp in Nederland (Nederlandse politieauto's, NS-treinen, het Binnenhof...).
//    Licenties: CC0 / publiek domein, of CC BY / CC BY-SA. Bij die laatste twee moet de naam van de
//    fotograaf erbij; die staat klein onder de foto (image_credit). Dat is geen nieuwsbron.
//  - Daarna (vooral voor buitenland en tech) stockfoto's: Pexels en Pixabay (met sleutel), Openverse (CC0).
// Herkomst en licentie worden intern bewaard (image_meta), voor het geval iemand vragen heeft.
// Zonder resultaat maakt de site zelf een kleurrijke cover.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { config } from "./config.js";
import { db } from "./db.js";
import { cat } from "./categories.js";
import sharp from "sharp";
import { esc, sleep } from "./util.js";
import { pickTopics, TOPICS, CATEGORY_TOPIC } from "./photo-topics.js";
import { choosePhotoSubject } from "./photo-ai.js";
import { isAmbiguous, byId, resolveName } from "./places.js";

const UA = { "user-agent": config.userAgent };

// Wanneer is een foto voor het laatst gebruikt? (null = nooit). Liever een foto die lang niet gebruikt is.
const lastUsed = (provider, id) =>
  db.prepare("SELECT used_at FROM used_photos WHERE provider = ? AND photo_id = ?").get(provider, String(id))?.used_at || null;
const markUsed = (provider, id) =>
  db.prepare("INSERT INTO used_photos(provider, photo_id, used_at) VALUES(?,?,datetime('now')) ON CONFLICT DO UPDATE SET used_at = excluded.used_at").run(provider, String(id));

// Zoekresultaten 14 dagen onthouden: dezelfde zoekterm komt vaak terug ("police car night"),
// en zo belasten we de gratis fotodiensten niet onnodig.
db.exec("CREATE TABLE IF NOT EXISTS photo_cache (provider TEXT, query TEXT, results TEXT, fetched_at TEXT, PRIMARY KEY (provider, query))");
async function cached(provider, query, fn) {
  const row = db.prepare("SELECT results FROM photo_cache WHERE provider = ? AND query = ? AND fetched_at > datetime('now','-14 days')").get(provider, query);
  if (row) return JSON.parse(row.results);
  const results = await fn(query); // gooit een fout als de dienst niet antwoordt: dan niets onthouden
  db.prepare("INSERT INTO photo_cache(provider, query, results, fetched_at) VALUES(?,?,?,datetime('now')) ON CONFLICT DO UPDATE SET results = excluded.results, fetched_at = excluded.fetched_at")
    .run(provider, query, JSON.stringify(results));
  return results;
}

// Even pauzeren bij een dienst die "te veel verzoeken" (429) terugstuurt
const pausedUntil = new Map();
async function politeFetch(provider, url, opts = {}) {
  if ((pausedUntil.get(provider) || 0) > Date.now()) throw new Error(`${provider} even gepauzeerd`);
  const res = await fetch(url, { ...opts, signal: AbortSignal.timeout(20000) });
  if (res.status === 429) { pausedUntil.set(provider, Date.now() + 15 * 60_000); throw new Error(`${provider}: te veel verzoeken`); }
  if (!res.ok) throw new Error(`${provider}: ${res.status}`);
  return res;
}

// Geen herkenbare personen: een willekeurig gezicht naast een nieuwsbericht kan iemand ten onrechte ergens bij betrekken.
const PEOPLE = /\b(portrait|portret|selfie|face|faces|headshot|child|children|kid|kids|girl|girls|boy|boys|baby|man|men|woman|women|lady|guy|people|person|persons|human|humans|model|bride|groom|family|couple|smiling|smile|nude|naked|bikini|lingerie|visitors|students|crowd)\b/i;
const BAD = /\b(logo|icon|clipart|clip art|illustration|drawing|diagram|map|chart|screenshot|poster|text|sign language|meme|cartoon|vintage|antique|1[89]\d\d|old photo|black and white|monochrome|painting|artwork|engraving|lithograph|watercolou?r|fresco|sculpture|statue|museum|governor|president|senator|minister|mayor|official|officials|ceremony|visit|visits|meeting|conference|award|wikipedia|facebook|twitter|instagram|banner|krishna|jesus|god|caricature|satire|satirical|etching|print|prints|cartoon|comic|manuscript)\b/i;
const STOP = new Set(["the", "and", "with", "for", "night", "day", "dutch", "netherlands", "holland", "city", "street", "close", "view", "photo", "image"]);

function relevant(c, query) {
  const hay = `${c.title || ""} ${(c.tags || []).join(" ")}`.toLowerCase();
  const words = query.toLowerCase().split(/\s+/).filter((w) => w.length >= 3 && !STOP.has(w));
  if (!words.length) return true;
  // Minstens één echt zoekwoord moet in de titel of tags staan (ook als stam: "turbine" ~ "turbines")
  return words.some((w) => hay.includes(w.replace(/s$/, "")));
}

function acceptable(c, query) {
  const words = `${c.title || ""} ${(c.tags || []).join(" ")}`;
  if (PEOPLE.test(words) || BAD.test(words)) return false;
  if (!relevant(c, query)) return false;
  if (c.width && c.width < 900) return false;
  if (c.width && c.height) { const r = c.width / c.height; if (r < 1.25 || r > 2.4) return false; }
  return true;
}

async function pexels(query) {
  if (!config.pexelsKey) return [];
  const url = `https://api.pexels.com/v1/search?query=${encodeURIComponent(query)}&per_page=15&orientation=landscape`;
  const res = await politeFetch("pexels", url, { headers: { Authorization: config.pexelsKey } });
  const json = await res.json();
  return (json.photos || []).map((p) => ({
    provider: "pexels", id: p.id, url: p.src?.landscape || p.src?.large, title: p.alt, width: p.width, height: p.height,
    meta: `Pexels-licentie, foto #${p.id} door ${p.photographer} (${p.url})`,
  }));
}

async function pixabay(query) {
  if (!config.pixabayKey) return [];
  const url = `https://pixabay.com/api/?key=${encodeURIComponent(config.pixabayKey)}&q=${encodeURIComponent(query)}&image_type=photo&orientation=horizontal&safesearch=true&per_page=20&min_width=1200`;
  const res = await politeFetch("pixabay", url);
  const json = await res.json();
  return (json.hits || []).map((h) => ({
    provider: "pixabay", id: h.id, url: h.largeImageURL || h.webformatURL, title: h.tags, width: h.imageWidth, height: h.imageHeight,
    meta: `Pixabay-licentie, foto #${h.id} door ${h.user} (${h.pageURL})`,
  }));
}

// Openverse: zoekmachine voor open beelden. Alleen CC0 en Public Domain Mark.
// Eerst StockSnap (professionele stockfoto's, CC0), daarna alle bronnen (vooral Flickr).
const openverseStock = (q) => openverse(q, "&source=stocksnap");
async function openverse(query, extra = "") {
  const url = `https://api.openverse.org/v1/images/?q=${encodeURIComponent(query)}&license=cc0,pdm&category=photograph&aspect_ratio=wide&mature=false&page_size=20${extra}`;
  const res = await politeFetch("openverse", url, { headers: UA });
  const json = await res.json();
  return (json.results || []).map((r) => ({
    provider: "openverse", id: r.id, url: r.url, title: r.title, tags: (r.tags || []).map((t) => t.name), width: r.width, height: r.height,
    meta: `${String(r.license).toUpperCase()} via Openverse/${r.source}: ${r.title || ""} door ${r.creator || "onbekend"} (${r.foreign_landing_url})`,
  }));
}

// ---------- Wikimedia Commons ----------
// CC0 / publiek domein, of CC BY / CC BY-SA (naam fotograaf onder de foto). Geen GFDL-only of andere licenties.
const COMMONS_LICENSE = /^(cc0|cc-zero|public domain|pd|pdm|cc by(-sa)? [1-4]\.[05]( [a-z-]{2,6})?)$/i;
const strip = (h) => String(h || "").replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();
const shorten = (t, n = 60) => (t.length <= n ? t : t.slice(0, n).replace(/\s+\S*$/, "") + "…");

/** Korte omschrijving uit de bestandsnaam ("Houtribsluizen, Lelystad 07-03-2022 (actm.) 10" → "Houtribsluizen, Lelystad"). */
function altFrom(title) {
  const t = title.replace(/\(.*?\)/g, " ").replace(/\b(IMG|DSC|DSCN|DSCF|PXL|P)[_ -]?\d+\b/gi, " ").replace(/\S*\d{4,}\S*/g, " ").replace(/\b(IMG|DSC|DSCN|DSCF|PXL)\b/g, " ")
    .replace(/\b\d{1,4}[-.]\d{1,2}[-.]\d{1,4}( \d{1,2}[.:]\d{2}([.:]\d{2})?)?\b/g, " ").replace(/\b(RM)?\d+\b/g, " ")
    .replace(/[_]+/g, " ").replace(/\s+/g, " ").replace(/\s+([,.;:])/g, "$1").replace(/([,.;:])(?=[,.;:])/g, "").replace(/(\s*[-,.;:])+\s*$/g, "").replace(/^[\s,.;:-]+/, "").trim();
  return /\p{L}{3,}/u.test(t) && t.length <= 90 ? t : null;
}

/** Zoeken op Commons. key = "sortering::zoekopdracht". Alleen bruikbare, recente foto's (2008 of later). */
async function commonsSearch(key) {
  const i = key.indexOf("::");
  const sort = key.slice(0, i), search = key.slice(i + 2);
  const fields = "LicenseShortName|Artist|Attribution|AttributionRequired|DateTimeOriginal|DateTime|Categories|ImageDescription";
  const url = `https://commons.wikimedia.org/w/api.php?action=query&format=json&generator=search&gsrsearch=${encodeURIComponent(search + " filetype:bitmap")}&gsrnamespace=6&gsrlimit=50&gsrsort=${sort}&prop=imageinfo&iiprop=url|size|extmetadata&iiurlwidth=1280&iiextmetadatafilter=${encodeURIComponent(fields)}`;
  const res = await politeFetch("commons", url, { headers: UA });
  const json = await res.json().catch(() => null);
  if (!json || json.error) throw new Error(`commons: ${json?.error?.info || "geen antwoord"}`);
  return Object.values(json.query?.pages || {}).sort((a, b) => (a.index || 0) - (b.index || 0)).flatMap((p) => {
    const ii = p.imageinfo?.[0];
    const md = ii?.extmetadata || {};
    const lic = strip(md.LicenseShortName?.value);
    if (!ii || !COMMONS_LICENSE.test(lic) || !/\.jpe?g$/i.test(p.title)) return [];
    // Alleen echte, recente foto's (geen oude prenten, schilderijen of archieffoto's)
    const year = Number((/\b(19|20)\d\d\b/.exec(strip(md.DateTimeOriginal?.value)) || [])[0]);
    if (!year || year < 2008) return [];
    const title = p.title.replace(/^File:/, "").replace(/\.[a-z]+$/i, "");
    const cats = String(md.Categories?.value || "");
    const desc = strip(md.ImageDescription?.value).slice(0, 400);
    const needsCredit = /^cc by/i.test(lic) || String(md.AttributionRequired?.value) === "true";
    const attribution = strip(md.Attribution?.value);
    const author = shorten((attribution && attribution.length < 80 ? attribution : strip(md.Artist?.value) || "onbekende fotograaf")
      .replace(/\s*\(.*?\)/g, "").replace(/\s*[-–|]\s*(wikimedia commons|own work|eigen werk).*$/i, "").replace(/^(foto|photo)( is gemaakt)?( door| by)?:?\s*/i, "").replace(/^(.+) \1$/, "$1").replace(/^unknown author$/i, "onbekende fotograaf").trim() || "onbekende fotograaf", 48);
    return [{
      provider: "commons", id: p.pageid, url: ii.thumburl || ii.url, title, cats, desc,
      tags: [cats.replace(/\|/g, " "), desc], width: ii.width, height: ii.height,
      meta: `${lic} via Wikimedia Commons: ${p.title} door ${author} (${ii.descriptionurl})`,
      credit: needsCredit ? `${author}, ${lic}, via Wikimedia Commons` : null,
      creditUrl: needsCredit ? ii.descriptionurl : null,
      alt: altFrom(title),
    }];
  });
}
const wikimedia = (query) => commonsSearch(`relevance::${query}`);

// Geen herkenbare personen (ook in het Nederlands), en geen foto's van een echt ongeluk, een echte brand of
// een echte misdaad: zo'n foto bij een ander bericht zet lezers op het verkeerde been.
const PEOPLE_NL = /\b(mensen|kinderen|kind|jongen|jongens|meisje|meisjes|vrouw|vrouwen|heer|dame|portret|bezoekers|publiek|leerlingen|scholieren|agenten|agent|politieagent|politieagenten|brandweerman|brandweerlieden|officers?|firefighters?|soldiers?|militairen|demonstranten|passengers|reizigers|supporters|fans)\b/i;
const INCIDENT = /\b(brand (aan|in|bij|op|te)|uitslaande|ongeval|ongeluk|aanrijding|crash|crashed|collision|accident|wreck|wrak|steekpartij|schietpartij|shooting|stabbing|explosie|explosion|plofkraak|overval|robbery|moord|murder|liquidatie|arrest|arrestatie|aanhouding|demonstratie|demonstration|protest|protesters|rellen|riots?|slachtoffers?|victims?|uitvaart|funeral|herdenking|memorials?|begrafenis|crime scene|plaats delict|fire at|fire in|fire on|burning|burnt|burned|afgebrand|uitgebrand|damage|schade|incident|calamiteit|evacuat\w*|ontruim\w*)\b/i;
const BAD_COMMONS = new RegExp(BAD.source.replace("|1[89]\\d\\d", ""), "i"); // bouwjaren in categorieën zijn geen probleem
const BAD_NL = /(\w*museum\w*|\bsigns?\b|\bbord(je|en)?\b|\bsticker|\bgraffiti\b|\badvert\w*|\breclame\w*|\bcellar\b|\bkelder\b|\binteri(or|eur)\b|\bceiling\b|\bplafond\b|\btoilet\w*|\bdetail\b|\bdestroyed\b|\bverwoest\w*|\bomgewaaid\w*|\bstormschade\b|\bfallen tree|\bcourtesy call\b|\bwreath\b|\bkrans\w*|\btentoonstelling\b|\bexhibition\b|\bmodel train|\bmodelspoor\w*|\bminiature\b|\btoy\b|\bspeelgoed\b|\blego\b|\bmurals?\b|\bmuurschildering\w*|\bhistoric\w*|\barchiv\w*|\barchief\w*|\bcollecti(e|on)\b|\bscan(ned)?\b|\bresidents\b|\bbewoners\b|\brescued\b|\bin memory\b|\bpens?\b|\bstamps?\b|\bstempels?\b|\bbadges?\b|\bpatch(es)?\b|\bmugs?\b|\bmok(ken)?\b|\bkeychain|\bsleutelhanger|\bembleem\b|\bemblem\b|\bpromotional\b|\bmerchandise\b|\buniform\b|\bsloop\b|\bdemolition\b|\bgesloopt\b|\bstandbeeld\w*|\bbuste\b|\bbeeld van\b|\bmonument voor\b)/i;
const FOREIGN_SCRIPT = /[\u0400-\u04ff\u0590-\u06ff\u0e00-\u0e7f\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/;
const NOT_NL = /\b(belgi[eë]|belgium|belgian|vlaanderen|flanders|brussel|brussels|antwerpen|antwerp|wallonia|germany|deutschland|duitsland|france|frankrijk|united kingdom|england|scotland|wales|united states|usa|new york|canada|australia|south africa|zuid-afrika|norway|norge|denmark|sweden|suriname|curaçao|aruba|bonaire|sint maarten|indonesia|japan|china|russia|rusland|moscow|moskou|ukraine|oekraïne|kyiv|kiev|poland|polen|spain|spanje|italy|italië|turkey|turkije|morocco|marokko|cambodia|cambodja|international criminal court|internationaal strafhof|icc|tribunal|tribunaal)\b/i;
const DUTCH = /\b(netherlands|nederland|dutch|holland|rijksmonument\w*|gemeentelijk\w* monument\w*|noord-holland|zuid-holland|north holland|south holland|gelderland|overijssel|drenthe|groningen|friesland|fryslân|flevoland|zeeland|noord-brabant|north brabant|limburg|utrecht)\b/i;
const LANDMARK = /\b(station|stadhuis|gemeentehuis|raadhuis|city hall|town hall|centrum|centre|center|markt|market|plein|square|haven|harbou?r|kerk|church|toren|tower|skyline|panorama|gezicht|view|luchtfoto|aerial|brug|bridge|sluis|lock|molen|windmill|park|strand|beach|dijk|dike|kanaal|canal|gracht|rivier|river|meer|lake|politiebureau|police station)\b/i;
const PLACE_ALIAS = { "den haag": ["The Hague", "'s-Gravenhage"], "'s-hertogenbosch": ["Den Bosch"], "den bosch": ["'s-Hertogenbosch"] };
const escRe = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const hay = (c) => `${c.title} ${c.cats} ${c.desc || ""}`;

/** Is dit zeker een Nederlandse foto? (land of een Nederlandse plaats in de categorieën) */
function isDutch(c) {
  if (DUTCH.test(hay(c))) return true;
  return c.cats.split("|").some((k) => {
    const m = /\b(?:in|of) ([A-Z'][^|]+)$/.exec(k);
    const name = m?.[1].replace(/\s*\(.*\)$/, "").trim();
    return name && !isAmbiguous(name) && !!resolveName(name);
  });
}

function okCommons(c, { intl = false } = {}) {
  const h = hay(c);
  if (PEOPLE.test(h) || PEOPLE_NL.test(h) || BAD_COMMONS.test(h) || BAD_NL.test(h) || INCIDENT.test(h)) return false;
  if (FOREIGN_SCRIPT.test(`${h} ${c.credit || ""} ${c.meta || ""}`)) return false;
  // Een nietszeggende bestandsnaam ("IMG 2041") zegt ook niets over wat er op de foto staat
  if (!c.alt) return false;
  if (!intl && (NOT_NL.test(h) || !isDutch(c))) return false;
  if (!c.url || (c.width && c.width < 900)) return false;
  if (c.width && c.height) { const r = c.width / c.height; if (r < 1.25 || r > 2.4) return false; }
  return true;
}

/** Staat deze (Nederlandse) plaats in de titel of categorieën van de foto? */
function placeMatcher(name) {
  const base = String(name).replace(/\s*\(.*\)$/, "").trim();
  const names = [base, ...(PLACE_ALIAS[base.toLowerCase()] || [])];
  const re = new RegExp(`(^|[^\\p{L}])(${names.map(escRe).join("|")})([^\\p{L}]|$)`, "iu");
  const own = names.map((n) => n.toLowerCase());
  return (c) => {
    const cats = c.cats.split("|");
    if (!re.test(c.title) && !cats.some((k) => re.test(k))) return false;
    // Zeker weten dat het de Nederlandse plaats is (niet Amsterdam in New York of Bergen in Noorwegen)
    return DUTCH.test(hay(c)) || cats.some((k) => own.some((n) => { const l = k.toLowerCase(); return l === n || l.endsWith(` in ${n}`) || l.endsWith(` of ${n}`); }));
  };
}

const shuffle = (arr) => { const a = [...arr]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

async function tryDownload(list) {
  for (const pick of list) {
    try {
      const file = await download(pick.url);
      markUsed(pick.provider, pick.id);
      return { file, meta: pick.meta, credit: pick.credit || null, creditUrl: pick.creditUrl || null, alt: pick.alt || null };
    } catch { /* volgende proberen */ }
  }
  return null;
}

/**
 * Nederlandse foto die bij het onderwerp past. Volgorde:
 *  1. de plek + het onderwerp (station Lelystad, stadhuis Almere)
 *  2. het onderwerp in Nederland (Nederlandse politieauto's, NS-treinen, het Binnenhof)
 *  3. de plek zelf (bij 112-nieuws alleen herkenningspunten, geen woonhuizen)
 *  4. een Nederlandse foto die bij de rubriek past
 * Eerst foto's die nog nooit gebruikt zijn; pas als alles al eens gebruikt is, de foto die het langst geleden gebruikt is.
 * Buitenland en tech mogen ook gewone stockfoto's krijgen.
 */
async function findDutchPhoto({ query = "", place = null, category = "", title = "", tags = [], search = null, ai = null } = {}) {
  const intl = category === "internationaal";
  const steps = [];
  const pname = place && !isAmbiguous(place) && String(place).replace(/\s*\(.*\)$/, "").length >= 3 ? String(place).replace(/\s*\(.*\)$/, "") : null;
  const inPlace = pname ? placeMatcher(pname) : null;
  let stockOk = intl;
  if (search) {
    // De redactie zoekt zelf: liefst Nederlands, anders alles wat past
    steps.push({ q: `relevance::${search}`, ok: (c) => DUTCH.test(hay(c)) && relevant(c, search) });
    steps.push({ q: `relevance::${search}`, ok: (c) => relevant(c, search), intl: true });
    stockOk = true;
  } else {
    // Onderwerp: door de AI gekozen (nauwkeurig), anders herkend aan woorden in de kop en zoekterm
    let topics, fallback;
    const useAi = ai && (TOPICS[ai.subject] || ai.subject === "geen");
    if (useAi) {
      topics = TOPICS[ai.subject] ? [{ key: ai.subject, ...TOPICS[ai.subject] }] : [];
      const fk = CATEGORY_TOPIC[category] ?? (intl ? null : "nederland");
      fallback = fk && fk !== ai.subject ? { key: fk, ...TOPICS[fk] } : null;
    } else ({ topics, fallback } = pickTopics({ query, title, tags, category }));
    if (topics.some((t) => t.anywhere)) stockOk = true;
    if (!intl) {
      const txt = (c) => `${c.title} ${c.cats}`;
      const words = useAi ? String(ai.search || "").split(/\s+/).filter((w) => w.length >= 4) : [];
      const searchRe = words.length ? new RegExp(words.map(escRe).join("|"), "i") : null;
      const fits = (c) => (searchRe && searchRe.test(txt(c))) || topics.some((t) => t.must.test(txt(c)));
      // Mag er een foto van de plaats zelf bij? (niet bij misdaad of nieuws over één bedrijf/woning)
      const placeOk = useAi ? ai.place_photo : true;
      // Bij 112-nieuws nooit een foto van een gebouw in diezelfde plaats (behalve herkenningspunten): dat lijkt de plek van het misdrijf
      const notHere = (c) => !(category === "112" && inPlace && inPlace(c) && !LANDMARK.test(txt(c)));
      if (inPlace && placeOk) {
        if (useAi && ai.search) steps.push({ q: `relevance::"${pname}" ${ai.search}`, ok: (c) => inPlace(c) && fits(c) });
        else for (const t of topics) steps.push({ q: `relevance::"${pname}" ${t.word}`, ok: (c) => inPlace(c) && t.must.test(txt(c)) });
      }
      const placeOnly = { q: `relevance::intitle:"${pname}"`, ok: (c) => inPlace(c) && (category !== "112" || LANDMARK.test(txt(c))) };
      // Door de AI goedgekeurd: de plaats zelf past goed, dus eerst een foto van de plaats
      if (inPlace && useAi && ai.place_photo) steps.push(placeOnly);
      // De concrete zoekterm van de AI ("tankstation", "metrostation"), alleen Nederlandse foto's
      if (useAi && ai.search) steps.push({ q: `relevance::${ai.search}`, ok: (c) => fits(c) && notHere(c) });
      // Categorieën op volgorde van hoe goed ze passen; het onderwerp moet ook echt in titel of categorieën staan
      const topicOk = (t) => (c) => t.must.test(txt(c)) && notHere(c);
      for (const t of topics) for (const k of t.cats) steps.push({ q: `create_timestamp_desc::deepcat:"${k}"`, ok: topicOk(t) }, { q: `random::deepcat:"${k}"`, ok: topicOk(t) });
      if (inPlace && placeOk && !useAi) steps.push(placeOnly);
      if (fallback) for (const k of fallback.cats) steps.push({ q: `create_timestamp_desc::deepcat:"${k}"`, ok: topicOk(fallback) }, { q: `random::deepcat:"${k}"`, ok: topicOk(fallback) });
    } else if (query) {
      steps.push({ q: `relevance::${query}`, ok: (c) => relevant(c, query), intl: true });
    }
  }

  const seen = new Map();
  for (const step of steps) {
    let cands;
    try { cands = await cached("wikimedia", step.q, commonsSearch); } catch (e) { if (process.env.DEBUG_PHOTOS) console.log(`    [foto] ${step.q}: ${e.message}`); continue; }
    const total = cands.length;
    cands = cands.filter((c) => okCommons(c, { intl: intl || step.intl }) && (!step.ok || step.ok(c)));
    if (process.env.DEBUG_PHOTOS) console.log(`    [foto] ${step.q}: ${total} gevonden, ${cands.length} bruikbaar`);
    for (const c of cands) if (!seen.has(c.id)) seen.set(c.id, c);
    // Nog nooit gebruikt: willekeurig uit de beste 8, zodat de site er niet steeds hetzelfde uitziet
    const fresh = cands.filter((c) => !lastUsed(c.provider, c.id));
    const got = await tryDownload(shuffle(fresh.slice(0, 8)).slice(0, 3));
    if (got) return got;
  }
  if (stockOk) {
    const got = await findStockPhoto(search || query, cat(category).photo);
    if (got) return got;
  }
  // Alles al eens gebruikt: de foto die het langst geleden gebruikt is
  const lru = [...seen.values()].map((c) => ({ ...c, last: lastUsed(c.provider, c.id) || "" })).sort((a, b) => (a.last < b.last ? -1 : a.last > b.last ? 1 : 0));
  return tryDownload(lru.slice(0, 3));
}

// Foto downloaden en verkleinen naar een lichte WebP (1200 breed) plus een kleine versie (600 breed) voor kaartjes.
async function download(url) {
  const res = await fetch(url, { headers: UA, signal: AbortSignal.timeout(40000) });
  if (!res.ok) throw new Error(`download ${res.status}`);
  const type = res.headers.get("content-type") || "";
  if (!type.startsWith("image/")) throw new Error(`geen afbeelding (${type})`);
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length < 15000) throw new Error("afbeelding te klein");
  if (buf.length > 25_000_000) throw new Error("afbeelding te groot");
  const name = crypto.createHash("sha1").update(buf).digest("hex").slice(0, 16);
  const file = `${name}.webp`;
  if (!fs.existsSync(path.join(config.mediaDir, file))) {
    const img = sharp(buf, { failOn: "none" }).rotate();
    const meta = await img.metadata();
    if ((meta.width || 0) < 600) throw new Error("afbeelding te klein");
    await img.clone().resize({ width: 1200, withoutEnlargement: true }).webp({ quality: 78 }).toFile(path.join(config.mediaDir, file));
    await img.clone().resize({ width: 600, withoutEnlargement: true }).webp({ quality: 72 }).toFile(path.join(config.mediaDir, `${name}-600.webp`));
  }
  return file;
}

const PROVIDERS = { pexels, pixabay, openverseStock, openverse, wikimedia };

/**
 * Zoekt een passende rechtenvrije foto. Geeft {file, meta, credit, creditUrl, alt} of null.
 *  - findPhoto({ query, place, category, title, tags })  → Nederlandse foto bij het onderwerp (aanbevolen)
 *  - findPhoto({ search, category })                     → de redactie zoekt zelf
 *  - findPhoto(query, fallback)                           → alleen stockfoto's (oude manier)
 */
export async function findPhoto(arg, fallback = null) {
  // v: welke zoeker de foto koos (2 = Nederlandse foto's, 1 = alleen stock)
  if (arg && typeof arg === "object") { const r = await findDutchPhoto(arg); return r && { ...r, v: arg.ai ? 3 : 2 }; }
  const r = await findStockPhoto(arg, fallback);
  return r && { ...r, v: 1 };
}

/** Stockfoto zoeken met een (Engelse) zoekterm, met een algemene zoekterm als terugval. */
async function findStockPhoto(query, fallback = null) {
  if (!query && !fallback) return null;
  const words = String(query || "").trim().split(/\s+/);
  const queries = [...new Set([query, words.slice(0, 2).join(" "), words.slice(-2).join(" "), fallback])].filter((q) => q && q.trim());
  for (const q of queries) {
    for (const [name, provider] of Object.entries(PROVIDERS)) {
      let cands = [];
      try { cands = await cached(name, q, provider); } catch { cands = []; }
      // Nooit gebruikte foto's eerst, daarna de foto die het langst niet gebruikt is
      cands = cands.filter((c) => c.url && acceptable(c, q))
        .map((c) => ({ ...c, last: lastUsed(c.provider, c.id) }))
        .sort((x, y) => (x.last || "") < (y.last || "") ? -1 : (x.last || "") > (y.last || "") ? 1 : 0);
      // Niet altijd de eerste, zodat de site er niet steeds hetzelfde uitziet
      const fresh = cands.filter((c) => !c.last);
      const top = (fresh.length ? fresh : cands).slice(0, 5);
      while (top.length) {
        const pick = top.splice(Math.floor(Math.random() * top.length), 1)[0];
        try {
          const file = await download(pick.url);
          markUsed(pick.provider, pick.id);
          return { file, meta: pick.meta, credit: pick.credit || null, creditUrl: pick.creditUrl || null, alt: pick.alt || null };
        } catch { /* volgende proberen */ }
      }
    }
  }
  return null;
}

/** Foto bij een artikel zetten, met naamsvermelding en (als die er is) een omschrijving van de nieuwe foto. */
export function setPhoto(id, photo) {
  db.prepare(`UPDATE articles SET image = ?, image_meta = ?, image_credit = ?, image_credit_url = ?, image_alt = COALESCE(?, image_alt),
    image_v = ? WHERE id = ?`).run(photo.file, photo.meta || null, photo.credit || null, photo.creditUrl || null, photo.alt || null, photo.v ?? 0, id);
}

/** Nederlandse foto zoeken die past bij het artikel en de plek. */
export function photoFor(a, primaryPlaceId = null) {
  let tags = a.tags;
  if (typeof tags === "string") { try { tags = JSON.parse(tags); } catch { tags = []; } }
  const ai = a.photo_subject ? { subject: a.photo_subject, search: a.photo_search || "", place_photo: !!a.photo_place } : null;
  return findPhoto({ query: a.image_query || "", place: primaryPlaceId ? byId.get(primaryPlaceId)?.name : null, category: a.category, title: a.title, tags, ai });
}

/**
 * Foto voor een bestaand artikel: laat eerst de AI kiezen wat erop moet (als dat nog niet bekend is),
 * bewaart die keuze, en zoekt dan de foto.
 */
export async function photoForArticle(a, primaryPlaceId = null) {
  if (!a.photo_subject) {
    const choice = await choosePhotoSubject(a, primaryPlaceId ? byId.get(primaryPlaceId)?.name : null).catch(() => null);
    if (choice) {
      db.prepare("UPDATE articles SET photo_subject = ?, photo_search = ?, photo_place = ? WHERE id = ?").run(choice.subject, choice.search, choice.place_photo ? 1 : 0, a.id);
      a = { ...a, photo_subject: choice.subject, photo_search: choice.search, photo_place: choice.place_photo ? 1 : 0 };
    }
  }
  return photoFor(a, primaryPlaceId);
}

/** Zelfgemaakte cover in de kleur van de rubriek, als er geen foto is. */
export function coverSvg(article) {
  const c = cat(article.category);
  const seed = [...String(article.id || article.slug || "x")].reduce((a, ch) => (a * 31 + ch.charCodeAt(0)) >>> 0, 7);
  const rnd = (n) => { const x = Math.sin(seed * 9301 + n * 49297) * 233280; return x - Math.floor(x); };
  const emoji = article.emoji || c.emoji;
  const shapes = Array.from({ length: 7 }, (_, i) => {
    const x = Math.round(rnd(i) * 1200), y = Math.round(rnd(i + 20) * 675), r = Math.round(40 + rnd(i + 40) * 160);
    return `<circle cx="${x}" cy="${y}" r="${r}" fill="#fff" opacity="${(0.05 + rnd(i + 60) * 0.1).toFixed(2)}"/>`;
  }).join("");
  const rot = Math.round(rnd(99) * 24 - 12);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 675" width="1200" height="675" role="img" aria-label="${esc(c.long)}">
<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${c.color}"/><stop offset="1" stop-color="#141218"/></linearGradient>
<pattern id="p" width="40" height="40" patternUnits="userSpaceOnUse"><path d="M40 0H0V40" fill="none" stroke="#fff" stroke-opacity=".07" stroke-width="2"/></pattern></defs>
<rect width="1200" height="675" fill="url(#g)"/><rect width="1200" height="675" fill="url(#p)"/>${shapes}
<text x="600" y="400" font-size="260" text-anchor="middle" transform="rotate(${rot} 600 337)" font-family="Apple Color Emoji,Segoe UI Emoji,Noto Color Emoji,sans-serif">${esc(emoji)}</text>
<text x="48" y="625" font-size="40" font-weight="800" fill="#fff" font-family="system-ui,sans-serif" letter-spacing="-1">${esc(config.siteName.toLowerCase())}</text>
</svg>`;
}
