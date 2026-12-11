// Geen dubbele artikelen: politie en OM (of gemeente en veiligheidsregio) publiceren vaak over hetzelfde nieuws.
// Eerst een snelle vergelijking op woorden en namen; bij twijfel beslist een goedkope AI-check (Claude Haiku 5.5).
import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { config } from "./config.js";
import { trackUsage, overBudget } from "./ai-usage.js";
import { db } from "./db.js";
import { tokens, same } from "./radar.js";

const MODEL = "claude-haiku-5-5";
let client = null;

/** Recente artikelen (3 dagen) die op dit bericht lijken. */
export function similarArticles(title, text = "", { hours = 72, excludeId = null, limit = 8 } = {}) {
  const since = new Date(Date.now() - hours * 3600_000).toISOString();
  const rows = db.prepare(`SELECT id, title, dek, status, slug, created_at FROM articles
    WHERE status != 'rejected' AND created_at >= ? ${excludeId ? "AND id != ?" : ""} ORDER BY created_at DESC LIMIT 2000`).all(...[since, ...(excludeId ? [excludeId] : [])]);
  const tok = tokens(`${title} ${String(text).slice(0, 300)}`);
  const tokTitle = tokens(title);
  return rows.map((a) => ({ a, t: tokens(`${a.title} ${a.dek}`) }))
    .filter(({ t }) => same(tokTitle, t, 0.4) || same(tok, t, 0.5))
    .slice(0, limit).map(({ a }) => a);
}

const Verdict = z.object({ same_as: z.number().int().describe("id van het artikel over precies hetzelfde nieuws, of 0 als geen enkel artikel daarover gaat") });

/**
 * Bestaat er al een artikel over hetzelfde nieuws? Geeft dat artikel terug, of null.
 * @param {{title:string, text?:string}} item  bronbericht of net geschreven artikel
 */
export async function findDuplicate(item, { excludeId = null } = {}) {
  const cands = similarArticles(item.title, item.text || "", { excludeId });
  if (!cands.length) return null;
  if (!config.anthropicKey || overBudget(1)) {
    // Zonder AI: alleen bij een heel duidelijke overeenkomst
    const tok = tokens(item.title);
    return cands.find((a) => same(tok, tokens(a.title), 0.6)) || null;
  }
  client ||= new Anthropic({ apiKey: config.anthropicKey, maxRetries: 2, timeout: 30_000 });
  const list = cands.map((a) => `[${a.id}] ${a.title}\n    ${a.dek}`).join("\n");
  try {
    const res = await client.beta.messages.parse({
      model: MODEL,
      max_tokens: 1000,
      system: "Je controleert of een nieuwsbericht over precies hetzelfde voorval gaat als een artikel dat al op de site staat (dezelfde gebeurtenis, dezelfde plek, dezelfde mensen), ook als de details of de afzender verschillen. Een vervolg met echt nieuw nieuws (bijvoorbeeld een vonnis na een eerdere aanhouding, of een tweede brand) is géén dubbel.",
      output_config: { effort: "low", format: betaZodOutputFormat(Verdict) },
      messages: [{ role: "user", content: `<nieuw_bericht>\n${item.title}\n${String(item.text || "").replace(/\s+/g, " ").slice(0, 900)}\n</nieuw_bericht>\n\n<artikelen_op_de_site>\n${list}\n</artikelen_op_de_site>\n\nGaat het nieuwe bericht over hetzelfde voorval als een van deze artikelen? Geef het id, of 0.` }],
    });
    trackUsage("dubbelcheck", res, MODEL);
    const id = res.parsed_output?.same_as || 0;
    return cands.find((a) => a.id === id) || null;
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError) throw new Error("Ongeldige ANTHROPIC_API_KEY");
    return null; // bij twijfel gewoon schrijven
  }
}
