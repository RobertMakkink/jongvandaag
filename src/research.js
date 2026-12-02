// Onderzoeksjournalistiek: onderwerpen bedenken, onderzoeken uitvoeren en Woo-verzoeken bijhouden.
//
//  - De AI bedenkt veel onderwerpen en geeft ze een score; de redactie ziet alleen de beste.
//  - De AI doet zelf onderzoek met open data (CBS), ons eigen nieuwsarchief (politie, rechtbank, gemeenten, Kamer)
//    en officiële websites. Het resultaat is een CONCEPT: de redactie checkt het voordat het online gaat.
//    (Een onthulling die niet klopt over een gemeente of persoon is smaad; daar sta jij als uitgever voor.)
//  - Is er een Woo-verzoek nodig, dan maakt de AI de brief en zet het onderwerp klaar voor de redactie.
//  - Redacteuren claimen een onderwerp (hun naam staat erbij, alleen zichtbaar in de redactie).
import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { betaZodOutputFormat, betaZodTool } from "@anthropic-ai/sdk/helpers/beta/zod";
import { config } from "./config.js";
import { db, getSetting, setSetting } from "./db.js";
import { CATEGORY_KEYS } from "./categories.js";

db.exec(`
CREATE TABLE IF NOT EXISTS research_topics (
  id INTEGER PRIMARY KEY,
  title TEXT NOT NULL,
  why TEXT,                     -- waarom dit relevant is voor jongeren
  approach TEXT,                -- data | woo | beide | rondvraag
  plan TEXT,                    -- hoe je het aanpakt
  woo_org TEXT, woo_docs TEXT,  -- bij welke organisatie, welke documenten
  impact INTEGER DEFAULT 0, feasible INTEGER DEFAULT 0, youth INTEGER DEFAULT 0, score INTEGER DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'idee',  -- idee | bezig | woo-nodig | woo-verstuurd | concept | gepubliceerd | gestopt
  claimed_by TEXT, claimed_at TEXT,
  notes TEXT,
  article_id INTEGER,
  woo_letter TEXT, woo_url TEXT, woo_sent_at TEXT, woo_deadline TEXT, woo_reminded INTEGER NOT NULL DEFAULT 0,
  created_by TEXT NOT NULL DEFAULT 'ai',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT
);
`);
const artCols = new Set(db.prepare("PRAGMA table_info(articles)").all().map((c) => c.name));
if (!artCols.has("kind")) db.exec("ALTER TABLE articles ADD COLUMN kind TEXT NOT NULL DEFAULT 'nieuws'"); // nieuws | onderzoek

let client = null;
const ai = () => (client ||= new Anthropic({ apiKey: config.anthropicKey, maxRetries: 3, timeout: 600_000 }));
const UA = () => ({ "user-agent": config.userAgent });
export const STATUSES = { idee: "Idee", bezig: "Bezig", "woo-nodig": "Woo-verzoek nodig", "woo-verstuurd": "Woo verstuurd, wacht op antwoord", concept: "Concept klaar om te checken", gepubliceerd: "Gepubliceerd", gestopt: "Gestopt" };

// ---------- 1. Onderwerpen bedenken ----------
const TopicList = z.object({
  topics: z.array(z.object({
    title: z.string().describe("onderzoeksvraag als korte kop, bv. 'Hoe lang wachten jongeren in jouw gemeente op een sociale huurwoning?'"),
    why: z.string().describe("waarom dit jongeren raakt en waarom het nieuws kan opleveren (1-2 zinnen)"),
    approach: z.enum(["data", "woo", "beide", "rondvraag"]).describe("data = met open data/archief; woo = er zijn documenten via een Woo-verzoek nodig; beide; rondvraag = vragen aan alle gemeenten"),
    plan: z.string().describe("concreet stappenplan in 2-4 zinnen: welke data/bronnen, wat vergelijken"),
    woo_org: z.string().describe("bij welke organisatie(s) een Woo-verzoek moet; leeg als niet nodig"),
    woo_docs: z.string().describe("welke documenten je opvraagt; leeg als niet nodig"),
    impact: z.number().int().min(1).max(10).describe("hoe groot het nieuws kan zijn, landelijk"),
    feasible: z.number().int().min(1).max(10).describe("hoe goed dit te doen is met open data / Woo binnen een paar weken"),
    youth: z.number().int().min(1).max(10).describe("hoe erg dit jongeren (15-25) raakt"),
  })),
});

