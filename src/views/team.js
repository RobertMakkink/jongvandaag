// Openbare pagina's over de redactie (team, auteurs, hoe wij werken, correcties, vrijwilliger worden)
// en het beheer daarvan in de redactie.
import { config } from "../config.js";
import { html, raw, nlDate } from "../util.js";
import { layout, orgJsonld, breadcrumbJsonld } from "./layout.js";
import { card, pager, dayOnly } from "./components.js";
import { shell } from "./admin.js";
import { fotoVeld } from "./passen.js";
import * as T from "../team.js";
import * as PAS from "../passen.js";
import { displayName } from "../users.js";

const initialen = (naam) => { const w = String(naam).split(" ").filter(Boolean); return ((w[0]?.[0] || "") + (w.length > 1 ? w.at(-1)[0] : "")).toUpperCase(); };
const voornaam = (naam) => String(naam).split(" ")[0];
const alineas = (tekst) => String(tekst || "").split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);

/** Ronde foto (of initialen) van een auteur, voor bylines en kaartjes. */
export function avatar(a, { cls = "", beheer = false } = {}) {
  // Op de site alleen een foto als het profiel openbaar is; in de redactie altijd
  const url = beheer ? (a.has_photo ? `/redactie/team/${a.id}/foto.jpg?v=${Date.parse(a.updated_at) || 0}` : null) : a.visible ? T.fotoUrl(a) : null;
  return url
    ? html`<img class="avatar ${cls}" src="${url}" alt="" width="46" height="46" loading="lazy" decoding="async">`
    : html`<span class="avatar avatar-leeg ${cls}" aria-hidden="true">${initialen(a.name)}</span>`;
}
const naamLink = (a) => (a.visible ? html`<a href="/team/${a.slug}">${a.name}</a>` : html`${a.name}`);

/** Persoon voor schema.org (auteur of eindredacteur van een artikel). */
export function persoonJsonld(a) {
  return {
    "@type": "Person", name: a.name, jobTitle: a.role,
    ...(a.visible ? { url: `${config.siteUrl}/team/${a.slug}` } : {}),
    ...(a.visible && a.has_photo ? { image: config.siteUrl + T.fotoUrl(a) } : {}),
    worksFor: { "@id": `${config.siteUrl}/#organisatie` },
  };
}

/**
 * Kop van een artikel. Zelf geschreven: "Door" en de naam. Door AI geschreven en goedgekeurd: "Nagelezen door" en de
 * naam van wie het goedkeurde. Anders: Redactie.
 */
export function byline(a, { emoji, datum }) {
  const schrijver = T.auteur(a.author_id);
  if (schrijver) {
    return { html: html`${avatar(schrijver, { cls: "byline-foto" })}<div><strong>Door ${naamLink(schrijver)}</strong> <span class="muted">· ${schrijver.role}</span><br>${datum}</div>`, schrijver, eindredacteur: null };
  }
  if (a.status === "published" && !a.ai_label && a.reviewed_by) {
    const profiel = T.nagelezenDoor(a.reviewed_by);
    const naam = profiel?.name || displayName(String(a.reviewed_by).replace(/ \(telefoon\)$/, ""));
    if (naam) {
      const eindredacteur = profiel || { name: naam };
      return { html: html`${profiel ? avatar(profiel, { cls: "byline-foto" }) : html`<span class="byline-avatar" aria-hidden="true">${emoji}</span>`}<div><strong>Nagelezen door ${profiel ? naamLink(profiel) : naam}</strong><br><span class="muted">Redactie ${config.siteName} ·</span> ${datum}</div>`, schrijver: null, eindredacteur };
    }
  }
  return { html: html`<span class="byline-avatar" aria-hidden="true">${emoji}</span><div><strong>Redactie ${config.siteName}</strong><br>${datum}</div>`, schrijver: null, eindredacteur: null };
}

/** Correcties onder een artikel. */
export function correctieKader(lijst) {
  if (!lijst.length) return "";
  return html`<aside class="correctie-kader" id="correcties" aria-labelledby="correcties-kop">
    <h2 id="correcties-kop">${lijst.length === 1 ? T.SOORTEN[lijst[0].kind] : "Correcties en aanvullingen"}</h2>
    <ul>${lijst.map((c) => html`<li><b>${T.SOORTEN[c.kind]}, ${dayOnly(c.created_at)}:</b> ${c.note}</li>`)}</ul>
    <p class="small"><a href="/correcties">Alle correcties</a> · <a href="/hoe-wij-werken#fouten">Zo gaan we om met fouten</a></p>
  </aside>`;
}

