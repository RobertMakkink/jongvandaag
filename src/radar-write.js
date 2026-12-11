// "🤖 Schrijf nu met AI" in de radar: zo snel mogelijk een eigen artikel over nieuws dat bij anderen staat.
//  1. Hebben we al een vrije bron (politie, OM, gemeente, ...)? Dan meteen schrijven, vóór al het andere.
//  2. Anders zoekt de AI zelf op officiële websites (politie, OM, gemeenten, veiligheidsregio's, Rijksoverheid,
//     Rechtspraak) naar dezelfde gebeurtenis. Alleen wat daar staat, wordt gebruikt.
//     De koppen van andere nieuwssites zijn alleen een aanwijzing waar je moet zoeken; hun tekst gebruiken we niet.
//  3. Geen officiële bron gevonden? Dan zegt de radar dat eerlijk.
import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { betaZodTool } from "@anthropic-ai/sdk/helpers/beta/zod";
import { config } from "./config.js";
import { trackUsage, overBudget, BUDGET_MSG } from "./ai-usage.js";
import { db } from "./db.js";
import { processItemNow } from "./pipeline.js";

const cols = new Set(db.prepare("PRAGMA table_info(radar_clusters)").all().map((c) => c.name));
if (!cols.has("ai_status")) db.exec("ALTER TABLE radar_clusters ADD COLUMN ai_status TEXT"); // bezig | klaar | geen-bron | fout
if (!cols.has("ai_note")) db.exec("ALTER TABLE radar_clusters ADD COLUMN ai_note TEXT");
if (!cols.has("ai_attempts")) db.exec("ALTER TABLE radar_clusters ADD COLUMN ai_attempts INTEGER NOT NULL DEFAULT 0");
if (!cols.has("ai_last_at")) db.exec("ALTER TABLE radar_clusters ADD COLUMN ai_last_at TEXT");

const OFFICIAL = ["politie.nl", "om.nl", "rijksoverheid.nl", "overheid.nl", "rechtspraak.nl", "brandweer.nl", "nctv.nl", "knmi.nl", "nvwa.nl", "rivm.nl",
  "defensie.nl", "tweedekamer.nl", "koninklijkhuis.nl", "ns.nl", "prorail.nl", "rws.nl", "rijkswaterstaat.nl", "crisis.nl", "nl-alert.nl"];
let client = null;

/** Domeinen van veiligheidsregio's en (grote) gemeenten uit het overheidsregister, zodat de AI ook daar kan zoeken. */
function govDomains(town) {
  try {
    const rows = db.prepare("SELECT site, place_name, kind FROM gov_feeds WHERE site IS NOT NULL AND (kind = 'veiligheidsregio' OR place_name = ?)").all(town || "");
    return rows.map((r) => { try { return new URL(r.site).hostname.replace(/^www\./, ""); } catch { return null; } }).filter(Boolean);
  } catch { return []; }
}

