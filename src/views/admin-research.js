// Redactie: onderzoek. Onderwerpen (beste eerst), claimen met naam, status, aantekeningen, Woo-verzoeken.
import { html, raw, nlDate, timeAgo } from "../util.js";
import { shell } from "./admin.js";
import { STATUSES, wooLetter, reminderLetter, wooUrlFor } from "../research.js";
import { displayName } from "../users.js";

const APPROACH = { data: "📊 open data", woo: "📄 Woo-verzoek", beide: "📊 data + 📄 Woo", rondvraag: "📞 rondvraag gemeenten" };
const daysLeft = (iso) => Math.ceil((Date.parse(iso) - Date.now()) / 86400_000);

function topicCard(t, me) {
  const mine = t.claimed_by && t.claimed_by === me;
  const who = t.claimed_by === "AI" ? "🤖 AI" : t.claimed_by ? displayName(t.claimed_by) : null;
  return html`<article class="rs-card status-${t.status}" id="t${t.id}">
    <div class="rs-top">
      <span class="rs-status">${STATUSES[t.status] || t.status}</span>
      ${t.score ? html`<span class="rs-score" title="impact ${t.impact}/10 · jongeren ${t.youth}/10 · haalbaar ${t.feasible}/10">⭐ ${t.score}</span>` : ""}
      ${t.approach ? html`<span class="rs-tag">${APPROACH[t.approach] || t.approach}</span>` : ""}
      ${who ? html`<span class="rs-claim">👤 ${who}${t.claimed_at ? html` <small>sinds ${timeAgo(t.claimed_at)}</small>` : ""}</span>` : ""}
      ${t.woo_deadline && t.status === "woo-verstuurd" ? html`<span class="rs-deadline${daysLeft(t.woo_deadline) < 0 ? " late" : ""}">⏰ ${daysLeft(t.woo_deadline) < 0 ? `${-daysLeft(t.woo_deadline)} dagen te laat` : `nog ${daysLeft(t.woo_deadline)} dagen`}</span>` : ""}
    </div>
    <h2><a href="/redactie/onderzoek/${t.id}">${t.title}</a></h2>
    ${t.why ? html`<p>${t.why}</p>` : ""}
    <div class="rs-actions">
      ${!t.claimed_by ? html`<form method="post" action="/redactie/onderzoek/${t.id}"><input type="hidden" name="action" value="claim"><button class="btn btn-sm" type="submit">🙋 Ik pak dit op</button></form>` : ""}
      ${mine ? html`<form method="post" action="/redactie/onderzoek/${t.id}"><input type="hidden" name="action" value="unclaim"><button class="btn btn-ghost btn-sm" type="submit">Loslaten</button></form>` : ""}
      ${["idee", "bezig"].includes(t.status) && t.approach !== "woo" ? html`<form method="post" action="/redactie/onderzoek/${t.id}"><input type="hidden" name="action" value="ai"><button class="btn btn-ghost btn-sm" type="submit">🤖 Laat AI onderzoeken</button></form>` : ""}
      <a class="btn btn-ghost btn-sm" href="/redactie/onderzoek/${t.id}">${t.status === "woo-nodig" ? "📄 Woo-brief" : "Openen"}</a>
      ${t.article_id ? html`<a class="btn btn-ghost btn-sm" href="/redactie/artikel/${t.article_id}">📝 Concept</a>` : ""}
    </div>
  </article>`;
}

export function researchPage({ best, more, active, done, me, msg, busy }) {
  const body = html`
  <div class="adm-head"><h1>🔎 Onderzoek</h1><span class="muted small">Namen zijn alleen zichtbaar voor de redactie</span></div>
  ${msg ? html`<p class="notice">${msg}</p>` : ""}
  ${busy ? html`<p class="notice">🤖 De AI is bezig (${busy}). Ververs de pagina over een minuut.</p>` : ""}
  <p class="muted small">De AI doet elke ochtend zelf één onderzoek met open data en zet het als concept klaar om te checken. Is er een Woo-verzoek nodig, dan staat het hieronder bij "Woo-verzoek nodig" voor de redactie.</p>
  <div class="rs-bar">
    <form method="post" action="/redactie/onderzoek/bedenk"><button class="btn" type="submit">💡 Nieuwe onderwerpen laten bedenken</button></form>
    <details class="rs-add"><summary class="btn btn-ghost">+ Zelf een onderwerp</summary>
      <form method="post" action="/redactie/onderzoek/nieuw" class="form">
        <label>Onderzoeksvraag<input name="title" required maxlength="200" placeholder="bv. Hoeveel jongeren staan in onze provincie op een wachtlijst voor jeugdzorg?"></label>
        <label>Waarom / wat wil je weten<textarea name="why" rows="2"></textarea></label>
        <label>Aanpak<select name="approach"><option value="data">Open data</option><option value="woo">Woo-verzoek</option><option value="beide">Beide</option><option value="rondvraag">Rondvraag gemeenten</option></select></label>
        <button class="btn" type="submit">Toevoegen en claimen</button>
      </form>
    </details>
  </div>
  ${active.length ? html`<h2 class="rs-h">Lopend</h2><div class="rs-list">${active.map((t) => topicCard(t, me))}</div>` : ""}
  <h2 class="rs-h">Beste ideeën</h2>
  ${best.length ? html`<div class="rs-list">${best.map((t) => topicCard(t, me))}</div>` : html`<p class="muted">Nog geen ideeën. Klik op "Nieuwe onderwerpen laten bedenken".</p>`}
  ${more.length ? html`<details class="rs-more"><summary>${more.length} andere ideeën bekijken</summary><div class="rs-list">${more.map((t) => topicCard(t, me))}</div></details>` : ""}
  ${done.length ? html`<details class="rs-more"><summary>Afgerond en gestopt (${done.length})</summary><div class="rs-list">${done.map((t) => topicCard(t, me))}</div></details>` : ""}`;
  return shell("Onderzoek", body, "onderzoek", { refresh: busy ? 30 : 0 });
}

