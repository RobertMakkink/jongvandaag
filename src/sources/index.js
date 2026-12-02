// Alle nieuwsbronnen. Alleen bronnen die hergebruik toestaan: CC0 (politie, Rijksoverheid, KNMI), overheden
// zonder voorbehoud (art. 15b Auteurswet), uitspraken (art. 11), open data, en bronnen die alleen naamsvermelding
// vragen (CBS, EU, RIVM: de schrijver noemt hen dan in de tekst). Zie sources/extra.js en sources/overheid.js.
//
// Aan/uit zetten: SOURCES in .env (namen met komma's), of "alles" voor alle bronnen.
// Een nieuwe bron toevoegen? Staat de site op het Rijksoverheid-platform (dezelfde opmaak als
// rijksoverheid.nl) én staat er CC0 op /copyright, voeg dan één regel toe aan RIJKS hieronder.
import * as politie from "./politie.js";
import * as rijksoverheid from "./rijksoverheid.js";
import * as knmi from "./knmi.js";
import { rijksSource } from "./rijksplatform.js";
import * as overheid from "./overheid.js";
import { cbs, rivm, eu, europarl, rechtspraak, aardbeving, nlalert, ns, tweedekamer } from "./extra.js";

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

export const SOURCES = { politie, rijksoverheid, knmi, overheid, nlalert, aardbeving, ns, rechtspraak, tweedekamer, cbs, rivm, eu, europarl };
for (const [key, host, label] of RIJKS) SOURCES[key] = rijksSource({ key, host, label });

export const SOURCE_LABELS = Object.fromEntries([
  ["politie", "Politie"], ["rijksoverheid", "Rijksoverheid"], ["knmi", "KNMI"], ["demo", "Demo"], ["p2000", "Alarmering hulpdiensten (P2000)"], ["redactie", "Eigen redactie"], ["radar", "Officiële bron (gevonden via de radar)"], ["overheid", "Gemeente, provincie, veiligheidsregio of GGD"], ["nlalert", "NL-Alert"],
  ["aardbeving", "KNMI (aardbevingen)"], ["ns", "NS"], ["rechtspraak", "Rechtspraak"], ["tweedekamer", "Tweede Kamer"], ["cbs", "CBS"], ["rivm", "RIVM"],
  ["eu", "Europese Commissie"], ["europarl", "Europees Parlement"],
  ...RIJKS.map(([k, , l]) => [k, l]),
]);

export const ALL_SOURCES = Object.keys(SOURCES);

/** Alle websites op het Rijksoverheid-platform (voor het archief via hun sitemap). */
export const RIJKS_HOSTS = [["rijksoverheid", "www.rijksoverheid.nl"], ...RIJKS.map(([k, h]) => [k, h])];