export async function generateTopics({ n = 15 } = {}) {
  if (!config.anthropicKey) throw new Error("ANTHROPIC_API_KEY ontbreekt");
  const recent = db.prepare("SELECT title FROM articles WHERE status IN ('published','review') AND created_at >= datetime('now','-14 days') ORDER BY heat DESC, created_at DESC LIMIT 150").all().map((r) => `- ${r.title}`).join("\n");
  const tips = db.prepare("SELECT message FROM tips WHERE created_at >= datetime('now','-30 days') ORDER BY created_at DESC LIMIT 30").all().map((r) => `- ${String(r.message).slice(0, 200)}`).join("\n");
  const existing = db.prepare("SELECT title FROM research_topics ORDER BY id DESC LIMIT 80").all().map((r) => `- ${r.title}`).join("\n");
  const res = await ai().beta.messages.parse({
    model: config.model, max_tokens: 16000,
    output_config: { effort: "medium", format: betaZodOutputFormat(TopicList) },
    system: `Je bent chef onderzoek bij ${config.siteName}, een Nederlandse nieuwssite voor jongeren (15-25) die landelijk bekend wil worden met eigen onderzoek. Bedenk onderzoeken die echt nieuws opleveren: misstanden, grote verschillen tussen gemeenten, beloften die niet worden nagekomen, geld dat verkeerd terechtkomt, wachttijden, veiligheid, kansenongelijkheid. Liefst onderwerpen waar je met open data (CBS, Rijksoverheid, gemeenten, Rechtspraak) of een Woo-verzoek harde cijfers kunt krijgen, en die voor elke gemeente of regio iets opleveren (dan kan elke plaatspagina het lokale resultaat tonen). Geen onderwerpen over individuele privépersonen. Geen herhaling van bestaande onderwerpen.`,
    messages: [{ role: "user", content: `Recent nieuws op de site:\n${recent || "-"}\n\nTips van lezers:\n${tips || "-"}\n\nBestaande onderwerpen (niet herhalen):\n${existing || "-"}\n\nBedenk ${n} onderzoeksonderwerpen en geef ze eerlijke scores.` }],
  });
  const list = res.parsed_output?.topics || [];
  const ins = db.prepare("INSERT INTO research_topics (title, why, approach, plan, woo_org, woo_docs, impact, feasible, youth, score) VALUES (?,?,?,?,?,?,?,?,?,?)");
  for (const t of list) ins.run(t.title, t.why, t.approach, t.plan, t.woo_org || null, t.woo_docs || null, t.impact, t.feasible, t.youth, t.impact * 2 + t.youth * 2 + t.feasible);
  return list.length;
}

// ---------- 2. Gereedschap voor het AI-onderzoek ----------
let catalog = { at: 0, list: [] };
async function cbsCatalog() {
  if (Date.now() - catalog.at < 24 * 3600_000 && catalog.list.length) return catalog.list;
  const r = await fetch("https://opendata.cbs.nl/ODataCatalog/Tables?$format=json", { headers: UA(), signal: AbortSignal.timeout(120_000) });
  const j = await r.json();
  catalog = { at: Date.now(), list: (j.value || []).map((t) => ({ id: t.Identifier, title: t.Title, period: t.Period, summary: String(t.ShortDescription || t.Summary || "").slice(0, 200) })) };
  return catalog.list;
}
const clip = (s, n = 12000) => (s.length > n ? s.slice(0, n) + "\n…(ingekort)" : s);
const CBS = "https://datasets.cbs.nl/odata/v1/CBS";

