// Zoekt van alle gemeenten, provincies, veiligheidsregio's en GGD'en de nieuwsfeed, en controleert of overnemen mag.
//   npm run overheidsfeeds                 → alles (duurt ongeveer 10-20 minuten)
//   npm run overheidsfeeds -- almere       → alleen organisaties met "almere" in de naam (of: gemeente, provincie, ...)
// Daarna haalt de worker hun nieuws vanzelf op (bron "overheid"). Opnieuw draaien kan altijd.
import { discoverAll } from "../src/sources/overheid.js";
import { db } from "../src/db.js";

const only = process.argv[2] || null;
const summary = await discoverAll({ only });
console.log("\nResultaat (soort, licentie, aantal, met feed):");
for (const r of summary) console.log(`  ${r.kind.padEnd(16)} ${String(r.license || "geen feed").padEnd(16)} ${String(r.n).padStart(4)} organisaties, ${r.feeds} met nieuwsfeed`);
const usable = db.prepare("SELECT COUNT(*) n FROM gov_feeds WHERE feed_url IS NOT NULL AND license IN ('vrij','bron','geen-voorbehoud')").get().n;
console.log(`\n${usable} nieuwsfeeds worden gebruikt. Overgeslagen wegens voorbehoud: ${db.prepare("SELECT COUNT(*) n FROM gov_feeds WHERE license = 'voorbehoud'").get().n}.`);
