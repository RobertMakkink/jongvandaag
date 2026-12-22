// Alle publieke pagina's.
import { config } from "../config.js";
import { html, raw, esc, nlDate, readingTime } from "../util.js";
import { CATEGORIES, cat } from "../categories.js";
import { renderMarkdown, plainText } from "../markdown.js";
import { layout, icon, orgJsonld, breadcrumbJsonld } from "./layout.js";
import { card, sticker, placeTag, time, aiNote, demoBadge, nlMap, pager, sectionHead, primaryPlace, imgSrc, dayOnly } from "./components.js";
import * as P from "../places.js";
import * as DB from "../db.js";
import * as LIVE from "../live.js";
import * as T from "../team.js";
import * as VT from "./team.js";

const hhmm = (iso) => new Date(iso).toLocaleTimeString("nl-NL", { timeZone: "Europe/Amsterdam", hour: "2-digit", minute: "2-digit" });
const sameDay = (iso) => new Date(iso).toLocaleDateString("nl-NL", { timeZone: "Europe/Amsterdam" }) === new Date().toLocaleDateString("nl-NL", { timeZone: "Europe/Amsterdam" });
/** Eén update in een liveblog (ook gebruikt door /api/live). */
export function liveUpdateHtml(u) {
  return html`<li class="live-update${u.important ? " important" : ""}" data-id="${u.id}">
    <time datetime="${u.created_at}">${sameDay(u.created_at) ? hhmm(u.created_at) : `${dayOnly(u.created_at)} ${hhmm(u.created_at)}`}</time>
    <div class="live-body">${raw(renderMarkdown(u.body))}</div>
  </li>`;
}

const PER_PAGE = 20;
const POPULAR = ["amsterdam", "rotterdam", "den-haag", "utrecht", "eindhoven", "groningen", "tilburg", "almere", "breda", "nijmegen", "zwolle", "leeuwarden", "maastricht", "lelystad", "enschede", "arnhem"];

// ---------- Live bijwerken (elke 10 seconden) ----------
const liveAttr = (scope, value, items, variant = "row") => raw(` data-live-list="${scope}:${value || ""}" data-variant="${variant}" data-since="${(items.map((a) => a.published_at).filter(Boolean).sort().pop()) || new Date().toISOString()}"`);
const KIND_ICON = (k) => (/brand/i.test(k) ? "🔥" : /ongeluk|ongeval|beknel|snelweg|\bA\d|\bN\d/i.test(k) ? "🚗" : /gas/i.test(k) ? "💨" : /water/i.test(k) ? "🌊" : /NL-Alert|GRIP/i.test(k) ? "📢" : "🚨");
/** Lijst "112 live in de buurt" (ook gebruikt door /api/nieuw). */
export function incidentsHtml(list) {
  if (!list.length) return html`<p class="muted small">Geen meldingen van branden of ongelukken in de afgelopen 6 uur.</p>`;
  return html`<ul class="near-112">${list.map((i) => html`<li${i.level >= 3 ? raw(' class="big"') : ""}><span class="n112-ico" aria-hidden="true">${KIND_ICON(i.kind)}</span><span><b>${i.kind}</b>${i.street ? ` · ${i.street}` : ""}, ${i.town}<br><time class="muted small" data-ago datetime="${i.first_at}">${new Date(i.first_at).toLocaleTimeString("nl-NL", { timeZone: "Europe/Amsterdam", hour: "2-digit", minute: "2-digit" })}</time></span></li>`)}</ul>`;
}
export const nearbyBox = (slug, list) => html`<div class="side-box near-box" data-live-incidents="${slug}"><h2>🚨 Live in de buurt</h2><div class="near-body">${incidentsHtml(list)}</div><p class="muted small">Branden en ongelukken, gemeld door hulpdiensten en wegbeheerders. Ververst vanzelf.</p></div>`;

