// Controleert of alles goed is ingesteld:  npm run check   (of: docker compose run --rm web npm run check)
import Anthropic from "@anthropic-ai/sdk";
import { config } from "../src/config.js";
import { SOURCES } from "../src/sources/index.js";
import { activeSources } from "../src/pipeline.js";
import { places } from "../src/places.js";
import { db } from "../src/db.js";

const ok = (m) => console.log(`  ✅ ${m}`);
const bad = (m) => console.log(`  ❌ ${m}`);
const warn = (m) => console.log(`  ⚠️  ${m}`);

console.log("\nJongVandaag controle\n");
const [maj, min] = process.versions.node.split(".").map(Number);
maj > 22 || (maj === 22 && min >= 13) ? ok(`Node ${process.versions.node}`) : bad(`Node ${process.versions.node}: minimaal 22.13 nodig`);
ok(`${places.length} plaatspagina's geladen`);
ok(`database: ${config.dbFile} (${db.prepare("SELECT COUNT(*) n FROM articles").get().n} artikelen)`);
config.siteUrl.startsWith("https://") ? ok(`SITE_URL ${config.siteUrl}`) : warn(`SITE_URL is ${config.siteUrl} (zet hier je https-adres)`);
config.adminPassword && config.adminPassword !== "verander-dit-in-een-lang-wachtwoord" && config.adminPassword.length >= 12
  ? ok("redactie-wachtwoord ingesteld") : bad("ADMIN_PASSWORD ontbreekt of is te kort (minimaal 12 tekens)");
config.editorName ? ok(`hoofdredacteur: ${config.editorName}`) : warn("EDITOR_NAME leeg: vul de naam van de hoofdredacteur in (komt op /colofon)");
ok(`publiceermodus: ${config.publishMode === "review" ? "redactie keurt goed (geen AI-label)" : "automatisch (met AI-label)"}`);

if (!config.anthropicKey) bad("ANTHROPIC_API_KEY ontbreekt: er worden geen artikelen geschreven");
else {
  try {
    const m = await new Anthropic({ apiKey: config.anthropicKey }).models.retrieve(config.model);
    ok(`Claude API werkt, model ${m.id}`);
  } catch (e) {
    bad(`Claude API: ${e.status || ""} ${e.message}`);
  }
}

for (const [name, key] of [["Pexels", config.pexelsKey], ["Pixabay", config.pixabayKey]]) {
  if (!key) { warn(`${name}: geen sleutel`); continue; }
  try {
    const res = name === "Pexels"
      ? await fetch("https://api.pexels.com/v1/search?query=city&per_page=1", { headers: { Authorization: key } })
      : await fetch(`https://pixabay.com/api/?key=${encodeURIComponent(key)}&q=city&per_page=3`);
    res.ok ? ok(`${name} werkt`) : bad(`${name}: ${res.status}`);
  } catch (e) { bad(`${name}: ${e.message}`); }
}
if (!config.pexelsKey && !config.pixabayKey) warn("geen fotosleutels: artikelen krijgen een gekleurde cover in plaats van een foto");

for (const name of activeSources()) {
  try {
    const items = await SOURCES[name].fetchLatest({ pages: 1, max: 1, isKnown: () => false });
    ok(`bron ${name}: ${items.length} ${name === "knmi" ? "actuele waarschuwingen" : "berichten opgehaald"}`);
  } catch (e) { bad(`bron ${name}: ${e.message}`); }
}
console.log("");