const tools = (onSave) => [
  betaZodTool({
    name: "cbs_tabellen_zoeken",
    description: "Zoekt in de 6000 tabellen van het CBS (open data) op trefwoorden in de titel. Geeft tabel-id, titel en periode.",
    inputSchema: z.object({ trefwoorden: z.string().describe("bv. 'jongeren huurwoning' of 'jeugdzorg gemeente'") }),
    run: async ({ trefwoorden }) => {
      const words = trefwoorden.toLowerCase().split(/\s+/).filter((w) => w.length >= 3);
      const hits = (await cbsCatalog()).filter((t) => words.every((w) => `${t.title} ${t.summary}`.toLowerCase().includes(w))).slice(0, 25);
      return hits.length ? hits.map((t) => `${t.id} | ${t.title} | ${t.period}`).join("\n") : "Niets gevonden; probeer minder of andere woorden.";
    },
  }),
  betaZodTool({
    name: "cbs_tabel_uitleg",
    description: "Laat zien welke cijfers (Measure-codes) en indelingen (bv. regio, leeftijd, perioden) een CBS-tabel heeft, met hun codes. Gebruik dit voordat je gegevens opvraagt.",
    inputSchema: z.object({ tabel_id: z.string() }),
    run: async ({ tabel_id }) => {
      const out = [];
      const dims = await (await fetch(`${CBS}/${tabel_id}/Dimensions`, { headers: UA() })).json().catch(() => null);
      const measures = await (await fetch(`${CBS}/${tabel_id}/MeasureCodes`, { headers: UA() })).json().catch(() => null);
      out.push("CIJFERS (Measure):", ...(measures?.value || []).slice(0, 60).map((m) => `${m.Identifier} = ${m.Title}${m.Unit ? ` (${m.Unit})` : ""}`));
      for (const d of (dims?.value || []).slice(0, 8)) {
        const codes = await (await fetch(`${CBS}/${tabel_id}/${d.Identifier}Codes?$top=60`, { headers: UA() })).json().catch(() => null);
        out.push(`\nINDELING ${d.Identifier} (${d.Title}):`, ...(codes?.value || []).map((c) => `${c.Identifier} = ${c.Title}`));
      }
      return clip(out.join("\n"));
    },
  }),
  betaZodTool({
    name: "cbs_gegevens",
    description: "Haalt cijfers op uit een CBS-tabel. Gebruik een OData-filter met de codes uit cbs_tabel_uitleg, bv. \"Measure eq 'M001234' and Perioden eq '2025JJ00' and startswith(RegioS,'GM')\". Max 500 rijen.",
    inputSchema: z.object({ tabel_id: z.string(), filter: z.string().describe("OData $filter"), max_rijen: z.number().int().min(1).max(500).optional() }),
    run: async ({ tabel_id, filter, max_rijen = 200 }) => {
      const url = `${CBS}/${tabel_id}/Observations?$top=${max_rijen}&$filter=${encodeURIComponent(filter)}`;
      const r = await fetch(url, { headers: UA(), signal: AbortSignal.timeout(60000) });
      if (!r.ok) return `Fout ${r.status}: ${(await r.text()).slice(0, 300)}`;
      const rows = ((await r.json()).value || []).map(({ Id, ValueAttribute, StringValue, ...rest }) => rest);
      return clip(JSON.stringify(rows));
    },
  }),
  betaZodTool({
    name: "eigen_archief_zoeken",
    description: "Zoekt in ons eigen archief van berichten van politie, OM, rechtbanken, gemeenten, veiligheidsregio's, Tweede Kamer en ministeries (ook berichten die we niet publiceerden). Handig om patronen te vinden en te tellen.",
    inputSchema: z.object({ zoekterm: z.string(), dagen: z.number().int().min(1).max(400).optional() }),
    run: async ({ zoekterm, dagen = 365 }) => {
      const since = new Date(Date.now() - dagen * 86400_000).toISOString();
      const words = zoekterm.split(/\s+/).filter((w) => w.length >= 3).slice(0, 4);
      if (!words.length) return "Geef een zoekterm van minstens 3 letters.";
      const where = words.map(() => "(title LIKE ? OR text LIKE ?)").join(" AND ");
      const args = words.flatMap((w) => [`%${w}%`, `%${w}%`]);
      const n = db.prepare(`SELECT COUNT(*) n FROM source_items WHERE published_at >= ? AND ${where}`).get(since, ...args).n;
      const rows = db.prepare(`SELECT source, org, area, substr(published_at,1,10) d, title, substr(text,1,300) t FROM source_items WHERE published_at >= ? AND ${where} ORDER BY published_at DESC LIMIT 40`).all(since, ...args);
      return clip(`${n} berichten gevonden (laatste ${dagen} dagen). Nieuwste 40:\n` + rows.map((r) => `${r.d} | ${r.org || r.source}${r.area ? ` | ${r.area}` : ""} | ${r.title} | ${r.t.replace(/\s+/g, " ")}`).join("\n"));
    },
  }),
  betaZodTool({
    name: "onderzoek_opslaan",
    description: "Sla het resultaat van het onderzoek op. Roep dit precies één keer aan, aan het eind.",
    inputSchema: z.object({
      gelukt: z.boolean().describe("false als er niet genoeg harde feiten zijn voor een artikel"),
      titel: z.string(), intro: z.string(),
      tekst: z.string().describe("het artikel in eenvoudige markdown, met aan het eind '## Zo hebben we dit onderzocht' (welke data, welke periode, wat we wel en niet weten)"),
      rubriek: z.enum(CATEGORY_KEYS),
      kernbevindingen: z.array(z.string()),
      bronnen: z.array(z.object({ naam: z.string(), url: z.string() })),
      betrouwbaarheid: z.enum(["hoog", "middel", "laag"]),
      woo_nodig: z.boolean(), woo_organisatie: z.string(), woo_documenten: z.string(), woo_reden: z.string(),
    }),
    run: async (input) => { onSave(input); return "Opgeslagen."; },
  }),
  // Officiële websites doorzoeken (geen nieuwssites)
  { type: "web_search_20260209", name: "web_search", max_uses: 8, allowed_domains: ["overheid.nl", "rijksoverheid.nl", "cbs.nl", "rechtspraak.nl", "tweedekamer.nl", "eerstekamer.nl", "rivm.nl", "politie.nl", "om.nl", "nvwa.nl", "onderwijsinspectie.nl", "igj.nl", "duo.nl", "cpb.nl", "scp.nl", "pbl.nl", "rekenkamer.nl", "nationaleombudsman.nl", "kinderombudsman.nl", "acm.nl", "autoriteitpersoonsgegevens.nl", "europa.eu", "vng.nl", "waarstaatjegemeente.nl", "nji.nl", "ggdghor.nl", "knmi.nl", "nibud.nl"] },
];

