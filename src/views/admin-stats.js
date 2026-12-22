// Redactie: bezoekersstatistieken en beveiliging (blokkeren van IP's en apparaten).
import { html, raw, nlDate, timeAgo } from "../util.js";
import { shell } from "./admin.js";
import { describeUa } from "../stats.js";
import { CATEGORIES } from "../categories.js";

const nf = new Intl.NumberFormat("nl-NL");
const n = (x) => nf.format(Math.round(x || 0));
const DAGEN = ["ma", "di", "wo", "do", "vr", "za", "zo"];
const DAGEN_LANG = ["maandag", "dinsdag", "woensdag", "donderdag", "vrijdag", "zaterdag", "zondag"];
const MAANDEN = ["jan", "feb", "mrt", "apr", "mei", "jun", "jul", "aug", "sep", "okt", "nov", "dec"];
const shortDay = (d) => { const [, m, day] = d.split("-"); return `${Number(day)} ${MAANDEN[Number(m) - 1]}`; };
const weekdayOf = (d) => DAGEN[(new Date(`${d}T12:00:00Z`).getUTCDay() + 6) % 7];

/** Mooie bovengrens voor de as (1, 2, 5 × 10^n). */
function niceMax(v) {
  if (v <= 4) return 4;
  const p = 10 ** Math.floor(Math.log10(v));
  return [1, 2, 2.5, 5, 10].map((m) => m * p).find((m) => m >= v);
}

/** Staafdiagram in HTML (schaalt mee op de telefoon). bars: [{label, value, tip, hot}] */
function bars(items, { axisEvery = 1, unit = "weergaven", label }) {
  const max = niceMax(Math.max(...items.map((b) => b.value), 0));
  return html`<figure class="viz" role="group" aria-label="${label}">
    <div class="viz-plot">
      <div class="viz-grid" aria-hidden="true">${[1, 0.5, 0].map((f) => html`<span style="bottom:${f * 100}%"><i>${n(max * f)}</i></span>`)}</div>
      <div class="viz-bars" style="--n:${items.length}">
        ${items.map((b) => html`<div class="viz-col${b.hot ? " hot" : ""}" tabindex="0" aria-label="${b.tip}: ${n(b.value)} ${unit}" data-tip="${b.tip}: ${n(b.value)} ${unit}">
          <div class="viz-bar" style="height:${max ? (b.value / max) * 100 : 0}%"></div></div>`)}
      </div>
    </div>
    <div class="viz-x" style="--n:${items.length}" aria-hidden="true">${items.map((b, i) => html`<span>${i % axisEvery === 0 ? b.label : ""}</span>`)}</div>
  </figure>`;
}

/** Lijst met dunne staafjes (één kleur). rows: [{label, href?, value, sub?}] */
function rank(rows, { empty = "Nog geen gegevens." } = {}) {
  if (!rows.length) return html`<p class="muted">${empty}</p>`;
  const max = Math.max(...rows.map((r) => r.value), 1);
  const total = rows.reduce((a, r) => a + r.value, 0);
  return html`<ol class="rank">${rows.map((r) => html`<li>
    <div class="rank-top">${r.href ? html`<a href="${r.href}" target="_blank" rel="noopener">${r.label}</a>` : html`<span>${r.label}</span>`}
      <b>${n(r.value)}${r.pct ? html`<small> · ${Math.round((r.value / total) * 100)}%</small>` : ""}</b></div>
    <div class="rank-bar"><span style="width:${(r.value / max) * 100}%"></span></div>
    ${r.sub ? html`<small class="muted">${r.sub}</small>` : ""}
  </li>`)}</ol>`;
}