// ---------- Voorpagina ----------
// De voorpagina is een etalage: het grootste nieuws, een korte "Net binnen", en per rubriek een tegel en
// een paar verhalen met een duidelijke reden om door te klikken ("23 berichten vandaag"). Al het nieuws op
// volgorde staat op /net-binnen; per onderwerp op de rubriekpagina's.
export function home() {
  const counts = DB.placeCounts();
  const today = DB.todayCounts();
  const top = DB.homeNews({ limit: 12 });
  // Hoofdverhaal: het verhaal dat nu op de meeste nieuwssites staat (laatste 12 uur), anders het nieuwste mét foto
  const big = DB.biggest({ hours: 12, minHeat: 2, limit: 3 });
  let lead = big[0] || null;
  if (!lead) { const leadIdx = Math.max(0, top.slice(0, 4).findIndex((a) => a.image)); lead = top[leadIdx]; }
  // "Net binnen": groot nieuws eerst, daarna de rest op tijd (kort: de rest staat op /net-binnen)
  const side = [...big.slice(1), ...top].filter((a, i, arr) => a && a.id !== lead?.id && arr.findIndex((x) => x.id === a.id) === i).slice(0, 7);
  const used = [lead, ...side].filter(Boolean).map((a) => a.id);
  const trending = DB.trending(5);
  // Rubriektegels: rubrieken met het meeste nieuws vandaag eerst, met de nieuwste kop
  const tiles = Object.keys(CATEGORIES)
    .map((k) => ({ k, n: today[k] || 0, newest: DB.latest({ limit: 1, category: k })[0] }))
    .filter((t) => t.newest)
    .sort((a, b) => b.n - a.n || (b.newest.published_at > a.newest.published_at ? 1 : -1));
  // Per rubriek drie verhalen (de rubrieken met het meeste nieuws vandaag)
  const rails = tiles.slice(0, 5)
    .map((t) => [t.k, DB.latest({ limit: 3, category: t.k, excludeIds: used })])
    .filter(([, list]) => list.length >= 2);

  const lives = LIVE.openLiveblogs();
  const body = !lead
    ? emptyHome()
    : html`
${lives.length ? html`<section class="wrap live-banner">${lives.map((l) => html`<a href="/nieuws/${l.slug}"><span class="sticker sticker-live">🔴 LIVE</span><b>${l.title}</b><span class="live-banner-go">Volg het liveblog →</span></a>`)}</section>` : ""}
<section class="wrap hero">
  <div class="hero-lead">${card(lead, "lead", { eager: true })}</div>
  <aside class="hero-side" aria-label="Net binnen">
    <h2 class="side-title"><span class="pulse"></span>Belangrijkste nieuws</h2>
    <ol class="minis"${liveAttr("home", "", side, "mini")}>${side.map((a) => card(a, "mini"))}</ol>
    <a class="btn btn-ghost btn-block" href="/net-binnen">Al het nieuws van vandaag${today._total ? ` (${today._total})` : ""} →</a>
  </aside>
</section>

<section class="wrap myplace" data-myplace hidden aria-live="polite"></section>

<section class="wrap">
  ${sectionHead("Kies je onderwerp", { kicker: "📚" })}
  <div class="cat-tiles">${tiles.map((t) => html`<a class="cat-tile" href="/rubriek/${t.k}" style="--c:${cat(t.k).color}">
    <span class="cat-tile-top"><span class="cat-tile-emoji" aria-hidden="true">${cat(t.k).emoji}</span><b>${cat(t.k).label}</b>${t.n ? html`<span class="cat-tile-n">${t.n} vandaag</span>` : ""}</span>
    <span class="cat-tile-head">${t.newest.title}</span>
    <span class="cat-tile-go">Alles over ${cat(t.k).label.toLowerCase()} →</span>
  </a>`)}</div>
</section>

${trending.length >= 3 ? html`<section class="wrap">
  ${sectionHead("Wordt nu veel gelezen", { kicker: "🔥" })}
  <ol class="trending">${trending.map((a, i) => html`<li><span class="trend-n">${i + 1}</span><div><a href="/nieuws/${a.slug}">${a.title}</a><div class="meta">${sticker(a.category)}${time(a)}</div></div></li>`)}</ol>
</section>` : ""}

${rails.map(([k, list]) => html`<section class="wrap rail">
  ${sectionHead(cat(k).long, { href: `/rubriek/${k}`, color: cat(k).color, kicker: cat(k).emoji })}
  <div class="grid grid-3">${list.map((a) => card(a))}</div>
  <a class="rail-more" href="/rubriek/${k}" style="--c:${cat(k).color}">${today[k] ? `${today[k]} ${today[k] === 1 ? "bericht" : "berichten"} vandaag in ${cat(k).label}` : `Meer ${cat(k).label.toLowerCase()}`} →</a>
</section>`)}

<section class="band band-map">
  <div class="wrap map-grid">
    <div class="map-copy">
      <p class="kicker">Jouw plek</p>
      <h2 class="big-h">Wat gebeurt er bij <span class="hl">jou</span> in de buurt?</h2>
      <p>Elke provincie, gemeente en woonplaats heeft een eigen pagina. Klik op de kaart of zoek je dorp of stad.</p>
      <form class="placeform" action="/zoeken" method="get" role="search">
        <label class="visually-hidden" for="place-q">Zoek je woonplaats</label>
        <input id="place-q" name="q" type="search" placeholder="Bijv. Lelystad, Urk of Zwolle" autocomplete="off" data-place-search>
        <button class="btn" type="submit">Ga</button>
        <div class="suggest" data-suggest hidden></div>
      </form>
      <div class="chips">${POPULAR.map((s) => P.bySlug.get(s)).filter(Boolean).map((p) => html`<a class="chip" href="/${p.slug}">${p.name}</a>`)}</div>
    </div>
    <div class="map-wrap">${nlMap({ counts })}</div>
  </div>
</section>

<section class="wrap all-news-cta">
  <a href="/net-binnen"><b>Al het nieuws op volgorde</b><span>${today._total ? `${today._total} berichten vandaag` : "Het nieuwste eerst"} →</span></a>
</section>
`;
  return layout({
    canonical: "/", body, active: "home",
    description: `${config.tagline}. Het laatste nieuws uit heel Nederland en uit elke provincie, gemeente en woonplaats: 112, school, wonen, verkeer en meer.`,
    jsonld: [
      { "@type": "WebSite", "@id": `${config.siteUrl}/#website`, name: config.siteName, url: `${config.siteUrl}/`, inLanguage: "nl-NL", publisher: { "@id": `${config.siteUrl}/#organisatie` },
        potentialAction: { "@type": "SearchAction", target: { "@type": "EntryPoint", urlTemplate: `${config.siteUrl}/zoeken?q={q}` }, "query-input": "required name=q" } },
      orgJsonld(),
    ],
  });
}

// ---------- Net binnen: al het nieuws op volgorde ----------
const dayLabel = (iso) => {
  const d = new Date(iso).toLocaleDateString("sv-SE", { timeZone: "Europe/Amsterdam" });
  const t = new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Amsterdam" });
  const y = new Date(Date.now() - 86400_000).toLocaleDateString("sv-SE", { timeZone: "Europe/Amsterdam" });
  return d === t ? "Vandaag" : d === y ? "Gisteren" : new Date(iso).toLocaleDateString("nl-NL", { timeZone: "Europe/Amsterdam", weekday: "long", day: "numeric", month: "long" });
};
export function latestPage(page = 1) {
  const items = DB.latest({ limit: PER_PAGE * 2 + 1, offset: (page - 1) * PER_PAGE * 2 });
  const shown = items.slice(0, PER_PAGE * 2);
  const today = DB.todayCounts();
  let lastDay = null;
  const body = html`<div class="wrap">
  <h1 class="big-h">Net binnen</h1>
  <p class="lead-p">Al het nieuws op volgorde, het nieuwste eerst.${today._total ? ` Vandaag al ${today._total} berichten.` : ""}</p>
  <nav class="chips cat-filter" aria-label="Kies een rubriek">${Object.entries(CATEGORIES).filter(([k]) => today[k]).map(([k, c]) => html`<a class="chip" href="/rubriek/${k}">${c.emoji} ${c.label} <b>${today[k]}</b></a>`)}</nav>
  <div class="rows"${page === 1 ? liveAttr("alles", "", shown) : ""}>${shown.map((a) => {
    const d = dayLabel(a.news_date || a.published_at);
    const head = d !== lastDay ? html`<h2 class="day-sep">${d}</h2>` : "";
    lastDay = d;
    return html`${head}${card(a, "row")}`;
  })}</div>
  ${pager("/net-binnen", page, items.length > PER_PAGE * 2)}
</div>`;
  return layout({ title: page > 1 ? `Net binnen, pagina ${page}` : "Net binnen: al het nieuws van vandaag", description: "Al het nieuws van JongVandaag op volgorde, het nieuwste eerst.", canonical: page > 1 ? `/net-binnen?pagina=${page}` : "/net-binnen", body, active: "home" });
}

function emptyHome() {
  return html`<section class="wrap empty-hero">
    <p class="kicker">Bijna live</p>
    <h1 class="big-h">De eerste verhalen komen eraan</h1>
    <p>Zodra de redactie de eerste artikelen heeft goedgekeurd, verschijnen ze hier. Kijk alvast of jouw woonplaats erbij staat.</p>
    <div class="map-wrap">${nlMap()}</div>
  </section>`;
}

/** Linkt de eerste keer dat een plaatsnaam in de tekst staat naar de pagina van die plaats (max. 3 links). */
function linkPlaces(htmlText, places) {
  const todo = places.filter((p) => p.slug && p.name.length >= 3).map((p) => ({ p, re: new RegExp(`(^|[^\\p{L}])(${p.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")})(?![\\p{L}])`, "u") }));
  if (!todo.length) return htmlText;
  let inLink = 0, linked = 0;
  return String(htmlText).split(/(<[^>]+>)/).map((part) => {
    if (part.startsWith("<")) { if (/^<a[\s>]/i.test(part)) inLink++; else if (/^<\/a>/i.test(part)) inLink--; else if (/^<h\d/i.test(part)) inLink++; else if (/^<\/h\d/i.test(part)) inLink--; return part; }
    if (inLink > 0 || linked >= 3) return part;
    for (const t of todo) {
      if (t.done || linked >= 3) continue;
      if (t.re.test(part)) { part = part.replace(t.re, (_, pre, name) => `${pre}<a class="place-link" href="/${t.p.slug}">${name}</a>`); t.done = true; linked++; }
    }
    return part;
  }).join("");
}