const RESEARCH_SYSTEM = `Je bent onderzoeksjournalist bij ${config.siteName}, een Nederlandse nieuwssite voor jongeren (15-25). Je doet zelf onderzoek met open data en officiële bronnen, en schrijft daar een onthullend, kloppend artikel over.

Werkwijze:
- Zoek harde cijfers: CBS-tabellen (eerst zoeken, dan uitleg opvragen, dan gegevens), ons eigen archief van officiële berichten, en officiële websites (web_search, alleen overheid en instituten).
- Vergelijk: tussen gemeenten/regio's, tussen jaren, met beloften of normen. Zoek de opvallendste uitschieters. Reken zelf na.
- Schrijf alleen wat je met bronnen kunt onderbouwen. Geen beschuldigingen tegen personen; geen namen van gewone burgers. Een organisatie mag je kritisch beschrijven als de cijfers dat laten zien, maar formuleer precies ("in Almere wachten jongeren gemiddeld 9 jaar, het langst van Flevoland"), niet sensationeel.
- Zeg eerlijk wat je niet weet en wat de beperkingen van de data zijn.
- Is er voor de echte onthulling informatie nodig die niet openbaar is (interne documenten, e-mails, rapporten)? Zet dan woo_nodig op true en beschrijf welke documenten bij welke organisatie.
- Is er niet genoeg voor een artikel, zet gelukt op false (eerlijk is beter dan een zwak stuk).
- Schrijfstijl: kort, helder, je-vorm, voor jongeren. Kop concreet met het belangrijkste cijfer. Eindig met '## Zo hebben we dit onderzocht'.
Sla het resultaat altijd op met onderzoek_opslaan.`;

