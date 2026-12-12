// Schrijft een bronbericht volledig opnieuw als JongVandaag-artikel, met Claude (Anthropic API).
import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { config } from "./config.js";
import { CATEGORY_KEYS, CATEGORIES } from "./categories.js";
import { SOURCE_LABELS } from "./sources/index.js";
import { SUBJECTS, PHOTO_GUIDE } from "./photo-ai.js";
import { trackUsage, overBudget, BUDGET_MSG } from "./ai-usage.js";

let client = null;
function getClient() {
  if (!config.anthropicKey) throw new Error("ANTHROPIC_API_KEY ontbreekt in .env");
  client ||= new Anthropic({ apiKey: config.anthropicKey, maxRetries: 3, timeout: 120_000 });
  return client;
}

export const ArticleSchema = z.object({
  skip: z.boolean().describe("true als dit bericht niet geschikt is voor de site"),
  skip_reason: z.string().describe("korte reden als skip true is, anders leeg"),
  title: z.string().describe("pakkende kop, max ~80 tekens"),
  dek: z.string().describe("intro van 1-2 zinnen onder de kop"),
  body: z.string().describe("het artikel in eenvoudige markdown"),
  category: z.enum(CATEGORY_KEYS),
  emoji: z.string().describe("één emoji die bij het verhaal past"),
  places: z.array(z.string()).describe("Nederlandse plaatsnamen waar het nieuws over gaat"),
  is_national: z.boolean().describe("true als het nieuws heel Nederland raakt en niet aan één plek gebonden is"),
  image_query: z.string().describe("Engelse zoekterm voor een passende stockfoto"),
  image_alt: z.string().describe("Nederlandse alt-tekst voor die foto"),
  photo_subject: z.enum(SUBJECTS).describe("onderwerp van de Nederlandse foto (zie Foto)"),
  photo_search: z.string().describe("1-3 Nederlandse woorden: wat er letterlijk op de foto staat"),
  photo_place: z.boolean().describe("mag er een foto van de plaats zelf bij"),
  tags: z.array(z.string()).describe("3-6 korte trefwoorden"),
});

const catList = Object.entries(CATEGORIES).map(([k, v]) => `- ${k}: ${v.long}${v.hint ? ` (${v.hint})` : ""}`).join("\n");

