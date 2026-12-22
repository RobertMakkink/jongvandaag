// Redactiepassen: beheer in de redactie, de printbare pas en de openbare controlepagina (/pas).
import { config } from "../config.js";
import { html, raw, nlDate, nlDay } from "../util.js";
import { layout } from "./layout.js";
import { shell } from "./admin.js";
import * as PAS from "../passen.js";

const MAANDEN = ["januari", "februari", "maart", "april", "mei", "juni", "juli", "augustus", "september", "oktober", "november", "december"];
const datumLang = (ymd) => { const [y, m, d] = ymd.split("-"); return `${Number(d)} ${MAANDEN[Number(m) - 1]} ${y}`; };
const datumKort = (ymd) => ymd.split("-").reverse().join("-");
const initialen = (naam) => { const w = naam.split(" ").filter(Boolean); return ((w[0]?.[0] || "") + (w.length > 1 ? w.at(-1)[0] : "")).toUpperCase(); };
const logo = (cls = "") => raw(`<span class="pas-logo ${cls}"><span class="j">jong</span><span class="v">vandaag</span><span class="dot"></span></span>`);

const STATUS = {
  geldig: { label: "Geldig", cls: "ok" },
  verlopen: { label: "Verlopen", cls: "warn" },
  ingetrokken: { label: "Ingetrokken", cls: "bad" },
};

// ---------- Redactie: beheer ----------

function fotoVeld(label) {
  return html`<div class="pas-fotoveld">
    <img class="pas-preview" alt="" hidden width="90" height="120">
    <label>${label} <small>(JPG of PNG; wordt bijgesneden tot pasfoto)</small><input type="file" accept="image/jpeg,image/png,image/webp" data-pasfoto></label>
    <input type="hidden" name="photo">
  </div>`;
}
const rolKeuze = (id) => html`<datalist id="${id}">${PAS.ROLLEN.map((r) => html`<option value="${r}">`)}</datalist>`;

export function beheer({ passen, msg = "", fout = "", invoer = {} }) {
  const vandaag = nlDay();
  const body = html`
  <h1>🪪 Redactiepassen</h1>
  ${msg ? html`<p class="notice notice-ok">${msg}</p>` : ""}
  ${fout ? html`<p class="notice notice-err">${fout}</p>` : ""}
  <section class="adm-card">
    <h2>Nieuwe pas</h2>
    <p class="muted small">Op de achterkant komt een QR-code. Wie die scant, ziet op ${PAS.siteHost()}/pas of de pas geldig is, met naam, functie en foto. Trek je de pas in, dan staat daar meteen "ingetrokken".</p>
    <form method="post" action="/redactie/passen/nieuw" class="form pas-nieuw">
      <div class="form-2">
        <label>Naam <small>(zoals op de pas)</small><input name="name" required minlength="2" maxlength="50" value="${invoer.name || ""}" placeholder="bv. Sanne de Vries"></label>
        <label>Functie<input name="role" list="rollen" required maxlength="40" value="${invoer.role || "Redacteur"}"></label>
      </div>
      ${rolKeuze("rollen")}
      <div class="form-2">
        <label>Geldig tot en met<input type="date" name="validUntil" required min="${vandaag}" value="${invoer.validUntil || PAS.standaardTot(vandaag)}"></label>
        ${fotoVeld("Pasfoto")}
      </div>
      <button class="btn" type="submit">Pas maken</button>
    </form>
  </section>
  <section class="adm-card">
    <h2>Passen</h2>
    ${passen.length ? html`<div class="table-wrap"><table class="adm-table pas-tabel">
      <thead><tr><th></th><th>Naam</th><th>Pasnummer</th><th>Code</th><th>Geldig t/m</th><th>Status</th><th></th></tr></thead>
      <tbody>${passen.map((p) => rij(p, vandaag))}</tbody></table></div>` : html`<p class="muted">Nog geen passen.</p>`}
  </section>
  <section class="adm-card">
    <h2>Zo gebruik je de pas</h2>
    <ul class="small">
      <li><b>Staand of liggend:</b> op de printpagina kies je of de pas staand wordt (voor aan een keycord) of liggend, zo groot als een bankpas.</li>
      <li><b>Printen:</b> klik op "Pas printen". Thuis print je voor- en achterkant naast elkaar op A4 (op ware grootte, 100%), knipt hem uit, vouwt hem dubbel en lamineert hem of stopt hem in een pashouder van 54 × 86 mm.</li>
      <li><b>Laten drukken:</b> kies "Voor de drukker". Dan krijg je elke kant als losse pagina met 2 mm afloop. Sla op als PDF en stuur die naar een drukkerij die plastic passen drukt.</li>
      <li><b>Kwijt of uit dienst?</b> Trek de pas in. Wie hem daarna scant, ziet dat hij niet meer geldig is.</li>
      <li><b>Let op:</b> dit is geen perskaart van de NVJ. De pas laat zien dat iemand voor ${config.siteName} werkt, maar geeft geen recht om ergens binnen te komen. Daarvoor vraag je accreditatie aan bij de organisatie of de persvoorlichting.</li>
    </ul>
  </section>`;
  return shell("Redactiepassen", body, "passen");
}