const PART_LABEL = {
  schrijven: "Artikelen schrijven",
  "schrijven: overgeslagen": "Schrijven, daarna overgeslagen",
  "korte melding": "Korte meldingen (P2000, NS, NL-Alert, aardbeving)",
  "korte melding: overgeslagen": "Korte melding, overgeslagen",
  archief: "Archief herschrijven",
  "archief: overgeslagen": "Archief, overgeslagen",
  voorfilter: "Voorfilter (is dit nieuws?)",
  dubbelcheck: "Dubbel-check",
  fotokeuze: "Foto kiezen",
  "radar-zoeken": "Radar: officiële bron zoeken",
};
const usd = (x) => `$${(x || 0).toLocaleString("nl-NL", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const mtok = (x) => (x >= 1e6 ? `${(x / 1e6).toLocaleString("nl-NL", { maximumFractionDigits: 1 })} mln` : n(x));
const modelName = (m) => (/haiku/.test(m) ? "Haiku" : /sonnet/.test(m) ? "Sonnet" : /opus/.test(m) ? "Opus" : m);

/** AI-kosten: per dag en per onderdeel (geschat met de prijzen van Anthropic, in dollars). */
function aiSection(ai) {
  if (!ai) return "";
  const table = (rows) => rows.length ? html`<div class="table-wrap"><table class="adm-table"><thead><tr><th>Onderdeel</th><th>Model</th><th>Keer</th><th>Tokens in</th><th>Uit</th><th>Zoek</th><th>Kosten</th></tr></thead>
    <tbody>${rows.map((r) => html`<tr><td>${PART_LABEL[r.part] || r.part}</td><td>${modelName(r.model)}</td><td>${n(r.calls)}</td>
      <td>${mtok(r.input + r.cache_write + r.cache_read)}${r.cache_read ? html`<br><small class="muted">${Math.round((r.cache_read / Math.max(1, r.input + r.cache_write + r.cache_read)) * 100)}% uit cache</small>` : ""}</td>
      <td>${mtok(r.output)}</td><td>${n(r.searches)}</td><td><b>${usd(r.usd)}</b><br><small class="muted">${usd(r.usd / Math.max(1, r.calls))} per keer</small></td></tr>`)}</tbody></table></div>`
    : html`<p class="muted">Nog niets geteld (tellen begint na deze update).</p>`;
  return html`<section class="adm-card" id="ai-kosten">
    <h2>🤖 AI-kosten</h2>
    <p class="muted small">Geschat met de prijzen van Anthropic (in dollars). De echte rekening staat in console.anthropic.com.</p>
    ${ai.budgetState ? (() => { const b = ai.budgetState, eur = (x) => `€${x.toFixed(2).replace(".", ",")}`, pct = Math.min(100, Math.round((b.maand / b.maandBudget) * 100)); return html`<div class="budget-balk"><p><b>Deze maand ${eur(b.maand)} van ${eur(b.maandBudget)}</b> (${pct}%) · vandaag ${eur(b.vandaag)} van ${eur(b.dagLimiet)} · nog ${b.dagenOver} ${b.dagenOver === 1 ? "dag" : "dagen"} deze maand</p><div class="budget-meter" role="meter" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}" aria-label="Maandbudget gebruikt"><span style="width:${pct}%"></span></div><p class="muted small">Harde grens: de AI stopt voordat de ${eur(b.maandBudget)} bereikt is. Wat er over is, wordt eerlijk verdeeld over de dagen die nog komen.</p></div>`; })() : ""}
    <div class="stat-tiles">
      ${tile("Vandaag", usd(ai.today.usd), `${n(ai.today.calls)} keer AI · ${n(ai.today.searches)} zoekopdrachten`)}
      ${tile("Gisteren", usd(ai.yesterday.usd), `${mtok(ai.yesterday.tin)} tokens in, ${mtok(ai.yesterday.tout)} uit`)}
      ${tile("Laatste 7 dagen", usd(ai.week.usd), `gemiddeld ${usd(ai.week.usd / 7)} per dag`)}
      ${tile("Laatste 30 dagen", usd(ai.month.usd), "")}
    </div>
    <h3>Vandaag per onderdeel</h3>
    ${table(ai.partsToday)}
    <details class="viz-table"><summary>Laatste 7 dagen per onderdeel</summary>${table(ai.partsWeek)}</details>
  </section>`;
}

function tile(label, value, sub = "") {
  return html`<div class="stat-tile"><span class="stat-label">${label}</span><strong class="stat-num">${value}</strong>${sub ? html`<span class="stat-sub">${sub}</span>` : ""}</div>`;
}

export function statsPage(o) {
  const hourItems = o.hoursToday.map((h) => ({ label: String(h.h), value: h.views, tip: `${h.h}:00 – ${h.h}:59 vandaag (${n(h.visitors)} bezoekers)`, hot: h.h === o.hourNow }));
  const dayItems = o.days.map((d) => ({ label: shortDay(d.day), value: d.views, tip: `${weekdayOf(d.day)} ${shortDay(d.day)} (${n(d.visitors)} bezoekers)` }));
  const heatMax = Math.max(...o.heat.flat(), 0);
  const busiest = heatMax ? (() => { let best = [0, 0]; o.heat.forEach((r, d) => r.forEach((v, h) => { if (v > o.heat[best[0]][best[1]]) best = [d, h]; })); return best; })() : null;
  const peakToday = o.hoursToday.reduce((a, b) => (b.views > a.views ? b : a), { h: 0, views: 0 });
  const empty = !o.month.views;

  const body = html`
  <div class="adm-head"><h1>Bezoekers</h1><span class="muted small">Ververst elke minuut · zonder cookies, privacyvriendelijk</span></div>
  ${empty ? html`<p class="notice">Nog geen bezoekers geteld. Tellen begint zodra mensen de site bezoeken (na deze update).</p>` : ""}
  <div class="stat-tiles">
    ${tile("Nu op de site", n(o.now), "laatste 5 minuten")}
    ${tile("Vandaag", n(o.today.visitors), `${n(o.today.views)} paginaweergaven`)}
    ${tile("Gisteren", n(o.yesterday.visitors), `${n(o.yesterday.views)} paginaweergaven`)}
    ${tile("Laatste 7 dagen", n(o.week.visitors), `${n(o.week.views)} paginaweergaven`)}
    ${tile("Laatste 30 dagen", n(o.month.visitors), `${n(o.month.views)} paginaweergaven`)}
  </div>
  ${aiSection(o.ai)}

  <section class="adm-card">
    <h2>Vandaag per uur</h2>
    <p class="muted small">Hoe laat wordt de site bezocht? ${peakToday.views ? `Drukste uur tot nu toe: ${peakToday.h}:00 – ${peakToday.h}:59 (${n(peakToday.views)} weergaven).` : ""} Het huidige uur is donkerder.</p>
    ${bars(hourItems, { axisEvery: 3, label: "Paginaweergaven per uur vandaag" })}
    <details class="viz-table"><summary>Toon als tabel</summary><table class="adm-table"><thead><tr><th>Uur</th><th>Weergaven</th><th>Bezoekers</th></tr></thead>
      <tbody>${o.hoursToday.map((h) => html`<tr><td>${h.h}:00</td><td>${n(h.views)}</td><td>${n(h.visitors)}</td></tr>`)}</tbody></table></details>
  </section>

  <section class="adm-card">
    <h2>Wanneer is het druk?</h2>
    <p class="muted small">Gemiddeld aantal paginaweergaven per weekdag en uur, over de laatste 4 weken.${busiest ? ` Drukst: ${DAGEN_LANG[busiest[0]]} rond ${busiest[1]}:00.` : ""} Handig om te kiezen wanneer je het belangrijkste nieuws online zet.</p>
    <div class="heat" role="table" aria-label="Drukte per weekdag en uur">
      <div class="heat-row heat-head" role="row"><span></span>${Array.from({ length: 24 }, (_, h) => html`<span role="columnheader">${h % 3 === 0 ? h : ""}</span>`)}</div>
      ${o.heat.map((row, d) => html`<div class="heat-row" role="row"><span class="heat-day" role="rowheader">${DAGEN[d]}</span>${row.map((v, h) => html`<span role="cell" class="heat-cell" tabindex="0" style="--v:${heatMax && v ? Math.max(8, Math.round((v / heatMax) * 100)) : 0}%" data-tip="${DAGEN_LANG[d]} ${h}:00 – ${h}:59: gemiddeld ${n(v)} weergaven" aria-label="${DAGEN_LANG[d]} ${h}:00: gemiddeld ${n(v)} weergaven"></span>`)}</div>`)}
    </div>
    <div class="heat-legend" aria-hidden="true"><span>rustig</span>${[8, 30, 55, 80, 100].map((v) => html`<i style="--v:${v}%"></i>`)}<span>druk</span></div>
  </section>

  <section class="adm-card">
    <h2>Laatste 30 dagen</h2>
    ${bars(dayItems, { axisEvery: 5, label: "Paginaweergaven per dag, laatste 30 dagen" })}
    <details class="viz-table"><summary>Toon als tabel</summary><table class="adm-table"><thead><tr><th>Dag</th><th>Weergaven</th><th>Bezoekers</th></tr></thead>
      <tbody>${[...o.days].reverse().map((d) => html`<tr><td>${weekdayOf(d.day)} ${shortDay(d.day)}</td><td>${n(d.views)}</td><td>${n(d.visitors)}</td></tr>`)}</tbody></table></details>
  </section>

  <div class="adm-cols">
    <section class="adm-card"><h2>Meest gelezen vandaag</h2>
      ${rank(o.topToday.map((a) => ({ label: a.title, href: `/nieuws/${a.slug}`, value: a.views, sub: `${n(a.visitors)} bezoekers` })), { empty: "Vandaag nog niets gelezen." })}</section>
    <section class="adm-card"><h2>Meest gelezen deze week</h2>
      ${rank(o.topWeek.map((a) => ({ label: a.title, href: `/nieuws/${a.slug}`, value: a.views, sub: `${n(a.visitors)} bezoekers` })))}</section>
  </div>
  <div class="adm-cols">
    <section class="adm-card"><h2>Waar komen bezoekers vandaan?</h2><p class="muted small">Laatste 7 dagen, paginaweergaven.</p>
      ${rank(o.refs.map((r) => ({ label: r.k, value: r.n, pct: true })))}</section>
    <section class="adm-card"><h2>Populaire pagina's</h2><p class="muted small">Voorpagina, plaatsen en rubrieken (laatste 7 dagen).</p>
      ${rank(o.topPages.map((p) => ({ label: p.path === "/" ? "Voorpagina" : p.path, href: p.path, value: p.views })))}</section>
  </div>
  <div class="adm-cols adm-cols-3">
    <section class="adm-card"><h2>Apparaten</h2>${rank(o.devices.map((d) => ({ label: d.k, value: d.n, pct: true })))}</section>
    <section class="adm-card"><h2>Systemen</h2>${rank(o.systems.map((d) => ({ label: d.k, value: d.n, pct: true })))}</section>
    <section class="adm-card"><h2>Browsers</h2>${rank(o.browsers.map((d) => ({ label: d.k, value: d.n, pct: true })))}</section>
  </div>
  <p class="muted small">Totaal sinds het begin: ${n(o.total)} paginaweergaven. Bezoekers = unieke bezoekers per dag; dezelfde persoon op twee dagen telt twee keer.</p>`;
  return shell("Bezoekers", body, "stats", { refresh: 60 });
}

// ---------- Beveiliging ----------
const KINDS = { ip: "IP-adres", net: "Netwerk (reeks)", device: "Apparaat", ua: "Programma / bot" };
const DUUR = [["1", "1 uur"], ["24", "24 uur"], ["168", "7 dagen"], ["720", "30 dagen"], ["", "Altijd"]];
const until = (b) => (b.expires_at ? `tot ${nlDate(b.expires_at)}` : "altijd");
/** Reeks rond een IP: IPv4 → /24, IPv6 → /48 */
const netOf = (ip) => (ip.includes(":") ? `${ip.split(":").slice(0, 3).join(":")}::/48` : `${ip.split(".").slice(0, 3).join(".")}.0/24`);
const blockLink = (kind, value, reason) => `/redactie/beveiliging?soort=${kind}&waarde=${encodeURIComponent(value)}&reden=${encodeURIComponent(reason)}#blokkeren`;