// ---------- /team ----------

export function teamPage(auteurs) {
  const body = html`<div class="wrap">
    <nav class="crumbs" aria-label="Kruimelpad"><a href="/">Voorpagina</a><span>/</span><span>Onze redactie</span></nav>
    <p class="kicker">Onze redactie</p>
    <h1 class="big-h">De mensen achter ${config.siteName}</h1>
    <p class="lead-p">${config.siteName} wordt gemaakt door vrijwilligers. Zij gaan op pad, schrijven eigen verhalen en lezen het nieuws na voordat het online komt. Hoe dat precies gaat, lees je bij <a href="/hoe-wij-werken">hoe wij werken</a>.</p>
    ${auteurs.length
      ? html`<div class="team-grid">${auteurs.map((a) => html`<a class="team-kaart" href="/team/${a.slug}">
          ${T.fotoUrl(a) ? html`<img src="${T.fotoUrl(a)}" alt="" width="300" height="400" loading="lazy" decoding="async">` : html`<span class="team-geen-foto" aria-hidden="true">${initialen(a.name)}</span>`}
          <span class="team-naam">${a.name}</span><span class="team-rol">${a.role}</span>${a.place ? html`<span class="team-plek">${a.place}</span>` : ""}
        </a>`)}</div>`
      : html`<p class="muted">Hier komen binnenkort de profielen van onze redactie.</p>`}
    <aside class="team-oproep">
      <h2>Zelf meedoen?</h2>
      <p>We zoeken verslaggevers, fotografen, eindredacteurs en correspondenten in heel Nederland. Ervaring is niet nodig.</p>
      <a class="btn btn-big" href="/vrijwilliger">Word vrijwilliger</a>
    </aside>
  </div>`;
  return layout({
    title: "Onze redactie", description: `Wie maken ${config.siteName}? Maak kennis met de vrijwilligers van de redactie.`, canonical: "/team", body,
    jsonld: [
      { "@type": "CollectionPage", name: `Redactie ${config.siteName}`, url: `${config.siteUrl}/team`, about: { "@id": `${config.siteUrl}/#organisatie` },
        mainEntity: { "@type": "ItemList", itemListElement: auteurs.map((a, i) => ({ "@type": "ListItem", position: i + 1, url: `${config.siteUrl}/team/${a.slug}`, name: a.name })) } },
      breadcrumbJsonld([["Voorpagina", "/"], ["Onze redactie", "/team"]]),
      orgJsonld(),
    ],
  });
}