function rij(p, vandaag) {
  const st = PAS.statusVan(p, vandaag);
  const s = STATUS[st];
  return html`<tr${st === "geldig" ? "" : raw(' class="blocked"')}>
    <td>${p.has_photo ? html`<img class="pas-thumb" src="/redactie/passen/${p.id}/foto.jpg" alt="" width="36" height="48" loading="lazy">` : html`<span class="pas-thumb pas-thumb-leeg">${initialen(p.name)}</span>`}</td>
    <td><b>${p.name}</b><br><small class="muted">${p.role}</small></td>
    <td class="mono">${PAS.pasNummer(p)}</td>
    <td class="mono">${PAS.mooieCode(p.code)}</td>
    <td class="nowrap">${datumKort(p.valid_until)}</td>
    <td><span class="pas-chip pas-chip-${s.cls}">${s.label}</span>${p.revoked_at ? html`<br><small class="muted">${nlDate(p.revoked_at).split(",")[0]}${p.revoke_note ? ` · ${p.revoke_note}` : ""}</small>` : ""}</td>
    <td class="sec-actions">
      ${st !== "ingetrokken" ? html`<a class="btn btn-sm" href="/redactie/passen/${p.id}/kaart" target="_blank">Pas printen</a>` : ""}
      <a class="btn btn-ghost btn-sm" href="/pas/${p.code.toLowerCase()}" target="_blank" rel="noopener">Controlepagina ↗</a>
      ${st !== "ingetrokken" ? html`<details><summary class="btn btn-ghost btn-sm">Wijzigen</summary>
        <form method="post" action="/redactie/passen/${p.id}" class="form pas-wijzig">
          <input type="hidden" name="action" value="wijzig">
          <label>Naam<input name="name" required minlength="2" maxlength="50" value="${p.name}"></label>
          <label>Functie<input name="role" list="rollen" required maxlength="40" value="${p.role}"></label>
          <label>Geldig tot en met<input type="date" name="validUntil" required min="${vandaag}" value="${p.valid_until < vandaag ? PAS.standaardTot(vandaag) : p.valid_until}"></label>
          ${fotoVeld(p.has_photo ? "Andere pasfoto" : "Pasfoto")}
          <button class="btn btn-sm" type="submit">Opslaan</button>
          <small class="muted">De code en QR-code blijven hetzelfde. Is de naam of foto anders, print de pas dan opnieuw.</small>
        </form></details>
      <details><summary class="btn btn-ghost btn-sm">Intrekken</summary>
        <form method="post" action="/redactie/passen/${p.id}" class="inline-form" data-confirm="Pas van ${p.name} intrekken? Dit kan niet ongedaan worden gemaakt.">
          <input type="hidden" name="action" value="intrekken"><input name="reden" maxlength="200" placeholder="reden (alleen voor de redactie)">
          <button class="btn btn-danger btn-sm" type="submit">Intrekken</button></form></details>` : ""}
      <form method="post" action="/redactie/passen/${p.id}" data-confirm="Pas van ${p.name} helemaal verwijderen? Wie de QR-code daarna scant, krijgt te zien dat de pas niet bestaat."><input type="hidden" name="action" value="verwijder"><button class="btn btn-ghost btn-sm" type="submit">Verwijderen</button></form>
    </td></tr>`;
}

