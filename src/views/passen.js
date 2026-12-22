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

export function fotoVeld(label) {
  return html`<div class="pas-fotoveld">
    <img class="pas-preview" alt="" hidden width="90" height="120">
    <label>${label} <small>(JPG of PNG; wordt bijgesneden tot pasfoto)</small><input type="file" accept="image/jpeg,image/png,image/webp" data-pasfoto></label>
    <input type="hidden" name="photo">
  </div>`;
}
function contactVelden(w = {}) {
  return html`<fieldset class="pas-contact">
    <legend>Visitekaartje <small>(los te kiezen)</small></legend>
    <p class="muted small">Wie de QR-code scant of de pas met NFC tikt, ziet deze gegevens en kan je bellen, appen, mailen of opslaan in contacten. Vul alleen in wat iedereen die je pas ziet mag weten.</p>
    <div class="form-2">
      <label>Telefoon<input name="phone" type="tel" inputmode="tel" maxlength="25" value="${w.phone || ""}" placeholder="bv. 06 12345678" autocomplete="off"></label>
      <label>E-mail<input name="email" type="email" maxlength="100" value="${w.email || ""}" placeholder="bv. naam@${PAS.siteHost()}" autocomplete="off"></label>
    </div>
  </fieldset>`;
}
const rolKeuze = (id) => html`<datalist id="${id}">${PAS.ROLLEN.map((r) => html`<option value="${r}">`)}</datalist>`;

export function beheer({ passen, msg = "", fout = "", invoer = {}, accounts = [], profielen = new Map(), nieuwAccount = null }) {
  const vandaag = nlDay();
  const body = html`
  <h1>🪪 Redactiepassen</h1>
  ${msg ? html`<p class="notice notice-ok">${msg}</p>` : ""}
  ${fout ? html`<p class="notice notice-err">${fout}</p>` : ""}
  ${nieuwAccount ? html`<div class="notice notice-ok pas-account-nieuw" role="status">
    <p><b>Account gemaakt voor ${nieuwAccount.name}.</b> Geef deze gegevens persoonlijk door (niet via een groepsapp). Het wachtwoord zie je hierna niet meer; vergeten kan altijd, dan zet je bij Gebruikers een nieuw wachtwoord.</p>
    <p>Inloggen op <b>${PAS.siteHost()}/redactie</b> met<br>gebruikersnaam: <code>${nieuwAccount.username}</code><br>wachtwoord: <code>${nieuwAccount.password}</code></p>
  </div>` : ""}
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
      ${contactVelden(invoer)}
      <label class="pas-account-keuze">Account in de redactie
        <select name="account">
          <option value="nieuw"${!invoer.account || invoer.account === "nieuw" ? raw(" selected") : ""}>Nieuw account maken (redacteur)</option>
          <option value=""${invoer.account === "" ? raw(" selected") : ""}>Geen account</option>
          <optgroup label="Bestaand account koppelen">${accounts.map((u) => html`<option value="${u.username}"${invoer.account === u.username ? raw(" selected") : ""}>${u.name} (${u.username})</option>`)}</optgroup>
        </select>
        <small class="muted">Met een account kan iemand inloggen in de redactie, artikelen schrijven en nakijken. Pas, account en profiel horen dan bij elkaar.</small>
      </label>
      <button class="btn" type="submit">Pas maken</button>
    </form>
  </section>
  <section class="adm-card">
    <h2>Passen</h2>
    ${passen.length ? html`<div class="table-wrap"><table class="adm-table pas-tabel">
      <thead><tr><th></th><th>Naam</th><th>Pasnummer</th><th>Code</th><th>Geldig t/m</th><th>Status</th><th></th></tr></thead>
      <tbody>${passen.map((p) => rij(p, vandaag, { accounts, profiel: profielen.get(p.id) }))}</tbody></table></div>` : html`<p class="muted">Nog geen passen.</p>`}
  </section>
  <section class="adm-card">
    <h2>Zo gebruik je de pas</h2>
    <ul class="small">
      <li><b>Stijl en vorm:</b> op de printpagina kies je de zwarte of de rustige stijl, en of de pas staand wordt (voor aan een keycord) of liggend, zo groot als een bankpas. De zwarte pas kost thuis veel inkt; die laat je het mooist drukken.</li>
      <li><b>Printen:</b> klik op "Pas printen". Thuis print je voor- en achterkant naast elkaar op A4 (op ware grootte, 100%), knipt hem uit, vouwt hem dubbel en lamineert hem of stopt hem in een pashouder van 54 × 86 mm.</li>
      <li><b>Laten drukken:</b> kies "Voor de drukker". Dan krijg je elke kant als losse pagina met 2 mm afloop. Sla op als PDF en stuur die naar een drukkerij die plastic passen drukt.</li>
      <li><b>Zelf op plastic printen:</b> kies "Kaartprinter" (bijvoorbeeld een Zebra ZC100). Je print eerst de voorkant, draait de pas om en print dan de achterkant.</li>
      <li><b>NFC-visitekaartje:</b> gebruik een pas met NFC-chip (NTAG215 of NTAG216) en zet het adres van de pas erop, zie "NFC" bij de pas. Wie de pas met een telefoon aantikt, ziet dan je pas met de knoppen om te bellen, appen, mailen of je op te slaan in contacten.</li>
      <li><b>Kwijt of uit dienst?</b> Trek de pas in. Wie hem daarna scant, ziet dat hij niet meer geldig is.</li>
      <li><b>Let op:</b> dit is geen perskaart van de NVJ. De pas laat zien dat iemand voor ${config.siteName} werkt, maar geeft geen recht om ergens binnen te komen. Daarvoor vraag je accreditatie aan bij de organisatie of de persvoorlichting.</li>
    </ul>
  </section>`;
  return shell("Redactiepassen", body, "passen");
}