function blockValue(b) {
  if (b.kind === "device") { const [ip, ...ua] = b.value.split("|"); return html`${ip}<br><small class="muted">${describeUa(ua.join("|"))}</small>`; }
  return b.value;
}

export function securityPage({ blocks, visitors, q, hours, prefill, myIp, msg }) {
  const kind = KINDS[prefill.kind] ? prefill.kind : "ip";
  const body = html`
  <div class="adm-head"><h1>Beveiliging</h1><span class="muted small">Jouw IP-adres: <code>${myIp}</code> (die kun je niet blokkeren)</span></div>
  ${msg ? html`<p class="notice">${msg}</p>` : ""}

  <section class="adm-card" id="blokkeren">
    <h2>Blokkeren</h2>
    <form method="post" action="/redactie/beveiliging/blok" class="form block-form">
      <div class="form-2">
        <label>Wat blokkeren?<select name="kind">${Object.entries(KINDS).map(([k, l]) => html`<option value="${k}"${k === kind ? raw(" selected") : ""}>${l}</option>`)}</select></label>
        <label>Hoe lang?<select name="hours">${DUUR.map(([v, l]) => html`<option value="${v}"${v === "168" ? raw(" selected") : ""}>${l}</option>`)}</select></label>
      </div>
      <label>Waarde<input name="value" value="${prefill.value}" placeholder="bv. 203.0.113.7, 203.0.113.0/24 of python-requests" required></label>
      <label>Reden <small>(voor jezelf)</small><input name="note" value="${prefill.note}" maxlength="200" placeholder="bv. spamt het tipformulier"></label>
      <button class="btn" type="submit">Blokkeren</button>
      <details class="help"><summary>Wat is het verschil?</summary>
        <ul>
          <li><b>IP-adres</b>: één internetaansluiting (een huis, een telefoon op 4G, of een hele school).</li>
          <li><b>Netwerk</b>: een hele reeks adressen tegelijk, bv. van een server die steeds een ander adres gebruikt. Let op: kan ook gewone bezoekers raken.</li>
          <li><b>Apparaat</b>: dit IP-adres én deze browser samen. Kies je dit vanuit de lijst hieronder, dan blokkeer je precies dat ene apparaat. (Alleen de browsernaam blokkeren zou duizenden telefoons met hetzelfde model buitensluiten.)</li>
          <li><b>Programma / bot</b>: alles met deze tekst in de browsernaam, bv. <code>python-requests</code> of <code>SemrushBot</code>. Goed tegen scrapers.</li>
        </ul>
        <p>Geblokkeerde bezoekers zien "Geen toegang". De redactie met het juiste wachtwoord komt er altijd in. De site blokkeert ook zelf: wie meer dan 600 pagina's per minuut opvraagt of 20 keer een fout redactie-wachtwoord intypt, is 1 uur geblokkeerd.</p>
      </details>
    </form>
  </section>

  <section class="adm-card">
    <h2>Nu geblokkeerd <small class="muted">(${blocks.length})</small></h2>
    ${blocks.length ? html`<div class="table-wrap"><table class="adm-table">
      <thead><tr><th>Soort</th><th>Wie</th><th>Reden</th><th>Geldig</th><th>Tegengehouden</th><th></th></tr></thead>
      <tbody>${blocks.map((b) => html`<tr${b.auto ? raw(' class="auto"') : ""}>
        <td>${KINDS[b.kind] || b.kind}${b.auto ? html`<br><small class="muted">automatisch</small>` : ""}</td>
        <td class="mono">${blockValue(b)}</td><td>${b.note || ""}</td><td>${until(b)}</td>
        <td>${n(b.hits)}×${b.last_hit ? html`<br><small class="muted">${timeAgo(b.last_hit)}</small>` : ""}</td>
        <td><form method="post" action="/redactie/beveiliging/weg"><input type="hidden" name="id" value="${b.id}"><button class="btn btn-ghost btn-sm" type="submit">Opheffen</button></form></td>
      </tr>`)}</tbody></table></div>` : html`<p class="muted">Niemand geblokkeerd.</p>`}
  </section>

  <section class="adm-card">
    <h2>Bezoekers per IP-adres</h2>
    <form method="get" class="sec-filter">
      <input name="q" value="${q}" placeholder="Zoek IP, browser of pagina">
      <select name="uren" onchange="this.form.submit()">${[[1, "laatste uur"], [24, "laatste 24 uur"], [168, "laatste 7 dagen"]].map(([v, l]) => html`<option value="${v}"${v === hours ? raw(" selected") : ""}>${l}</option>`)}</select>
      <button class="btn btn-ghost btn-sm" type="submit">Zoek</button>
    </form>
    <p class="muted small">Gemarkeerd = verdacht (veel niet-bestaande pagina's, foute inlogpogingen of heel veel verzoeken). IP-adressen worden na 7 dagen gewist.</p>
    ${visitors.length ? html`<div class="table-wrap"><table class="adm-table sec-table">
      <thead><tr><th>IP-adres</th><th>Apparaat</th><th>Verzoeken</th><th>Laatst</th><th>Blokkeren</th></tr></thead>
      <tbody>${visitors.map((v) => {
        const sus = v.notfound > 30 || v.unauth > 5 || v.n > 2000 || v.posts > 50;
        return html`<tr class="${sus ? "sus" : ""}${v.block ? " blocked" : ""}">
          <td class="mono"><a href="/redactie/beveiliging/ip/${encodeURIComponent(v.ip)}">${v.ip}</a>${v.ip === myIp ? html` <small class="muted">(jij)</small>` : ""}${v.block ? html`<br><small class="badge-blocked">geblokkeerd</small>` : ""}</td>
          <td>${v.device}${v.uas > 1 ? html`<br><small class="muted">${v.uas} verschillende browsers</small>` : ""}</td>
          <td>${n(v.n)}${v.notfound ? html`<br><small class="muted">${n(v.notfound)}× niet gevonden</small>` : ""}${v.unauth ? html`<br><small class="warn">${n(v.unauth)}× redactie zonder wachtwoord</small>` : ""}${v.posts ? html`<br><small class="muted">${n(v.posts)}× formulier</small>` : ""}</td>
          <td>${timeAgo(v.last)}</td>
          <td class="sec-actions">${v.ip === myIp ? "" : html`
            <a class="btn btn-ghost btn-sm" href="${blockLink("ip", v.ip, "Verdacht gedrag")}">IP</a>
            <a class="btn btn-ghost btn-sm" href="${blockLink("device", `${v.ip}|${v.ua || ""}`, "Dit apparaat")}">Apparaat</a>
            <a class="btn btn-ghost btn-sm" href="${blockLink("net", netOf(v.ip), "Heel netwerk")}">Netwerk</a>`}</td>
        </tr>`;
      })}</tbody></table></div>` : html`<p class="muted">Geen bezoekers in deze periode.</p>`}
  </section>`;
  return shell("Beveiliging", body, "security");
}