// ---------- De pas zelf (om te printen) ----------

function naamMaat(naam) {
  const n = naam.length;
  return n <= 14 ? 4.8 : n <= 18 ? 4.2 : n <= 24 ? 3.6 : 3.1;
}

function voorkant(p, fotoUrl) {
  return html`<div class="kaart voor">
    <div class="k-kop">${logo()}</div>
    <div class="k-band">REDACTIEPAS</div>
    <div class="k-foto">${p.has_photo ? html`<img src="${fotoUrl}" alt="">` : html`<span>${initialen(p.name)}</span>`}</div>
    <div class="k-naam" style="font-size:${naamMaat(p.name)}mm">${p.name}</div>
    <div class="k-rol">${p.role}</div>
    <div class="k-voet"><span><small>Pasnummer</small><b>${PAS.pasNummer(p)}</b></span><span><small>Geldig t/m</small><b>${datumKort(p.valid_until)}</b></span></div>
  </div>`;
}

function achterkant(p) {
  const host = PAS.siteHost();
  return html`<div class="kaart achter">
    <div class="k-kop">${logo("licht")}</div>
    <div class="k-qr">${raw(PAS.qrSvg(PAS.controleUrl(p), { label: `Controleer deze pas op ${host}` }))}</div>
    <p class="k-scan">Scan om deze pas te controleren</p>
    <p class="k-of">of ga naar <b>${host}/pas</b> en vul in:</p>
    <p class="k-code">${PAS.mooieCode(p.code)}</p>
    <p class="k-klein">Deze pas is persoonlijk en blijft eigendom van ${config.siteName}. Gevonden? ${config.contactEmail ? html`Mail naar ${config.contactEmail}` : html`Kijk op ${host}/colofon`}.</p>
  </div>`;
}

// Liggend, zoals een bankpas (85,6 × 54 mm)
function naamMaatLiggend(naam) {
  const n = naam.length;
  return n <= 16 ? 4.6 : n <= 22 ? 4 : n <= 28 ? 3.4 : 3;
}

function voorkantLiggend(p, fotoUrl) {
  return html`<div class="kaart voor liggend">
    <div class="l-kop">${logo()}<span class="l-label">REDACTIEPAS</span></div>
    <div class="l-midden">
      <div class="k-foto">${p.has_photo ? html`<img src="${fotoUrl}" alt="">` : html`<span>${initialen(p.name)}</span>`}</div>
      <div><div class="k-naam" style="font-size:${naamMaatLiggend(p.name)}mm">${p.name}</div><div class="k-rol">${p.role}</div></div>
    </div>
    <div class="k-voet"><span><small>Pasnummer</small><b>${PAS.pasNummer(p)}</b></span><span><small>Geldig t/m</small><b>${datumKort(p.valid_until)}</b></span></div>
  </div>`;
}

function achterkantLiggend(p) {
  const host = PAS.siteHost();
  return html`<div class="kaart achter liggend"><div class="l-achter">
    <div class="k-qr">${raw(PAS.qrSvg(PAS.controleUrl(p), { label: `Controleer deze pas op ${host}` }))}</div>
    <div class="l-tekst">
      ${logo("licht")}
      <p class="k-scan">Scan om deze pas te controleren</p>
      <p class="k-of">of ga naar <b>${host}/pas</b> en vul in:</p>
      <p class="k-code">${PAS.mooieCode(p.code)}</p>
      <p class="k-klein">Deze pas is persoonlijk en blijft eigendom van ${config.siteName}. Gevonden? ${config.contactEmail ? html`Mail naar ${config.contactEmail}` : html`Kijk op ${host}/colofon`}.</p>
    </div>
  </div></div>`;
}

