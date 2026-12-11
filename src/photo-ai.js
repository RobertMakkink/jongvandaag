// Laat de AI per artikel bepalen wat er op de foto moet staan, zoals een eindredacteur dat doet.
// Losse woorden herkennen gaat te vaak mis ("tankstation" → treinstation, "speelgoedtrein" → trein).
// Goedkoop: Claude Haiku 5.5, een paar honderd tokens per artikel (ongeveer € 0,0002).
import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { config } from "./config.js";
import { trackUsage, overBudget } from "./ai-usage.js";
import { TOPICS, TOPIC_LABELS } from "./photo-topics.js";

export const PHOTO_MODEL = "claude-haiku-5-5";
export const SUBJECTS = [...Object.keys(TOPICS), "geen"];

export const PhotoChoiceSchema = z.object({
  subject: z.enum(SUBJECTS).describe("het onderwerp uit de lijst dat het best op de foto past"),
  search: z.string().describe("1 tot 3 Nederlandse woorden: wat er letterlijk op de foto staat, bv. 'tankstation', 'metrostation', 'rechtbank', 'supermarkt'"),
  place_photo: z.boolean().describe("true als een foto van de plaats zelf (centrum, station, stadhuis, haven) goed bij het artikel past"),
});

// Uitleg voor de AI. Vast (verandert niet per artikel).
export const PHOTO_GUIDE = `Je kiest de foto bij een Nederlands nieuwsartikel voor jongeren. De foto komt van Wikimedia Commons en is "ter illustratie": een gewone, herkenbare Nederlandse foto die laat zien waar het artikel over gaat.

Kies drie dingen:
1. subject: het onderwerp uit deze lijst dat het best laat zien waar het artikel over gaat:
${Object.entries(TOPIC_LABELS).map(([k, v]) => `   - ${k}: ${v}`).join("\n")}
   - geen: niets uit de lijst past
2. search: 1 tot 3 Nederlandse woorden voor wat er letterlijk op de foto moet staan. Een ding, gebouw, voertuig of plek, nooit een persoon. Zo concreet mogelijk: "tankstation", "metrostation", "politiebureau", "supermarkt", "speelgoedwinkel", "rechtbank", "brandweerwagen", "vrachtwagen", "kinderopvang".
3. place_photo: mag er een foto van de plaats zelf bij (het centrum, het station, het stadhuis)?
   - true bij nieuws over de plaats als geheel: gemeentebesluiten, woningbouw, verkeer, evenementen, weer.
   - false bij misdaad, geweld, ongelukken, zedenzaken of overlijden, en bij nieuws over één bedrijf, winkel, school of woning. Een foto van een echt gebouw in die plaats lijkt dan te laten zien waar het gebeurde, en dat zet lezers op het verkeerde been.

Kijk naar waar het artikel echt over gaat, niet naar losse woorden:
- Overval op een tankstation: subject tankstation, search "tankstation".
- Steekpartij bij een metrostation: subject politie, search "politieauto". Het geweld is het nieuws, het metrostation alleen de plek.
- Terugroepactie van babyspeelgoed: subject winkel, search "speelgoedwinkel".
- Verbod op een motorclub, taakstraffen voor leden: subject rechtbank, search "rechtbank".
- Drugslab gevonden in een woning: subject politie, search "politieauto".
- Nieuwe 112-meldkamer: subject politie, search "meldkamer".
- Gemeente bouwt studentenwoningen: subject woning, search "studentenwoningen", place_photo true.
- Bij zedenzaken en zaken over kinderen: altijd een neutrale foto (politie of rechtbank), place_photo false.`;

let client = null;
function getClient() {
  if (!config.anthropicKey) return null;
  client ||= new Anthropic({ apiKey: config.anthropicKey, maxRetries: 3, timeout: 60_000 });
  return client;
}

// Kosten bijhouden (dollars), zodat het fotoscript kan laten zien wat het kost
export const spend = { usd: 0, calls: 0 };
const PRICE = [0.1, 0.5]; // Haiku 5.5: $ per miljoen tokens (input, output)

/**
 * Wat moet er op de foto bij dit artikel?
 * @returns {Promise<{subject:string, search:string, place_photo:boolean} | null>} null als de AI niet beschikbaar is
 */
export async function choosePhotoSubject(a, placeName = null) {
  const c = getClient();
  if (!c || overBudget(1)) return null;
  let tags = a.tags;
  if (typeof tags === "string") { try { tags = JSON.parse(tags); } catch { tags = []; } }
  const text = String(a.body || "").replace(/[#*_>-]/g, " ").replace(/\s+/g, " ").slice(0, 700);
  const user = [`Kop: ${a.title}`, a.dek ? `Intro: ${a.dek}` : "", `Rubriek: ${a.category}`, placeName ? `Plaats: ${placeName}` : "Plaats: geen (landelijk)",
    tags?.length ? `Trefwoorden: ${tags.join(", ")}` : "", text ? `Begin van de tekst: ${text}` : ""].filter(Boolean).join("\n");
  try {
    const res = await c.beta.messages.parse({
      model: PHOTO_MODEL,
      max_tokens: 2000,
      system: [{ type: "text", text: PHOTO_GUIDE, cache_control: { type: "ephemeral" } }],
      output_config: { effort: "low", format: betaZodOutputFormat(PhotoChoiceSchema) },
      messages: [{ role: "user", content: `<artikel>\n${user}\n</artikel>\n\nKies de foto.` }],
    });
    trackUsage("fotokeuze", res, PHOTO_MODEL);
    spend.calls++;
    spend.usd += ((res.usage?.input_tokens || 0) * PRICE[0] + (res.usage?.output_tokens || 0) * PRICE[1]) / 1e6;
    if (res.stop_reason === "refusal" || !res.parsed_output) return null;
    const out = res.parsed_output;
    return { subject: out.subject, search: String(out.search || "").trim().toLowerCase().slice(0, 40), place_photo: !!out.place_photo };
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError) throw new Error("Ongeldige ANTHROPIC_API_KEY");
    if (e instanceof Anthropic.RateLimitError) { await new Promise((r) => setTimeout(r, 20_000)); return null; }
    if (e instanceof Anthropic.APIError || e instanceof Anthropic.APIConnectionError) return null;
    throw e;
  }
}
