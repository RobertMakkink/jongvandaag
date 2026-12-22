// AI-verbruik bijhouden: per dag, per onderdeel en per model (tokens, zoekopdrachten, geschatte kosten).
// Zo zie je in Statistieken precies waar het geld heen gaat.
import { db } from "./db.js";
import { notifyRedactie } from "./notify.js";

// Dollar per miljoen tokens: invoer, uitvoer en (waar bekend) cache lezen. Anders: cache lezen = 0,1x invoer.
// Cache schrijven = 1,25x invoer.
export const PRICES = {
  "claude-haiku-5-5": [0.1, 0.5],
  "claude-sonnet-5-5": [2, 10, 0.1],
  "claude-sonnet-5": [2, 10],
  "claude-opus-5-5": [4, 20, 0.2],
  "claude-opus-5": [5, 25],
  "claude-opus-4-8": [5, 25],
};
const SEARCH_USD = 0.01; // web_search: $10 per 1000 zoekopdrachten

db.exec(`CREATE TABLE IF NOT EXISTS ai_usage (
  day TEXT NOT NULL, part TEXT NOT NULL, model TEXT NOT NULL,
  calls INTEGER NOT NULL DEFAULT 0, input INTEGER NOT NULL DEFAULT 0, cache_write INTEGER NOT NULL DEFAULT 0,
  cache_read INTEGER NOT NULL DEFAULT 0, output INTEGER NOT NULL DEFAULT 0, searches INTEGER NOT NULL DEFAULT 0,
  usd REAL NOT NULL DEFAULT 0, PRIMARY KEY (day, part, model))`);

const dayFmt = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Amsterdam", year: "numeric", month: "2-digit", day: "2-digit" });
const today = (d = new Date()) => dayFmt.format(d);

/** Kosten in dollars van één antwoord. */
export function costOf(model, u) {
  if (!u) return 0;
  const [pin, pout, pread = pin * 0.1] = PRICES[model] || PRICES["claude-opus-5-5"];
  const input = (u.input_tokens || 0) + 1.25 * (u.cache_creation_input_tokens || 0);
  const searches = u.server_tool_use?.web_search_requests || 0;
  return (input * pin + (u.cache_read_input_tokens || 0) * pread + (u.output_tokens || 0) * pout) / 1e6 + searches * SEARCH_USD;
}

const upsert = db.prepare(`INSERT INTO ai_usage (day, part, model, calls, input, cache_write, cache_read, output, searches, usd)
  VALUES (?,?,?,1,?,?,?,?,?,?)
  ON CONFLICT(day, part, model) DO UPDATE SET calls = calls + 1, input = input + excluded.input, cache_write = cache_write + excluded.cache_write,
    cache_read = cache_read + excluded.cache_read, output = output + excluded.output, searches = searches + excluded.searches, usd = usd + excluded.usd`);

/**
 * Telt één API-antwoord mee. Gaat nooit fout (tellen mag het schrijven niet ophouden).
 * @param {string} part  onderdeel, bv. "schrijven", "voorfilter", "radar-zoeken"
 * @param {{model?:string, usage?:object}} res  het antwoord van de API
 */
export function trackUsage(part, res, fallbackModel = "") {
  try {
    const u = res?.usage;
    if (!u) return;
    const model = res.model || fallbackModel || "onbekend";
    upsert.run(today(), part, model, u.input_tokens || 0, u.cache_creation_input_tokens || 0, u.cache_read_input_tokens || 0,
      u.output_tokens || 0, u.server_tool_use?.web_search_requests || 0, costOf(model, u));
    checkMaandMelding();
  } catch { /* tellen is bijzaak */ }
}

/** Overzicht voor Statistieken: vandaag, gisteren, 7 en 30 dagen, en per onderdeel. */
export function usageOverview() {
  const d0 = today(), d1 = today(new Date(Date.now() - 86400_000));
  const d7 = today(new Date(Date.now() - 6 * 86400_000)), d30 = today(new Date(Date.now() - 29 * 86400_000));
  const sum = (from, to = d0) => db.prepare(`SELECT COALESCE(SUM(usd),0) usd, COALESCE(SUM(calls),0) calls, COALESCE(SUM(input + cache_write + cache_read),0) tin,
    COALESCE(SUM(output),0) tout, COALESCE(SUM(searches),0) searches FROM ai_usage WHERE day >= ? AND day <= ?`).get(from, to);
  const parts = (from) => db.prepare(`SELECT part, model, SUM(calls) calls, SUM(input) input, SUM(cache_write) cache_write, SUM(cache_read) cache_read,
    SUM(output) output, SUM(searches) searches, SUM(usd) usd FROM ai_usage WHERE day >= ? GROUP BY part, model ORDER BY usd DESC`).all(from);
  const days = db.prepare("SELECT day, SUM(usd) usd FROM ai_usage WHERE day >= ? GROUP BY day ORDER BY day").all(d30);
  return { today: sum(d0), yesterday: sum(d1, d1), week: sum(d7), month: sum(d30), partsToday: parts(d0), partsWeek: parts(d7), days, budget: DAY_BUDGET_USD, budgetState: budgetState() };
}