// ---------- Artikel ----------
export function article(a, { preview = false } = {}) {
  const c = cat(a.category);
  const rows = DB.placesOf(a.id).map((r) => P.byId.get(r.place_id)).filter(Boolean);
  const order = { woonplaats: 0, gemeente: 1, provincie: 2 };
  const placeList = [...rows].sort((x, y) => order[x.type] - order[y.type]);
  const prim = primaryPlace(a);
  const moreHere = prim ? DB.byPlace([prim.id], { limit: 5 }).filter((x) => x.id !== a.id).slice(0, 4) : [];
  const related = DB.latest({ limit: 4, category: a.category, excludeIds: [a.id, ...moreHere.map((x) => x.id)] });
  const url = `${config.siteUrl}/nieuws/${a.slug}`;
  const text = plainText(a.body);
  const tags = JSON.parse(a.tags || "[]");
  const correcties = T.correctiesBij(a.id);
  const datum = html`<span class="muted">${icon("clock")}${a.archive && a.news_date ? `Archief · nieuws van ${dayOnly(a.news_date)}` : nlDate(a.published_at || a.created_at)} · ${readingTime(text)} min lezen</span>${a.ai_label ? html` <span class="ai-mark" title="Gemaakt met AI, nog niet nagelezen door de redactie" aria-label="Gemaakt met AI">· 🤖 AI</span>` : ""}${correcties.length ? html` <a class="gecorrigeerd" href="#correcties">· ✎ ${correcties.length === 1 && correcties[0].kind === "aanvulling" ? "Aangevuld" : "Gecorrigeerd"}</a>` : ""}`;
  const kop = VT.byline(a, { emoji: a.emoji || c.emoji, datum });

  const body = html`
<article class="wrap article" style="--c:${c.color}">
  ${preview ? html`<div class="preview-bar">Voorbeeld: dit artikel staat nog niet online (${a.status}).</div>` : ""}
  <header class="article-head">
    <nav class="crumbs crumbs-article" aria-label="Kruimelpad"><a href="/">Voorpagina</a><span>/</span><a href="/rubriek/${a.category}">${c.long}</a>${prim ? html`<span>/</span><a href="/${prim.slug}">${prim.name}</a>` : ""}</nav>
    <div class="meta">${a.live === 1 ? html`<span class="sticker sticker-live">🔴 LIVE</span>` : ""}${sticker(a.category)}${demoBadge(a)}${placeList.filter((p) => p.type !== "provincie").slice(0, 3).map(placeTag)}</div>
    <h1>${a.title}</h1>
    <p class="article-dek">${a.dek}</p>
    <div class="byline">
      ${kop.html}
      <div class="share" data-share data-title="${a.title}" data-url="${url}">
        <a class="icon-btn" href="https://wa.me/?text=${encodeURIComponent(a.title + " " + url)}" target="_blank" rel="noopener" aria-label="Deel via WhatsApp">${raw('<svg class="icon" viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path fill="currentColor" d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2zm5.3 14.2c-.2.6-1.3 1.2-1.8 1.2-.5.1-1 .2-3.3-.7a11.6 11.6 0 0 1-4.5-4c-.3-.5-1-1.4-1-2.6s.7-1.9.9-2.1c.3-.3.6-.3.8-.3h.6c.2 0 .4 0 .6.5l.8 2c.1.2.1.4 0 .5l-.4.6-.4.4c-.1.2-.3.3-.1.6.2.3.8 1.3 1.7 2.1 1.2 1 2.1 1.4 2.4 1.5.3.2.5.1.7-.1l.9-1.1c.2-.3.4-.2.7-.1l1.9.9c.3.1.5.2.6.3 0 .2 0 .8-.2 1.4z"/></svg>')}</a>
        <button class="icon-btn" type="button" data-copy-link aria-label="Kopieer link">${icon("link")}</button>
        <button class="icon-btn" type="button" data-native-share aria-label="Delen" hidden>${icon("share")}</button>
      </div>
    </div>
  </header>
  <figure class="article-figure"><img src="${imgSrc(a)}"${/^[0-9a-f]{16}\.webp$/.test(a.image || "") ? raw(` srcset="/media/${a.image.replace(".webp", "-600.webp")} 600w, /media/${a.image} 1200w" sizes="(max-width: 1240px) 100vw, 1200px"`) : ""} alt="${a.image_alt || ""}" width="1200" height="675" fetchpriority="high">${a.image ? html`<figcaption>Foto ter illustratie${a.image_credit ? html`: ${a.image_credit_url ? html`<a href="${a.image_credit_url}" target="_blank" rel="noopener nofollow">${a.image_credit}</a>` : a.image_credit}` : ""}</figcaption>` : ""}</figure>
  <div class="article-grid">
    <div class="prose">
      ${a.live ? (() => { const ups = LIVE.updatesFor(a.id); return html`<section class="live-blog" ${raw(a.live === 1 ? `data-live="${a.id}" data-last="${ups[0]?.id || 0}"` : "")} aria-label="Liveblog">
        <p class="live-head">${a.live === 1 ? html`<span class="live-dot"></span><b>Live</b> · ververst vanzelf` : html`<b>Dit liveblog is afgelopen</b>`}${ups.length ? html` · laatste update ${hhmm(ups[0].created_at)}` : ""}</p>
        <ol class="live-list">${ups.map(liveUpdateHtml)}</ol>
        ${ups.length ? "" : html`<p class="muted">De eerste updates komen eraan.</p>`}
      </section>
      ${a.body ? html`<h2 class="live-bg">Wat we tot nu toe weten</h2>` : ""}`; })() : ""}
      ${raw(linkPlaces(renderMarkdown(a.body), placeList))}
      ${VT.correctieKader(correcties)}
      ${tags.length ? html`<p class="tags">${tags.map((t) => html`<a class="tag" href="/zoeken?q=${encodeURIComponent(t)}">#${t}</a>`)}</p>` : ""}
      <aside class="tip-box">
        <strong>Weet jij hier meer over?</strong>
        <p>Was je erbij, ken je iemand die er meer van weet of heb je een foto? Laat het ons weten.</p>
        <a class="btn" href="/tip?over=${encodeURIComponent(a.slug)}">Tip de redactie</a>
        ${config.whatsappTip ? html`<a class="btn btn-whatsapp" href="https://wa.me/${config.whatsappTip}?text=${encodeURIComponent(`Tip voor ${config.siteName} over: ${a.title}\n\n`)}" target="_blank" rel="noopener">💬 Via WhatsApp</a>` : ""}
      </aside>
    </div>
    <aside class="article-side">
      ${prim ? html`<div class="side-box">
        <h2>Meer uit ${prim.name}</h2>
        ${moreHere.length ? html`<ol class="minis">${moreHere.map((x) => card(x, "mini"))}</ol>` : html`<p class="muted">Dit is het eerste verhaal uit ${prim.name}.</p>`}
        <a class="btn btn-ghost btn-block" href="/${prim.slug}">Naar de pagina van ${prim.name}</a>
      </div>` : ""}
      ${placeList.length ? html`<div class="side-box"><h2>Plekken in dit verhaal</h2><div class="chips">${placeList.map((p) => html`<a class="chip" href="/${p.slug}">${p.name}</a>`)}</div></div>` : ""}
    </aside>
  </div>
</article>
${related.length ? html`<section class="wrap">${sectionHead(`Meer ${c.long.toLowerCase()}`, { href: `/rubriek/${a.category}`, color: c.color })}<div class="grid grid-4">${related.map((x) => card(x))}</div></section>` : ""}
`;
  const photo = imgSrc(a).startsWith("/media") ? config.siteUrl + imgSrc(a) : null;
  const small = /^[0-9a-f]{16}\.webp$/.test(a.image || "") ? `/media/${a.image.replace(".webp", "-600.webp")}` : null;
  const published = a.published_at || a.created_at;
  const modified = a.updated_at && a.updated_at > published ? a.updated_at : published;
  const crumbs = [["Voorpagina", "/"], [c.long, `/rubriek/${a.category}`], ...(prim ? [[prim.name, `/${prim.slug}`]] : []), [a.title, `/nieuws/${a.slug}`]];
  return layout({
    title: a.title, description: a.dek, canonical: `/nieuws/${a.slug}`, type: "article", body, active: a.category,
    image: photo ? imgSrc(a) : null, imageAlt: a.image_alt || "",
    preload: photo ? { src: imgSrc(a), srcset: small ? `${small} 600w, ${imgSrc(a)} 1200w` : null, sizes: "(max-width: 1240px) 100vw, 1200px" } : null,
    noindex: preview || a.status !== "published",
    head: `<meta property="article:published_time" content="${published}"><meta property="article:modified_time" content="${modified}"><meta property="article:section" content="${esc(c.long)}">${tags.slice(0, 6).map((t) => `<meta property="article:tag" content="${esc(t)}">`).join("")}`,
    jsonld: [
      {
        "@type": a.live ? "LiveBlogPosting" : "NewsArticle", "@id": `${url}#artikel`, headline: a.title.slice(0, 110), description: a.dek, url,
        ...(a.live ? {
          coverageStartTime: a.live_started_at || published, ...(a.live === 2 && a.live_ended_at ? { coverageEndTime: a.live_ended_at } : {}),
          liveBlogUpdate: LIVE.updatesFor(a.id).slice(0, 20).map((u) => ({ "@type": "BlogPosting", headline: plainText(u.body).slice(0, 110), articleBody: plainText(u.body), datePublished: u.created_at })),
        } : {}),
        datePublished: published, dateModified: modified,
        image: photo ? [{ "@type": "ImageObject", url: photo, width: 1200, height: 675, ...(a.image_alt ? { caption: a.image_alt } : {}), ...(a.image_credit ? { creditText: a.image_credit } : {}) }] : [`${config.siteUrl}/static/img/og.png`],
        ...(photo ? { thumbnailUrl: config.siteUrl + (small || imgSrc(a)) } : {}),
        author: kop.schrijver ? [VT.persoonJsonld(kop.schrijver)] : [{ "@type": "Organization", name: `Redactie ${config.siteName}`, url: `${config.siteUrl}/team` }],
        ...(kop.eindredacteur ? { editor: kop.eindredacteur.slug ? VT.persoonJsonld(kop.eindredacteur) : { "@type": "Person", name: kop.eindredacteur.name } } : {}),
        ...(correcties.length ? { correction: correcties.map((x) => ({ "@type": "CorrectionComment", text: `${T.SOORTEN[x.kind]}: ${x.note}`, datePublished: x.created_at })) } : {}),
        publisher: { "@id": `${config.siteUrl}/#organisatie` },
        mainEntityOfPage: { "@type": "WebPage", "@id": url }, articleSection: c.long, inLanguage: "nl-NL", isAccessibleForFree: true,
        wordCount: text.split(/\s+/).filter(Boolean).length, ...(tags.length ? { keywords: tags.join(", ") } : {}),
        ...(prim ? { contentLocation: { "@type": "Place", name: prim.name, url: `${config.siteUrl}/${prim.slug}`, ...(prim.lat ? { geo: { "@type": "GeoCoordinates", latitude: prim.lat, longitude: prim.lon } } : {}) } } : {}),
      },
      breadcrumbJsonld(crumbs),
      orgJsonld(),
    ],
  });
}

