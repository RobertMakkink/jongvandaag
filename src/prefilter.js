// Voorfilter: is dit bericht nieuws voor jongeren? Goedkope check (Claude Haiku 5.5, ~€ 0,0001 per bericht)
// voordat het dure schrijven begint. Zo betalen we niet voor vergaderagenda's, vacatures of afvalkalenders.
import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { config } from "./config.js";
import { trackUsage, overBudget } from "./ai-usage.js";

const MODEL = "claude-haiku-5-5";
const Verdict = z.object({
  news: z.boolean().describe("true als dit nieuws is dat jongeren (15-25) in Nederland willen lezen"),
  reason: z.string().describe("heel korte reden, max 8 woorden"),
});

const GUIDE = `Je bent eindredacteur van een Nederlandse nieuwssite voor jongeren (15-25). Je krijgt een bericht van een overheid, rechtbank, instituut of de EU. Beslis of het nieuws is voor de site.

Wel nieuws (news: true):
- dingen die veel mensen raken of waar je over praat: veiligheid, incidenten, branden, ongelukken, rechtszaken over geweld of opvallende zaken
- jongeren, school, studie, werk, bijbanen, geld, huren, studentenkamers, uitgaan, festivals, sport, OV, fiets, scooters
- nieuwe regels of plannen die mensen merken (verboden, prijzen, woningbouw, nieuwe voorzieningen, sluitingen)
- opvallende cijfers (bijvoorbeeld over jongeren, woningen, armoede, gezondheid)
- grote EU-besluiten die Nederland raken (bijv. telefoons, internet, privacy, klimaat, reizen)

Geen nieuws (news: false):
- vergaderagenda's, raadsvergaderingen zonder besluit, vacatures, aanbestedingen, subsidieregelingen voor bedrijven
- kleine wegwerkzaamheden in één straat, afvalinzameling, openingstijden, bekendmakingen, vergunningen
- interne organisatie, jubilea, benoemingen van ambtenaren, techniek of juridisch vakjargon zonder duidelijk gevolg
- civiele of bestuursrechtelijke zaken tussen bedrijven of over vergunningen, tenzij heel opvallend`;

let client = null;
export const prefilterSpend = { usd: 0, calls: 0 };

/** true = nieuws, false = geen nieuws, null = onbekend (geen sleutel of fout: dan laten we het door). */
export async function isNewsworthy(item) {
  if (!config.anthropicKey || overBudget(1)) return null;
  client ||= new Anthropic({ apiKey: config.anthropicKey, maxRetries: 2, timeout: 30_000 });
  const text = String(item.text || "").replace(/\s+/g, " ").slice(0, 1200);
  try {
    const res = await client.beta.messages.parse({
      model: MODEL,
      max_tokens: 1000,
      system: GUIDE,
      output_config: { effort: "low", format: betaZodOutputFormat(Verdict) },
      messages: [{ role: "user", content: `<bericht>\nAfzender: ${item.org || item.source}\nTitel: ${item.title}\n${text}\n</bericht>\n\nIs dit nieuws voor de site?` }],
    });
    trackUsage("voorfilter", res, MODEL);
    prefilterSpend.calls++;
    prefilterSpend.usd += ((res.usage?.input_tokens || 0) * 0.1 + (res.usage?.output_tokens || 0) * 0.5) / 1e6;
    if (res.stop_reason === "refusal" || !res.parsed_output) return null;
    return res.parsed_output.news;
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError) throw new Error("Ongeldige ANTHROPIC_API_KEY");
    return null;
  }
}
