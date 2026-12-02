// Herbruikbare bouwstenen: kaartjes, labels, kaart van Nederland.
import { html, raw, timeAgo, nlDate } from "../util.js";
import { cat } from "../categories.js";
import { byId, NL_MAP } from "../places.js";
import { placesOf } from "../db.js";
import { icon } from "./layout.js";

export const imgSrc = (a) => (a.image ? `/media/${a.image}` : `/cover/${a.id}.svg`);

export function primaryPlace(a) {
  const rows = placesOf(a.id);
  const ps = rows.map((r) => byId.get(r.place_id)).filter(Boolean);
  const order = { woonplaats: 0, gemeente: 1, provincie: 2 };
  const prim = rows.find((r) => r.primary_place) && byId.get(rows.find((r) => r.primary_place).place_id);
  return prim || ps.sort((x, y) => order[x.type] - order[y.type])[0] || null;
}

export function sticker(category, { link = true } = {}) {
  const c = cat(category);
  const inner = html`<span class="sticker" style="--c:${c.color}">${c.label}</span>`;
  return link ? html`<a class="sticker-link" href="/rubriek/${category}">${inner}</a>` : inner;
}

export function placeTag(p) {
  if (!p) return "";
  return html`<a class="place-tag" href="/${p.slug}">${icon("pin")}${p.name}</a>`;
}

export const dayOnly = (iso) => nlDate(iso).split(",")[0];

export function time(a) {
  if (a.archive && a.news_date) {
    return html`<time datetime="${a.news_date}" class="archive-date">Archief · ${dayOnly(a.news_date)}</time>`;
  }
  const iso = a.published_at || a.created_at;
  return html`<time datetime="${iso}" title="${nlDate(iso)}" data-ago>${timeAgo(iso)}</time>`;
}

/** Kaartje voor een artikel. variant: lead | big | card | row | mini */
export function card(a, variant = "card", { eager = false } = {}) {
  const c = cat(a.category);
  const p = primaryPlace(a);
  const small = /^[0-9a-f]{16}\.webp$/.test(a.image || "") ? `/media/${a.image.replace(".webp", "-600.webp")}` : null;
  const img = small
    ? html`<img src="${imgSrc(a)}" srcset="${small} 600w, ${imgSrc(a)} 1200w" sizes="${variant === "lead" ? "(max-width: 900px) 100vw, 800px" : "(max-width: 640px) 100vw, 400px"}" alt="${a.image_alt || ""}" loading="${eager ? "eager" : "lazy"}" decoding="async" width="1200" height="675">`
    : html`<img src="${imgSrc(a)}" alt="${a.image_alt || ""}" loading="${eager ? "eager" : "lazy"}" decoding="async" width="1200" height="675">`;
  if (variant === "mini") {
    return html`<li class="mini" style="--c:${c.color}" data-id="${a.id}">
      <a href="/nieuws/${a.slug}"><span class="mini-emoji" aria-hidden="true">${a.emoji || c.emoji}</span><span class="mini-title">${a.title}</span></a>
      <div class="meta">${time(a)}${p ? html`<span class="dotsep">·</span>${p.name}` : ""}</div>
    </li>`;
  }
  if (variant === "row") {
    return html`<article class="row" style="--c:${c.color}" data-id="${a.id}">
      <a class="row-img" href="/nieuws/${a.slug}" tabindex="-1" aria-hidden="true">${img}</a>
      <div class="row-body">
        <div class="meta">${a.live === 1 ? html`<span class="sticker sticker-live">🔴 LIVE</span>` : ""}${sticker(a.category)}${time(a)}${placeTag(p)}</div>
        <h3><a href="/nieuws/${a.slug}">${a.title}</a></h3>
        <p class="dek">${a.dek}</p>
      </div>
    </article>`;
  }
  return html`<article class="card card-${variant}" style="--c:${c.color}">
    <a class="card-img" href="/nieuws/${a.slug}" tabindex="-1" aria-hidden="true">${img}${a.emoji && a.image ? html`<span class="card-emoji">${a.emoji}</span>` : ""}</a>
    <div class="card-body">
      <div class="meta">${sticker(a.category)}${time(a)}</div>
      <h${variant === "lead" ? 2 : 3}><a href="/nieuws/${a.slug}">${a.title}</a></h${variant === "lead" ? 2 : 3}>
      ${variant !== "card" || a.dek.length < 160 ? html`<p class="dek">${a.dek}</p>` : ""}
      ${p ? html`<div class="card-foot">${placeTag(p)}</div>` : ""}
    </div>
  </article>`;
}

export function aiNote(a) {
  if (!a.ai_label) return "";
  if (a.archive) return html`<p class="ai-note">${icon("check")}Dit archiefartikel is automatisch gemaakt met behulp van AI op basis van openbare informatie, en niet door een redacteur nagelezen.</p>`;
  return html`<p class="ai-note">${icon("check")}Dit artikel is automatisch gemaakt met behulp van AI en daarna niet door een redacteur nagelezen.</p>`;
}

export function demoBadge(a) {
  return a.demo ? html`<span class="demo-badge" title="Voorbeeldartikel, niet echt">DEMO</span>` : "";
}

/** Klikbare kaart van Nederland met de 12 provincies. */
export function nlMap({ active = null, counts = new Map() } = {}) {
  const paths = NL_MAP.provinces.map((p) => {
    const prov = [...byId.values()].find((x) => x.type === "provincie" && x.slug === p.slug);
    const n = prov ? counts.get(prov.id)?.n || 0 : 0;
    return html`<a href="/${p.slug}" class="map-prov${active === p.slug ? " is-active" : ""}" aria-label="${p.name}${n ? `, ${n} berichten` : ""}">
      <path d="${p.d}"><title>${p.name}</title></path>
    </a>`;
  });
  return html`<svg class="nl-map" viewBox="${NL_MAP.viewBox}" role="img" aria-label="Kaart van Nederland, kies je provincie">${paths}</svg>`;
}

export function pager(base, page, hasMore) {
  if (page <= 1 && !hasMore) return "";
  const sep = base.includes("?") ? "&" : "?";
  return html`<nav class="pager" aria-label="Meer pagina's">
    ${page > 1 ? html`<a class="btn btn-ghost" href="${page === 2 ? base : `${base}${sep}pagina=${page - 1}`}">← Nieuwer</a>` : raw("<span></span>")}
    <span class="pager-n">Pagina ${page}</span>
    ${hasMore ? html`<a class="btn" href="${base}${sep}pagina=${page + 1}">Ouder nieuws →</a>` : raw("<span></span>")}
  </nav>`;
}

export function sectionHead(title, { href = null, color = null, kicker = null } = {}) {
  return html`<div class="section-head"${color ? raw(` style="--c:${color}"`) : ""}>
    <h2>${kicker ? html`<span class="kicker">${kicker}</span>` : ""}${title}</h2>
    ${href ? html`<a class="more" href="${href}">Alles ${icon("arrow")}</a>` : ""}
  </div>`;
}
