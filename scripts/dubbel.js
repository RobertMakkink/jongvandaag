// Ruimt dubbele artikelen op (bv. politie én OM over dezelfde aanhouding).
// Een artikel is dubbel als er al een eerder artikel over precies hetzelfde voorval is (controle met AI).
// Het oudste artikel blijft staan; het latere wordt afgewezen (staat dan niet meer op de site).
//   npm run dubbel                    → laat zien wat dubbel is in de wachtrij (verandert niets)
//   npm run dubbel -- --weg           → dubbele artikelen in de wachtrij afwijzen
//   npm run dubbel -- --online        → laat ook dubbele artikelen zien die al online staan (laatste 14 dagen)
//   npm run dubbel -- --online --weg  → en haal die offline
import { db } from "../src/db.js";
import { findDuplicate } from "../src/dedupe.js";

const doIt = process.argv.includes("--weg");
const online = process.argv.includes("--online");
const rows = db.prepare(`SELECT * FROM articles WHERE ${online ? "status IN ('review','published') AND archive = 0" : "status = 'review'"}
  AND created_at >= datetime('now','-14 days') ORDER BY created_at ASC`).all();
console.log(`${rows.length} artikelen nagekeken op dubbel...`);
const removed = new Set();
let n = 0;
for (const a of rows) {
  if (removed.has(a.id)) continue;
  const dup = await findDuplicate({ title: a.title, text: `${a.dek} ${a.body}` }, { excludeId: a.id });
  if (!dup || removed.has(dup.id) || dup.created_at > a.created_at) continue; // houd het oudste
  n++;
  removed.add(a.id);
  console.log(`dubbel: [${a.id}${a.status === "published" ? ", online" : ""}] ${a.title}\n   zelfde als [${dup.id}] ${dup.title}`);
  if (doIt) db.prepare("UPDATE articles SET status = 'rejected', reviewed_by = 'dubbelcheck', updated_at = ? WHERE id = ?").run(new Date().toISOString(), a.id);
}
console.log(n ? (doIt ? `${n} dubbele artikelen weggehaald.` : `${n} dubbel. Weghalen: npm run dubbel -- ${online ? "--online " : ""}--weg`) : "Geen dubbele artikelen gevonden.");