// ---------- Plaatspagina (provincie / gemeente / woonplaats) ----------
export function place(p, page = 1) {
  const counts = DB.placeCounts();
  const parents = P.parentsOf(p);
  const items = DB.byPlace([p.id], { limit: PER_PAGE + 1, offset: (page - 1) * PER_PAGE });
  const total = counts.get(p.id)?.n || 0;
  const typeLabel = p.type === "provincie" ? "Provincie" : p.type === "gemeente" ? `Gemeente in ${P.byId.get(p.provinceId)?.name}` : `Woonplaats in gemeente ${P.byId.get(p.gemeenteId)?.name}`;
  const children = p.type === "provincie" ? P.gemeentenOf(p.id) : p.type === "gemeente" ? P.woonplaatsenOf(p.id).filter((w) => w.slug) : [];
  const near = P.nearby(p, 10);
  let fallback = [];
  if (!items.length && page === 1) {
    const up = parents.length ? parents[parents.length - 1] : null;
    fallback = up ? DB.byPlace([up.id], { limit: 6 }) : [];
    if (!fallback.length && parents[0]) fallback = DB.byPlace([parents[0].id], { limit: 6 });
  }
  const prov = p.type === "provincie" ? p : P.byId.get(p.provinceId || P.byId.get(p.gemeenteId)?.provinceId);
  const catCounts = Object.entries(DB.placeCategoryCounts(p.id)).filter(([k]) => CATEGORIES[k]).sort((x, y) => y[1] - x[1]);

  const body = html`
<section class="place-hero">
  <div class="wrap place-hero-grid">
    <div>
      <nav class="crumbs" aria-label="Kruimelpad"><a href="/">Voorpagina</a>${parents.map((x) => html`<span>/</span><a href="/${x.slug}">${x.name}</a>`)}</nav>
      <p class="kicker">${typeLabel}</p>
      <h1 class="place-name">${p.name}</h1>
      <p class="place-stats">${total ? html`<strong>${total}</strong> ${total === 1 ? "verhaal" : "verhalen"} uit ${p.name}` : html`Nog geen verhalen uit ${p.name}`}</p>
      <p class="place-intro">Het laatste nieuws uit ${p.name}${p.type !== "provincie" && prov ? ` (${prov.name})` : ""} voor jongeren: 112, verkeer, wonen, school en wat er speelt in ${p.type === "provincie" ? "de provincie" : p.type === "gemeente" ? "de gemeente" : "je dorp of stad"}.</p>
      ${catCounts.length ? html`<nav class="place-cats" aria-label="Nieuws uit ${p.name} per rubriek">${catCounts.map(([k, cnt]) => html`<a class="chip" href="/${p.slug}/${k}">${cat(k).emoji} ${cat(k).label} ${p.name}<b>${cnt}</b></a>`)}</nav>` : ""}
      <div class="place-actions">
        <button class="btn" type="button" data-set-place="${p.slug}" data-place-name="${p.name}">${icon("pin")}Maak dit mijn plek</button>
        <a class="btn btn-ghost" href="/${p.slug}/feed.xml">${icon("rss")}RSS</a>
      </div>
    </div>
    ${prov ? html`<div class="place-map">${nlMap({ active: prov.slug, counts })}</div>` : ""}
  </div>
</section>
<div class="wrap place-grid">
  <section>
    ${items.length ? html`
      <div class="rows"${page === 1 ? liveAttr("plek", p.slug, items) : ""}>${items.slice(0, PER_PAGE).map((a) => card(a, "row"))}</div>
      ${pager(`/${p.slug}`, page, items.length > PER_PAGE)}`
    : html`<div class="rows"${liveAttr("plek", p.slug, [])}></div><div class="empty">
        <p class="empty-emoji" aria-hidden="true">🌱</p>
        <h2>Nog stil in ${p.name}</h2>
        <p>Er is nog geen nieuws uit ${p.name}. Gebeurt er iets? <a href="/tip?plaats=${encodeURIComponent(p.name)}">Tip de redactie</a>.</p>
      </div>
      ${fallback.length ? html`${sectionHead(`Nieuws uit de buurt`)}<div class="rows">${fallback.map((a) => card(a, "row"))}</div>` : ""}`}
  </section>
  <aside class="place-side">
    ${nearbyBox(p.slug, DB.publicIncidents(P.slugsUnder(p)))}
    ${children.length ? html`<div class="side-box"><h2>${p.type === "provincie" ? "Gemeenten" : "Woonplaatsen"}</h2>
      <div class="chips chips-small">${children.map((x) => html`<a class="chip${counts.get(x.id) ? " has-news" : ""}" href="/${x.slug}">${x.name}${counts.get(x.id) ? html`<b>${counts.get(x.id).n}</b>` : ""}</a>`)}</div></div>` : ""}
    ${near.length ? html`<div class="side-box"><h2>In de buurt</h2><div class="chips chips-small">${near.map((x) => html`<a class="chip" href="/${x.slug}">${x.name}</a>`)}</div></div>` : ""}
  </aside>
</div>`;
  const desc = `${p.name} nieuws: het laatste nieuws uit ${p.name}${p.type !== "provincie" && prov ? ` (${prov.name})` : ""}${total ? ` (${total} verhalen)` : ""}. 112, verkeer, wonen, school en meer, kort en duidelijk. Door en voor jongeren.`;
  const crumbs = [["Voorpagina", "/"], ...parents.map((x) => [x.name, `/${x.slug}`]), [p.name, `/${p.slug}`]];
  return layout({
    title: page > 1 ? `${p.name} nieuws, pagina ${page}` : `${p.name} nieuws: het laatste nieuws uit ${p.name}`, description: desc,
    canonical: page > 1 ? `/${p.slug}?pagina=${page}` : `/${p.slug}`, body,
    noindex: !total, feed: `/${p.slug}/feed.xml`,
    jsonld: [
      { "@type": "CollectionPage", "@id": `${config.siteUrl}/${p.slug}`, url: `${config.siteUrl}/${p.slug}`, name: `${p.name} nieuws`, inLanguage: "nl-NL",
        about: { "@type": "Place", name: p.name, ...(p.lat ? { geo: { "@type": "GeoCoordinates", latitude: p.lat, longitude: p.lon } } : {}) },
        ...(items.length ? { mainEntity: { "@type": "ItemList", itemListElement: items.slice(0, PER_PAGE).map((a, i) => ({ "@type": "ListItem", position: i + 1, url: `${config.siteUrl}/nieuws/${a.slug}` })) } } : {}) },
      breadcrumbJsonld(crumbs),
    ],
  });
}