export function researchDetailPage(t, { me, msg }) {
  const wooUrl = t.woo_url || wooUrlFor(t.woo_org);
  const statusOpts = Object.entries(STATUSES).map(([k, l]) => html`<option value="${k}"${k === t.status ? raw(" selected") : ""}>${l}</option>`);
  const body = html`
  <p><a href="/redactie/onderzoek">← Onderzoek</a></p>
  ${msg ? html`<p class="notice">${msg}</p>` : ""}
  ${topicCard(t, me)}
  <div class="adm-cols">
    <section class="adm-card">
      <h2>Status en aantekeningen</h2>
      <form method="post" action="/redactie/onderzoek/${t.id}" class="form">
        <input type="hidden" name="action" value="save">
        <label>Status<select name="status">${statusOpts}</select></label>
        <label>Aanpak / plan<textarea name="plan" rows="3">${t.plan || ""}</textarea></label>
        <label>Aantekeningen <small>(alleen voor de redactie)</small><textarea name="notes" rows="8">${t.notes || ""}</textarea></label>
        <button class="btn" type="submit">Opslaan</button>
      </form>
    </section>
    <section class="adm-card">
      <h2>📄 Woo-verzoek</h2>
      <form method="post" action="/redactie/onderzoek/${t.id}" class="form">
        <input type="hidden" name="action" value="woo-org">
        <label>Bij welke organisatie<input name="woo_org" value="${t.woo_org || ""}" placeholder="bv. Gemeente Almere"></label>
        <label>Welke documenten<textarea name="woo_docs" rows="3">${t.woo_docs || ""}</textarea></label>
        <button class="btn btn-ghost btn-sm" type="submit">Brief bijwerken</button>
      </form>
      ${wooUrl ? html`<p>Indienen bij: <a href="${wooUrl}" target="_blank" rel="noopener">${wooUrl}</a></p>` : html`<p class="muted small">Indienen: kijk op de website van de organisatie bij "Woo-verzoek" of "Wet open overheid", of mail het naar het algemene adres.</p>`}
      <label class="small">Brief (kopiëren, aanvullen en versturen)<textarea class="rs-letter" rows="16" readonly>${t.woo_letter || wooLetter(t)}</textarea></label>
      ${t.status !== "woo-verstuurd" ? html`<form method="post" action="/redactie/onderzoek/${t.id}" class="form">
          <input type="hidden" name="action" value="woo-sent">
          <label>Verstuurd op<input type="date" name="sent" value="${new Date().toISOString().slice(0, 10)}"></label>
          <button class="btn" type="submit">✓ Verstuurd, termijn bijhouden</button>
        </form>`
      : html`<p>Verstuurd op <b>${nlDate(t.woo_sent_at).split(",")[0]}</b>. Beslistermijn: <b>${nlDate(t.woo_deadline).split(",")[0]}</b> (4 weken; de organisatie mag 2 weken verdagen).</p>
        <form method="post" action="/redactie/onderzoek/${t.id}"><input type="hidden" name="action" value="woo-extend"><button class="btn btn-ghost btn-sm" type="submit">Ze hebben verdaagd (+2 weken)</button></form>
        ${daysLeft(t.woo_deadline) < 0 ? html`<label class="small">Ingebrekestelling (termijn verlopen)<textarea class="rs-letter" rows="10" readonly>${reminderLetter(t)}</textarea></label>` : ""}`}
    </section>
  </div>`;
  return shell(t.title, body, "onderzoek");
}