export function auteurPage(a, { lijst, artikelen, page, meer, tellingen, pas }) {
  const geldigePas = pas && PAS.statusVan(pas) === "geldig";
  const body = html`<div class="wrap">
    <nav class="crumbs" aria-label="Kruimelpad"><a href="/">Voorpagina</a><span>/</span><a href="/team">Onze redactie</a><span>/</span><span>${a.name}</span></nav>
    <header class="auteur-kop">
      ${T.fotoUrl(a) ? html`<img class="auteur-foto" src="${T.fotoUrl(a)}" alt="Foto van ${a.name}" width="300" height="400">` : html`<span class="auteur-foto team-geen-foto" aria-hidden="true">${initialen(a.name)}</span>`}
      <div>
        <p class="kicker">${a.role}</p>
        <h1 class="big-h">${a.name}</h1>
        <p class="auteur-sub">Vrijwilliger bij ${config.siteName}${a.place ? html` · ${a.place}` : ""}</p>
        ${alineas(a.bio).map((p) => html`<p class="auteur-bio">${p}</p>`)}
        <ul class="auteur-feiten">
          ${tellingen.geschreven ? html`<li>✍️ ${tellingen.geschreven} ${tellingen.geschreven === 1 ? "artikel" : "artikelen"} geschreven</li>` : ""}
          ${tellingen.nagelezen ? html`<li>✅ ${tellingen.nagelezen} ${tellingen.nagelezen === 1 ? "artikel" : "artikelen"} nagelezen</li>` : ""}
          ${geldigePas ? html`<li>🪪 Heeft een geldige <a href="/pas">redactiepas</a></li>` : ""}
          ${a.email ? html`<li>✉️ <a href="mailto:${a.email}">${a.email}</a></li>` : ""}
        </ul>
      </div>
    </header>
    <section>
      ${tellingen.geschreven && tellingen.nagelezen ? html`<nav class="hww-inhoud auteur-lijsten" aria-label="Kies een lijst">
        <a href="/team/${a.slug}"${lijst === "geschreven" ? raw(' aria-current="page"') : ""}>Geschreven (${tellingen.geschreven})</a>
        <a href="/team/${a.slug}?lijst=nagelezen"${lijst === "nagelezen" ? raw(' aria-current="page"') : ""}>Nagelezen (${tellingen.nagelezen})</a>
      </nav>` : ""}
      <h2 class="auteur-h2">${lijst === "nagelezen" ? `Nagelezen door ${voornaam(a.name)}` : `Artikelen van ${voornaam(a.name)}`}${page > 1 ? `, pagina ${page}` : ""}</h2>
      ${artikelen.length
        ? html`<div class="rows">${artikelen.map((x) => card(x, "row"))}</div>${pager(lijst === "nagelezen" ? `/team/${a.slug}?lijst=nagelezen` : `/team/${a.slug}`, page, meer)}`
        : html`<p class="muted">${voornaam(a.name)} heeft nog geen artikelen op de site.</p>`}
    </section>
  </div>`;
  const basis = lijst === "nagelezen" && tellingen.geschreven ? `/team/${a.slug}?lijst=nagelezen` : `/team/${a.slug}`;
  const pad = page > 1 ? `${basis}${basis.includes("?") ? "&" : "?"}pagina=${page}` : basis;
  return layout({
    title: page > 1 ? `${a.name}, pagina ${page}` : `${a.name}, ${a.role.toLowerCase()}`,
    description: (a.bio ? alineas(a.bio)[0] : `${a.name} is ${a.role.toLowerCase()} bij ${config.siteName}.`).slice(0, 160),
    canonical: pad, body, image: T.fotoUrl(a), type: "profile",
    jsonld: [
      { "@type": "ProfilePage", url: config.siteUrl + pad, dateModified: a.updated_at, mainEntity: { ...persoonJsonld(a), ...(a.bio ? { description: alineas(a.bio).join(" ") } : {}) } },
      breadcrumbJsonld([["Voorpagina", "/"], ["Onze redactie", "/team"], [a.name, `/team/${a.slug}`]]),
      orgJsonld(),
    ],
  });
}

// ---------- /hoe-wij-werken ----------