// Zoekwoorden per rubriek voor de pagina's per plaats ("112 Almere", "Wonen Almere")
const PLACE_CAT_TITLE = {
  112: (n) => `112 ${n}: politie, brand en ongelukken in ${n}`,
  verkeer: (n) => `Verkeer ${n}: trein, bus en wegen in ${n}`,
  wonen: (n) => `Wonen in ${n}: huizen, huur en studentenkamers`,
  onderwijs: (n) => `School en studie in ${n}`,
  politiek: (n) => `Politiek ${n}: gemeente en gemeenteraad`,
  geld: (n) => `Werk en geld in ${n}: bijbanen, bedrijven en prijzen`,
  zorg: (n) => `Gezondheid en zorg in ${n}`,
  klimaat: (n) => `Weer en klimaat in ${n}`,
  cultuur: (n) => `Uitgaan en cultuur in ${n}: festivals, muziek en meer`,
  sport: (n) => `Sport ${n}`,
  tech: (n) => `Tech en online in ${n}`,
  binnenland: (n) => `Nieuws uit ${n}`,
  internationaal: (n) => `${n} en het buitenland`,
};

// ---------- Plaats + rubriek, bv. /almere/112 ----------
export function placeCategory(p, key, page = 1) {
  const c = cat(key);
  const items = DB.byPlace([p.id], { limit: PER_PAGE + 1, offset: (page - 1) * PER_PAGE, category: key });
  const total = DB.placeCategoryCounts(p.id)[key] || 0;
  const parents = P.parentsOf(p);
  const others = Object.entries(DB.placeCategoryCounts(p.id)).filter(([k]) => k !== key && CATEGORIES[k]).sort((x, y) => y[1] - x[1]);
  const h1 = (PLACE_CAT_TITLE[key] || ((n) => `${c.long} in ${n}`))(p.name);
  const body = html`
<section class="cat-hero" style="--c:${c.color}"><div class="wrap">
  <nav class="crumbs" aria-label="Kruimelpad"><a href="/">Voorpagina</a>${parents.map((x) => html`<span>/</span><a href="/${x.slug}">${x.name}</a>`)}<span>/</span><a href="/${p.slug}">${p.name}</a></nav>
  <p class="cat-emoji" aria-hidden="true">${c.emoji}</p><h1 class="big-h">${h1}</h1>
  <p class="cat-hint">${total ? `${total} ${total === 1 ? "verhaal" : "verhalen"} over ${c.long.toLowerCase()} uit ${p.name}.` : `Nog geen ${c.long.toLowerCase()}-nieuws uit ${p.name}.`} <a href="/${p.slug}">Al het nieuws uit ${p.name}</a></p>
</div></section>
<div class="wrap">
  ${items.length ? html`<div class="rows">${items.slice(0, PER_PAGE).map((a) => card(a, "row"))}</div>${pager(`/${p.slug}/${key}`, page, items.length > PER_PAGE)}`
    : html`<div class="empty"><p class="empty-emoji">${c.emoji}</p><h2>Nog niks</h2><p><a href="/${p.slug}">Bekijk al het nieuws uit ${p.name}</a>.</p></div>`}
  ${others.length ? html`<nav class="place-cats place-cats-foot" aria-label="Meer rubrieken in ${p.name}">${others.map(([k, cnt]) => html`<a class="chip" href="/${p.slug}/${k}">${cat(k).emoji} ${cat(k).label} ${p.name}<b>${cnt}</b></a>`)}</nav>` : ""}
</div>`;
  const crumbs = [["Voorpagina", "/"], ...parents.map((x) => [x.name, `/${x.slug}`]), [p.name, `/${p.slug}`], [c.long, `/${p.slug}/${key}`]];
  return layout({
    title: page > 1 ? `${h1}, pagina ${page}` : h1,
    description: `${c.label} ${p.name}: het laatste nieuws over ${c.long.toLowerCase()} uit ${p.name}${c.hint ? ` (${c.hint.split(",").slice(0, 3).join(",")})` : ""}. Kort en duidelijk, door en voor jongeren.`,
    canonical: `/${p.slug}/${key}${page > 1 ? `?pagina=${page}` : ""}`, body, active: key,
    noindex: total < 2, // te weinig om een eigen pagina te zijn
    jsonld: [{ "@type": "CollectionPage", url: `${config.siteUrl}/${p.slug}/${key}`, name: h1, inLanguage: "nl-NL", about: { "@type": "Place", name: p.name } }, breadcrumbJsonld(crumbs)],
  });
}

