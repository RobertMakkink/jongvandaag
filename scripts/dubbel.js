// Ruimt dubbele artikelen op die nog niet online staan (te keuren of concept).
// Een artikel is dubbel als er al een eerder artikel over precies hetzelfde voorval is (controle met AI).
//   npm run dubbel            → laat zien wat dubbel is (verandert niets)
//   npm run dubbel -- --weg   → dubbele artikelen afwijzen
import { db } from "../src/db.js";
import { findDuplicate } from "../src/dedupe.js";

const doIt = process.argv.includes("--weg");
const rows = db.prepare("SELECT * FROM articles WHERE status = 'review' AND created_at >= datetime('now','-7 days') ORDER BY created_at ASC").all();
console.log(`${rows.length} artikelen te keuren nagekeken op dubbel...`);
let n = 0;
for (const a of rows) {
  const dup = await findDuplicate({ title: a.title, text: `${a.dek} ${a.body}` }, { excludeId: a.id });
  if (!dup || dup.created_at > a.created_at && dup.status !== "published") continue; // houd het oudste (of het online-artikel)
  n++;
  console.log(`dubbel: [${a.id}] ${a.title}\n   zelfde als [${dup.id}] ${dup.title}`);
  if (doIt) db.prepare("UPDATE articles SET status = 'rejected', reviewed_by = 'dubbelcheck', updated_at = ? WHERE id = ?").run(new Date().toISOString(), a.id);
}
console.log(n ? (doIt ? `${n} dubbele artikelen afgewezen.` : `${n} dubbel. Afwijzen: npm run dubbel -- --weg`) : "Geen dubbele artikelen gevonden.");
