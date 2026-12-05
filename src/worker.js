// Draait continu op de achtergrond.
//  - Snelle bronnen (FAST_SOURCES: politie, OM, KNMI, Rijksoverheid) elke FAST_INTERVAL_MIN minuten checken
//  - Overige bronnen elke FETCH_INTERVAL_MIN minuten
//  - Verse berichten meteen schrijven; de rest netjes over de dag verspreiden
//   npm run worker        → blijft draaien
//   npm run worker:once   → één ronde (handig om te testen)
import { config } from "./config.js";
import { getSetting, setSetting } from "./db.js";
import { tick, ingest, processDue, activeSources, isFast } from "./pipeline.js";
import { scan as radarScan, cleanupRadar } from "./radar.js";
import { autoWriteBigStories } from "./radar-write.js";
import { scanP2000, cleanupP2000 } from "./p2000.js";
import { onSevereIncident, onIncidentUpdate } from "./breaking.js";
import { scanNdw } from "./ndw.js";
let lastNdw = 0;
import { dailyResearch, checkWooDeadlines } from "./research.js";
import { notifyRedactie } from "./notify.js";
let lastResearchCheck = 0;

const RADAR_EVERY = Math.max(1, Number(process.env.RADAR_INTERVAL_MIN) || 2) * 60_000;
const P2000_EVERY = 60_000;
let lastRadar = 0, lastP2000 = 0;

const once = process.argv.includes("--once");
let stopping = false;
process.on("SIGTERM", () => { stopping = true; });
process.on("SIGINT", () => { stopping = true; });

const lastFetch = new Map();
let lastSpread = 0;

async function cycle() {
  const now = Date.now();
  const forced = getSetting("run_now") === "1";
  if (forced) setSetting("run_now", "0");
  const due = activeSources().filter((name) => {
    const every = (isFast(name) ? config.fastIntervalMin : config.intervalMin) * 60_000;
    return forced || now - (lastFetch.get(name) || 0) >= every;
  });
  if (due.length) {
    for (const n of due) lastFetch.set(n, now);
    await ingest(due);
  }
  // P2000: ernstige alarmeringen hebben altijd voorrang (melding + meteen een kort breaking-bericht)
  if (process.env.P2000 !== "uit" && process.env.P2000_FEED && now - lastP2000 >= P2000_EVERY) {
    lastP2000 = now;
    scanP2000({ log: (m) => console.log(m), onSevere: onSevereIncident, onUpdate: onIncidentUpdate }).then(() => cleanupP2000()).catch((e) => console.error("P2000:", e.message));
  }
  // Verkeersongelukken (NDW): elke 3 minuten
  if (process.env.NDW !== "uit" && now - lastNdw >= 3 * 60_000) {
    lastNdw = now;
    scanNdw({ log: (m) => console.log(m), onSevere: onSevereIncident }).catch((e) => console.error("NDW:", e.message));
  }
  // Onderzoek: elke ochtend één AI-onderzoek (concept), en verlopen Woo-termijnen melden
  if (now - lastResearchCheck >= 10 * 60_000) {
    lastResearchCheck = now;
    dailyResearch({ log: (m) => console.log(m), notify: notifyRedactie }).catch((e) => console.error("onderzoek:", e.message));
    checkWooDeadlines({ notify: notifyRedactie }).catch((e) => console.error("Woo-termijnen:", e.message));
  }
  // Nieuwsradar: wat publiceren andere nieuwssites? (los van de rest, zodat een trage site niets ophoudt)
  if (process.env.RADAR !== "uit" && now - lastRadar >= RADAR_EVERY) {
    lastRadar = now;
    radarScan({ log: (m) => console.log(m) })
      .then(() => cleanupRadar())
      .then(() => autoWriteBigStories({ log: (m) => console.log(m) }))
      .catch((e) => console.error("radar:", e.message));
  }
  const spread = forced || now - lastSpread >= config.spreadEveryMin * 60_000;
  if (spread) lastSpread = now;
  await processDue({ spread });
}

async function loop() {
  console.log(`JongVandaag-worker gestart. Snel (${config.fastSources.join(", ")}): elke ${config.fastIntervalMin} min. Overig: elke ${config.intervalMin} min.`);
  console.log(`Modus: ${config.publishMode}, model: ${config.model}${config.aiSpeed === "fast" ? " (fast mode)" : ""}, ${config.concurrency} tegelijk.`);
  if (once) { await tick(); return; }
  while (!stopping) {
    try { await cycle(); } catch (e) { console.error("ronde mislukt:", e.message); }
    // Elke 20 seconden kijken of er iets te doen is
    for (let i = 0; i < 20 && !stopping; i++) await new Promise((r) => setTimeout(r, 1000));
  }
  console.log("worker gestopt");
}

loop();