/** Voert een onderzoek uit naar een onderwerp en maakt een concept-artikel. */
export async function runResearch(topicId, { log = console.log } = {}) {
  if (!config.anthropicKey) throw new Error("ANTHROPIC_API_KEY ontbreekt");
  const t = db.prepare("SELECT * FROM research_topics WHERE id = ?").get(topicId);
  if (!t) throw new Error("onderwerp bestaat niet");
  db.prepare("UPDATE research_topics SET status = 'bezig', claimed_by = COALESCE(claimed_by, 'AI'), claimed_at = COALESCE(claimed_at, ?), updated_at = ? WHERE id = ?").run(new Date().toISOString(), new Date().toISOString(), t.id);
  log(`onderzoek ${t.id}: ${t.title}`);
  let result = null;
  const params = {
    model: config.model, max_tokens: 32000, max_iterations: 30,
    output_config: { effort: "high" },
    system: RESEARCH_SYSTEM,
    tools: tools((r) => { result = r; }),
    messages: [{ role: "user", content: `Onderzoeksvraag: ${t.title}\nWaarom: ${t.why || "-"}\nPlan: ${t.plan || "-"}\n${t.notes ? `Aantekeningen van de redactie: ${t.notes}\n` : ""}\nDoe het onderzoek en sla het resultaat op.` }],
  };
  if (config.useFallbacks) { params.betas = ["server-side-fallback-2026-07-01"]; params.fallbacks = "default"; }
  const final = await ai().beta.messages.toolRunner(params).runUntilDone();
  if (final.stop_reason === "refusal") throw new Error("het model weigerde dit onderzoek");
  if (!result) throw new Error("geen resultaat opgeslagen");
  const now = new Date().toISOString();
  if (!result.gelukt) {
    db.prepare("UPDATE research_topics SET status = ?, notes = trim(COALESCE(notes,'') || char(10) || ?), woo_org = COALESCE(NULLIF(?, ''), woo_org), woo_docs = COALESCE(NULLIF(?, ''), woo_docs), updated_at = ? WHERE id = ?")
      .run(result.woo_nodig ? "woo-nodig" : "gestopt", `AI (${now.slice(0, 10)}): niet genoeg harde feiten. ${result.woo_reden || ""}`, result.woo_organisatie, result.woo_documenten, now, t.id);
    return { ok: false, woo: result.woo_nodig };
  }
  // Concept-artikel, met de bronnen onderaan (bij onderzoek horen bronnen: dat maakt het geloofwaardig)
  const { createDraft } = await import("./pipeline.js");
  const body = `${result.tekst.trim()}\n\n## Bronnen\n${result.bronnen.map((b) => `- [${b.naam}](${b.url})`).join("\n")}`;
  const id = createDraft({ title: result.titel, category: result.rubriek, body, dek: result.intro });
  db.prepare("UPDATE articles SET kind = 'onderzoek', status = 'review' WHERE id = ?").run(id);
  const notes = `AI-onderzoek (${now.slice(0, 10)}), betrouwbaarheid: ${result.betrouwbaarheid}.\nKernbevindingen:\n${result.kernbevindingen.map((k) => `- ${k}`).join("\n")}${result.woo_nodig ? `\nWoo nodig: ${result.woo_reden}` : ""}`;
  db.prepare("UPDATE research_topics SET status = ?, article_id = ?, notes = trim(COALESCE(notes,'') || char(10) || ?), woo_org = COALESCE(NULLIF(?, ''), woo_org), woo_docs = COALESCE(NULLIF(?, ''), woo_docs), updated_at = ? WHERE id = ?")
    .run(result.woo_nodig ? "woo-nodig" : "concept", id, notes, result.woo_organisatie, result.woo_documenten, now, t.id);
  return { ok: true, articleId: id, woo: result.woo_nodig };
}

// ---------- 3. Woo-verzoek ----------
export function wooLetter(t, { org = "", contact = "" } = {}) {
  const today = new Date().toLocaleDateString("nl-NL", { timeZone: "Europe/Amsterdam", day: "numeric", month: "long", year: "numeric" });
  const docs = String(t.woo_docs || "").trim() || "[omschrijf welke documenten je wilt ontvangen]";
  return `Aan: ${org || t.woo_org || "[naam bestuursorgaan]"}
Betreft: Verzoek op grond van de Wet open overheid (Woo)

${today}

Geacht bestuur,

Op grond van de Wet open overheid (Woo) verzoek ik u om openbaarmaking van de volgende documenten:

${docs}

Het gaat om documenten over de periode [periode, bijvoorbeeld 1 januari 2024 tot en met heden]. Onder documenten versta ik alle stukken die onder de definitie van artikel 2.1 Woo vallen, waaronder notities, rapporten, e-mails, chat- en sms-berichten, verslagen en interne memo's.

Ik verzoek u de documenten digitaal te verstrekken. Mocht u een deel van de documenten (gedeeltelijk) niet openbaar willen maken, dan verzoek ik u de overige documenten wel te verstrekken en per weigering aan te geven op welke grond u zich beroept. Ik ben graag bereid het verzoek te verduidelijken of af te bakenen; neem in dat geval contact met mij op.

Ik verzoek u de ontvangst van dit verzoek te bevestigen en binnen de wettelijke termijn van vier weken te beslissen (artikel 4.4 Woo).

Met vriendelijke groet,

[naam redacteur]
Redactie ${config.siteName}
${contact || config.contactEmail || "[e-mailadres]"}
${config.siteUrl}
`;
}