export function choosePlace(slug, list) {
  const body = html`<div class="wrap narrow">
    <h1 class="big-h">Welke bedoel je?</h1>
    <p>Er zijn meerdere plaatsen met deze naam.</p>
    <ul class="choose">${list.map((p) => html`<li><a href="/${p.slug}"><strong>${p.name}</strong><span>${P.label(p)}</span>${icon("arrow")}</a></li>`)}</ul>
  </div>`;
  return layout({ title: "Welke plaats bedoel je?", canonical: `/${slug}`, body, noindex: true });
}

// ---------- Rubriek ----------
export function category(key, page = 1, provinceSlug = null) {
  const c = cat(key);
  const prov = provinceSlug ? P.bySlug.get(provinceSlug) : null;
  const items = prov && prov.type === "provincie"
    ? DB.byCategoryProvince(key, prov.id, { limit: PER_PAGE + 1, offset: (page - 1) * PER_PAGE })
    : DB.latest({ limit: PER_PAGE + 1, offset: (page - 1) * PER_PAGE, category: key, includeArchive: true });
  const today = DB.todayCounts()[key] || 0;
  const pc = DB.provinceCountsForCategory(key);
  const top = page === 1 && !prov ? DB.topInCategory(key, { days: 7, limit: 5 }) : [];
  const base = `/rubriek/${key}${prov ? `?provincie=${prov.slug}` : ""}`;
  const body = html`
<section class="cat-hero" style="--c:${c.color}"><div class="wrap">
  <p class="cat-emoji" aria-hidden="true">${c.emoji}</p><h1 class="big-h">${c.long}${prov ? ` in ${prov.name}` : ""}</h1>
  ${c.hint ? html`<p class="cat-hint">${c.hint.charAt(0).toUpperCase() + c.hint.slice(1)}.</p>` : ""}
  ${today ? html`<p class="cat-today">🔴 ${today} ${today === 1 ? "nieuw bericht" : "nieuwe berichten"} vandaag</p>` : ""}
</div></section>
<div class="wrap">
  <nav class="chips prov-filter" aria-label="Filter op provincie">
    <a class="chip${prov ? "" : " on"}" href="/rubriek/${key}">Heel Nederland</a>
    ${P.provinces.filter((p) => pc.get(p.id)).map((p) => html`<a class="chip${prov?.id === p.id ? " on" : ""}" href="/rubriek/${key}?provincie=${p.slug}">${p.name} <b>${pc.get(p.id)}</b></a>`)}
  </nav>
  <div class="cat-layout">
    <div>
      ${items.length ? html`${page === 1 && !prov && items.length > 4 ? html`<div class="grid grid-2 cat-top">${items.slice(0, 2).map((a) => card(a, "big"))}</div>` : ""}
      <div class="rows"${page === 1 && !prov ? liveAttr("rubriek", key, items) : ""}>${items.slice(page === 1 && !prov && items.length > 4 ? 2 : 0, PER_PAGE).map((a) => card(a, "row"))}</div>
      ${pager(base, page, items.length > PER_PAGE)}` : html`<div class="empty"><p class="empty-emoji">${c.emoji}</p><h2>Nog niks in ${c.long}${prov ? ` in ${prov.name}` : ""}</h2><p><a href="/rubriek/${key}">Bekijk heel Nederland</a>.</p></div>`}
    </div>
    ${top.length >= 2 ? html`<aside class="cat-side"><div class="side-box"><h2>🔥 Meest gelezen deze week</h2><ol class="trending trending-small">${top.map((a, i) => html`<li><span class="trend-n">${i + 1}</span><div><a href="/nieuws/${a.slug}">${a.title}</a><div class="meta">${time(a)}</div></div></li>`)}</ol></div></aside>` : ""}
  </div>
</div>`;
  return layout({
    title: `${c.long} nieuws${prov ? ` ${prov.name}` : ""}: het laatste ${c.long.toLowerCase()}-nieuws${page > 1 ? `, pagina ${page}` : ""}`,
    description: `Het laatste nieuws over ${c.long.toLowerCase()}${prov ? ` in ${prov.name}` : ""}${c.hint ? `: ${c.hint.split(",").slice(0, 4).join(",")}` : ""}. Kort en duidelijk, door en voor jongeren.`,
    canonical: `${base}${page > 1 ? `${prov ? "&" : "?"}pagina=${page}` : ""}`, body, noindex: !items.length || !!prov, active: key, feed: `/rubriek/${key}/feed.xml`,
    jsonld: [
      { "@type": "CollectionPage", url: `${config.siteUrl}/rubriek/${key}`, name: `${c.long} nieuws`, inLanguage: "nl-NL",
        ...(items.length ? { mainEntity: { "@type": "ItemList", itemListElement: items.slice(0, PER_PAGE).map((a, i) => ({ "@type": "ListItem", position: i + 1, url: `${config.siteUrl}/nieuws/${a.slug}` })) } } : {}) },
      breadcrumbJsonld([["Voorpagina", "/"], [c.long, `/rubriek/${key}`]]),
    ],
  });
}

// ---------- Zoeken ----------
export function searchPage(q) {
  const query = String(q || "").trim().slice(0, 100);
  const results = query ? DB.search(query) : [];
  const k = query.toLowerCase();
  const placeHits = query.length >= 2
    ? P.places.filter((p) => p.name.toLowerCase().startsWith(k)).sort((a, b) => ({ provincie: 0, gemeente: 1, woonplaats: 2 }[a.type] - { provincie: 0, gemeente: 1, woonplaats: 2 }[b.type])).slice(0, 8)
    : [];
  const body = html`<div class="wrap narrow">
    <h1 class="big-h">Zoeken</h1>
    <form action="/zoeken" method="get" class="searchform searchform-big" role="search">
      <label class="visually-hidden" for="q2">Zoekterm</label>
      <input id="q2" name="q" type="search" value="${query}" placeholder="Zoek nieuws of je woonplaats…" data-place-search autocomplete="off">
      <button class="btn" type="submit">Zoek</button>
      <div class="suggest" data-suggest hidden></div>
    </form>
    ${placeHits.length ? html`<h2 class="small-h">Plaatsen</h2><div class="chips">${placeHits.map((p) => html`<a class="chip" href="/${p.slug}">${icon("pin")}${p.name}<small>${p.type}</small></a>`)}</div>` : ""}
    ${query ? html`<h2 class="small-h">${results.length ? `${results.length} artikelen` : "Geen artikelen gevonden"}</h2><div class="rows">${results.map((a) => card(a, "row"))}</div>` : ""}
  </div>`;
  return layout({ title: query ? `Zoeken: ${query}` : "Zoeken", canonical: "/zoeken", body, noindex: true });
}