export function hoeWijWerken() {
  const review = config.publishMode === "review";
  const mail = config.contactEmail ? html` of mail naar <a href="mailto:${config.contactEmail}">${config.contactEmail}</a>` : "";
  const body = html`<div class="wrap narrow prose-page">
    <p class="kicker">Hoe wij werken</p>
    <h1 class="big-h">Zo maken we het nieuws</h1>
    <p class="lead-p">${config.siteName} is nieuws door en voor jongeren, gemaakt door vrijwilligers. Hier lees je waar ons nieuws vandaan komt, hoe we AI gebruiken en wat we doen als we een fout maken.</p>
    <nav class="hww-inhoud" aria-label="Op deze pagina"><a href="#wie">Wie we zijn</a><a href="#bronnen">Bronnen</a><a href="#ai">AI</a><a href="#namen">Namen en privacy</a><a href="#fotos">Foto's</a><a href="#fouten">Fouten</a><a href="#klachten">Klachten</a></nav>

    <h2 id="wie">Wie we zijn</h2>
    <p>De redactie bestaat uit vrijwilligers: jongeren die het leuk vinden om nieuws te maken. Je ziet wie we zijn op de pagina <a href="/team">onze redactie</a>. De hoofdredactie${config.editorName ? html` (${config.editorName})` : ""} is eindverantwoordelijk voor alles wat op de site staat.</p>
    <p>We zijn onafhankelijk. Niemand kan bij ons betalen voor een artikel, of om iets juist niet te publiceren. Iemand van de redactie die zelf betrokken is bij een onderwerp, schrijft daar niet over.</p>
    <p>Wie namens ons op pad is, heeft een <a href="/pas">redactiepas</a>. Op die pagina kan iedereen controleren of een pas echt is. Een redactiepas is geen perskaart en geeft geen speciale rechten.</p>

    <h2 id="bronnen">Waar ons nieuws vandaan komt</h2>
    <ul>
      <li><b>Officiële bronnen:</b> politie, Openbaar Ministerie, gemeenten, provincies, veiligheidsregio's, de Rijksoverheid, de Rechtspraak, het KNMI, NS en andere organisaties die zelf nieuws naar buiten brengen.</li>
      <li><b>Meldingen van hulpdiensten (P2000):</b> bij een grote melding schrijven we een kort bericht met alleen wat er gemeld is, en we werken het bij als er meer bekend is.</li>
      <li><b>Onze eigen verslaggevers:</b> die gaan zelf op pad en spreken mensen. Hun naam staat boven het artikel.</li>
      <li><b>Tips van lezers:</b> via <a href="/tip">de tippagina</a>. Een tip controleren we altijd voordat we erover schrijven.</li>
    </ul>
    <p>We nemen geen teksten over van andere nieuwssites. Zien we ergens een verhaal, dan zoeken we de officiële bron op en schrijven we alleen op basis daarvan, in onze eigen woorden. We verzinnen niets: wat we niet weten, laten we weg.</p>

    <h2 id="ai">Hoe we AI gebruiken</h2>
    <p>We willen nieuws maken voor elke stad en elk dorp in Nederland. Dat lukt een kleine vrijwilligersredactie niet alleen. Daarom schrijft AI bij berichten uit officiële bronnen een eerste versie, in gewone taal en met alleen de feiten uit die bron.</p>
    ${review
      ? html`<p>Daarna leest iemand van de redactie elk artikel na en keurt het goed, past het aan of gooit het weg. Pas dan komt het online.</p>`
      : html`<p>Een deel van die artikelen komt online zonder dat iemand van de redactie ze eerst heeft gelezen. Die herken je aan de melding 🤖 AI. De rest leest iemand van de redactie eerst na.</p>`}
    <ul>
      <li><b>"Door" en een naam</b>: die persoon heeft het artikel zelf geschreven.</li>
      <li><b>"Nagelezen door" en een naam</b>: de AI schreef de eerste versie, en deze persoon heeft het artikel nagelezen, waar nodig verbeterd en goedgekeurd. Die persoon is verantwoordelijk voor wat er staat.</li>
      <li><b>Alleen "Redactie ${config.siteName}"</b>${review ? "" : html` met 🤖 AI`}: ${review ? "een artikel van de redactie als geheel." : "door AI gemaakt en nog niet door iemand van de redactie gelezen."}</li>
    </ul>

    <h2 id="namen">Namen en privacy</h2>
    <ul>
      <li>Een verdachte is een verdachte, geen dader. Iemand is onschuldig tot een rechter anders beslist.</li>
      <li>We noemen geen volledige namen van verdachten of slachtoffers. Hooguit leeftijd, woonplaats en initialen, als de officiële bron die geeft.</li>
      <li>Bij ongelukken en branden noemen we de straat, maar nooit een huisnummer.</li>
      <li>Wil je dat je naam of foto uit een artikel wordt gehaald? Laat het ons weten via <a href="/tip">de tippagina</a>${mail}. We kijken er meteen naar.</li>
    </ul>

    <h2 id="fotos">Foto's</h2>
    <p>De meeste foto's bij onze artikelen zijn sfeerbeelden: rechtenvrije foto's van bijvoorbeeld een politieauto of een station. Daarom staat eronder "Foto ter illustratie". Ze laten niet de echte mensen of de echte plek uit het nieuws zien, tenzij dat erbij staat. We letten erop dat er geen herkenbare slachtoffers of kinderen op staan. Zie je toch zo'n foto? Laat het ons weten, dan halen we hem weg.</p>

    <h2 id="fouten">Als we een fout maken</h2>
    <p>Iedereen maakt fouten, wij ook. Klopt er iets niet in een artikel? Laat het ons weten via <a href="/tip">de tippagina</a>${mail}. We kijken er zo snel mogelijk naar.</p>
    <ul>
      <li><b>Feitelijke fouten</b> verbeteren we altijd openlijk. Onder het artikel komt dan een correctie met de datum en wat er is aangepast. Alle correcties staan ook op de pagina <a href="/correcties">correcties</a>.</li>
      <li><b>Belangrijke nieuwe informatie</b> die het verhaal verandert, zetten we erbij als aanvulling.</li>
      <li><b>Kleine taal- en typfouten</b> verbeteren we zonder melding.</li>
      <li>We halen artikelen niet stilletjes offline. Alleen als een artikel iemand onterecht schade doet, passen we het aan of halen we het weg, en dat zeggen we dan ook.</li>
    </ul>

    <h2 id="klachten">Klachten</h2>
    <p>We houden ons aan de <a href="https://www.rvdj.nl/leidraad" target="_blank" rel="noopener">Leidraad van de Raad voor de Journalistiek</a>: de regels waar journalisten in Nederland zich aan houden. Ben je het niet eens met een artikel? Neem eerst contact met ons op, dan zoeken we samen naar een oplossing. Kom je er met ons niet uit, dan kun je een klacht indienen bij de <a href="https://www.rvdj.nl" target="_blank" rel="noopener">Raad voor de Journalistiek</a>.</p>

    <h2>Meedoen?</h2>
    <p>Wil je zelf nieuws maken? <a href="/vrijwilliger">Word vrijwilliger</a>. Ervaring is niet nodig.</p>
  </div>`;
  return layout({ title: "Hoe wij werken", description: `Waar het nieuws van ${config.siteName} vandaan komt, hoe we AI gebruiken en wat we doen bij fouten.`, canonical: "/hoe-wij-werken", body,
    jsonld: [breadcrumbJsonld([["Voorpagina", "/"], ["Hoe wij werken", "/hoe-wij-werken"]]), orgJsonld()] });
}

