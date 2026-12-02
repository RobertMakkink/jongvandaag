// Archief vullen met nieuws van eerder dit jaar.
//
//   npm run archief -- --van 2026-01-01
//
// Opties:
//   --van JJJJ-MM-DD      begindatum (verplicht)
//   --tot JJJJ-MM-DD      einddatum (standaard: twee dagen geleden; daarna doet de nieuwsmachine het)
//   --budget 45           maximaal uit te geven bedrag (in dollars, ongeveer euro's), standaard 45
//   --model claude-haiku-5-5   AI-model voor het archief (standaard Haiku: goedkoop)
//   --zonder-fotos        geen foto's zoeken (sneller; dan gekleurde covers)
//   --bronnen politie,om  alleen deze bronnen
//   --alleen-ophalen      alleen berichten ophalen, nog niet schrijven
//   --alleen-schrijven    alleen de al opgehaalde berichten schrijven
//
// Opnieuw starten kan altijd: wat al gedaan is, wordt overgeslagen, en het budget telt door.
import { ingestArchive, processArchive } from "../src/archive.js";

const args = process.argv.slice(2);
const opt = (name, dflt = null) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : dflt; };
const flag = (name) => args.includes(`--${name}`);

const from = opt("van");
if (!from || !/^\d{4}-\d{2}-\d{2}$/.test(from)) {
  console.error("Gebruik: npm run archief -- --van 2026-01-01 [--tot 2026-11-29] [--budget 45] [--fotos]");
  process.exit(1);
}
const to = opt("tot", new Date(Date.now() - 2 * 86400_000).toISOString().slice(0, 10));
const budget = Number(opt("budget", "45"));
const model = opt("model", "claude-haiku-5-5");
const sources = opt("bronnen") ? opt("bronnen").split(",").map((s) => s.trim()) : null;

console.log(`Archief ${from} t/m ${to}, model ${model}, budget ${budget}${flag("zonder-fotos") ? ", zonder foto's" : ", met foto's"}`);
if (!flag("alleen-schrijven")) await ingestArchive({ from, to, sources });
if (!flag("alleen-ophalen")) await processArchive({ model, budget, photos: !flag("zonder-fotos") });