// ---------- Alle plaatsen ----------
export function directory() {
  const counts = DB.placeCounts();
  const body = html`<div class="wrap">
    <h1 class="big-h">Alle plaatsen</h1>
    <p class="lead-p">${P.provinces.length} provincies, ${P.gemeenten.length} gemeenten en ${P.woonplaatsTotal.toLocaleString("nl-NL")} woonplaatsen. Elke plek heeft een eigen nieuwspagina.</p>
    <div class="dir">${P.provinces.map((prov) => html`<section class="dir-prov">
      <h2><a href="/${prov.slug}">${prov.name}</a>${counts.get(prov.id) ? html` <small>${counts.get(prov.id).n}</small>` : ""}</h2>
      <ul>${P.gemeentenOf(prov.id).map((g) => html`<li><a href="/${g.slug}"${counts.get(g.id) ? raw(' class="has-news"') : ""}>${g.name}</a></li>`)}</ul>
    </section>`)}</div>
  </div>`;
  return layout({ title: "Alle provincies en gemeenten", description: "Kies je provincie, gemeente of woonplaats en lees het nieuws uit je eigen buurt.", canonical: "/plaatsen", body, active: "plaatsen" });
}

// ---------- Tip ----------
export function tipPage({ sent = false, error = null, values = {} } = {}) {
  const body = html`<div class="wrap narrow">
    <p class="kicker">Door jongeren, voor jongeren</p>
    <h1 class="big-h">Tip de redactie</h1>
    ${sent ? html`<div class="notice notice-ok"><strong>Dankjewel!</strong> Je tip is binnen. De redactie kijkt ernaar.</div>` : html`
    <p class="lead-p">Gebeurt er iets bij jou op school, in je straat of in je stad? Laat het ons weten. Je mag anoniem blijven.</p>
    ${config.whatsappTip ? html`<p><a class="btn btn-whatsapp btn-big" href="https://wa.me/${config.whatsappTip}?text=${encodeURIComponent(`Tip voor ${config.siteName}:\n\n`)}" target="_blank" rel="noopener">💬 Stuur je tip via WhatsApp</a> <span class="muted small">Foto's en video's zijn welkom. Je gaat akkoord dat we ze mogen gebruiken bij het nieuws (met jouw naam als je dat wil).</span></p>` : ""}
    ${error ? html`<div class="notice notice-err">${error}</div>` : ""}
    <form class="form" method="post" action="/tip">
      <input type="hidden" name="t" value="${Date.now()}">
      <div class="hp" aria-hidden="true"><label>Laat dit leeg <input name="website" tabindex="-1" autocomplete="off"></label></div>
      <label>Wat is er aan de hand? *<textarea name="message" rows="6" required maxlength="4000">${values.message || ""}</textarea></label>
      <label>Waar?<input name="place" maxlength="120" value="${values.place || ""}" placeholder="Woonplaats of school"></label>
      <div class="form-2">
        <label>Je naam (mag leeg)<input name="name" maxlength="80" value="${values.name || ""}"></label>
        <label>Hoe kunnen we je bereiken? (mag leeg)<input name="contact" maxlength="120" value="${values.contact || ""}" placeholder="E-mail of Instagram"></label>
      </div>
      ${values.over ? html`<input type="hidden" name="over" value="${values.over}">` : ""}
      <button class="btn btn-big" type="submit">Verstuur tip</button>
      <p class="muted small">We gebruiken je gegevens alleen om contact op te nemen over je tip. Zie <a href="/privacy">privacy</a>.</p>
    </form>`}
  </div>`;
  return layout({ title: "Tip de redactie", canonical: "/tip", body });
}

// ---------- Over ons / privacy ----------
export function about() {
  const review = config.publishMode === "review";
  const body = html`<div class="wrap narrow prose-page">
    <p class="kicker">Over ons</p>
    <h1 class="big-h">Nieuws door en voor jongeren</h1>
    <p class="lead-p">${config.siteName} maakt nieuws voor iedereen tussen ongeveer 15 en 25. Kort, duidelijk en zonder gedoe. En niet alleen het grote nieuws: elke provincie, gemeente en woonplaats in Nederland heeft een eigen pagina.</p>
    <h2>Wie we zijn</h2>
    <p>${config.siteName} wordt gemaakt door vrijwilligers. Maak kennis met <a href="/team">onze redactie</a>.</p>
    <h2>Hoe we werken</h2>
    <p>We volgen openbare informatie van onder meer politie en overheid en maken daar eigen verhalen van, in gewone taal. We gebruiken daarbij slimme hulpmiddelen, waaronder AI, om snel genoeg te zijn voor al die plekken. Hoe dat precies gaat, lees je bij <a href="/hoe-wij-werken">hoe wij werken</a>.</p>
    ${review
      ? html`<p>Elk artikel wordt nagelezen en goedgekeurd door een redacteur voordat het online komt. De redactie is verantwoordelijk voor alles wat op de site staat.</p>`
      : html`<p>Sommige artikelen worden volledig automatisch gemaakt met AI. Die artikelen zijn onderaan herkenbaar aan een melding.</p>`}
    <h2>Fout gezien?</h2>
    <p>Klopt er iets niet? Laat het ons weten via <a href="/tip">de tippagina</a>${config.contactEmail ? html` of mail naar <a href="mailto:${config.contactEmail}">${config.contactEmail}</a>` : ""}. We passen het zo snel mogelijk aan. Alle verbeteringen staan op de pagina <a href="/correcties">correcties</a>.</p>
    <h2>Meedoen?</h2>
    <p>Wil je zelf schrijven, filmen of redigeren voor ${config.siteName}? <a href="/vrijwilliger">Meld je aan als vrijwilliger</a>.</p>
  </div>`;
  return layout({ title: "Over ons", canonical: "/over-ons", body });
}

export function archive(page = 1) {
  const items = DB.archiveList({ limit: PER_PAGE + 1, offset: (page - 1) * PER_PAGE });
  const body = html`<div class="wrap">
    <p class="kicker">Archief 2026</p>
    <h1 class="big-h">Eerder in het nieuws</h1>
    <p class="lead-p">Nieuws van eerder dit jaar, per plaats terug te vinden. Bij elk bericht staat de datum waarop het gebeurde.</p>
    ${items.length ? html`<div class="rows">${items.slice(0, PER_PAGE).map((a) => card(a, "row"))}</div>${pager("/archief", page, items.length > PER_PAGE)}` : html`<div class="empty"><p class="empty-emoji">🗂️</p><h2>Het archief wordt nog gevuld</h2></div>`}
  </div>`;
  return layout({ title: page > 1 ? `Archief, pagina ${page}` : "Archief 2026", canonical: page > 1 ? `/archief?pagina=${page}` : "/archief", body, active: "archief" });
}