export function ipPage(ip, rows, block) {
  const body = html`
  <p><a href="/redactie/beveiliging">← Beveiliging</a></p>
  <div class="adm-head"><h1 class="mono">${ip}</h1>${block ? html`<span class="badge-blocked">geblokkeerd: ${block.note || ""}</span>` : ""}</div>
  <p><a class="btn" href="${blockLink("ip", ip, "")}">Dit IP-adres blokkeren</a> <a class="btn btn-ghost" href="${blockLink("net", netOf(ip), "")}">Heel netwerk blokkeren</a></p>
  <section class="adm-card"><h2>Laatste ${rows.length} verzoeken</h2>
  ${rows.length ? html`<div class="table-wrap"><table class="adm-table">
    <thead><tr><th>Tijd</th><th>Pagina</th><th>Resultaat</th><th>Apparaat</th></tr></thead>
    <tbody>${rows.map((r) => html`<tr${r.blocked ? raw(' class="blocked"') : ""}><td>${nlDate(r.ts)}</td><td class="mono">${r.method !== "GET" ? `${r.method} ` : ""}${r.path}</td>
      <td>${r.status}${r.blocked ? " (tegengehouden)" : r.status === 404 ? " (niet gevonden)" : r.status === 401 ? " (wachtwoord gevraagd)" : ""}</td>
      <td><small>${describeUa(r.ua)}</small><br><a class="small" href="${blockLink("device", `${ip}|${r.ua || ""}`, "")}">dit apparaat blokkeren</a></td></tr>`)}</tbody></table></div>` : html`<p class="muted">Geen verzoeken bewaard (IP-adressen worden na 7 dagen gewist).</p>`}
  </section>`;
  return shell(ip, body, "security");
}

