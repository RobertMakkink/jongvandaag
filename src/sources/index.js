// Alle nieuwsbronnen. Alleen bronnen met een vrije licentie (CC0), zodat herschrijven en publiceren
// zonder bronvermelding mag. Elke bron is gecontroleerd op de copyrightpagina van de site zelf.
//
// Aan/uit zetten: SOURCES in .env (namen met komma's), of "alles" voor alle bronnen.
// Een nieuwe bron toevoegen? Staat de site op het Rijksoverheid-platform (dezelfde opmaak als
// rijksoverheid.nl) én staat er CC0 op /copyright, voeg dan één regel toe aan RIJKS hieronder.
import * as politie from "./politie.js";
import * as rijksoverheid from "./rijksoverheid.js";
import * as knmi from "./knmi.js";
import { rijksSource } from "./rijksplatform.js";

export const RIJKS = [
  // sleutel, website, naam (alleen intern zichtbaar)
  ["om", "www.om.nl", "Openbaar Ministerie"],
  ["cvte", "www.cvte.nl", "College voor Toetsen en Examens"],
  ["onderwijsinspectie", "www.onderwijsinspectie.nl", "Inspectie van het Onderwijs"],
  ["arbeidsinspectie", "www.nlarbeidsinspectie.nl", "Nederlandse Arbeidsinspectie"],
  ["ilt", "www.ilent.nl", "Inspectie Leefomgeving en Transport"],
  ["rdi", "www.rdi.nl", "Rijksinspectie Digitale Infrastructuur"],
  ["nvwa", "www.nvwa.nl", "NVWA"],
  ["igj", "www.igj.nl", "Inspectie Gezondheidszorg en Jeugd"],
  ["zorginstituut", "www.zorginstituutnederland.nl", "Zorginstituut Nederland"],
  ["nctv", "www.nctv.nl", "NCTV"],
  ["sodm", "www.sodm.nl", "Staatstoezicht op de Mijnen"],
  ["dji", "www.dji.nl", "Dienst Justitiële Inrichtingen"],
  ["inspectie-jenv", "www.inspectie-jenv.nl", "Inspectie Justitie en Veiligheid"],
  ["koninklijkhuis", "www.koninklijkhuis.nl", "Koninklijk Huis"],
];

export const SOURCES = { politie, rijksoverheid, knmi };
for (const [key, host, label] of RIJKS) SOURCES[key] = rijksSource({ key, host, label });

export const SOURCE_LABELS = Object.fromEntries([
  ["politie", "Politie"], ["rijksoverheid", "Rijksoverheid"], ["knmi", "KNMI"], ["demo", "Demo"], ["p2000", "Alarmering hulpdiensten (P2000)"],
  ...RIJKS.map(([k, , l]) => [k, l]),
]);

export const ALL_SOURCES = Object.keys(SOURCES);

/** Alle websites op het Rijksoverheid-platform (voor het archief via hun sitemap). */
export const RIJKS_HOSTS = [["rijksoverheid", "www.rijksoverheid.nl"], ...RIJKS.map(([k, h]) => [k, h])];
