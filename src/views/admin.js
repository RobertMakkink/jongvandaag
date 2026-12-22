// Redactiescherm: artikelen nalezen, aanpassen, goedkeuren of afwijzen. Werkt ook op je telefoon.
import { config } from "../config.js";
import { html, raw, nlDate, timeAgo } from "../util.js";
import { CATEGORIES, cat } from "../categories.js";
import { renderMarkdown } from "../markdown.js";
import { db, placesOf, getSetting } from "../db.js";
import { byId } from "../places.js";
import { SOURCE_LABELS } from "../sources/index.js";
import { imgSrc } from "./components.js";
import { ASSET_V } from "./layout.js";
import { quota } from "../pipeline.js";
import { similarArticles } from "../dedupe.js";
import * as T from "../team.js";

// Wie bekijkt de redactie nu? (wordt per verzoek gezet door de server)
export const viewer = { name: "", role: "" };

// Naam van de huidige pagina op de menuknop (telefoon)
const MENU_NAMEN = {
  snel: "⚡ Snel keuren", lijst: "☰ Lijst keuren", live: "🔴 Liveblog", nieuw: "✍️ Nieuw artikel", radar: "📡 Radar",
  review: "Te keuren", published: "Online", draft: "Concepten", rejected: "Afgewezen", archief: "Archief", tips: "Tips",
  stats: "📊 Bezoekers", security: "🛡️ Beveiliging", status: "Status", users: "👥 Gebruikers", passen: "🪪 Passen", team: "🙋 Team", account: "👤 Account",
};

export function shell(title, body, active = "", { refresh = 0 } = {}) {
  const n = db.prepare("SELECT COUNT(*) n FROM articles WHERE (status = 'review' OR (status = 'published' AND ai_label = 1)) AND archive = 0").get().n;
  const tips = db.prepare("SELECT COUNT(*) n FROM tips WHERE handled = 0").get().n;
  let liveOpen = [];
  try { liveOpen = db.prepare("SELECT id, title FROM articles WHERE live = 1 AND status != 'rejected' ORDER BY live_started_at DESC LIMIT 3").all(); } catch { /* nog geen liveblogs */ }
  let aanmeld = 0;
  try { aanmeld = viewer.role === "beheerder" ? T.nieuweAanmeldingen() : 0; } catch { /* nog geen tabel */ }
  let radarMissing = 0;
  try { radarMissing = db.prepare("SELECT COUNT(*) n FROM radar_clusters WHERE sites >= 3 AND article_id IS NULL AND dismissed = 0 AND last_seen >= ?").get(new Date(Date.now() - 12 * 3600_000).toISOString()).n; } catch { /* radar nog niet gestart */ }
  return "<!doctype html>" + html`<html lang="nl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${n ? `(${n}) ` : ""}${title} | Redactie ${config.siteName}</title><meta name="robots" content="noindex,nofollow">
${refresh ? raw(`<meta http-equiv="refresh" content="${refresh}">`) : ""}
<link rel="stylesheet" href="/static/css/site.css?v=${ASSET_V}"><link rel="stylesheet" href="/static/css/admin.css?v=${ASSET_V}"></head>
<body class="admin">
<header class="adm-top">
  <a class="logo" href="/redactie"><span class="logo-jong">jong</span><span class="logo-vandaag">vandaag</span><span class="logo-dot"></span><span class="adm-badge">redactie</span></a>
  <button class="adm-menu-knop" type="button" aria-expanded="false" aria-controls="adm-nav">
    <span aria-hidden="true">☰</span> ${MENU_NAMEN[active] || "Menu"}${n + tips + radarMissing + aanmeld ? html` <b aria-label="${n + tips + radarMissing + aanmeld} wachten op je">${n + tips + radarMissing + aanmeld}</b>` : ""}
  </button>
  <nav class="adm-nav" id="adm-nav">
    <a href="/redactie/snel" class="${active === "snel" ? "on" : ""}">⚡ Snel keuren${n ? html` <b>${n}</b>` : ""}</a>
    <a href="/redactie/lijst" class="${active === "lijst" ? "on" : ""}">☰ Lijst keuren</a>
    ${liveOpen.map((l) => html`<a href="/redactie/live/${l.id}" class="adm-live${active === "live" ? " on" : ""}">🔴 Live: ${l.title.slice(0, 28)}${l.title.length > 28 ? "…" : ""}</a>`)}
    <a href="/redactie/nieuw" class="${active === "nieuw" ? "on" : ""}">✍️ Nieuw artikel</a>
    <a href="/redactie/radar" class="${active === "radar" ? "on" : ""}">📡 Radar${radarMissing ? html` <b>${radarMissing}</b>` : ""}</a>
    <a href="/redactie" class="${active === "review" ? "on" : ""}">Te keuren</a>
    <a href="/redactie?status=published" class="${active === "published" ? "on" : ""}">Online</a>
    <a href="/redactie?status=draft" class="${active === "draft" ? "on" : ""}">Concepten</a>
    <a href="/redactie?status=rejected" class="${active === "rejected" ? "on" : ""}">Afgewezen</a>
    <a href="/redactie?status=archief" class="${active === "archief" ? "on" : ""}">Archief</a>
    <a href="/redactie/tips" class="${active === "tips" ? "on" : ""}">Tips${tips ? html` <b>${tips}</b>` : ""}</a>
    <a href="/redactie/statistieken" class="${active === "stats" ? "on" : ""}">📊 Bezoekers</a>
    <a href="/redactie/beveiliging" class="${active === "security" ? "on" : ""}">🛡️ Beveiliging</a>
    <a href="/redactie/status" class="${active === "status" ? "on" : ""}">Status</a>
    ${viewer.role === "beheerder" ? html`<a href="/redactie/gebruikers" class="${active === "users" ? "on" : ""}">👥 Gebruikers</a><a href="/redactie/passen" class="${active === "passen" ? "on" : ""}">🪪 Passen</a>` : ""}
    <a href="/redactie/team" class="${active === "team" ? "on" : ""}">🙋 Team${aanmeld ? html` <b>${aanmeld}</b>` : ""}</a>
    <a href="/redactie/account" class="${active === "account" ? "on" : ""}">👤 ${viewer.name || "Account"}</a>
    <a href="/" target="_blank">Site ↗</a>
  </nav>
</header>
<main class="adm-main">${body}</main>
<script src="/static/js/admin.js?v=${ASSET_V}" defer></script>
</body></html>`;
}