export function kaartPagina(p, { drukker = false, liggend = false } = {}) {
  const fotoUrl = `/redactie/passen/${p.id}/foto.jpg`;
  const b = drukker ? 2 : 0; // afloop in mm
  const [W, H] = liggend ? [85.6, 54] : [54, 85.6];
  const mm = (x) => String(x).replace(".", ",");
  const link = (o) => { const q = new URLSearchParams(); if (o.liggend) q.set("liggend", "1"); if (o.drukker) q.set("drukker", "1"); return `?${q}`; };
  const voor = liggend ? voorkantLiggend(p, fotoUrl) : voorkant(p, fotoUrl);
  const achter = liggend ? achterkantLiggend(p) : achterkant(p);
  const zoom = !liggend ? 1.7 : drukker ? 1.5 : 1.25;
  return "<!doctype html>" + html`<html lang="nl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Redactiepas ${p.name} | ${config.siteName}</title><meta name="robots" content="noindex,nofollow">
<style>
@font-face { font-family: "Bricolage"; src: url("/static/fonts/bricolage.woff2") format("woff2"); font-weight: 200 800; font-stretch: 75% 100%; }
@font-face { font-family: "Inter"; src: url("/static/fonts/inter.woff2") format("woff2"); font-weight: 100 900; }
${raw(drukker ? `@page { size: ${W + 2 * b}mm ${H + 2 * b}mm; margin: 0; }` : "@page { size: A4; margin: 15mm; }")}
* { box-sizing: border-box; }
html { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
body { margin: 0; font-family: "Inter", system-ui, sans-serif; background: #E9E4DA; color: #141218; }
.balk { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; padding: 14px 18px; background: #fff; border-bottom: 2px solid #141218; font-size: 15px; }
.balk a, .balk button { font: 700 15px/1 "Inter", sans-serif; padding: 10px 16px; border-radius: 999px; border: 2px solid #141218; background: #fff; color: #141218; text-decoration: none; cursor: pointer; }
.balk .aan { background: #141218; color: #fff; }
.balk .groep { display: inline-flex; gap: 6px; align-items: center; } .balk .groep span { font-weight: 700; color: #6A6673; margin-right: 2px; }
.balk button { background: #FF4F1F; color: #fff; }
.balk p { flex-basis: 100%; margin: 4px 0 0; color: #3A3742; }
.vel { display: flex; justify-content: center; gap: ${drukker ? 12 : 0}mm; padding: 14mm 0; zoom: ${zoom}; }
.paar { display: flex; position: relative; outline: .2mm solid #b9b3a8; }
.paar::before, .paar::after { content: ""; position: absolute; left: 50%; width: 0; height: 4mm; border-left: .25mm dashed #8a8478; }
.paar::before { top: -5mm; } .paar::after { bottom: -5mm; }
.kaart { --b: ${b}mm; width: calc(${W}mm + 2 * var(--b)); height: calc(${H}mm + 2 * var(--b)); position: relative; overflow: hidden; text-align: center; ${raw(drukker ? "border-radius: 3mm;" : "")} }
.voor { background: #F7F4EE; }
.achter { background: #141218; color: #F3F0EA; }
.k-kop { padding-top: calc(var(--b) + 4mm); }
.pas-logo { display: inline-flex; align-items: baseline; font: 800 6.2mm/1 "Bricolage", "Arial Black", sans-serif; letter-spacing: -.045em; }
.pas-logo .j { color: #141218; } .pas-logo .v { color: #FF4F1F; font-stretch: 85%; }
.pas-logo .dot { width: 2.3mm; height: 2.3mm; background: #D4FF3A; border: .45mm solid #141218; border-radius: 50%; margin-left: .6mm; transform: translateY(-3mm); }
.pas-logo.licht .j { color: #F3F0EA; } .pas-logo.licht .dot { border-color: #F3F0EA; }
.achter .pas-logo { font-size: 4.6mm; } .achter .pas-logo .dot { width: 1.8mm; height: 1.8mm; transform: translateY(-2.2mm); }
.k-band { margin: 2.6mm 0 0; background: #FF4F1F; color: #fff; font: 800 2.7mm/1 "Bricolage", sans-serif; letter-spacing: .28em; padding: 1.3mm 0 1.3mm .28em; }
.k-foto { width: 25mm; height: 33.3mm; margin: 4mm auto 0; border: .5mm solid #141218; border-radius: 1.6mm; box-shadow: .9mm .9mm 0 #141218; overflow: hidden; background: #E2DCD1; display: flex; align-items: center; justify-content: center; }
.k-foto img { width: 100%; height: 100%; object-fit: cover; display: block; }
.k-foto span { font: 800 9mm/1 "Bricolage", sans-serif; color: #6A6673; }
.k-naam { font-family: "Bricolage", sans-serif; font-weight: 800; line-height: 1.05; letter-spacing: -.02em; margin: 4.2mm 3mm 0; overflow-wrap: break-word; }
.k-rol { font: 600 2.8mm/1.2 "Inter", sans-serif; color: #FF4F1F; margin-top: 1.2mm; }
.k-voet { position: absolute; left: 0; right: 0; bottom: 0; display: flex; justify-content: space-between; text-align: left; padding: 2mm calc(var(--b) + 4mm) calc(var(--b) + 2.6mm); border-top: .35mm solid #141218; background: #fff; }
.k-voet span:last-child { text-align: right; }
.k-voet small { display: block; font-size: 1.7mm; color: #6A6673; text-transform: uppercase; letter-spacing: .08em; }
.k-voet b { font-size: 2.6mm; }
.k-qr { width: 31mm; height: 31mm; margin: 4mm auto 0; background: #fff; border-radius: 2mm; overflow: hidden; border: .6mm solid #D4FF3A; }
.k-qr svg { width: 100%; height: 100%; display: block; }
.k-scan { font: 800 2.9mm/1.2 "Bricolage", sans-serif; margin: 3mm 3mm 0; }
.k-of { font-size: 2.2mm; line-height: 1.35; margin: 1.6mm 3mm 0; color: #D6D2DC; }
.k-code { font: 800 4.4mm/1 ui-monospace, "SFMono-Regular", Menlo, monospace; letter-spacing: .08em; margin: 1.4mm 0 0; color: #D4FF3A; }
.k-klein { position: absolute; left: calc(var(--b) + 4mm); right: calc(var(--b) + 4mm); bottom: calc(var(--b) + 3mm); margin: 0; font-size: 1.75mm; line-height: 1.35; color: #9C97A6; }
/* liggend (bankpas) */
.liggend { text-align: left; }
.l-kop { display: flex; justify-content: space-between; align-items: center; padding: calc(var(--b) + 3.6mm) calc(var(--b) + 4mm) 0; }
.liggend .pas-logo { font-size: 5.2mm; } .liggend .pas-logo .dot { width: 2mm; height: 2mm; transform: translateY(-2.5mm); }
.l-label { background: #FF4F1F; color: #fff; font: 800 2.2mm/1 "Bricolage", sans-serif; letter-spacing: .22em; padding: 1.2mm 1.8mm 1.2mm calc(1.8mm + .22em); border-radius: 999px; border: .35mm solid #141218; }
.l-midden { display: flex; align-items: center; gap: 4.5mm; padding: 2.4mm calc(var(--b) + 4mm) 0; }
.liggend .k-foto { width: 20mm; height: 26.6mm; margin: 0; flex: none; box-shadow: .8mm .8mm 0 #141218; }
.liggend .k-foto span { font-size: 7.5mm; }
.liggend .k-naam { margin: 0; }
.liggend .k-rol { font-size: 2.7mm; }
.l-achter { display: flex; align-items: stretch; gap: 4.5mm; height: 100%; padding: calc(var(--b) + 4mm); }
.liggend .k-qr { width: 30mm; height: 30mm; margin: auto 0; flex: none; }
.l-tekst { display: flex; flex-direction: column; align-items: flex-start; min-width: 0; flex: 1; }
.achter.liggend .pas-logo { font-size: 4mm; } .achter.liggend .pas-logo .dot { width: 1.6mm; height: 1.6mm; transform: translateY(-1.9mm); }
.liggend .k-scan { margin: auto 0 0; font-size: 2.8mm; }
.liggend .k-of { margin: 1.2mm 0 0; font-size: 2.05mm; }
.liggend .k-code { margin: 1.4mm 0 0; font-size: 4mm; }
.liggend .k-klein { position: static; margin-top: auto; font-size: 1.6mm; }
@media print {
  body { background: #fff; }
  .balk { display: none; }
  .vel { zoom: 1; padding: ${drukker ? 0 : 6}mm 0; ${raw(drukker ? "display: block;" : "")} }
  ${raw(drukker ? ".kaart { border-radius: 0; break-after: page; }" : "")}
}
</style></head><body>
<div class="balk">
  <button type="button" onclick="window.print()">🖨️ Printen of opslaan als PDF</button>
  <span class="groep"><span>Vorm:</span><a href="${link({ drukker, liggend: false })}" class="${liggend ? "" : "aan"}">Staand</a><a href="${link({ drukker, liggend: true })}" class="${liggend ? "aan" : ""}">Liggend (bankpas)</a></span>
  <span class="groep"><span>Printen:</span><a href="${link({ liggend, drukker: false })}" class="${drukker ? "" : "aan"}">Thuis (A4)</a><a href="${link({ liggend, drukker: true })}" class="${drukker ? "aan" : ""}">Voor de drukker</a></span>
  <a href="/redactie/passen">← Terug</a>
  <p>${drukker
    ? `Elke kant komt op een eigen pagina van ${mm(W + 2 * b)} × ${mm(H + 2 * b)} mm (${mm(W)} × ${mm(H)} mm plus 2 mm afloop rondom). Kies bij printen 'Opslaan als PDF' en stuur die PDF naar de drukkerij.`
    : "Print op ware grootte (100%, niet 'passend maken'). Knip langs de grijze rand, vouw dubbel bij de streepjes, plak op elkaar en lamineer hem of stop hem in een pashouder."}</p>
</div>
<div class="vel">${drukker ? html`${voor}${achter}` : html`<div class="paar">${voor}${achter}</div>`}</div>
</body></html>`;
}