// ---------- Nieuwsradar ----------
const SOURCE_NAMES = { politie: "politie.nl", om: "OM", rijksoverheid: "Rijksoverheid", knmi: "KNMI" };
export function radarPage({ clusters, feeds, filter, hours, lastScan, msg, incidents = [], p2000Scan = null }) {
  const chip = (on, href, label) => html`<a class="fchip${on ? " on" : ""}" href="${href}">${label}</a>`;
  const q = (f, u) => `/redactie/radar?f=${f}&uren=${u}`;
  const broken = feeds.filter((f) => f.last_error);
  const body = html`
  <div class="adm-head"><h1>📡 Nieuwsradar</h1><span class="muted small">${lastScan ? `Laatst gecheckt ${timeAgo(lastScan)}` : "Start zodra de worker draait"} · ${feeds.length} nieuwssites, elke 3 minuten</span></div>
  ${msg ? html`<p class="notice notice-ok">${msg}</p>` : ""}
  <section class="adm-card p2k-box">
    <h2>🚨 112 live (P2000 en verkeer, laatste 6 uur)</h2>
    ${!p2000Scan ? html`<p class="muted small">Nog geen P2000-ontvanger gekoppeld (zie de README, kopje "P2000-ontvanger"). Verkeersongelukken van het NDW komen wel binnen.</p>` : ""}
    ${incidents.length ? html`<ul class="p2k-list">${incidents.map((i) => html`<li class="lvl${i.level}" id="p${i.id}">
      <span class="p2k-kind">${i.level >= 3 ? "🔴" : "🟠"} ${i.kind}</span> <b>${i.town}</b>${i.street ? ` · ${i.street}` : ""}
      <span class="muted small">${timeAgo(i.first_at)} · ${i.messages} alarmering${i.messages === 1 ? "" : "en"} · ${i.services.map((s) => (s === "weg" ? "wegbeheerder (NDW)" : s)).join(", ")}</span>
      ${i.article_id ? html` <a class="small" href="/redactie/artikel/${i.article_id}">artikel →</a>`
        : html`<form method="post" action="/redactie/radar/p2000" class="inline"><input type="hidden" name="id" value="${i.id}"><button class="btn btn-ghost btn-sm" name="action" value="schrijf">⚡ Breaking-bericht</button><button class="btn btn-ghost btn-sm" name="action" value="weg">Weg</button></form>`}
    </li>`)}</ul>` : html`<p class="muted small">Geen ernstige meldingen of ongelukken.</p>`}
  </section>
  <p class="muted small">Wat publiceren NOS en de regionale omroepen? Alleen voor de redactie: koppen en links, er wordt niets overgenomen. Staat iets op 3 of meer sites en hebben wij het nog niet, dan krijg je een melding. <b>🤖 Schrijf nu met AI</b> zoekt de officiële bron (politie, gemeente, veiligheidsregio, OM, Rijksoverheid) en schrijft meteen een artikel, vóór al het andere. Staat iets op 3 of meer sites, dan gebeurt dat automatisch (nog geen officiële bron: na 20 minuten opnieuw, max. 3 keer).</p>
  <div class="lr-filters">
    <div class="frow"><span class="flabel">Toon</span>${chip(filter === "missen", q("missen", hours), "Nog niet bij ons")}${chip(filter === "groot", q("groot", hours), "Op 2+ sites")}${chip(filter === "alles", q("alles", hours), "Alles")}</div>
    <div class="frow"><span class="flabel">Periode</span>${[3, 12, 24].map((u) => chip(hours === u, q(filter, u), `${u} uur`))}</div>
  </div>
  <p><a class="btn" href="/redactie/nieuw">✍️ Zelf een artikel maken</a></p>
  ${clusters.length ? html`<div class="radar-list">${clusters.map((c) => html`
    <article class="radar-item${c.sites >= 3 ? " hot" : ""}${c.article_id ? " have" : ""}" id="c${c.id}">
      <div class="radar-top">
        <span class="radar-sites">${c.sites >= 3 ? "🔥 " : ""}${c.sites} ${c.sites === 1 ? "site" : "sites"}</span>
        <span class="muted small">${timeAgo(c.first_seen)}</span>
        ${c.article_id ? html`<a class="radar-have" href="${c.article_status === "published" ? `/nieuws/${c.article_slug}` : `/redactie/artikel/${c.article_id}`}" target="_blank">✓ Hebben we${c.article_status === "review" ? " (te keuren)" : ""}</a>` : html`<span class="radar-miss">Nog niet bij ons</span>`}
      </div>
      <h2 class="radar-title">${c.title}</h2>
      ${c.places.length ? html`<div class="chips chips-small">${c.places.map((p) => html`<a class="chip" href="/${p.slug}" target="_blank">${p.name}</a>`)}</div>` : ""}
      <ul class="radar-links">${c.items.map((it) => html`<li><b>${it.feed}</b> <a href="${it.link}" target="_blank" rel="noopener noreferrer">${it.title}</a> <span class="muted small">${timeAgo(it.published_at)}</span></li>`)}</ul>
      ${c.ai_status ? html`<p class="radar-ai ai-${c.ai_status}">${c.ai_status === "bezig" ? "🤖 De AI zoekt de officiële bron en schrijft het artikel…" : c.ai_note || c.ai_status}</p>` : ""}
      ${c.article_id ? "" : html`<div class="radar-actions">
        ${c.ai_status === "bezig" ? "" : html`<form method="post" action="/redactie/radar/ai"><input type="hidden" name="id" value="${c.id}"><input type="hidden" name="f" value="${filter}">
          <button class="btn" type="submit">🤖 Schrijf nu met AI</button></form>`}
        ${c.source_item_id && c.source_status !== "done" ? html`<span class="small">Vrije bron gevonden (${SOURCE_NAMES[c.source_name] || c.source_name}): <a href="${c.source_url}" target="_blank" rel="noopener noreferrer">${c.source_title}</a></span>` : ""}
        <a class="btn btn-ghost" href="/redactie/nieuw?title=${encodeURIComponent(c.title)}">✍️ Zelf schrijven</a>
        <form method="post" action="/redactie/radar/weg"><input type="hidden" name="id" value="${c.id}"><button class="btn btn-ghost btn-sm" type="submit">Niet voor ons</button></form>
      </div>`}
    </article>`)}</div>` : html`<p class="adm-empty">Niks te zien in deze periode.${lastScan ? "" : " De radar start zodra de worker draait (na de update)."}</p>`}
  <details class="adm-card"><summary>Bronnen van de radar${broken.length ? html` <span class="warn">(${broken.length} met een fout)</span>` : ""}</summary>
    <table class="adm-table"><thead><tr><th>Site</th><th>Regio</th><th>Laatst gelukt</th><th>Fout</th></tr></thead>
    <tbody>${feeds.map((f) => html`<tr><td>${f.name}</td><td>${f.region}</td><td>${f.last_ok ? timeAgo(f.last_ok) : "-"}</td><td>${f.last_error || ""}</td></tr>`)}</tbody></table>
    <p class="muted small">AD, NU.nl, RTL, Telegraaf, Volkskrant en NRC blokkeren automatisch lezen; die slaan we over. Extra feeds toevoegen kan met RADAR_FEEDS in .env.</p>
  </details>`;
  return shell("Nieuwsradar", body, "radar", { refresh: clusters.some((c) => c.ai_status === "bezig") ? 15 : 120 });
}

