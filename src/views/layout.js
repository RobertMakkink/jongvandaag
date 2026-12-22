// Het "frame" van elke pagina: head, ticker, menu en footer.
import { config } from "../config.js";
import { html, raw, esc } from "../util.js";
import { CATEGORIES } from "../categories.js";
import { provinces } from "../places.js";
import { latest } from "../db.js";

export const ASSET_V = Date.now().toString(36); // cache-buster per herstart

// Vaste gegevens over de site, voor zoekmachines (Google News, Discover, kennispaneel)
export function orgJsonld() {
  return {
    "@type": "NewsMediaOrganization", "@id": `${config.siteUrl}/#organisatie`, name: config.siteName, url: `${config.siteUrl}/`,
    logo: { "@type": "ImageObject", url: `${config.siteUrl}/static/img/icon-512.png`, width: 512, height: 512 },
    description: config.tagline, publishingPrinciples: `${config.siteUrl}/hoe-wij-werken`, correctionsPolicy: `${config.siteUrl}/hoe-wij-werken#fouten`,
    ethicsPolicy: `${config.siteUrl}/hoe-wij-werken`, verificationFactCheckingPolicy: `${config.siteUrl}/hoe-wij-werken#bronnen`,
    actionableFeedbackPolicy: `${config.siteUrl}/hoe-wij-werken#klachten`, masthead: `${config.siteUrl}/team`,
    ...(config.contactEmail ? { email: config.contactEmail } : {}),
    ...(config.socialLinks.length ? { sameAs: config.socialLinks } : {}),
  };
}
/** Kruimelpad als gestructureerde gegevens. crumbs: [[naam, pad], ...] */
export function breadcrumbJsonld(crumbs) {
  return { "@type": "BreadcrumbList", itemListElement: crumbs.map(([name, path], i) => ({ "@type": "ListItem", position: i + 1, name, item: config.siteUrl + path })) };
}

export function layout({ title, description = config.tagline, canonical = "/", body, image = null, imageAlt = "", type = "website", noindex = false, jsonld = null, feed = null, head = "", active = null, preload = null }) {
  const fullTitle = title ? `${title} | ${config.siteName}` : `${config.siteName}: ${config.tagline}`;
  const url = config.siteUrl + canonical;
  const ogImage = image ? (image.startsWith("http") ? image : config.siteUrl + image) : `${config.siteUrl}/static/img/og.png`;
  const ticker = latest({ limit: 10 });
  const tickerLinks = ticker.map((a) => html`<a href="/nieuws/${a.slug}">${a.emoji ? a.emoji + " " : ""}${a.title}</a>`);
  return "<!doctype html>" + html`
<html lang="nl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${fullTitle}</title>
<meta name="description" content="${description}">
<link rel="canonical" href="${url}">
${raw(noindex ? '<meta name="robots" content="noindex,follow">' : '<meta name="robots" content="index,follow,max-image-preview:large,max-snippet:-1,max-video-preview:-1">')}
${config.googleVerification ? html`<meta name="google-site-verification" content="${config.googleVerification}">` : ""}
${config.bingVerification ? html`<meta name="msvalidate.01" content="${config.bingVerification}">` : ""}
${preload ? html`<link rel="preload" as="image" href="${preload.src}"${preload.srcset ? raw(` imagesrcset="${esc(preload.srcset)}" imagesizes="${esc(preload.sizes || "100vw")}"`) : ""} fetchpriority="high">` : ""}
<meta property="og:site_name" content="${config.siteName}">
<meta property="og:type" content="${type}">
<meta property="og:title" content="${title || config.siteName}">
<meta property="og:description" content="${description}">
<meta property="og:url" content="${url}">
<meta property="og:image" content="${ogImage}">
${ogImage.includes("/media/") ? raw('<meta property="og:image:width" content="1200"><meta property="og:image:height" content="675">') : ""}
${imageAlt ? html`<meta property="og:image:alt" content="${imageAlt}">` : ""}
<meta name="twitter:image" content="${ogImage}">
<meta name="twitter:title" content="${title || config.siteName}">
<meta name="twitter:description" content="${description}">
<meta property="og:locale" content="nl_NL">
<meta name="twitter:card" content="summary_large_image">
<meta name="theme-color" content="#F7F4EE" media="(prefers-color-scheme: light)">
<meta name="theme-color" content="#0F0E13" media="(prefers-color-scheme: dark)">
<link rel="icon" href="/static/img/icon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="/static/img/icon-180.png">
<link rel="manifest" href="/manifest.webmanifest">
<link rel="preload" href="/static/fonts/bricolage.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="/static/css/site.css?v=${ASSET_V}">
<link rel="alternate" type="application/rss+xml" title="${config.siteName}" href="${feed || "/feed.xml"}">
<script>try{var t=localStorage.getItem("jv-theme");if(t)document.documentElement.dataset.theme=t}catch(e){}</script>
${jsonld ? raw(`<script type="application/ld+json">${JSON.stringify(Array.isArray(jsonld) ? { "@context": "https://schema.org", "@graph": jsonld } : jsonld).replace(/</g, "\\u003c")}</script>`) : ""}
${raw(head)}
</head>
<body>
<a class="skip" href="#main">Naar de inhoud</a>
${ticker.length ? html`<div class="ticker" role="region" aria-label="Net binnen">
  <span class="ticker-live"><i></i>Net binnen</span>
  <div class="ticker-viewport"><div class="ticker-track">${tickerLinks}<span aria-hidden="true" class="ticker-dup">${tickerLinks}</span></div></div>
</div>` : ""}
<header class="top">
  <div class="top-inner">
    <a class="logo" href="/" aria-label="${config.siteName}, naar de voorpagina">${logoMark()}</a>
    <div class="top-actions">
      <button class="icon-btn" type="button" data-open-search aria-label="Zoeken">${icon("search")}</button>
      <button class="icon-btn" type="button" data-theme-toggle aria-label="Licht of donker">${icon("moon")}</button>
      <a class="btn btn-tip" href="/tip">Tip ons</a>
    </div>
  </div>
  ${catbar(active)}
  <div class="searchpanel" hidden data-searchpanel>
    <form action="/zoeken" method="get" role="search" class="searchform">
      <label class="visually-hidden" for="q">Zoek nieuws of een plaats</label>
      <input id="q" name="q" type="search" placeholder="Zoek nieuws of je woonplaats…" autocomplete="off" data-place-search>
      <button class="btn" type="submit">Zoek</button>
      <div class="suggest" data-suggest hidden></div>
    </form>
  </div>
</header>
<main id="main">
${body}
</main>
<footer class="foot">
  <div class="foot-inner">
    <div class="foot-brand">
      <a class="logo logo-foot" href="/">${logoMark()}</a>
      <p>${config.tagline}. Elke dag het nieuws uit heel Nederland, en uit jouw eigen stad of dorp.</p>
      <a class="btn btn-ghost" href="/tip">Heb jij nieuws? Tip de redactie</a>
    </div>
    <div>
      <h2>Provincies</h2>
      <ul class="foot-list">${provinces.map((p) => html`<li><a href="/${p.slug}">${p.name}</a></li>`)}</ul>
    </div>
    <div>
      <h2>Rubrieken</h2>
      <ul class="foot-list">${Object.entries(CATEGORIES).map(([k, c]) => html`<li><a href="/rubriek/${k}">${c.long}</a></li>`)}</ul>
    </div>
    <div>
      <h2>${config.siteName}</h2>
      <ul class="foot-list">
        <li><a href="/over-ons">Over ons</a></li>
        <li><a href="/team">Onze redactie</a></li>
        <li><a href="/hoe-wij-werken">Hoe wij werken</a></li>
        <li><a href="/correcties">Correcties</a></li>
        <li><a href="/vrijwilliger">Word vrijwilliger</a></li>
        <li><a href="/archief">Archief 2026</a></li>
        <li><a href="/colofon">Colofon</a></li>
        <li><a href="/tip">Tip de redactie</a></li>
        <li><a href="/plaatsen">Alle plaatsen</a></li>
        <li><a href="/privacy">Privacy</a></li>
        <li><a href="/feed.xml">RSS</a></li>
      </ul>
    </div>
  </div>
  <p class="foot-small">© ${new Date().getFullYear()} ${config.siteName}</p>
</footer>
${bottomNav(active)}
<script src="/static/js/site.js?v=${ASSET_V}" defer></script>
</body>
</html>`;
}