export async function writeFromCluster(clusterId, { log = console.log, auto = false } = {}) {
  const c = db.prepare("SELECT * FROM radar_clusters WHERE id = ?").get(clusterId);
  if (!c) throw new Error("radarbericht bestaat niet meer");
  const setStatus = (status, note = null) => db.prepare("UPDATE radar_clusters SET ai_status = ?, ai_note = ? WHERE id = ?").run(status, note, c.id);
  setStatus("bezig");
  db.prepare("UPDATE radar_clusters SET ai_attempts = ai_attempts + 1, ai_last_at = ? WHERE id = ?").run(new Date().toISOString(), c.id);
  try {
    // 1. Al een vrije bron? Meteen schrijven.
    const src = c.source_item_id ? db.prepare("SELECT * FROM source_items WHERE id = ?").get(c.source_item_id) : null;
    if (src && src.status !== "done") {
      db.prepare("UPDATE source_items SET status = 'new', priority = MAX(priority, 9) WHERE id = ? AND status != 'processing'").run(src.id);
      const r = await processItemNow(src.id);
      return finish(c, r, setStatus, "uit vrije bron");
    }
    if (!config.anthropicKey) { setStatus("fout", "ANTHROPIC_API_KEY ontbreekt"); return { ok: false }; }
    if (overBudget(auto ? 0.5 : 1)) { setStatus("fout", BUDGET_MSG); return { ok: false, reason: BUDGET_MSG }; }
    // 2. Zelf zoeken op officiële websites
    const places = JSON.parse(c.places || "[]");
    const town = places[0]?.name || null;
    const heads = db.prepare("SELECT DISTINCT title FROM radar_items WHERE cluster_id = ? LIMIT 6").all(c.id).map((r) => r.title);
    const domains = [...new Set([...OFFICIAL, ...govDomains(town)])].slice(0, 60);
    let found = null;
    const saveTool = betaZodTool({
      name: "bron_opslaan",
      description: "Sla de feiten op die je op officiële websites hebt gevonden. Roep dit één keer aan aan het eind, ook als je niets vond (gevonden=false).",
      inputSchema: z.object({
        gevonden: z.boolean().describe("true alleen als een officiële bron deze gebeurtenis zelf beschrijft"),
        organisatie: z.string().describe("de officiële afzender, bv. 'Politie Midden-Nederland' of 'Gemeente Almere'"),
        bron_url: z.string().describe("de pagina van de officiële bron"),
        titel: z.string().describe("korte titel in eigen woorden"),
        feiten: z.string().describe("alle feiten uit de officiële bron(nen), in eigen woorden, met datum/tijd en plaats; niets uit andere nieuwssites"),
        plaats: z.string().describe("plaatsnaam, of leeg"),
      }),
      run: async (input) => { found = input; return "Opgeslagen."; },
    });
    client ||= new Anthropic({ apiKey: config.anthropicKey, maxRetries: 2, timeout: 300_000 });
    // Zoeken naar de officiële bron kan met het goedkope model: het artikel zelf schrijft daarna gewoon AI_MODEL.
    const model = process.env.RADAR_MODEL || "claude-haiku-5-5";
    const params = {
      model, max_tokens: 16000, max_iterations: 12,
      // Elke stap stuurt het hele gesprek (met zoekresultaten) opnieuw mee: met de cache kost dat herhaalde deel maar 10%.
      cache_control: { type: "ephemeral" },
      output_config: { effort: "low" },
      system: `Je zoekt voor de nieuwsredactie van ${config.siteName} naar de OFFICIËLE bron van een nieuwsgebeurtenis: politie, Openbaar Ministerie, gemeente, veiligheidsregio/brandweer, Rijksoverheid, Rechtspraak of een andere overheidsinstantie. Gebruik web_search (alleen officiële websites) en web_fetch om de pagina te lezen. De koppen van andere nieuwssites die je krijgt zijn alleen een aanwijzing waar en waarnaar je moet zoeken: gebruik hun formuleringen niet en neem geen feiten over die je niet zelf in een officiële bron terugvindt. Vind je geen officiële bron over precies deze gebeurtenis, sla dan op met gevonden=false. Werk snel: dit is breaking nieuws.`,
      tools: [
        saveTool,
        { type: "web_search_20260209", name: "web_search", max_uses: 5, allowed_domains: domains },
        // Een persbericht past ruim in 8000 tokens; zo slepen hele webpagina's (menu's, voetteksten) niet elke stap mee.
        { type: "web_fetch_20260209", name: "web_fetch", max_uses: 4, allowed_domains: domains, max_content_tokens: 8000 },
      ],
      messages: [{ role: "user", content: `Gebeurtenis (koppen bij andere media, alleen als aanwijzing):\n${heads.map((h) => `- ${h}`).join("\n")}\n${town ? `Plaats: ${town}\n` : ""}Eerste melding: ${c.first_seen}\n\nZoek de officiële bron en sla de feiten op.` }],
    };
    if (config.useFallbacks && !model.includes("haiku")) { params.betas = ["server-side-fallback-2026-07-01"]; params.fallbacks = "default"; }
    const runner = client.beta.messages.toolRunner(params);
    for await (const step of runner) trackUsage("radar-zoeken", step, model);
    await runner.done();
    if (!found?.gevonden || !/^https?:\/\//.test(found.bron_url || "")) {
      setStatus("geen-bron", "Geen officiële bron gevonden. Zelf checken (bellen/mailen) of later opnieuw proberen.");
      return { ok: false, reason: "geen officiële bron" };
    }
    // 3. Als bronbericht opslaan en meteen laten schrijven (zelfde schrijver, dubbel-check en foto als altijd)
    const r = db.prepare(`INSERT OR IGNORE INTO source_items (source, source_uid, url, title, text, area, published_at, org, priority) VALUES ('radar', ?, ?, ?, ?, ?, ?, ?, 9)`)
      .run(`cluster-${c.id}`, found.bron_url, found.titel, `${found.feiten}\n\n(Officiële bron: ${found.organisatie})`, found.plaats || town, new Date().toISOString(), found.organisatie);
    const row = db.prepare("SELECT id FROM source_items WHERE source = 'radar' AND source_uid = ?").get(`cluster-${c.id}`);
    db.prepare("UPDATE radar_clusters SET source_item_id = ? WHERE id = ?").run(row.id, c.id);
    const w = await processItemNow(row.id);
    return finish(c, w, setStatus, `bron: ${found.organisatie}`);
  } catch (e) {
    setStatus("fout", e.message.slice(0, 200));
    log(`radar-schrijven ${c.id}: ${e.message}`);
    return { ok: false, reason: e.message };
  }
}