// ---------- Zelf een artikel maken ----------
export function newArticlePage({ msg = "", title = "" } = {}) {
  const cats = Object.entries(CATEGORIES).map(([k, c]) => html`<option value="${k}">${c.emoji} ${c.long}</option>`);
  const body = html`
  <h1>✍️ Nieuw artikel</h1>
  ${msg ? html`<p class="notice">${msg}</p>` : ""}
  <form method="post" action="/redactie/nieuw" class="form adm-card new-article" data-new-article>
    <fieldset class="mode">
      <label class="mode-opt"><input type="radio" name="mode" value="ai" checked> <span><b>🤖 Uitwerken met AI</b><br><small>Jij geeft de feiten (wat, waar, wanneer, wie), de AI schrijft het artikel in onze stijl. Jij leest het daarna na.</small></span></label>
      <label class="mode-opt"><input type="radio" name="mode" value="zelf"> <span><b>✍️ Helemaal zelf schrijven</b><br><small>Je schrijft kop, intro en tekst zelf.</small></span></label>
    </fieldset>
    <label>Kop of werktitel<input name="title" value="${title}" maxlength="140" placeholder="bv. Nieuwe skatebaan in Almere Haven"></label>
    <div class="form-2">
      <label>Rubriek<select name="category"><option value="auto">Laat AI kiezen</option>${cats}</select></label>
      <label>Plaats <small>(optioneel)</small><input name="place" maxlength="80" placeholder="bv. Almere"></label>
    </div>
    <label>Aantekeningen of tekst <small>(feiten die je zelf weet of hebt nagevraagd; geen tekst van andere nieuwssites)</small>
      <textarea name="notes" rows="12" placeholder="bv. Gemeente opent zaterdag 14 december om 14.00 uur een nieuwe skatebaan bij het Havenhoofd. Kosten 250.000 euro. Jongerenraad heeft ontwerp mee bedacht. Wethouder X opent. Er is een skate-wedstrijd met prijzen."></textarea></label>
    <button class="btn" type="submit">Maak concept</button>
    <p class="muted small">Het artikel komt eerst bij <a href="/redactie?status=draft">Concepten</a>. Daar kun je alles aanpassen, een foto kiezen en het online zetten. Uitwerken met AI duurt ongeveer 30 seconden.</p>
  </form>`;
  return shell("Nieuw artikel", body, "nieuw");
}