// ---------- Budget ----------
// We rekenen voorzichtig met 1 dollar = 1 euro: de dollar is minder waard dan de euro, dus de echte rekening
// blijft er altijd iets onder.
//
// Maandgrens: AI_MAANDBUDGET in euro (standaard 50). Dit is een harde grens per kalendermaand (Nederlandse tijd)
// voor alles wat AI gebruikt: artikelen, radar, foto's, voorfilter, dubbel-check, archief en de knoppen van de redactie.
// Er blijft een kleine marge over voor aanvragen die op dat moment nog bezig zijn, zodat ook die er niet overheen gaan.
// Een maandgrens uitzetten kan niet: 0 of een ongeldig getal wordt gewoon 50.
const maandEnv = String(process.env.AI_MAANDBUDGET ?? "").trim();
const maandRaw = maandEnv === "" ? 50 : Number(maandEnv.replace(",", "."));
export const MONTH_BUDGET_USD = Number.isFinite(maandRaw) && maandRaw > 0 ? maandRaw : 50;
const MARGE_USD = Math.min(1.5, MONTH_BUDGET_USD * 0.05);

// Dagbudget: AI_DAGBUDGET in euro (standaard 2, 0 = alleen de maandgrens). Daarnaast wordt wat er deze maand
// nog over is eerlijk verdeeld over de dagen die nog komen, zodat het geld niet halverwege de maand op is.
const budgetEnv = String(process.env.AI_DAGBUDGET ?? "").trim();
const budgetRaw = budgetEnv === "" ? 2 : Number(budgetEnv.replace(",", "."));
export const DAY_BUDGET_USD = Number.isFinite(budgetRaw) && budgetRaw > 0 ? budgetRaw : 0;

const som = (van, tot) => { try { return db.prepare("SELECT COALESCE(SUM(usd),0) usd FROM ai_usage WHERE day >= ? AND day <= ?").get(van, tot).usd; } catch { return 0; } };

/** Wat de AI vandaag al heeft gekost (dollars). */
export function spentToday() { const d = today(); return som(d, d); }

/** Stand van het budget: uitgegeven vandaag en deze maand, en wat er vandaag mag. */
export function budgetState(now = new Date()) {
  const d = today(now), maandStart = `${d.slice(0, 7)}-01`;
  const [y, m] = d.split("-").map(Number);
  const dagenInMaand = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const dagenOver = dagenInMaand - Number(d.slice(8)) + 1; // vandaag telt mee
  const vandaag = som(d, d), maand = som(maandStart, d);
  const eerder = maand - vandaag;
  const verdeeld = Math.max(0, MONTH_BUDGET_USD - MARGE_USD - eerder) / dagenOver;
  const dagLimiet = DAY_BUDGET_USD > 0 ? Math.min(DAY_BUDGET_USD, verdeeld) : verdeeld;
  return { vandaag, maand, dagLimiet, maandBudget: MONTH_BUDGET_USD, maandGrens: MONTH_BUDGET_USD - MARGE_USD, dagenOver };
}

/**
 * Is (een deel van) het budget op? share = welk deel van het dagbudget dit onderdeel mag gebruiken:
 *  - 1    alles (handmatige acties van de redactie, P2000-breaking, voorfilter, dubbel-check, foto)
 *  - 0.9  gewone artikelen (houdt 10% vrij voor breaking nieuws en de redactie)
 *  - 0.5  radar: zelf officiële bronnen zoeken (zoekopdrachten kosten 1 cent per stuk)
 * De maandgrens geldt altijd voor alles.
 */
export function overBudget(share = 1) {
  const b = budgetState();
  if (b.maand >= b.maandGrens) return true;
  return b.vandaag >= b.dagLimiet * share;
}
export const BUDGET_MSG = `AI-budget voor vandaag is op (maximaal €${MONTH_BUDGET_USD.toLocaleString("nl-NL")} per maand); het gaat vanzelf verder zodra er weer budget is`;

// Eén keer per maand een melding als 80% van het maandbudget op is, en als het helemaal op is
const meldingen = [[0.8, "80% van het AI-maandbudget is gebruikt"], [1, "AI-maandbudget is op"]];
function checkMaandMelding() {
  const b = budgetState();
  const maand = today().slice(0, 7);
  for (const [deel, titel] of meldingen) {
    const grens = deel === 1 ? b.maandGrens : MONTH_BUDGET_USD * deel;
    if (b.maand < grens) continue;
    const key = `ai_maand_melding_${deel}`;
    if (db.prepare("SELECT value FROM settings WHERE key = ?").get(key)?.value === maand) continue;
    db.prepare("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(key, maand);
    notifyRedactie({ title: titel, message: `Deze maand is er ongeveer €${b.maand.toFixed(2).replace(".", ",")} van de €${MONTH_BUDGET_USD} aan AI uitgegeven.${deel === 1 ? " Tot het einde van de maand maakt de AI niets meer; de bronberichten blijven in de rij staan." : " De AI gaat rustiger aan, zodat het budget de hele maand meegaat."}` }).catch(() => {});
  }
}