function finish(c, r, setStatus, how) {
  const art = db.prepare("SELECT a.id FROM articles a JOIN radar_clusters c ON c.source_item_id = a.source_item_id WHERE c.id = ? AND a.status != 'rejected'").get(c.id);
  if (art) {
    db.prepare("UPDATE radar_clusters SET article_id = ? WHERE id = ?").run(art.id, c.id);
    setStatus("klaar", `Artikel geschreven (${how}). Staat bovenaan Snel keuren.`);
    return { ok: true, articleId: art.id };
  }
  const note = db.prepare("SELECT s.note FROM source_items s JOIN radar_clusters c ON c.source_item_id = s.id WHERE c.id = ?").get(c.id)?.note;
  setStatus("geen-bron", note ? `Niet geschreven: ${note}` : "Niet geschreven.");
  return { ok: false, made: r?.made || 0 };
}

// ---------- Automatisch: nieuws op 3 of meer sites meteen maken ----------
const MIN_SITES = Math.max(2, Number(process.env.RADAR_AUTO_SITES) || 3); // "meer dan 2 sites"
const RETRY_MIN = 20, MAX_TRIES = 3;
let autoBusy = false;

/**
 * Voor elk verhaal dat op 3+ sites staat en dat wij nog niet hebben: meteen "Schrijf nu met AI".
 * Nog geen officiële bron? Dan na 20 minuten opnieuw (max. 3 keer), want politie en gemeenten publiceren vaak later.
 * Uitzetten: RADAR_AUTO=uit in .env.
 */
export async function autoWriteBigStories({ log = console.log, maxPerRound = 3 } = {}) {
  if (process.env.RADAR_AUTO === "uit" || autoBusy || overBudget(0.5)) return 0;
  autoBusy = true;
  let done = 0;
  try {
    const since = new Date(Date.now() - 12 * 3600_000).toISOString();
    const retryBefore = new Date(Date.now() - RETRY_MIN * 60_000).toISOString();
    const todo = db.prepare(`SELECT id, title, sites FROM radar_clusters
      WHERE sites >= ? AND article_id IS NULL AND dismissed = 0 AND last_seen >= ?
        AND (ai_status IS NULL OR (ai_status IN ('geen-bron','fout') AND ai_attempts < ? AND ai_last_at < ?))
      ORDER BY sites DESC, first_seen DESC LIMIT ?`).all(MIN_SITES, since, MAX_TRIES, retryBefore, maxPerRound);
    for (const c of todo) {
      if (overBudget(0.5)) break; // de rest van het budget is voor gewone artikelen
      log(`radar automatisch (${c.sites} sites): ${c.title.slice(0, 70)}`);
      const r = await writeFromCluster(c.id, { log, auto: true }).catch((e) => ({ ok: false, reason: e.message }));
      log(`  → ${r.ok ? `artikel ${r.articleId}` : r.reason || "niet geschreven"}`);
      done++;
    }
  } finally { autoBusy = false; }
  return done;
}
