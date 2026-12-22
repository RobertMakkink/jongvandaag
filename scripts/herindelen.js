// Bestaande artikelen opnieuw indelen: wat over het buitenland gaat, gaat naar de rubriek Internationaal.
// Gebruikt het goedkope model Claude Haiku 5.5 en beoordeelt 25 artikelen per keer op titel en intro.
//   npm run herindelen
import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { config } from "../src/config.js";
import { db } from "../src/db.js";
import { costUsd } from "../src/archive.js";
import { trackUsage, overBudget, BUDGET_MSG } from "../src/ai-usage.js";

const MODEL = "claude-haiku-5-5";
if (!config.anthropicKey) { console.error("ANTHROPIC_API_KEY ontbreekt"); process.exit(1); }
const client = new Anthropic({ apiKey: config.anthropicKey, maxRetries: 3 });

const Result = z.object({ items: z.array(z.object({ id: z.number(), internationaal: z.boolean() })) });
const rows = db.prepare("SELECT id, title, dek FROM articles WHERE category IN ('binnenland', 'politiek') AND status != 'rejected' ORDER BY id").all();
console.log(`${rows.length} artikelen in Binnenland en Politiek nakijken…`);

let moved = 0, spent = 0;
for (let i = 0; i < rows.length; i += 25) {
  if (overBudget(1)) { console.log(`Gestopt: ${BUDGET_MSG}. Draai het later nog eens; wat al gedaan is, blijft staan.`); break; }
  const batch = rows.slice(i, i + 25);
  const list = batch.map((r) => `[${r.id}] ${r.title} — ${r.dek}`).join("\n");
  try {
    const res = await client.messages.parse({
      model: MODEL,
      max_tokens: 4000,
      output_config: { effort: "low", format: zodOutputFormat(Result) },
      messages: [{ role: "user", content: `Hieronder staan nieuwsartikelen van een Nederlandse nieuwssite. Geef per artikel aan of het vooral over het buitenland gaat (andere landen, EU, oorlog en vrede, staatsbezoeken, internationale samenwerking). Nederlands nieuws met een klein buitenlands randje (bijv. een verdachte die is uitgeleverd) telt NIET als internationaal.\n\n${list}` }],
    });
    spent += costUsd(MODEL, res.usage);
    trackUsage("herindelen", res, MODEL);
    for (const it of res.parsed_output?.items || []) {
      if (!it.internationaal || !batch.some((r) => r.id === it.id)) continue;
      db.prepare("UPDATE articles SET category = 'internationaal' WHERE id = ?").run(it.id);
      moved++;
      console.log(`  🌐 ${batch.find((r) => r.id === it.id).title.slice(0, 90)}`);
    }
  } catch (e) {
    console.error(`  fout bij groep ${i / 25 + 1}: ${e.message}`);
  }
}
console.log(`Klaar: ${moved} artikelen naar Internationaal verplaatst. Kosten ongeveer $${spent.toFixed(3)}.`);