// ---------- /correcties ----------

export function correctiesPage(lijst, page, meer) {
  const body = html`<div class="wrap narrow">
    <nav class="crumbs" aria-label="Kruimelpad"><a href="/">Voorpagina</a><span>/</span><span>Correcties</span></nav>
    <p class="kicker">Correcties</p>
    <h1 class="big-h">Wat we hebben verbeterd</h1>
    <p class="lead-p">Maken we een feitelijke fout, dan verbeteren we die openlijk. Hier staan alle correcties en aanvullingen, de nieuwste bovenaan. Lees ook <a href="/hoe-wij-werken#fouten">hoe we met fouten omgaan</a>.</p>
    <p>Fout gezien? <a href="/tip">Laat het ons weten</a>${config.contactEmail ? html` of mail naar <a href="mailto:${config.contactEmail}">${config.contactEmail}</a>` : ""}.</p>
    ${lijst.length
      ? html`<ol class="correctie-lijst">${lijst.map((c) => html`<li>
          <p class="correctie-meta"><span class="correctie-soort correctie-${c.kind}">${T.SOORTEN[c.kind]}</span> ${nlDate(c.created_at)}</p>
          <h2><a href="/nieuws/${c.slug}#correcties">${c.title}</a></h2>
          <p>${c.note}</p>
        </li>`)}</ol>${pager("/correcties", page, meer)}`
      : html`<p class="muted">Er zijn nog geen correcties.</p>`}
  </div>`;
  return layout({ title: page > 1 ? `Correcties, pagina ${page}` : "Correcties", description: `Alle correcties en aanvullingen bij artikelen van ${config.siteName}.`, canonical: page > 1 ? `/correcties?pagina=${page}` : "/correcties", body,
    jsonld: [breadcrumbJsonld([["Voorpagina", "/"], ["Correcties", "/correcties"]]), orgJsonld()] });
}

// ---------- /vrijwilliger ----------