function rij(p, vandaag, { accounts = [], profiel = null } = {}) {
  const st = PAS.statusVan(p, vandaag);
  const s = STATUS[st];
  return html`<tr${st === "geldig" ? "" : raw(' class="blocked"')}>
    <td>${p.has_photo ? html`<img class="pas-thumb" src="/redactie/passen/${p.id}/foto.jpg" alt="" width="36" height="48" loading="lazy">` : html`<span class="pas-thumb pas-thumb-leeg">${initialen(p.name)}</span>`}</td>
    <td><b>${p.name}</b><br><small class="muted">${p.role}</small>${profiel?.username ? html`<br><small class="pas-account">👤 ${profiel.username}</small>` : ""}</td>
    <td class="mono">${PAS.pasNummer(p)}</td>
    <td class="mono">${PAS.mooieCode(p.code)}</td>
    <td class="nowrap">${datumKort(p.valid_until)}</td>
    <td><span class="pas-chip pas-chip-${s.cls}">${s.label}</span>${p.revoked_at ? html`<br><small class="muted">${nlDate(p.revoked_at).split(",")[0]}${p.revoke_note ? ` · ${p.revoke_note}` : ""}</small>` : ""}</td>
    <td class="sec-actions">
      ${st !== "ingetrokken" ? html`<a class="btn btn-sm" href="/redactie/passen/${p.id}/kaart" target="_blank">Pas printen</a>` : ""}
      <a class="btn btn-ghost btn-sm" href="/pas/${p.code.toLowerCase()}" target="_blank" rel="noopener">Controlepagina ↗</a>
      ${st !== "ingetrokken" && !profiel?.username ? html`<details><summary class="btn btn-sm">Account</summary>
        <div class="pas-account-acties">
          <form method="post" action="/redactie/passen/${p.id}"><input type="hidden" name="action" value="account-nieuw"><button class="btn btn-sm" type="submit">Nieuw account maken</button></form>
          <form method="post" action="/redactie/passen/${p.id}" class="inline-form"><input type="hidden" name="action" value="account-koppel">
            <select name="username" aria-label="Bestaand account" required><option value="">Kies een account…</option>${accounts.map((u) => html`<option value="${u.username}">${u.name} (${u.username})</option>`)}</select>
            <button class="btn btn-ghost btn-sm" type="submit">Koppel</button></form>
        </div></details>` : ""}
      ${st !== "ingetrokken" ? html`<details><summary class="btn btn-ghost btn-sm">NFC</summary>
        <div class="pas-nfc">
          <label>Zet dit adres op de NFC-chip<input readonly value="${PAS.controleUrl(p)}" data-kopieer></label>
          <ol class="small">
            <li>Installeer de gratis app <b>NFC Tools</b> op je telefoon.</li>
            <li>Kies <i>Schrijven</i> → <i>Een record toevoegen</i> → <i>URL / URI</i> en plak dit adres (het staat al op je klembord als je op het vakje hierboven tikt).</li>
            <li>Tik op <i>Schrijven</i> en houd je telefoon tegen de pas.</li>
            <li>Ga daarna naar <i>Overige</i> → <i>Tag vergrendelen</i>. Dan kan niemand het adres op je pas veranderen. Dit kan niet terug, maar het adres blijft altijd hetzelfde, ook als je de pas wijzigt.</li>
          </ol>
        </div></details>` : ""}
      ${st !== "ingetrokken" ? html`<details><summary class="btn btn-ghost btn-sm">Wijzigen</summary>
        <form method="post" action="/redactie/passen/${p.id}" class="form pas-wijzig">
          <input type="hidden" name="action" value="wijzig">
          <label>Naam<input name="name" required minlength="2" maxlength="50" value="${p.name}"></label>
          <label>Functie<input name="role" list="rollen" required maxlength="40" value="${p.role}"></label>
          <label>Geldig tot en met<input type="date" name="validUntil" required min="${vandaag}" value="${p.valid_until < vandaag ? PAS.standaardTot(vandaag) : p.valid_until}"></label>
          ${fotoVeld(p.has_photo ? "Andere pasfoto" : "Pasfoto")}
          ${contactVelden(p)}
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

// ---------- Stijl "zwart" (ontwerp van de redactie): zwart met oranje vegen ----------
// De vegen staan in een SVG van 1000 × 1000 die over de hele pas wordt uitgerekt.
const VEGEN = {
  liggend: { glans: "M150 1000Q520 640 1000 470L1000 560Q600 700 330 1000Z", rechts: "M695 0Q847 146 1000 393L1000 0Z", rechtsDonker: "M835 0Q920 90 1000 220L1000 0Z", links: "M0 656Q121 846 269 1000L0 1000Z", linksDonker: "M0 850Q50 935 120 1000L0 1000Z" },
  staand: { glans: "M0 900Q450 640 1000 560L1000 620Q500 720 120 1000Z", rechts: "M500 0Q780 60 1000 200L1000 0Z", rechtsDonker: "M750 0Q890 30 1000 90L1000 0Z", links: "M0 880Q170 965 400 1000L0 1000Z", linksDonker: "M0 950Q70 985 180 1000L0 1000Z" },
};
function vegen(liggend, id) {
  const v = VEGEN[liggend ? "liggend" : "staand"];
  return raw(`<svg class="z-vegen" viewBox="0 0 1000 1000" preserveAspectRatio="none" aria-hidden="true"><defs>
<linearGradient id="${id}a" x1="0" y1="1" x2="1" y2="0"><stop offset="0" stop-color="#E8470F"/><stop offset="1" stop-color="#9C2E07"/></linearGradient>
<linearGradient id="${id}b" x1="1" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#E8470F"/><stop offset="1" stop-color="#9C2E07"/></linearGradient></defs>
<path d="${v.glans}" fill="#fff" fill-opacity=".04"/><path d="${v.rechts}" fill="#FF4F1F"/><path d="${v.rechtsDonker}" fill="url(#${id}a)"/>
<path d="${v.links}" fill="#FF4F1F"/><path d="${v.linksDonker}" fill="url(#${id}b)"/></svg>`);
}
/** Lettergrootte van de naam in de witte balk: lange namen worden kleiner. */
const naamMaatZwart = (naam, liggend) => (liggend ? Math.min(4.4, Math.max(2.6, 78 / naam.length)) : Math.min(4.2, Math.max(2.5, 67 / naam.length))).toFixed(2);

function voorkantZwart(p, fotoUrl, liggend) {
  return html`<div class="kaart zwart ${liggend ? "liggend" : "staand"}">
    ${vegen(liggend, "zv")}
    <div class="z-kop">${logo("licht")}</div>
    <div class="z-foto">${p.has_photo ? html`<img src="${fotoUrl}" alt="">` : html`<span>${initialen(p.name)}</span>`}</div>
    <div class="z-lijn"></div>
    <div class="z-info">
      <p class="z-kicker">REDACTIEPAS</p>
      <div class="z-naam" style="font-size:${naamMaatZwart(p.name, liggend)}mm">${p.name}</div>
      <div class="z-rol"${p.role.length > 24 ? raw(' style="font-size:2.4mm"') : ""}>${p.role}</div>
    </div>
    <div class="z-velden"><span><small>Pasnummer</small><b>${PAS.pasNummer(p)}</b></span><span><small>Geldig t/m</small><b class="lime">${datumKort(p.valid_until)}</b></span></div>
    <span class="z-jv" aria-hidden="true">jv</span>
  </div>`;
}

function achterkantZwart(p, liggend) {
  const host = PAS.siteHost();
  return html`<div class="kaart zwart z-achter ${liggend ? "liggend" : "staand"}">
    ${vegen(liggend, "za")}
    <div class="z-kop">${logo("licht")}</div>
    <div class="z-qr">${raw(PAS.qrSvg(PAS.controleUrl(p), { label: `Controleer deze pas op ${host}` }))}</div>
    <div class="z-lijn"></div>
    <div class="z-info">
      <p class="z-kicker">PAS CONTROLEREN</p>
      <p class="z-scan">Scan de QR-code</p>
      <p class="z-of">of ga naar <b>${host}/pas</b> en vul in:</p>
      <div class="z-codebalk">${PAS.mooieCode(p.code)}</div>
      <p class="z-klein">Deze pas is persoonlijk en blijft eigendom van ${config.siteName}. Gevonden? ${config.contactEmail ? html`Mail naar ${config.contactEmail}` : html`Kijk op ${host}/colofon`}.</p>
    </div>
  </div>`;
}

const ZWART_CSS = `
.zwart { background: radial-gradient(120% 90% at 75% 105%, #26232C 0%, #0E0D12 62%); color: #F3F0EA; text-align: left; }
.z-vegen { position: absolute; inset: 0; width: 100%; height: 100%; display: block; }
.zwart > :not(.z-vegen) { position: absolute; }
.zwart .pas-logo .j { color: #F7F4EE; } .zwart .pas-logo .dot { border-color: #F7F4EE; }
.z-foto { background: #E4E2E6; border: .7mm solid #fff; border-radius: 2.6mm; overflow: hidden; display: flex; align-items: center; justify-content: center; }
.z-foto img { width: 100%; height: 100%; object-fit: cover; display: block; }
.z-foto span { font: 800 8mm/1 "Bricolage", sans-serif; color: #8E8996; }
.z-lijn { width: .6mm; background: #D4FF3A; border-radius: .3mm; }
.z-kicker { margin: 0 0 1.4mm; font: 800 1.9mm/1 "Bricolage", sans-serif; letter-spacing: .24em; color: #D4FF3A; }
.z-naam { background: #F7F4EE; color: #0E0D12; border-radius: 2mm; padding: 1.4mm 2.4mm; min-height: 7.2mm; display: flex; align-items: center; font-family: "Bricolage", sans-serif; font-weight: 800; line-height: 1.05; letter-spacing: -.02em; overflow-wrap: break-word; }
.z-rol { display: inline-block; margin-top: 1.8mm; background: #FF4F1F; color: #fff; border-radius: 1.8mm; padding: 1.3mm 3.2mm; font: 700 2.9mm/1.15 "Inter", sans-serif; max-width: 100%; }
.z-velden { display: flex; gap: 6mm; }
.z-velden small { display: block; font-size: 1.45mm; color: #8E8996; text-transform: uppercase; letter-spacing: .1em; margin-bottom: .5mm; }
.z-velden b { font-size: 2.4mm; color: #fff; } .z-velden b.lime { color: #D4FF3A; }
.z-jv { font: 800 13mm/1 "Bricolage", sans-serif; letter-spacing: -.05em; color: #2C2933; transform: skewX(-12deg); }
.z-qr { background: #fff; border: .7mm solid #fff; border-radius: 2.6mm; overflow: hidden; }
.z-qr svg { width: 100%; height: 100%; display: block; }
.z-scan { margin: 0; font: 800 3.4mm/1.15 "Bricolage", sans-serif; color: #fff; }
.z-of { margin: 1.2mm 0 0; font-size: 2.1mm; line-height: 1.3; color: #D6D2DC; }
.z-codebalk { display: inline-block; margin-top: 1.4mm; background: #F7F4EE; color: #0E0D12; border-radius: 1.8mm; padding: 1.3mm 3mm; font: 800 4mm/1 ui-monospace, "SFMono-Regular", Menlo, monospace; letter-spacing: .08em; }
.z-klein { margin: 2.6mm 0 0; font-size: 1.55mm; line-height: 1.35; color: #8E8996; }
/* liggend 85,6 × 54 mm */
.zwart.liggend .z-kop { left: calc(var(--b) + 4.8mm); top: calc(var(--b) + 4mm); }
.zwart.liggend .pas-logo { font-size: 8mm; } .zwart.liggend .pas-logo .dot { width: 3mm; height: 3mm; border-width: .55mm; transform: translateY(-3.9mm); margin-left: .8mm; }
.zwart.liggend .z-foto { left: calc(var(--b) + 4.8mm); top: calc(var(--b) + 18.4mm); width: 22mm; height: 29.4mm; }
.zwart.liggend .z-lijn { left: calc(var(--b) + 29.4mm); top: calc(var(--b) + 21mm); height: 21mm; }
.zwart.liggend .z-info { left: calc(var(--b) + 31.2mm); right: calc(var(--b) + 4.6mm); top: calc(var(--b) + 21mm); }
.zwart.liggend .z-rol { min-width: 38mm; }
.zwart.liggend .z-velden { left: calc(var(--b) + 31.2mm); bottom: calc(var(--b) + 5mm); }
.zwart.liggend .z-jv { right: calc(var(--b) + 4.4mm); bottom: calc(var(--b) + 1.6mm); }
.z-achter.liggend .pas-logo { font-size: 5.4mm; } .z-achter.liggend .pas-logo .dot { width: 2.1mm; height: 2.1mm; border-width: .45mm; transform: translateY(-2.6mm); margin-left: .6mm; }
.z-achter.liggend .z-qr { left: calc(var(--b) + 4.8mm); top: calc(var(--b) + 14mm); width: 28mm; height: 28mm; }
.z-achter.liggend .z-lijn { left: calc(var(--b) + 35.4mm); top: calc(var(--b) + 15mm); height: 26mm; }
.z-achter.liggend .z-info { left: calc(var(--b) + 37.4mm); right: calc(var(--b) + 4.6mm); top: calc(var(--b) + 15mm); }
/* staand 54 × 85,6 mm */
.zwart.staand .z-kop { left: calc(var(--b) + 4.4mm); top: calc(var(--b) + 5mm); }
.zwart.staand .pas-logo { font-size: 6.4mm; } .zwart.staand .pas-logo .dot { width: 2.4mm; height: 2.4mm; border-width: .45mm; transform: translateY(-3.1mm); margin-left: .6mm; }
.zwart.staand .z-foto { left: calc(var(--b) + 4.4mm); top: calc(var(--b) + 16.5mm); width: 24mm; height: 32mm; }
.zwart.staand .z-velden { left: calc(var(--b) + 31.6mm); bottom: calc(var(--b) + 37.1mm); flex-direction: column; gap: 1.6mm; }
.zwart.staand .z-lijn { left: calc(var(--b) + 4.4mm); top: calc(var(--b) + 52.5mm); height: 18mm; }
.zwart.staand .z-info { left: calc(var(--b) + 6.6mm); right: calc(var(--b) + 4.4mm); top: calc(var(--b) + 52.5mm); }
.zwart.staand .z-rol { min-width: 30mm; }
.zwart.staand .z-jv { right: calc(var(--b) + 4mm); bottom: calc(var(--b) + 3mm); font-size: 11mm; }
.z-achter.staand .pas-logo { font-size: 5.4mm; } .z-achter.staand .pas-logo .dot { width: 2.1mm; height: 2.1mm; border-width: .45mm; transform: translateY(-2.6mm); margin-left: .6mm; }
.z-achter.staand .z-qr { left: calc(var(--b) + 12mm); top: calc(var(--b) + 14mm); width: 30mm; height: 30mm; }
.z-achter.staand .z-lijn { left: calc(var(--b) + 4.4mm); top: calc(var(--b) + 48.5mm); height: 20mm; }
.z-achter.staand .z-info { left: calc(var(--b) + 6.6mm); right: calc(var(--b) + 4.4mm); top: calc(var(--b) + 48.5mm); }
`;

// modus: "thuis" (A4, voor- en achterkant naast elkaar), "drukker" (elke kant een pagina met 2 mm afloop)
// of "kaartprinter" (elke kant een pagina van precies 85,6 × 54 mm, voor een pasjesprinter zoals de Zebra ZC100)
export function kaartPagina(p, { modus = "thuis", liggend = false, stijl = "zwart", draai = false } = {}) {
  const fotoUrl = `/redactie/passen/${p.id}/foto.jpg`;
  const drukker = modus === "drukker", kaartprinter = modus === "kaartprinter", los = drukker || kaartprinter;
  draai = kaartprinter && draai;
  const b = drukker ? 2 : 0; // afloop in mm
  const [W, H] = liggend ? [85.6, 54] : [54, 85.6];
  const mm = (x) => String(x).replace(".", ",");
  const rustig = stijl === "rustig";
  const link = (o) => {
    const v = { liggend, rustig, modus, draai, ...o }, q = new URLSearchParams();
    if (v.liggend) q.set("liggend", "1");
    if (v.modus === "drukker") q.set("drukker", "1");
    if (v.modus === "kaartprinter") q.set("kaartprinter", "1");
    if (v.modus === "kaartprinter" && v.draai) q.set("draai", "1");
    if (v.rustig) q.set("stijl", "rustig");
    return `?${q}`;
  };
  const voor = !rustig ? voorkantZwart(p, fotoUrl, liggend) : liggend ? voorkantLiggend(p, fotoUrl) : voorkant(p, fotoUrl);
  const achter = !rustig ? achterkantZwart(p, liggend) : liggend ? achterkantLiggend(p) : achterkant(p);
  const zoom = !liggend ? 1.7 : los ? 1.5 : 1.25;
  return "<!doctype html>" + html`<html lang="nl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Redactiepas ${p.name} | ${config.siteName}</title><meta name="robots" content="noindex,nofollow">
<style>
@font-face { font-family: "Bricolage"; src: url("/static/fonts/bricolage.woff2") format("woff2"); font-weight: 200 800; font-stretch: 75% 100%; }
@font-face { font-family: "Inter"; src: url("/static/fonts/inter.woff2") format("woff2"); font-weight: 100 900; }
${raw(los ? `@page { size: ${W + 2 * b}mm ${H + 2 * b}mm; margin: 0; }` : "@page { size: A4; margin: 15mm; }")}
* { box-sizing: border-box; }
html { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
body { margin: 0; font-family: "Inter", system-ui, sans-serif; background: #E9E4DA; color: #141218; }
.balk { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; padding: 14px 18px; background: #fff; border-bottom: 2px solid #141218; font-size: 15px; }
.balk a, .balk button { font: 700 15px/1 "Inter", sans-serif; padding: 10px 16px; border-radius: 999px; border: 2px solid #141218; background: #fff; color: #141218; text-decoration: none; cursor: pointer; }
.balk .aan { background: #141218; color: #fff; }
.balk .groep { display: inline-flex; gap: 6px; align-items: center; } .balk .groep span { font-weight: 700; color: #6A6673; margin-right: 2px; }
.balk button { background: #FF4F1F; color: #fff; }
.balk p { flex-basis: 100%; margin: 4px 0 0; color: #3A3742; }
.vel { display: flex; flex-wrap: wrap; justify-content: center; gap: ${los ? 12 : 0}mm; padding: 14mm 0; zoom: ${zoom}; }
.paar { display: flex; position: relative; outline: .2mm solid #b9b3a8; }
.paar::before, .paar::after { content: ""; position: absolute; left: 50%; width: 0; height: 4mm; border-left: .25mm dashed #8a8478; }
.paar::before { top: -5mm; } .paar::after { bottom: -5mm; }
.kaart { --b: ${b}mm; width: calc(${W}mm + 2 * var(--b)); height: calc(${H}mm + 2 * var(--b)); position: relative; overflow: hidden; text-align: center; ${raw(los ? "border-radius: 3mm;" : "")} }
${raw(draai ? ".vel > .kaart:nth-child(2) { transform: rotate(180deg); }" : "")}
.balk .stap { background: #141218; }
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
${raw(ZWART_CSS)}
@media print {
  body { background: #fff; }
  .balk { display: none; }
  .vel { zoom: 1; padding: ${los ? 0 : 6}mm 0; ${raw(los ? "display: block;" : "")} }
  ${raw(los ? ".kaart { border-radius: 0; } .vel > .kaart + .kaart { break-before: page; }" : "")}
  /* Kaartprinter: één kant per keer (Voorkant printen / Achterkant printen) */
  body[data-kant="voor"] .vel > .kaart:nth-child(2), body[data-kant="achter"] .vel > .kaart:nth-child(1) { display: none; }
}
</style></head><body>
<div class="balk">
  ${kaartprinter
    ? html`<button type="button" onclick="printKant('voor')">🖨️ 1. Voorkant printen</button><button type="button" class="stap" onclick="printKant('achter')">🖨️ 2. Achterkant printen</button>`
    : html`<button type="button" onclick="window.print()">🖨️ Printen of opslaan als PDF</button>`}
  <span class="groep"><span>Stijl:</span><a href="${link({ rustig: false })}" class="${rustig ? "" : "aan"}">Zwart</a><a href="${link({ rustig: true })}" class="${rustig ? "aan" : ""}">Rustig</a></span>
  <span class="groep"><span>Vorm:</span><a href="${link({ liggend: false })}" class="${liggend ? "" : "aan"}">Staand</a><a href="${link({ liggend: true })}" class="${liggend ? "aan" : ""}">Liggend (bankpas)</a></span>
  <span class="groep"><span>Printen:</span><a href="${link({ modus: "thuis" })}" class="${modus === "thuis" ? "aan" : ""}">Thuis (A4)</a><a href="${link({ modus: "drukker" })}" class="${drukker ? "aan" : ""}">Voor de drukker</a><a href="${link({ modus: "kaartprinter" })}" class="${kaartprinter ? "aan" : ""}">Kaartprinter</a></span>
  ${kaartprinter ? html`<span class="groep"><a href="${link({ draai: !draai })}" class="${draai ? "aan" : ""}">↻ Achterkant op z'n kop</a></span>` : ""}
  <a href="/redactie/passen">← Terug</a>
  <p>${drukker
    ? `Elke kant komt op een eigen pagina van ${mm(W + 2 * b)} × ${mm(H + 2 * b)} mm (${mm(W)} × ${mm(H)} mm plus 2 mm afloop rondom). Kies bij printen 'Opslaan als PDF' en stuur die PDF naar de drukkerij.`
    : kaartprinter
      ? raw(`Voor een pasjesprinter, zoals de Zebra ZC100. Elke kant is precies ${mm(W)} × ${mm(H)} mm. <b>Stap 1:</b> leg een lege pas in de printer en klik op "Voorkant printen". Kies in het printvenster de kaartprinter, ${liggend ? "liggend" : "staand"}, papierformaat CR80, marges "Geen" en schaal 100%. <b>Stap 2:</b> leg dezelfde pas omgedraaid terug, met de bedrukte kant naar beneden en dezelfde rand eerst, en klik op "Achterkant printen". Staat de achterkant op z'n kop als je de pas omdraait? Zet dan "Achterkant op z'n kop" aan voor de volgende pas. Kan je printer zelf dubbelzijdig printen (zoals de ZC300 in de dubbelzijdige versie)? Druk dan op Ctrl+P, dan print hij beide kanten in één keer.`)
      : "Print op ware grootte (100%, niet 'passend maken'). Knip langs de grijze rand, vouw dubbel bij de streepjes, plak op elkaar en lamineer hem of stop hem in een pashouder."}</p>
</div>
<div class="vel">${los ? html`${voor}${achter}` : html`<div class="paar">${voor}${achter}</div>`}</div>
${kaartprinter ? raw(`<script>function printKant(k){document.body.dataset.kant=k;window.print();}addEventListener("afterprint",()=>{delete document.body.dataset.kant;});</script>`) : ""}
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

function contactKnoppen(p) {
  const tel = PAS.telInternationaal(p.phone), wa = PAS.whatsappUrl(p.phone);
  if (!tel && !p.email) return "";
  return html`<section class="pas-contact-knoppen" aria-labelledby="pas-contact-kop">
    <h2 id="pas-contact-kop">Contact met ${p.name.split(" ")[0]}</h2>
    <div>
      ${tel ? html`<a class="btn" href="tel:${tel}">📞 Bellen</a>` : ""}
      ${wa ? html`<a class="btn" href="${wa}" rel="noopener">💬 WhatsApp</a>` : ""}
      ${p.email ? html`<a class="btn" href="mailto:${p.email}">✉️ Mailen</a>` : ""}
      <a class="btn btn-opslaan" href="/pas/${p.code.toLowerCase()}/contact.vcf">👤 Opslaan in contacten</a>
    </div>
    <p class="pas-contact-regel">${p.phone ? html`<span>${p.phone}</span>` : ""}${p.email ? html`<span>${p.email}</span>` : ""}</p>
  </section>`;
}

function uitleg() {
  return html`<h2>Goed om te weten</h2>
    <p>Kijk altijd of je echt op <b>${PAS.siteHost()}</b> zit (in de adresbalk van je browser). Een nagemaakte pas kan naar een nagemaakte site wijzen.</p>
    <p>Een redactiepas is geen perskaart van de NVJ en geeft geen speciale rechten. De organisatie, beveiliging of politie ter plaatse beslist wie waar mag komen.</p>
    <p>Twijfel je, of denk je dat iemand een valse pas gebruikt? Neem contact op met de redactie${config.contactEmail ? html` via <a href="mailto:${config.contactEmail}">${config.contactEmail}</a>` : ""} of kijk in het <a href="/colofon">colofon</a>.</p>`;
}

export function controleUitslag(p, { status, code, profiel = null }) {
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
    ${contactKnoppen(p)}
    ${profiel?.visible ? html`<p><a class="btn btn-ghost" href="/team/${profiel.slug}">Profiel van ${p.name} op ${config.siteName}</a></p>` : ""}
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