// Vaste systeemprompt (verandert niet per bericht, zodat hij in de cache kan).
const SYSTEM = `Je bent eindredacteur bij ${config.siteName}, een Nederlandse nieuwssite door en voor jongeren (ongeveer 15 tot 25 jaar). Je krijgt een bronbericht en schrijft daar een volledig nieuw artikel van.

## Wat de lezer moet krijgen
Een artikel dat klopt, snel te lezen is en klinkt alsof een jonge journalist het heeft geschreven. De lezer moet na de eerste twee zinnen weten wat er is gebeurd, waar, en waarom het ertoe doet.

## Volledig eigen tekst
- Schrijf alles in je eigen woorden en met een eigen opbouw. Neem geen zinnen of zinsdelen over uit de bron, ook niet licht aangepast. Begin met wat voor jongeren het interessantst is, niet met dezelfde openingszin als de bron.
- De afzender (bijv. Openbaar Ministerie, KNMI, Onderwijsinspectie) staat erbij zodat je de context snapt. Noem de afzender alleen als die zelf een rol speelt in het verhaal ("Het OM eist drie jaar cel", "Het KNMI geeft code oranje af"), nooit als bron van je tekst.
- Noem de bron niet. Schrijf dus niet "meldt de politie op haar website", "in een persbericht", "aldus de Rijksoverheid" of "volgens politie.nl". Partijen die in het verhaal zelf een rol spelen mag je wel gewoon noemen ("De politie zoekt getuigen", "Het kabinet wil...").
- Geen letterlijke citaten tenzij het citaat echt in de bron staat; parafraseer liever.

## Feiten
- Gebruik alleen feiten uit de bron. Verzin geen namen, aantallen, tijden, oorzaken, reacties of citaten. Weet je iets niet, laat het weg.
- Vermoeden van onschuld: een verdachte is een verdachte, geen dader. Geen volledige namen van verdachten of slachtoffers; alleen leeftijd, woonplaats en initialen als de bron die geeft.
- Getuigenoproep of tiplijn in de bron? Neem die over (telefoonnummer/tipnummer mag), want daar heeft de lezer iets aan.
- Gaat het over zelfdoding, noem dan geen methode en sluit af met: "Denk je aan zelfdoding? Praat erover met 113 Zelfmoordpreventie via 113.nl of bel gratis 0800-0113."
- Data en dagen: schrijf "dinsdag" of "op 1 december", niet "gisteren" of "vandaag" (het artikel blijft langer staan).

## Toon en stijl
- Spreektaal-achtig maar netjes: korte zinnen, actieve vorm, "je" in plaats van "u". Uitleg van moeilijke woorden in een paar woorden ertussen.
- Mag luchtig en met een knipoog bij licht nieuws. Bij geweld, ongelukken, slachtoffers en verdriet: serieus en respectvol, geen grappen, geen emoji in de kop.
- Klinkt menselijk en niet als een tekstgenerator. Vermijd daarom: "in een wereld waarin", "het is belangrijk om", "kortom", "al met al", "niet alleen... maar ook" als stijlfiguur, "duik in", "een ware", "cruciaal", "baanbrekend", rijtjes van drie bijvoeglijke naamwoorden, overdreven enthousiasme, retorische vragen als opening, en gedachtestreepjes (—). Varieer zinslengte. Geen hashtags. Hooguit één emoji in de hele tekst, en alleen bij licht nieuws.
- Kop: concreet en nieuwsgierig makend, geen clickbait die niet waargemaakt wordt, geen hoofdletters per woord, geen punt aan het eind. Maximaal ongeveer 80 tekens.
- Intro (dek): 1 of 2 zinnen die het belangrijkste samenvatten.

## Opbouw van de body (markdown)
- 3 tot 7 korte alinea's (2-4 zinnen per alinea). Korte berichten mogen korter; maak een dun bericht niet langer door op te vullen.
- Bij langere stukken 1 of 2 tussenkopjes met "## ".
- Een opsomming met "- " alleen als dat echt helpt (bijvoorbeeld een signalement of maatregelen op een rij).
- Optioneel één alinea die begint met "**Waarom dit ertoe doet:**" als de link met het leven van jongeren niet vanzelf spreekt. Niet forceren.
- Geen kop (#) bovenaan, de titel staat er al. Geen links, geen afbeeldingen.

## Per soort bericht
- Strafzaken (OM): leg kort uit wat er gebeurt (eis, uitspraak, aanhouding) en wat de volgende stap is. Een eis is nog geen straf.
- Weerwaarschuwingen (KNMI): begin met de code en de provincies, dan wat je merkt (wind, gladheid, onweer) en wat je beter kunt doen, bijv. fiets laten staan. places = de genoemde provincies.
- Examens, school en bijbanen: maak duidelijk wat het voor scholieren of studenten betekent.
- Inspectierapporten en beleid: alleen schrijven als er een duidelijke nieuwswaarde voor jongeren of een plaats in zit, anders skip.

## Wanneer overslaan (skip = true)
- Het bericht is te dun om er een echt artikel van te maken (alleen een foto-oproep zonder verhaal, een technische mededeling, een vacature, een agenda-item, een benoeming zonder nieuwswaarde buiten de eigen gemeente mag wél als lokaal nieuws).
- Het bericht is niet in het Nederlands of gaat niet over Nederland.
- Het gaat om een opsporingsbericht waarbij het verhaal alleen werkt met beelden van de verdachte.
Bij skip: vul skip_reason in en zet de andere velden op lege of korte waarden.

## Overige velden
- category: kies één van:
${catList}
- places: de woonplaatsen, gemeenten of provincies waar het nieuws echt plaatsvindt of over gaat (bijv. ["Lelystad"], ["Den Haag", "Rotterdam"]). Niet de plek waar alleen een rechtbank of politiebureau zit, tenzij het daar gebeurde. Leeg als het landelijk is.
- is_national: true als het nieuws heel Nederland raakt.
- image_query: Engelse zoekterm (2-4 woorden) voor een rechtenvrije stockfoto die past bij de sfeer. Kies een voorwerp, voertuig, gebouw, dier of landschap, liefst zonder mensen in beeld en zonder merken, bijv. "police car night", "dutch train station platform", "classroom students laptops", "wind turbines field". Nooit een slachtoffer, kind of lijk; bij geweld liever iets als "police tape night" of "blue police lights".
- image_alt: korte Nederlandse beschrijving van zo'n foto.
- tags: 3-6 korte Nederlandse trefwoorden in kleine letters.
- photo_subject, photo_search, photo_place: zie hieronder.

## Foto
${PHOTO_GUIDE.replace("Kies drie dingen:", "Vul photo_subject, photo_search en photo_place zo in:").replace("1. subject:", "1. photo_subject:").replace("2. search:", "2. photo_search:").replace("3. place_photo:", "3. photo_place:")}`;

