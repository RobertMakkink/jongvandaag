// Draait continu op de achtergrond.
//  - Snelle bronnen (FAST_SOURCES: politie, OM, KNMI, Rijksoverheid) elke FAST_INTERVAL_MIN minuten checken
//  - Overige bronnen elke FETCH_INTERVAL_MIN minuten
//  - Verse berichten meteen schrijven; de rest netjes over de dag verspreiden
//   npm run worker        → blijft draaien
//   npm run worker:once   → één ronde (handig om te testen)
import { config } from "./config.js";
import { getSetting, setSetting } from "./db.js";
import { tick, ingest, processDue, activeSources, isFast } from "./pipeline.js";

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