// ---------- Gebruikers ----------
export function usersPage({ users, me, msg, suggestion, prefill = {} }) {
  const body = html`
  <h1>👥 Redactieleden</h1>
  ${msg ? html`<p class="notice">${msg}</p>` : ""}
  <section class="adm-card">
    <h2>Nieuw account</h2>
    <form method="post" action="/redactie/gebruikers/nieuw" class="form">
      <div class="form-2">
        <label>Naam <small>(zichtbaar voor de redactie)</small><input name="name" required maxlength="60" placeholder="bv. Sanne de Vries" value="${prefill.name || ""}"></label>
        <label>Gebruikersnaam <small>(om in te loggen)</small><input name="username" required maxlength="30" pattern="[a-zA-Z0-9._-]{3,30}" placeholder="bv. sanne" value="${prefill.username || ""}"></label>
      </div>
      <div class="form-2">
        <label>Wachtwoord <small>(min. 12 tekens; voorstel staat al ingevuld)</small><input name="password" required minlength="12" value="${suggestion}"></label>
        <label>Rol<select name="role"><option value="redacteur">Redacteur: keuren en schrijven</option><option value="beheerder">Beheerder: ook gebruikers beheren</option></select></label>
      </div>
      <button class="btn" type="submit">Account maken</button>
      <p class="muted small">Inloggen gaat via ${"/redactie"} met de gebruikersnaam en het wachtwoord. Het nieuwe lid kan het wachtwoord daarna zelf wijzigen via 👤.</p>
    </form>
  </section>
  <section class="adm-card">
    <h2>Accounts</h2>
    <p class="muted small">Het hoofdaccount uit .env (${me}) staat hier niet tussen en kan niet verwijderd worden.</p>
    ${users.length ? html`<div class="table-wrap"><table class="adm-table">
      <thead><tr><th>Naam</th><th>Gebruikersnaam</th><th>Rol</th><th>Laatst ingelogd</th><th></th></tr></thead>
      <tbody>${users.map((u) => html`<tr${u.active ? "" : raw(' class="blocked"')}>
        <td><b>${u.name}</b>${u.active ? "" : html` <small class="muted">(uitgezet)</small>`}</td><td class="mono">${u.username}</td>
        <td><form method="post" action="/redactie/gebruikers/${u.id}"><input type="hidden" name="action" value="rol"><select name="role" onchange="this.form.submit()"><option value="redacteur"${u.role === "redacteur" ? raw(" selected") : ""}>redacteur</option><option value="beheerder"${u.role === "beheerder" ? raw(" selected") : ""}>beheerder</option></select></form></td>
        <td>${u.last_login ? timeAgo(u.last_login) : "nog nooit"}</td>
        <td class="sec-actions">
          <details><summary class="btn btn-ghost btn-sm">Wachtwoord</summary><form method="post" action="/redactie/gebruikers/${u.id}" class="inline-form"><input type="hidden" name="action" value="wachtwoord"><input name="password" minlength="12" required placeholder="nieuw wachtwoord"><button class="btn btn-sm" type="submit">Zet</button></form></details>
          <form method="post" action="/redactie/gebruikers/${u.id}"><input type="hidden" name="action" value="${u.active ? "uit" : "aan"}"><button class="btn btn-ghost btn-sm" type="submit">${u.active ? "Uitzetten" : "Aanzetten"}</button></form>
          <form method="post" action="/redactie/gebruikers/${u.id}" data-confirm="Account ${u.username} echt verwijderen?"><input type="hidden" name="action" value="verwijder"><button class="btn btn-danger btn-sm" type="submit">Verwijder</button></form>
        </td></tr>`)}</tbody></table></div>` : html`<p class="muted">Nog geen andere redactieleden.</p>`}
  </section>`;
  return shell("Redactieleden", body, "users");
}