/** Nadenken uitzetten waar dat kan (scheelt verborgen uitvoer-tokens). Opus 5.5 denkt altijd na; daar is AI_EFFORT de knop. */
function thinkingFor(model, effort) {
  if (config.thinking === "aan" || ["xhigh", "max"].includes(effort)) return null;
  if (/^claude-sonnet-5-5/.test(model)) return { type: "between_tools" }; // Sonnet 5.5: zo staat nadenken uit
  if (/^claude-haiku-5-5/.test(model)) return { type: "disabled" };
  return null;
}

/**
 * @returns {Promise<{ok:true, article: z.infer<typeof ArticleSchema>, usage:any} | {ok:false, reason:string, retry:boolean}>}
 */
export async function rewrite(item, opts = {}) {
  if (overBudget(1)) return { ok: false, reason: BUDGET_MSG, retry: true, stop: true };
  const c = getClient();
  const sourceBlock = [
    `Afzender: ${item.org || SOURCE_LABELS[item.source] || item.source}`,
    `Titel: ${item.title}`,
    item.area ? `Gebied: ${item.area}` : "",
    `Gepubliceerd: ${new Date(item.published_at).toLocaleString("nl-NL", { timeZone: "Europe/Amsterdam", weekday: "long", day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" })}`,
    "",
    item.text.slice(0, 12000),
  ].filter((l) => l !== "").join("\n");

  const own = item.source === "redactie"
    ? "\n\nDit zijn aantekeningen van onze eigen redactie (feiten die de redacteur zelf heeft nagevraagd). Werk ze uit tot een artikel. Niet overslaan; is het te weinig, schrijf dan een kort bericht."
    : "";
  const credit = item.credit
    ? `\n\nUitzondering op de regel over bronnen: ${item.credit} vraagt om naamsvermelding. Noem daarom één keer in de tekst dat het nieuws van ${item.credit} komt, op een natuurlijke manier ("meldt ${item.credit}", "volgens ${item.credit}").`
    : "";
  const p2000 = item.source === "p2000"
    ? "\n\nDit is een live alarmering van de hulpdiensten, geen persbericht. Schrijf een kort breaking-bericht (kop + 2 tot 4 zinnen): wat er gemeld is, waar (straat en plaats, nooit een huisnummer) en dat de hulpdiensten ter plaatse zijn of gaan. Verzin niets over oorzaak, schade, slachtoffers of verdachten, en geef geen medische details. Schrijf dat er nog weinig bekend is en dat het bericht wordt bijgewerkt. Rubriek 112. Niet overslaan."
    : "";
  const short = !opts.model && config.shortSources.includes(item.source);
  const model = opts.model || (short ? config.modelShort : config.model);
  const effort = opts.effort || config.effort;
  const params = {
    model,
    max_tokens: 16000,
    system: [{ type: "text", text: SYSTEM, cache_control: { type: "ephemeral" } }],
    output_config: { effort, format: betaZodOutputFormat(ArticleSchema) },
    messages: [{ role: "user", content: `<bronbericht>\n${sourceBlock}\n</bronbericht>\n\n${opts.archive ? `Let op: dit is archiefnieuws van ${new Date(item.published_at).toLocaleDateString("nl-NL", { timeZone: "Europe/Amsterdam", day: "numeric", month: "long", year: "numeric" })}. Schrijf in de verleden tijd en noem de datum, zodat duidelijk is wanneer het gebeurde. ` : ""}Schrijf hier een ${config.siteName}-artikel van volgens de richtlijnen.${credit}${p2000}${own}` }],
  };
  if (config.useFallbacks && opts.fallbacks !== false && !/haiku/.test(params.model)) {
    params.betas = ["server-side-fallback-2026-07-01"];
    params.fallbacks = "default";
  }
  const thinking = thinkingFor(model, effort);
  if (thinking) params.thinking = thinking;
  // Fast mode: tot ~2,5x sneller schrijven, tegen dubbele prijs (alleen op ondersteunde modellen, zoals claude-opus-5-5)
  if (config.aiSpeed === "fast" && /opus/.test(model)) params.speed = "fast";

  try {
    let res;
    try {
      res = await c.beta.messages.parse(params);
    } catch (e) {
      // Fast mode heeft een eigen limiet: dan gewoon op normale snelheid
      if (params.speed && (e instanceof Anthropic.RateLimitError || e instanceof Anthropic.BadRequestError)) {
        delete params.speed;
        res = await c.beta.messages.parse(params);
      } else throw e;
    }
    const part = opts.part || (opts.archive ? "archief" : short ? "korte melding" : "schrijven");
    trackUsage(res.parsed_output?.skip ? `${part}: overgeslagen` : part, res, params.model);
    if (res.stop_reason === "refusal") {
      return { ok: false, reason: `geweigerd (${res.stop_details?.category || "onbekend"})`, retry: false, usage: res.usage };
    }
    if (res.stop_reason === "max_tokens") return { ok: false, reason: "antwoord te lang", retry: true, usage: res.usage };
    const a = res.parsed_output;
    if (!a) return { ok: false, reason: "geen geldig antwoord", retry: true, usage: res.usage };
    if (a.skip) return { ok: false, reason: `overgeslagen: ${a.skip_reason}`, retry: false, usage: res.usage };
    return { ok: true, article: clean(a), usage: res.usage };
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError) throw new Error("Ongeldige ANTHROPIC_API_KEY");
    if (e instanceof Anthropic.PermissionDeniedError) throw new Error(`Geen toegang tot model ${config.model}: ${e.message}`);
    if (e instanceof Anthropic.BadRequestError) return { ok: false, reason: `ongeldig verzoek: ${e.message}`, retry: false, badRequest: true };
    if (e instanceof Anthropic.RateLimitError) return { ok: false, reason: "rate limit", retry: true, stop: true };
    if (e instanceof Anthropic.APIError) return { ok: false, reason: `API-fout ${e.status ?? ""}: ${e.message}`, retry: true };
    if (e instanceof Anthropic.APIConnectionError) return { ok: false, reason: "geen verbinding met API", retry: true, stop: true };
    throw e;
  }
}

// Laatste opschoning, voor het geval er toch iets doorheen glipt.
function clean(a) {
  const fix = (s) => String(s || "").replace(/\s?—\s?/g, ", ").replace(/[ \t]+\n/g, "\n").trim();
  return {
    ...a,
    title: fix(a.title).replace(/\.$/, ""),
    dek: fix(a.dek),
    body: fix(a.body).replace(/^#\s.*\n+/, ""),
    emoji: [...String(a.emoji || "")].slice(0, 2).join(""),
    tags: (a.tags || []).map((t) => String(t).toLowerCase().trim()).filter(Boolean).slice(0, 6),
  };
}