// ---------- Openbaar: controleren ----------

export function controleStart({ fout = "", code = "" } = {}) {
  const body = html`<div class="wrap narrow prose-page pas-page">
    <p class="kicker">Redactiepas controleren</p>
    <h1 class="big-h">Werkt deze persoon voor ${config.siteName}?</h1>
    <p class="lead-p">Medewerkers van ${config.siteName} hebben een redactiepas met een QR-code. Scan die code met je telefooncamera, of vul hieronder de code in die op de achterkant van de pas staat.</p>
    ${fout ? html`<p class="notice notice-err">${fout}</p>` : ""}
    <form action="/pas" method="get" class="pas-zoek">
      <label for="pascode">Code op de pas</label>
      <div><input id="pascode" name="code" value="${code}" placeholder="bv. K7QM-2XPA" autocomplete="off" autocapitalize="characters" spellcheck="false" maxlength="20" required>
      <button class="btn" type="submit">Controleren</button></div>
    </form>
    ${uitleg()}
  </div>`;
  return layout({ title: "Redactiepas controleren", description: `Controleer of een redactiepas van ${config.siteName} echt en geldig is.`, canonical: "/pas", body });
}

function uitleg() {
  return html`<h2>Goed om te weten</h2>
    <p>Kijk altijd of je echt op <b>${PAS.siteHost()}</b> zit (in de adresbalk van je browser). Een nagemaakte pas kan naar een nagemaakte site wijzen.</p>
    <p>Een redactiepas is geen perskaart van de NVJ en geeft geen speciale rechten. De organisatie, beveiliging of politie ter plaatse beslist wie waar mag komen.</p>
    <p>Twijfel je, of denk je dat iemand een valse pas gebruikt? Neem contact op met de redactie${config.contactEmail ? html` via <a href="mailto:${config.contactEmail}">${config.contactEmail}</a>` : ""} of kijk in het <a href="/colofon">colofon</a>.</p>`;
}