const sourceOf = (a) => (a.source_item_id ? db.prepare("SELECT * FROM source_items WHERE id = ?").get(a.source_item_id) : null);

/** Lijst keuren: 25 tot 100 artikelen per pagina; per artikel ✓ online, ✗ weg of later. */
const MAANDEN = ["jan", "feb", "mrt", "apr", "mei", "jun", "jul", "aug", "sep", "okt", "nov", "dec"];

export function listReview(items, { total = 0, f = {}, months = [], cats = {}, kinds = {} } = {}) {
  const qs = new URLSearchParams(Object.entries(f).filter(([, v]) => v)).toString();
  // Link met één filter aangepast (en terug naar de eerste pagina)
  const link = (change) => "/redactie/lijst?" + new URLSearchParams(Object.entries({ ...f, ...change }).filter(([, v]) => v)).toString();
  const chip = (on, href, label, n = null) => html`<a class="fchip${on ? " on" : ""}" href="${href}">${label}${n != null ? html`<b>${n}</b>` : ""}</a>`;
  const body = html`
  <h1>Lijst keuren</h1>
  <div class="lr-filters">
    <div class="frow"><span class="flabel">Soort</span>
      ${chip(!f.soort, link({ soort: "", maand: "" }), "Alles", (kinds.vers || 0) + (kinds.archief || 0))}
      ${chip(f.soort === "vers", link({ soort: "vers", maand: "" }), "🔴 Vers nieuws", kinds.vers || 0)}
      ${chip(f.soort === "archief", link({ soort: "archief", maand: "" }), "🗂️ Archief", kinds.archief || 0)}
    </div>
    <div class="frow"><span class="flabel">Rubriek</span><div class="fscroll">
      ${chip(!f.rubriek, link({ rubriek: "" }), "Alle")}
      ${Object.entries(CATEGORIES).filter(([k]) => cats[k]).map(([k, c]) => chip(f.rubriek === k, link({ rubriek: k }), `${c.emoji} ${c.label}`, cats[k]))}
    </div></div>
    <div class="frow"><span class="flabel">Maand</span><div class="fscroll">
      ${chip(!f.maand, link({ maand: "" }), "Alle")}
      ${months.map(({ m, n }) => chip(f.maand === m, link({ maand: m }), `${MAANDEN[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`, n))}
    </div></div>
    <div class="frow"><span class="flabel">Per pagina</span>
      ${[25, 50, 100].map((n) => chip((f.per || 50) === n, link({ per: n }), String(n)))}
    </div>
  </div>
  <p class="adm-help"><strong>${total}</strong> te keuren in deze selectie. Lees per artikel de kop en intro (klik op "hele tekst" bij twijfel). Alles staat op ✓; zet wat niet klopt op ✗ en druk onderaan op de knop. Goedgekeurd gaat direct online, zonder AI-label, onder jouw verantwoordelijkheid.</p>
  ${items.length ? html`
  <form method="post" action="/redactie/lijst?${qs}" class="lr">
    <div class="lr-tools"><button type="button" class="btn btn-ghost" data-all="ok">Alles ✓</button><button type="button" class="btn btn-ghost" data-all="later">Alles later</button></div>
    ${items.map((a) => {
      const c = cat(a.category);
      const pl = placesOf(a.id).map((r) => byId.get(r.place_id)).filter(Boolean).filter((p) => p.type !== "provincie");
      return html`<div class="lr-row" style="--c:${c.color}">
        <img src="${imgSrc(a)}" alt="" loading="lazy">
        <div class="lr-text">
          <div class="lr-meta"><span class="sticker" style="--c:${c.color}">${c.label}</span>${a.news_date ? html`<span class="muted">${nlDate(a.news_date).split(",")[0]}</span>` : ""}${pl.length ? html`<span class="muted">📍 ${pl.slice(0, 2).map((p) => p.name).join(", ")}</span>` : ""}</div>
          <strong>${a.title}</strong>
          <p>${a.dek}</p>
          <details><summary>hele tekst</summary><div class="prose">${raw(renderMarkdown(a.body))}</div></details>
        </div>
        <fieldset class="lr-choice" aria-label="Beslissing">
          <label class="ok"><input type="radio" name="d_${a.id}" value="ok" checked> ✓</label>
          <label class="no"><input type="radio" name="d_${a.id}" value="weg"> ✗</label>
          <label class="la"><input type="radio" name="d_${a.id}" value="later"> later</label>
        </fieldset>
      </div>`;
    })}
    <div class="lr-submit"><button class="btn btn-big" name="action" value="save">Opslaan: ✓ online, ✗ weg</button></div>
  </form>` : html`<p class="adm-empty">Niks te keuren in deze selectie. 🎉</p>`}
  ${total ? html`<form method="post" action="/redactie/lijst/weg?${qs}" class="lr-bulk">
    <p class="adm-help">Wil je deze hele selectie (${total} artikelen) niet op de site? Dan kun je ze in één keer afwijzen. Ze komen dan niet online.</p>
    <button class="btn btn-danger" name="action" value="delete">✗ Hele selectie afwijzen (${total})</button>
  </form>` : ""}`;
  return shell("Lijst keuren", body, "lijst");
}

/** Snel keuren: één artikel per scherm, grote knoppen, daarna meteen het volgende. */
export function quick(a, { left = 0, leftArchive = 0, skip = "" } = {}) {
  if (!a) {
    return shell("Snel keuren", html`<div class="quick-done"><p class="empty-emoji">🎉</p><h1>Alles is gekeurd</h1>
      <p class="adm-help">Nieuwe artikelen verschijnen hier vanzelf. Je krijgt een melding op je telefoon zodra er iets klaarstaat.</p>
      <p><a class="btn btn-ghost" href="/redactie/snel">Opnieuw kijken</a></p></div>`, "snel", { refresh: 60 });
  }
  const c = cat(a.category);
  const src = sourceOf(a);
  const pl = placesOf(a.id).map((r) => byId.get(r.place_id)).filter(Boolean).filter((p) => p.type !== "provincie");
  const body = html`
  <article class="quick" style="--c:${c.color}">
    <p class="quick-count">${left} te keuren${leftArchive ? ` (+ ${leftArchive} archief)` : ""}${a.archive && a.news_date ? html` · <b>archief, nieuws van ${nlDate(a.news_date).split(",")[0]}</b>` : ""}</p>
    ${(() => { const sim = similarArticles(a.title, a.dek, { excludeId: a.id, limit: 2 }).filter((x) => x.created_at <= a.created_at || x.status === "published"); return sim.length ? html`<p class="quick-dup">⚠️ Lijkt op een artikel dat er al is: ${sim.map((x) => html`<a href="${x.status === "published" ? `/nieuws/${x.slug}` : `/redactie/artikel/${x.id}`}" target="_blank">${x.title}</a>`)}. Dubbel? Klik op ✗ Weg.</p>` : ""; })()}
    ${a.status === "published" ? html`<p class="quick-live">● Staat al online met AI-melding. Keur je goed, dan verdwijnt de melding. Weg = offline halen.</p>` : ""}
    <img class="quick-img" src="${imgSrc(a)}" alt="">
    <div class="quick-meta"><span class="sticker" style="--c:${c.color}">${c.label}</span>${pl.length ? html`<span class="muted">📍 ${pl.map((p) => p.name).join(", ")}</span>` : a.is_national ? html`<span class="muted">landelijk</span>` : ""}</div>
    <h1>${a.emoji} ${a.title}</h1>
    <p class="article-dek">${a.dek}</p>
    <div class="prose">${raw(renderMarkdown(a.body))}</div>
    ${src ? html`<details class="quick-src"><summary>Bron bekijken (alleen voor de redactie)</summary><p><a href="${src.url}" target="_blank" rel="noopener noreferrer">${src.title}</a></p><pre class="adm-pre">${src.text}</pre></details>` : ""}
  </article>
  <form method="post" action="/redactie/snel/${a.id}" class="quick-bar">
    <input type="hidden" name="skip" value="${skip}">
    <button class="btn btn-danger" name="action" value="reject" aria-label="Afwijzen">✗ Weg</button>
    <a class="btn btn-ghost" href="/redactie/artikel/${a.id}">✎ Bewerk</a>
    <button class="btn btn-ghost" name="action" value="later">Later</button>
    <button class="btn quick-ok" name="action" value="approve">✓ Online</button>
  </form>
  <p class="quick-keys">Sneltoetsen: <kbd>J</kbd> online · <kbd>X</kbd> weg · <kbd>L</kbd> later · <kbd>E</kbd> bewerken</p>`;
  return shell("Snel keuren", body, "snel");
}

export function list(status = "review", page = 1) {
  const per = 30;
  const isArch = status === "archief";
  const items = isArch
    ? db.prepare("SELECT * FROM articles WHERE status = 'published' AND archive = 1 ORDER BY ai_label DESC, news_date DESC LIMIT ? OFFSET ?").all(per + 1, (page - 1) * per)
    : db.prepare(`SELECT * FROM articles WHERE status = ? ${status === "published" ? "AND archive = 0" : ""} ORDER BY ${status === "review" ? "created_at" : "COALESCE(published_at, created_at)"} DESC LIMIT ? OFFSET ?`).all(status, per + 1, (page - 1) * per);
  const titles = { review: "Te keuren", published: "Online", rejected: "Afgewezen", archief: "Archief", draft: "Concepten (zelf geschreven)" };
  const body = html`
  <h1>${titles[status] || status}</h1>
  ${isArch ? html`<p class="adm-help">Archiefartikelen staan online met een AI-melding. Lees je er een na en klik je op <strong>Goedkeuren</strong>, dan verdwijnt de melding bij dat artikel.</p>` : ""}
  ${status === "review" && items.length ? html`<p><a class="btn btn-big" href="/redactie/snel">⚡ Snel keuren: één voor één, met grote knoppen</a></p>` : ""}
  ${status === "review" ? html`<p class="adm-help">Deze lijst ververst zichzelf elke minuut. Lees elk artikel na en check de feiten met de bron (alleen jij ziet de bron). Goedgekeurd = direct online, zonder AI-label, onder verantwoordelijkheid van de redactie.</p>` : ""}
  ${items.length ? "" : html`<p class="adm-empty">Niks hier. ${status === "review" ? "Nieuwe artikelen verschijnen hier automatisch." : ""}</p>`}
  <div class="adm-list">${items.slice(0, per).map((a) => {
    const c = cat(a.category);
    const src = sourceOf(a);
    const pl = placesOf(a.id).map((r) => byId.get(r.place_id)).filter(Boolean).filter((p) => p.type !== "provincie");
    return html`<details class="adm-item" style="--c:${c.color}">
      <summary>
        <img src="${imgSrc(a)}" alt="" loading="lazy">
        <div>
          <span class="sticker" style="--c:${c.color}">${c.label}</span>
          <strong>${Date.now() - new Date(a.created_at).getTime() < 30 * 60_000 && status === "review" ? html`<span class="adm-fresh">VERS</span> ` : ""}${a.emoji} ${a.title}</strong>
          <small>${timeAgo(a.created_at)}${pl.length ? ` · ${pl.map((p) => p.name).join(", ")}` : a.is_national ? " · landelijk" : ""}${src ? ` · ${SOURCE_LABELS[src.source] || src.source}` : ""}</small>
        </div>
      </summary>
      <div class="adm-preview">
        <p class="article-dek">${a.dek}</p>
        <div class="prose">${raw(renderMarkdown(a.body))}</div>
        ${src ? html`<p class="adm-source">Bron (alleen voor de redactie): <a href="${src.url}" target="_blank" rel="noopener noreferrer">${src.title}</a></p>` : ""}
      </div>
      <form method="post" action="/redactie/artikel/${a.id}" class="adm-actions">
        ${isArch && a.ai_label ? html`<button class="btn" name="action" value="approve">Goedkeuren (AI-melding weg)</button>` : ""}
        ${status !== "published" && !isArch ? html`<button class="btn" name="action" value="approve">Goedkeuren &amp; online</button>` : html`<button class="btn btn-ghost" name="action" value="unpublish">Offline halen</button>`}
        <a class="btn btn-ghost" href="/redactie/artikel/${a.id}">Bewerken</a>
        ${status !== "rejected" ? html`<button class="btn btn-danger" name="action" value="reject">Afwijzen</button>` : ""}
        ${status === "published" ? html`<a class="btn btn-ghost" href="/nieuws/${a.slug}" target="_blank">Bekijk ↗</a>` : ""}
      </form>
    </details>`;
  })}</div>
  <nav class="pager">${page > 1 ? html`<a class="btn btn-ghost" href="/redactie?status=${status}&pagina=${page - 1}">← Vorige</a>` : raw("<span></span>")}${items.length > per ? html`<a class="btn btn-ghost" href="/redactie?status=${status}&pagina=${page + 1}">Volgende →</a>` : ""}</nav>`;
  return shell(titles[status] || "Redactie", body, status, { refresh: status === "review" && page === 1 ? 60 : 0 });
}

export function edit(a, { saved = false, fout = "" } = {}) {
  const src = sourceOf(a);
  const profielen = T.auteurs();
  const correcties = T.correctiesBij(a.id);
  const pl = placesOf(a.id).map((r) => byId.get(r.place_id)).filter(Boolean);
  const body = html`
  <p><a href="/redactie">← Terug</a></p>
  <h1>${a.status === "draft" ? "Zelf schrijven" : "Artikel bewerken"}</h1>
  ${saved ? html`<div class="notice notice-ok">Opgeslagen.</div>` : ""}
  ${fout ? html`<div class="notice notice-err">${fout}</div>` : ""}
  ${a.status === "draft" ? html`<div class="notice">✍️ <b>Concept.</b> Schrijf de kop en de tekst in je eigen woorden en check de feiten zelf (bellen, mailen, of een vrije bron zoals politie.nl of de gemeente). Neem geen zinnen over van andere nieuwssites. Klaar? Klik op <b>Opslaan &amp; online zetten</b>. Foto: vink "Automatisch een andere Nederlandse foto kiezen" aan.</div>` : ""}
  <div class="adm-edit">
    <form method="post" action="/redactie/artikel/${a.id}" class="form">
      <label>Kop<input name="title" value="${a.title}" maxlength="140" required></label>
      <label>Intro<textarea name="dek" rows="2" maxlength="400">${a.dek}</textarea></label>
      <label>Tekst <small>(lege regel = nieuwe alinea, ## = tussenkopje, - = opsomming, **vet**)</small><textarea name="body" rows="18">${a.body}</textarea></label>
      <div class="form-2">
        <label>Rubriek<select name="category">${Object.entries(CATEGORIES).map(([k, c]) => html`<option value="${k}"${k === a.category ? raw(" selected") : ""}>${c.long}</option>`)}</select></label>
        <label>Emoji<input name="emoji" value="${a.emoji}" maxlength="8"></label>
      </div>
      <label>Auteur <small>(alleen iemand die dit artikel zelf schreef of grotendeels zelf herschreef; anders "Redactie ${config.siteName}")</small>
        <select name="author_id"><option value="">Redactie ${config.siteName}</option>${profielen.map((p) => html`<option value="${p.id}"${a.author_id === p.id ? raw(" selected") : ""}>${p.name} (${p.role})</option>`)}</select></label>
      <label>Plaatsen <small>(namen of slugs, met komma's, bv. "Almere, Lelystad")</small><input name="places" value="${pl.filter((p) => p.type !== "provincie").map((p) => p.name).join(", ")}"></label>
      <label>Alt-tekst foto<input name="image_alt" value="${a.image_alt || ""}" maxlength="200"></label>
      <label>Andere foto zoeken <small>(zoekterm, bv. "station Lelystad", "politieauto", "Binnenhof"; leeg = huidige houden)</small><input name="image_query" placeholder="bv. stadhuis Almere"></label>
      <label class="check"><input type="checkbox" name="new_photo" value="1"> Automatisch een andere Nederlandse foto kiezen</label>
      <label class="check"><input type="checkbox" name="no_image" value="1"> Geen foto, gebruik de gekleurde cover</label>
      <div class="adm-actions">
        <button class="btn btn-ghost" name="action" value="save">Opslaan</button>
        ${a.status !== "published" ? html`<button class="btn" name="action" value="approve">Opslaan &amp; online zetten</button>` : html`<button class="btn btn-ghost" name="action" value="unpublish">Offline halen</button>`}
        <button class="btn btn-danger" name="action" value="reject">Afwijzen</button>
      </div>
    </form>
    <aside>
      <div class="side-box"><h2>Foto</h2><img class="adm-img" src="${imgSrc(a)}" alt=""><p class="small muted">${a.image_meta || "Eigen cover"}</p>${a.image_credit ? html`<p class="small">Onder de foto: <em>${a.image_credit}</em></p>` : ""}</div>
      <div class="side-box"><h2>🔴 Liveblog</h2>
        ${a.live === 1 ? html`<p><b>Live.</b> <a class="btn btn-sm" href="/redactie/live/${a.id}">Updates plaatsen →</a></p>`
          : html`<form method="post" action="/redactie/live/${a.id}"><input type="hidden" name="action" value="start"><button class="btn btn-ghost btn-sm" type="submit">${a.live === 2 ? "Opnieuw live zetten" : "Maak er een liveblog van"}</button></form>
          <p class="small muted">Voor groot nieuws dat zich nog ontwikkelt: updates met tijd, ververst vanzelf voor lezers.</p>`}
      </div>
      <div class="side-box"><h2>Status</h2><p>${a.status}${a.published_at ? ` · online sinds ${nlDate(a.published_at)}` : ""}${a.reviewed_by ? ` · door ${a.reviewed_by}` : ""}</p>
      <p><a href="/redactie/voorbeeld/${a.id}" target="_blank">Voorbeeld op de site ↗</a></p></div>
      ${a.status === "published" ? html`<div class="side-box" id="correctie"><h2>✎ Correctie</h2>
        ${correcties.length ? html`<ul class="adm-correcties">${correcties.map((c) => html`<li><b>${T.SOORTEN[c.kind]}</b> <small class="muted">${nlDate(c.created_at)}${c.created_by ? ` · ${c.created_by}` : ""}</small><br>${c.note}
          <form method="post" action="/redactie/artikel/${a.id}/correctie" data-confirm="Deze ${T.SOORTEN[c.kind].toLowerCase()} weghalen? Doe dat alleen als hij zelf fout was."><input type="hidden" name="action" value="verwijder"><input type="hidden" name="correctie" value="${c.id}"><button class="btn btn-ghost btn-sm" type="submit">Weghalen</button></form></li>`)}</ul>` : ""}
        <p class="small muted">Feitelijke fout verbeterd? Pas eerst de tekst aan en sla op. Zet hier daarna in één of twee zinnen wat er fout was en wat er nu klopt. Dat komt onder het artikel en op /correcties. Taalfouten hoef je niet te melden.</p>
        <form method="post" action="/redactie/artikel/${a.id}/correctie" class="form">
          <input type="hidden" name="action" value="toevoegen">
          <select name="kind" aria-label="Soort">${Object.entries(T.SOORTEN).map(([k, v]) => html`<option value="${k}">${v}</option>`)}</select>
          <textarea name="note" rows="3" maxlength="1000" required minlength="10" placeholder="bv. In een eerdere versie stond dat het ongeluk op de A6 was. Het was op de A28."></textarea>
          <button class="btn btn-sm" type="submit">Correctie plaatsen</button>
        </form></div>` : ""}
      ${src ? html`<div class="side-box"><h2>Bron (intern)</h2><p><a href="${src.url}" target="_blank" rel="noopener noreferrer">${src.title}</a></p><details><summary>Brontekst</summary><pre class="adm-pre">${src.text}</pre></details></div>` : ""}
    </aside>
  </div>`;
  return shell("Bewerken", body);
}

export function tips() {
  const rows = db.prepare("SELECT * FROM tips ORDER BY handled, created_at DESC LIMIT 200").all();
  const body = html`<h1>Tips</h1>
  ${rows.length ? "" : html`<p class="adm-empty">Nog geen tips.</p>`}
  <div class="adm-list">${rows.map((t) => html`<div class="adm-tip${t.handled ? " done" : ""}">
    <p class="small muted">${nlDate(t.created_at)}${t.place ? ` · ${t.place}` : ""}${t.name ? ` · ${t.name}` : ""}${t.contact ? ` · ${t.contact}` : ""}</p>
    <p class="adm-tip-msg">${t.message}</p>
    <form method="post" action="/redactie/tips/${t.id}">${t.handled ? html`<button class="btn btn-ghost" name="action" value="open">Terugzetten</button>` : html`<button class="btn btn-ghost" name="action" value="done">Afgehandeld</button>`}<button class="btn btn-danger" name="action" value="delete">Verwijderen</button></form>
  </div>`)}</div>`;
  return shell("Tips", body, "tips");
}

export function status() {
  const q = quota();
  const stats = db.prepare("SELECT status, COUNT(*) n FROM articles WHERE demo = 0 GROUP BY status").all();
  const items = db.prepare("SELECT source, status, COUNT(*) n FROM source_items GROUP BY source, status ORDER BY source").all();
  const lastErr = db.prepare("SELECT title, note, created_at FROM source_items WHERE note IS NOT NULL AND status IN ('new','skipped') ORDER BY id DESC LIMIT 12").all();
  const demo = db.prepare("SELECT COUNT(*) n FROM articles WHERE demo = 1").get().n;
  const archQueue = db.prepare("SELECT COUNT(*) n FROM source_items WHERE status = 'archive'").get().n;
  const archDone = db.prepare("SELECT COUNT(*) n FROM articles WHERE archive = 1").get().n;
  const archSpent = Number(getSetting("archive_spent_usd", "0"));
  const d = db.prepare(`SELECT AVG((julianday(a.created_at) - julianday(s.published_at)) * 1440) m FROM articles a JOIN source_items s ON s.id = a.source_item_id
    WHERE a.created_at > datetime('now','-1 day') AND a.demo = 0 AND a.archive = 0 AND COALESCE(s.note, '') != 'startpakket'`).get().m;
  const avgDelay = d == null ? null : Math.max(0, Math.round(d));
  const body = html`<h1>Status</h1>
  <div class="adm-cards">
    <div class="side-box"><h2>Vandaag</h2><p class="adm-big">${q.made} / ${q.perDay}</p><p class="small muted">Dag ${q.day} sinds de start (${q.launch}). Elke dag ${config.growthPerDay} meer, maximaal ${config.maxPerDay}.</p></div>
    <div class="side-box"><h2>Modus</h2><p class="adm-big">${config.publishMode === "review" ? "Redactie keurt" : "Automatisch"}</p><p class="small muted">${config.publishMode === "review" ? "Artikelen gaan pas online na goedkeuring. Geen AI-label nodig." : "Artikelen gaan direct online met AI-label."}</p></div>
    <div class="side-box"><h2>AI</h2><p class="adm-big">${config.anthropicKey ? "Aan" : "Uit"}</p><p class="small muted">${config.model}, effort ${config.effort}${config.aiSpeed === "fast" ? ", fast mode" : ""}, ${config.concurrency} tegelijk${config.anthropicKey ? "" : ". Zet ANTHROPIC_API_KEY in .env."}</p></div>
    <div class="side-box"><h2>Snelheid</h2><p class="adm-big">${avgDelay != null ? `${avgDelay} min` : "-"}</p><p class="small muted">Gemiddeld van bronbericht tot klaar artikel (laatste 24 uur). Snelle bronnen elke ${config.fastIntervalMin} min gecheckt.${config.ntfyUrl ? " Meldingen: aan." : " Meldingen: uit (zet NTFY_URL)."}</p></div>
    <div class="side-box"><h2>Laatste ronde</h2><p class="adm-big">${getSetting("last_run") ? timeAgo(getSetting("last_run")) : "nog niet"}</p>
      <form method="post" action="/redactie/run"><button class="btn btn-ghost">Nu een ronde draaien</button></form></div>
  </div>
  ${archQueue || archDone ? html`<h2>Archief</h2><p>${archDone} archiefartikelen online, ${archQueue} nog te verwerken. Uitgegeven aan AI: ongeveer $${archSpent.toFixed(2)}.</p>` : ""}
  <h2>Artikelen</h2><p>${stats.map((s) => `${s.status}: ${s.n}`).join(" · ") || "nog geen"}</p>
  ${demo ? html`<form method="post" action="/redactie/demo-weg"><p>Er staan ${demo} demo-artikelen op de site. <button class="btn btn-danger">Demo-artikelen verwijderen</button></p></form>` : ""}
  <h2>Bronberichten</h2><table class="adm-table"><tr><th>Bron</th><th>Status</th><th>Aantal</th></tr>${items.map((r) => html`<tr><td>${SOURCE_LABELS[r.source] || r.source}</td><td>${r.status}</td><td>${r.n}</td></tr>`)}</table>
  <h2>Laatste meldingen</h2><table class="adm-table">${lastErr.map((r) => html`<tr><td>${timeAgo(r.created_at)}</td><td>${r.title}</td><td>${r.note}</td></tr>`)}</table>`;
  return shell("Status", body, "status");
}

export function setupNeeded() {
  return shell("Instellen", html`<h1>Eerst een wachtwoord instellen</h1><p>Zet <code>ADMIN_PASSWORD</code> in het bestand <code>.env</code> en start de site opnieuw.</p>`);
}