export function reminderLetter(t) {
  return `Aan: ${t.woo_org || "[naam bestuursorgaan]"}
Betreft: Ingebrekestelling Woo-verzoek van ${t.woo_sent_at ? new Date(t.woo_sent_at).toLocaleDateString("nl-NL") : "[datum]"}

Geacht bestuur,

Op ${t.woo_sent_at ? new Date(t.woo_sent_at).toLocaleDateString("nl-NL") : "[datum]"} heb ik een verzoek op grond van de Wet open overheid ingediend over: ${t.title}.
De wettelijke beslistermijn is inmiddels verstreken. Hierbij stel ik u in gebreke en verzoek ik u alsnog binnen twee weken te beslissen. Blijft een besluit uit, dan kan ik beroep instellen bij de rechtbank wegens niet tijdig beslissen.

Met vriendelijke groet,

[naam redacteur]
Redactie ${config.siteName}
${config.contactEmail || "[e-mailadres]"}
`;
}

/** Waar dien je een Woo-verzoek in bij deze organisatie? (uit het overheidsregister, als we die kennen) */
export function wooUrlFor(org) {
  if (!org) return null;
  try { return db.prepare("SELECT woo_url FROM gov_feeds WHERE org LIKE ? AND woo_url IS NOT NULL LIMIT 1").get(`%${String(org).replace(/^(gemeente|provincie)\s+/i, "")}%`)?.woo_url || null; } catch { return null; }
}

// ---------- 4. Dagelijks: één AI-onderzoek en Woo-termijnen bewaken ----------
export async function dailyResearch({ log = console.log, notify = async () => {} } = {}) {
  const perDay = Number(process.env.ONDERZOEK_PER_DAG ?? 1);
  if (!config.anthropicKey || perDay <= 0) return;
  const today = new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Amsterdam" });
  const hour = Number(new Date().toLocaleString("en-GB", { timeZone: "Europe/Amsterdam", hour: "2-digit", hourCycle: "h23" }));
  if (hour < 6 || getSetting("research_day") === today) return;
  setSetting("research_day", today);
  // Genoeg ideeën? Anders eerst nieuwe bedenken
  const open = db.prepare("SELECT COUNT(*) n FROM research_topics WHERE status = 'idee' AND approach IN ('data','beide')").get().n;
  if (open < 3) { const n = await generateTopics().catch((e) => { log(`onderwerpen bedenken mislukt: ${e.message}`); return 0; }); log(`onderzoek: ${n} nieuwe onderwerpen bedacht`); }
  const picks = db.prepare("SELECT * FROM research_topics WHERE status = 'idee' AND claimed_by IS NULL AND approach IN ('data','beide') ORDER BY score DESC LIMIT ?").all(perDay);
  for (const t of picks) {
    try {
      const r = await runResearch(t.id, { log });
      await notify(r.ok
        ? { title: "🔎 AI-onderzoek klaar om te checken", message: `${t.title}${r.woo ? "\nVoor de volgende stap is een Woo-verzoek nodig." : ""}`, click: `${config.siteUrl}/redactie/artikel/${r.articleId}` }
        : { title: r.woo ? "🔎 Onderzoek: Woo-verzoek nodig" : "🔎 Onderzoek gestopt", message: t.title, click: `${config.siteUrl}/redactie/onderzoek#t${t.id}` });
    } catch (e) {
      log(`onderzoek ${t.id} mislukt: ${e.message}`);
      db.prepare("UPDATE research_topics SET status = 'idee', claimed_by = NULL, claimed_at = NULL WHERE id = ? AND claimed_by = 'AI'").run(t.id);
    }
  }
}

export async function checkWooDeadlines({ notify = async () => {} } = {}) {
  const late = db.prepare("SELECT * FROM research_topics WHERE status = 'woo-verstuurd' AND woo_deadline IS NOT NULL AND woo_deadline < ? AND woo_reminded = 0").all(new Date().toISOString());
  for (const t of late) {
    db.prepare("UPDATE research_topics SET woo_reminded = 1 WHERE id = ?").run(t.id);
    await notify({ title: "⏰ Woo-termijn verlopen", message: `${t.title}${t.claimed_by ? ` (${t.claimed_by})` : ""}\nTijd voor een ingebrekestelling: die staat klaar in de redactie.`, click: `${config.siteUrl}/redactie/onderzoek/${t.id}` });
  }
}
export const researchTools = tools; // voor tests