export function controleUitslag(p, { status, code }) {
  const nu = new Date().toISOString();
  let kaart;
  if (status === "geldig") {
    kaart = html`<div class="pas-uitslag pas-ok" role="status">
      <p class="pas-oordeel"><span class="pas-puls" aria-hidden="true"></span>✓ Geldige redactiepas</p>
      <div class="pas-persoon">
        ${p.has_photo ? html`<img src="/pas/${p.code.toLowerCase()}/foto.jpg" alt="Pasfoto van ${p.name}" width="150" height="200">` : html`<span class="pas-geen-foto" aria-hidden="true">${initialen(p.name)}</span>`}
        <div>
          <h1>${p.name}</h1>
          <p class="pas-functie">${p.role} bij ${config.siteName}</p>
          <dl>
            <dt>Pasnummer</dt><dd>${PAS.pasNummer(p)}</dd>
            <dt>Geldig t/m</dt><dd>${datumLang(p.valid_until)}</dd>
            <dt>Gecontroleerd</dt><dd><span data-klok>${nlDate(nu).replace(",", " om")}</span></dd>
          </dl>
        </div>
      </div>
    </div>
    <p>Komen de naam en de foto overeen met de pas en met de persoon voor je? Dan werkt deze persoon voor de redactie van ${config.siteName}.</p>`;
  } else if (status === "verlopen") {
    kaart = html`<div class="pas-uitslag pas-warn" role="status">
      <p class="pas-oordeel">⚠ Deze pas is verlopen</p>
      <h1>${p.name}</h1>
      <dl><dt>Pasnummer</dt><dd>${PAS.pasNummer(p)}</dd><dt>Was geldig t/m</dt><dd>${datumLang(p.valid_until)}</dd></dl>
    </div>
    <p>Deze pas is niet meer geldig. Werkt deze persoon nog voor ${config.siteName}? Dan heeft de redactie de pas nog niet verlengd. Neem bij twijfel contact met ons op.</p>`;
  } else if (status === "ingetrokken") {
    kaart = html`<div class="pas-uitslag pas-bad" role="status">
      <p class="pas-oordeel">✗ Deze pas is ingetrokken</p>
      <h1>${p.name}</h1>
      <dl><dt>Pasnummer</dt><dd>${PAS.pasNummer(p)}</dd></dl>
    </div>
    <p>Deze pas is niet meer geldig. De houder mag zich hiermee niet legitimeren namens ${config.siteName}.</p>`;
  } else {
    kaart = html`<div class="pas-uitslag pas-bad" role="status">
      <p class="pas-oordeel">✗ Deze pas bestaat niet</p>
      <h1>Onbekende code</h1>
      ${code ? html`<p class="pas-code-fout">${code}</p>` : ""}
    </div>
    <p>We kennen geen redactiepas met deze code. Heb je de code overgetypt? Controleer dan of je hem goed hebt ingevuld. Klopt de code wel, dan is de pas mogelijk vals.</p>
    <form action="/pas" method="get" class="pas-zoek">
      <label for="pascode">Code op de pas</label>
      <div><input id="pascode" name="code" placeholder="bv. K7QM-2XPA" autocomplete="off" autocapitalize="characters" spellcheck="false" maxlength="20" required>
      <button class="btn" type="submit">Opnieuw controleren</button></div>
    </form>`;
  }
  const body = html`<div class="wrap narrow prose-page pas-page">
    <p class="kicker">Redactiepas controleren</p>
    ${kaart}
    ${uitleg()}
    ${status === "geldig" ? raw(`<script>(()=>{const el=document.querySelector("[data-klok]");if(!el)return;const z={timeZone:"Europe/Amsterdam"},d=new Intl.DateTimeFormat("nl-NL",{...z,day:"numeric",month:"long",year:"numeric"}),u=new Intl.DateTimeFormat("nl-NL",{...z,hour:"2-digit",minute:"2-digit",second:"2-digit"});const t=()=>{const n=new Date();el.textContent=d.format(n)+" om "+u.format(n)};t();setInterval(t,1000)})();</script>`) : ""}
  </div>`;
  return layout({ title: "Redactiepas controleren", description: `Controle van een redactiepas van ${config.siteName}.`, canonical: "/pas", body, noindex: true });
}