export function colofon() {
  const review = config.publishMode === "review";
  const row = (k, v) => (v ? html`<tr><th scope="row">${k}</th><td>${v}</td></tr>` : "");
  const body = html`<div class="wrap narrow prose-page">
    <p class="kicker">Colofon</p>
    <h1 class="big-h">Wie maakt ${config.siteName}?</h1>
    <div class="table-wrap"><table class="colofon">
      ${row("Hoofdredactie", config.editorName)}
      ${row("Uitgever", config.publisherName || config.siteName)}
      ${row("KvK", config.kvk)}
      ${config.contactEmail ? html`<tr><th scope="row">Contact</th><td><a href="mailto:${config.contactEmail}">${config.contactEmail}</a></td></tr>` : ""}
      <tr><th scope="row">Tips</th><td><a href="/tip">Tip de redactie</a></td></tr>
      <tr><th scope="row">Redactiepas</th><td><a href="/pas">Controleer een redactiepas</a></td></tr>
    </table></div>
    <h2>Verantwoordelijkheid</h2>
    <p>${review
      ? `De redactie van ${config.siteName} leest en controleert elk artikel voordat het online komt, en is verantwoordelijk voor alles wat op de site staat.`
      : `Een deel van de artikelen wordt automatisch gemaakt en niet vooraf door een redacteur gelezen. Die artikelen zijn onderaan gemarkeerd.`}</p>
    <h2>Bronnen</h2>
    <p>We baseren ons nieuws op openbare informatie van onder meer politie, Openbaar Ministerie, KNMI, inspecties en de Rijksoverheid, en op tips van lezers. Feiten checken we bij de oorspronkelijke bron.</p>
    <h2>Fout gezien?</h2>
    <p>Klopt er iets niet in een artikel? Laat het ons weten via <a href="/tip">de tippagina</a>${config.contactEmail ? html` of <a href="mailto:${config.contactEmail}">${config.contactEmail}</a>` : ""}. We passen fouten zo snel mogelijk aan. Wil je dat je naam of foto uit een artikel wordt gehaald? Neem contact op, dan kijken we er meteen naar.</p>
    <h2>Foto's</h2>
    <p>We gebruiken rechtenvrije foto's (onder meer CC0 en publiek domein) als sfeerbeeld. Een foto bij een artikel laat niet de echte personen of plek uit het nieuws zien, tenzij dat erbij staat.</p>
  </div>`;
  return layout({ title: "Colofon", canonical: "/colofon", body });
}

export function privacy() {
  const body = html`<div class="wrap narrow prose-page">
    <h1 class="big-h">Privacy</h1>
    <p class="lead-p">Kort: we volgen je niet.</p>
    <h2>Geen cookies, geen trackers</h2>
    <p>${config.siteName} gebruikt geen cookies en geen advertentie- of analysetrackers. Lettertypes en afbeeldingen komen van onze eigen server.</p>
    <h2>Wat bewaart je browser?</h2>
    <p>Als je een plek kiest ("Maak dit mijn plek") of de donkere modus aanzet, onthoudt je eigen browser dat. Die keuze komt niet bij ons terecht.</p>
    <h2>Tips</h2>
    <p>Stuur je een tip, dan bewaren we wat je invult (bericht, plaats en eventueel naam en contactgegevens) alleen om je tip te behandelen. Je kunt vragen om je gegevens te laten verwijderen via de tippagina${config.contactEmail ? html` of ${config.contactEmail}` : ""}.</p>
    <h2>Statistieken</h2>
    <p>We tellen hoeveel mensen de site bezoeken, hoe laat, welke artikelen het meest gelezen worden, via welke site je binnenkwam (bv. Google) en wat voor apparaat je gebruikt (telefoon of computer). Dat doen we zonder cookies en zonder je te volgen: om bezoekers te tellen gebruiken we een code die elke dag verandert, zodat we je niet van dag tot dag kunnen herkennen. In de statistieken staat geen IP-adres.</p>
    <h2>Redactiepassen</h2>
    <p>Medewerkers van ${config.siteName} kunnen een redactiepas krijgen. Daarvoor bewaren we hun naam, functie, pasfoto en hoe lang de pas geldig is, en als de medewerker dat wil een telefoonnummer en e-mailadres (het visitekaartje). Met de code op de pas, de QR-code of de NFC-chip kan iedereen controleren of de pas echt is en die contactgegevens zien; zonder die code zijn de gegevens niet te zien. Trekken we een pas in, dan wissen we de pasfoto en de contactgegevens meteen.</p>
    <h2>Aanmelden als vrijwilliger</h2>
    <p>Meld je je aan via <a href="/vrijwilliger">de vrijwilligerspagina</a>, dan bewaren we wat je invult (naam, e-mail, en als je dat invult telefoon, leeftijd, woonplaats, links en je bericht). Alleen de beheerders van de redactie kunnen dat zien. We gebruiken het alleen om je aanmelding te behandelen en contact met je op te nemen. Zes maanden nadat we een besluit hebben genomen, verwijderen we je aanmelding. Wil je dat eerder? Laat het ons weten.</p>
    <h2>Profielen van de redactie</h2>
    <p>Medewerkers kunnen een profiel krijgen op <a href="/team">onze redactie</a>, met naam, functie en als ze dat willen een foto, een stukje over zichzelf, hun woonplaats en een e-mailadres. Een profiel komt alleen online als de medewerker dat goed vindt, en gaat weer offline als die dat vraagt of stopt.</p>
    <h2>Beveiliging</h2>
    <p>Om de site te beschermen tegen misbruik (zoals spam, hackpogingen of overbelasting) houdt de server een logboek bij met IP-adres, tijdstip, opgevraagde pagina en browser. Dit logboek wordt na 7 dagen automatisch gewist. Bij misbruik kunnen we een IP-adres of apparaat (tijdelijk) blokkeren. De grondslag hiervoor is ons gerechtvaardigd belang: een veilige, bereikbare site.</p>
  </div>`;
  return layout({ title: "Privacy", canonical: "/privacy", body });
}

export function notFound() {
  const body = html`<div class="wrap narrow empty">
    <p class="empty-emoji" aria-hidden="true">🫥</p>
    <h1 class="big-h">Deze pagina bestaat niet (meer)</h1>
    <p>Misschien zoek je een plaats? Probeer het via de zoekbalk, of ga naar de <a href="/">voorpagina</a>.</p>
    <form action="/zoeken" method="get" class="searchform searchform-big" role="search">
      <label class="visually-hidden" for="q404">Zoek</label>
      <input id="q404" name="q" type="search" placeholder="Zoek nieuws of je woonplaats…" data-place-search autocomplete="off">
      <button class="btn" type="submit">Zoek</button>
      <div class="suggest" data-suggest hidden></div>
    </form>
  </div>`;
  return layout({ title: "Niet gevonden", canonical: "/404", body, noindex: true });
}