export function accountPage({ me, name, role, root, msg }) {
  const body = html`
  <h1>👤 ${name}</h1>
  ${msg ? html`<p class="notice">${msg}</p>` : ""}
  <section class="adm-card">
    <p>Gebruikersnaam: <b class="mono">${me}</b> · rol: <b>${role}</b></p>
    ${root ? html`<p class="muted">Dit is het hoofdaccount. Het wachtwoord staat in .env op de server (ADMIN_PASSWORD); wijzig het daar en draai bash scripts/update.sh.</p>`
      : html`<h2>Wachtwoord wijzigen</h2>
    <form method="post" action="/redactie/account" class="form">
      <label>Huidig wachtwoord<input type="password" name="current" required autocomplete="current-password"></label>
      <div class="form-2"><label>Nieuw wachtwoord <small>(min. 12 tekens)</small><input type="password" name="password" required minlength="12" autocomplete="new-password"></label>
      <label>Nog een keer<input type="password" name="password2" required minlength="12" autocomplete="new-password"></label></div>
      <button class="btn" type="submit">Wijzigen</button>
    </form>`}
  </section>`;
  return shell("Mijn account", body, "account");
}

// ---------- Liveblog ----------
export function livePage(a, { updates, suggestions, msg }) {
  const t = (iso) => new Date(iso).toLocaleTimeString("nl-NL", { timeZone: "Europe/Amsterdam", hour: "2-digit", minute: "2-digit" });
  const body = html`
  <p><a href="/redactie/artikel/${a.id}">← Artikel</a> · <a href="/nieuws/${a.slug}" target="_blank">Bekijk op de site ↗</a></p>
  <h1>${a.live === 1 ? "🔴" : "⚪"} ${a.title}</h1>
  ${msg ? html`<p class="notice notice-ok">${msg}</p>` : ""}
  ${a.status !== "published" ? html`<p class="notice">Let op: het artikel staat nog niet online. Updates verschijnen zodra je het artikel goedkeurt.</p>` : ""}
  ${a.live !== 1 ? html`<form method="post"><input type="hidden" name="action" value="start"><button class="btn" type="submit">🔴 Liveblog starten</button></form>` : html`
  <section class="adm-card">
    <form method="post" class="form live-form">
      <input type="hidden" name="action" value="add">
      <label>Nieuwe update <small>(kort en feitelijk; **vet** kan)</small><textarea name="body" rows="4" required placeholder="bv. De brandweer heeft opgeschaald naar zeer grote brand. Omwonenden moeten ramen en deuren sluiten."></textarea></label>
      <label class="check"><input type="checkbox" name="important" value="1"> Belangrijk (valt extra op)</label>
      <button class="btn btn-big" type="submit">Plaats update</button>
    </form>
  </section>`}
  ${suggestions.length ? html`<section class="adm-card"><h2>💡 Voorstellen (${suggestions.length})</h2><p class="muted small">Uit P2000 en nieuwe officiële berichten. Pas de tekst aan en plaats, of gooi weg.</p>
    ${suggestions.map((u) => html`<form method="post" class="form live-sugg">
      <input type="hidden" name="update" value="${u.id}">
      <p class="small muted">${t(u.created_at)} · ${u.source || "voorstel"}</p>
      <textarea name="body" rows="3">${u.body}</textarea>
      <div class="adm-actions"><label class="check"><input type="checkbox" name="important" value="1"> Belangrijk</label>
      <button class="btn btn-sm" name="action" value="publish">Plaats</button><button class="btn btn-ghost btn-sm" name="action" value="delete">Weg</button></div>
    </form>`)}</section>` : ""}
  <section class="adm-card"><h2>Geplaatst (${updates.length})</h2>
    ${updates.length ? html`<ol class="live-admin-list">${updates.map((u) => html`<li${u.important ? raw(' class="important"') : ""}><b>${t(u.created_at)}</b> ${u.body}${u.author ? html` <small class="muted">(${u.author})</small>` : ""}
      <form method="post" class="inline" data-confirm="Deze update verwijderen?"><input type="hidden" name="action" value="delete"><input type="hidden" name="update" value="${u.id}"><button class="btn btn-ghost btn-sm" type="submit">Verwijder</button></form></li>`)}</ol>` : html`<p class="muted">Nog geen updates.</p>`}
  </section>
  ${a.live === 1 ? html`<form method="post" data-confirm="Liveblog afsluiten?"><input type="hidden" name="action" value="stop"><button class="btn btn-ghost" type="submit">Liveblog afsluiten</button></form>` : ""}`;
  return shell(`Live: ${a.title}`, body, "live");
}