export function vrijwilligerPage({ verstuurd = false, fout = null, w = {} } = {}) {
  const gekozen = new Set([].concat(w.roles || []));
  const body = html`<div class="wrap narrow prose-page vrijwilliger">
    <p class="kicker">Word vrijwilliger</p>
    <h1 class="big-h">Maak het nieuws met ons mee</h1>
    ${verstuurd ? html`<div class="notice notice-ok"><strong>Dankjewel voor je aanmelding!</strong> We lezen alles en nemen binnen een paar weken contact met je op via het e-mailadres dat je hebt ingevuld.</div>` : html`
    <p class="lead-p">${config.siteName} wordt gemaakt door jongeren, voor jongeren. We zoeken mensen in heel Nederland die het leuk vinden om nieuws te maken. Ervaring is niet nodig: je leert het bij ons.</p>
    <h2>Wat kun je doen?</h2>
    <div class="vw-taken">${Object.values(T.TAKEN).map((t) => html`<div><b>${t.label}</b><span>${t.uitleg}</span></div>`)}</div>
    <h2>Wat krijg je ervoor?</h2>
    <ul>
      <li>Je naam bij de artikelen die je schrijft, en een eigen profiel op <a href="/team">onze redactie</a>.</li>
      <li>Een <a href="/pas">redactiepas</a> waarmee je laat zien dat je voor ons werkt.</li>
      <li>Ervaring die je kunt gebruiken voor school, je cv of een opleiding in de journalistiek.</li>
      <li>Je bepaalt zelf hoeveel tijd je erin stopt. Het is vrijwilligerswerk: je krijgt er geen geld voor.</li>
    </ul>
    <h2>Wat vragen we?</h2>
    <ul>
      <li>Dat je betrouwbaar bent en je houdt aan <a href="/hoe-wij-werken">hoe wij werken</a>.</li>
      <li>Dat je niet schrijft over dingen waar je zelf bij betrokken bent.</li>
      <li>Ben je jonger dan 16? Vraag dan eerst aan je ouder of verzorger of die het goed vindt.</li>
    </ul>
    <h2>Aanmelden</h2>
    ${fout ? html`<div class="notice notice-err" role="alert">${fout}</div>` : ""}
    <form class="form" method="post" action="/vrijwilliger">
      <input type="hidden" name="t" value="${Date.now()}">
      <div class="hp" aria-hidden="true"><label>Laat dit leeg <input name="website" tabindex="-1" autocomplete="off"></label></div>
      <div class="form-2">
        <label>Je naam *<input name="name" required maxlength="60" autocomplete="name" value="${w.name || ""}"></label>
        <label>Woonplaats<input name="place" maxlength="80" value="${w.place || ""}" placeholder="bv. Zwolle"></label>
      </div>
      <div class="form-2">
        <label>E-mail *<input name="email" type="email" required maxlength="100" autocomplete="email" value="${w.email || ""}"></label>
        <label>Telefoon <small>(mag leeg)</small><input name="phone" type="tel" maxlength="25" autocomplete="tel" value="${w.phone || ""}"></label>
      </div>
      <label class="vw-leeftijd">Leeftijd <small>(mag leeg)</small><input name="age" type="number" min="12" max="99" inputmode="numeric" value="${w.age || ""}"></label>
      <fieldset class="vw-keuze"><legend>Wat zou je willen doen? *</legend>
        ${Object.entries(T.TAKEN).map(([k, t]) => html`<label class="check"><input type="checkbox" name="roles" value="${k}"${gekozen.has(k) ? raw(" checked") : ""}> ${t.label}</label>`)}
      </fieldset>
      <label>Vertel iets over jezelf *<small>Wie ben je, waarom wil je meedoen en waar ben je goed in? Een paar zinnen is genoeg.</small><textarea name="message" rows="6" required minlength="20" maxlength="3000">${w.message || ""}</textarea></label>
      <label>Links <small>(mag leeg: bijvoorbeeld iets wat je eerder schreef, of je Instagram met foto's)</small><input name="links" maxlength="300" value="${w.links || ""}"></label>
      <label class="check"><input type="checkbox" name="consent" value="1" required${w.consent ? raw(" checked") : ""}> Ik ben 16 jaar of ouder, of mijn ouder of verzorger vindt het goed dat ik me aanmeld.</label>
      <button class="btn btn-big" type="submit">Aanmelden</button>
      <p class="muted small">We gebruiken je gegevens alleen om je aanmelding te behandelen en contact met je op te nemen. Na zes maanden verwijderen we je aanmelding. Zie <a href="/privacy">privacy</a>.</p>
    </form>`}
  </div>`;
  return layout({ title: "Word vrijwilliger", description: `Maak het nieuws mee: word vrijwilliger bij ${config.siteName}. Verslaggever, fotograaf, eindredacteur of correspondent in je eigen stad.`, canonical: "/vrijwilliger", body });
}

// ---------- Redactie: Team ----------

function profielVelden(a = {}, { beheerder, passen, accounts }) {
  const vrijePassen = passen.filter((p) => !p.revoked_at);
  return html`
    <div class="form-2">
      <label>Naam<input name="name" required maxlength="60" value="${a.name || ""}"></label>
      <label>Functie<input name="role" list="team-rollen" required maxlength="40" value="${a.role || "Redacteur"}"></label>
    </div>
    <div class="form-2">
      <label>Woonplaats of regio <small>(mag leeg)</small><input name="place" maxlength="80" value="${a.place || ""}"></label>
      <label>Openbaar e-mailadres <small>(mag leeg)</small><input name="email" type="email" maxlength="100" value="${a.email || ""}"></label>
    </div>
    <label>Over mij <small>(een paar zinnen, in de ik-vorm of over jezelf; lege regel = nieuwe alinea)</small><textarea name="bio" rows="4" maxlength="800">${a.bio || ""}</textarea></label>
    ${fotoVeld(a.has_photo ? "Andere foto" : "Foto")}
    ${beheerder ? html`
    <div class="form-2">
      <label>Account in de redactie <small>(voor de naam boven artikelen)</small><select name="username"><option value="">Geen</option>${accounts.map((u) => html`<option value="${u.username}"${String(a.username || "").toLowerCase() === u.username.toLowerCase() ? raw(" selected") : ""}>${u.name} (${u.username})</option>`)}</select></label>
      <label>Redactiepas<select name="pass_id"><option value="">Geen</option>${vrijePassen.map((p) => html`<option value="${p.id}"${a.pass_id === p.id ? raw(" selected") : ""}>${p.name} (${PAS.pasNummer(p)})</option>`)}</select></label>
    </div>
    <div class="form-2">
      <label class="check"><input type="checkbox" name="visible" value="1"${a.visible ? raw(" checked") : ""}> Zichtbaar op /team <small>(alleen als die persoon dat goed vindt)</small></label>
      <label>Volgorde op /team <small>(laag = eerst)</small><input name="sort" type="number" min="0" max="999" value="${a.sort ?? 100}"></label>
    </div>
    <label class="check"><input type="checkbox" name="pasfoto" value="1"> Gebruik de foto van de redactiepas</label>` : ""}`;
}

export function teamBeheer({ tab = "profielen", auteurs, aanmeldingen = [], passen = [], accounts = [], beheerder, eigen = null, msg = "", fout = "" }) {
  const nieuw = aanmeldingen.filter((v) => v.status === "nieuw").length;
  const opties = { beheerder, passen, accounts };
  const lijst = beheerder ? auteurs : eigen ? [eigen] : [];
  const body = html`
  <h1>🙋 Team</h1>
  ${msg ? html`<p class="notice notice-ok">${msg}</p>` : ""}
  ${fout ? html`<p class="notice notice-err">${fout}</p>` : ""}
  ${beheerder ? html`<nav class="adm-tabs"><a href="/redactie/team"${tab === "profielen" ? raw(' class="on"') : ""}>Profielen</a><a href="/redactie/team?tab=aanmeldingen"${tab === "aanmeldingen" ? raw(' class="on"') : ""}>Aanmeldingen${nieuw ? html` <b>${nieuw}</b>` : ""}</a></nav>` : ""}
  <datalist id="team-rollen">${T.ROLLEN.map((r) => html`<option value="${r}">`)}</datalist>
  ${tab === "aanmeldingen" && beheerder ? aanmeldingenLijst(aanmeldingen) : html`
  ${beheerder ? html`<section class="adm-card">
    <h2>Nieuw profiel</h2>
    <p class="muted small">Een profiel geeft iemand een eigen pagina op /team en een naam boven artikelen. Koppel het aan een account: dan staat bij artikelen die deze persoon zelf schrijft "Door" en de naam, en bij artikelen die deze persoon goedkeurt "Nagelezen door", de naam en de foto.</p>
    <form method="post" action="/redactie/team/nieuw" class="form team-form">${profielVelden({ visible: 0 }, opties)}<button class="btn" type="submit">Profiel maken</button></form>
  </section>` : ""}
  <section class="adm-card">
    <h2>${beheerder ? "Profielen" : "Mijn profiel"}</h2>
    ${lijst.length ? html`<div class="team-beheer">${lijst.map((a) => html`<details class="team-rij"${!beheerder ? raw(" open") : ""}>
      <summary>${avatar(a, { beheer: true })}<span><b>${a.name}</b> <small class="muted">${a.role}${a.username ? ` · account ${a.username}` : ""}</small></span>
        <span class="pas-chip ${a.visible ? "pas-chip-ok" : "pas-chip-warn"}">${a.visible ? "Op /team" : "Verborgen"}</span></summary>
      <form method="post" action="/redactie/team/${a.id}" class="form team-form">
        <input type="hidden" name="action" value="opslaan">
        ${profielVelden(a, opties)}
        <div class="adm-actions"><button class="btn btn-sm" type="submit">Opslaan</button>${a.visible ? html`<a class="btn btn-ghost btn-sm" href="/team/${a.slug}" target="_blank">Bekijk profiel ↗</a>` : ""}</div>
      </form>
      ${beheerder ? html`<form method="post" action="/redactie/team/${a.id}" data-confirm="Profiel van ${a.name} verwijderen? Artikelen blijven staan, maar krijgen weer 'Redactie ${config.siteName}' als naam."><input type="hidden" name="action" value="verwijder"><button class="btn btn-ghost btn-sm" type="submit">Profiel verwijderen</button></form>` : ""}
    </details>`)}</div>` : html`<p class="muted">${beheerder ? "Nog geen profielen." : "Je hebt nog geen profiel. Vraag de hoofdredactie om er een voor je te maken."}</p>`}
  </section>`}`;
  return shell("Team", body, "team");
}

function aanmeldingenLijst(lijst) {
  if (!lijst.length) return html`<p class="adm-empty">Nog geen aanmeldingen. De aanmeldpagina staat op <a href="/vrijwilliger" target="_blank">/vrijwilliger</a>.</p>`;
  return html`<p class="muted small">Aanmeldingen worden zes maanden nadat ze zijn aangenomen of afgewezen vanzelf verwijderd.</p>
  <div class="adm-list">${lijst.map((v) => {
    const taken = JSON.parse(v.roles || "[]").map((r) => T.TAKEN[r]?.label).filter(Boolean);
    return html`<div class="adm-tip vw-aanmelding${v.status === "afgewezen" ? " done" : ""}">
      <p class="small muted">${nlDate(v.created_at)} · <span class="pas-chip ${v.status === "aangenomen" ? "pas-chip-ok" : v.status === "afgewezen" ? "pas-chip-bad" : "pas-chip-warn"}">${T.STATUS[v.status]}</span>${v.handled_by ? ` · ${v.handled_by}` : ""}</p>
      <h3>${v.name}${v.age ? html` <small class="muted">(${v.age})</small>` : ""}${v.place ? html` <small class="muted">· ${v.place}</small>` : ""}</h3>
      <p><b>Wil:</b> ${taken.join(", ")}</p>
      <p class="adm-tip-msg">${v.message}</p>
      <p class="small"><a href="mailto:${v.email}">${v.email}</a>${v.phone ? html` · <a href="tel:${v.phone.replace(/[^\d+]/g, "")}">${v.phone}</a>` : ""}${v.links ? html` · ${v.links}` : ""}</p>
      <form method="post" action="/redactie/team/aanmelding/${v.id}" class="vw-acties">
        ${v.status !== "contact" && v.status !== "aangenomen" ? html`<button class="btn btn-ghost btn-sm" name="action" value="contact">In gesprek</button>` : ""}
        ${v.status !== "aangenomen" ? html`<button class="btn btn-sm" name="action" value="aannemen">Aannemen</button>` : ""}
        ${v.status !== "afgewezen" ? html`<button class="btn btn-ghost btn-sm" name="action" value="afwijzen">Afwijzen</button>` : ""}
      </form>
      <form method="post" action="/redactie/team/aanmelding/${v.id}" data-confirm="Aanmelding van ${v.name} verwijderen?"><input type="hidden" name="action" value="verwijder"><button class="btn btn-danger btn-sm" type="submit">Verwijderen</button></form>
      ${v.status === "aangenomen" ? html`<p class="small vw-vervolg">Volgende stap: <a class="btn btn-sm" href="/redactie/passen?naam=${encodeURIComponent(v.name)}&functie=${encodeURIComponent(T.auteur(v.author_id)?.role || "")}">Redactiepas en account maken</a> <a href="/redactie/team">profiel aanvullen</a></p>` : ""}
      <form method="post" action="/redactie/team/aanmelding/${v.id}" class="inline-form"><input type="hidden" name="action" value="notitie"><input name="note" maxlength="500" value="${v.note || ""}" placeholder="Notitie (alleen voor de redactie)"><button class="btn btn-ghost btn-sm" type="submit">Bewaar</button></form>
    </div>`;
  })}</div>`;
}