/** Rubriekenbalk: op elke pagina, op mobiel te swipen. De huidige rubriek licht op. */
function catbar(active) {
  const chip = (key, href, emoji, label, color = null) => {
    const on = active === key;
    return html`<a class="cat-chip${on ? " on" : ""}" href="${href}"${on ? raw(' aria-current="page"') : ""}${color ? raw(` style="--c:${color}"`) : ""}><span class="cat-emoji" aria-hidden="true">${emoji}</span>${label}</a>`;
  };
  return html`<nav class="catbar" aria-label="Rubrieken" data-catbar>
    <div class="catbar-track">
      ${chip("home", "/", "🔥", "Alles")}
      ${Object.entries(CATEGORIES).map(([k, c]) => chip(k, `/rubriek/${k}`, c.emoji, c.label, c.color))}
      ${chip("plaatsen", "/plaatsen", "📍", "Plaatsen")}
      ${chip("archief", "/archief", "🗂️", "Archief")}
    </div>
  </nav>`;
}

/** Menubalk onderin op mobiel, zoals in een app. */
function bottomNav(active) {
  return html`<nav class="bottomnav" aria-label="Snel naar">
    <a href="/"${active === "home" ? raw(' class="on" aria-current="page"') : ""}><span aria-hidden="true">🏠</span>Home</a>
    <a href="/plaatsen" data-myplace-link${active === "plaatsen" ? raw(' class="on"') : ""}><span aria-hidden="true">📍</span><b data-myplace-label>Mijn plek</b></a>
    <button type="button" data-open-search><span aria-hidden="true">🔍</span>Zoeken</button>
    <a href="/archief"${active === "archief" ? raw(' class="on"') : ""}><span aria-hidden="true">🗂️</span>Archief</a>
    <a href="/tip"><span aria-hidden="true">💡</span>Tip</a>
  </nav>`;
}

export function logoMark() {
  return raw(`<span class="logo-jong">jong</span><span class="logo-vandaag">vandaag</span><span class="logo-dot" aria-hidden="true"></span>`);
}

const ICONS = {
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  moon: '<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/>',
  pin: '<path d="M12 22s7-6.2 7-12a7 7 0 1 0-14 0c0 5.8 7 12 7 12z"/><circle cx="12" cy="10" r="2.5"/>',
  share: '<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="m8.6 13.5 6.8 4M15.4 6.5l-6.8 4"/>',
  link: '<path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7"/><path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/>',
  arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  rss: '<path d="M4 11a9 9 0 0 1 9 9M4 4a16 16 0 0 1 16 16"/><circle cx="5" cy="19" r="1"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  check: '<path d="m5 12 5 5L20 7"/>',
};
export function icon(name) {
  return raw(`<svg class="icon" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] || ""}</svg>`);
}

export { esc };
