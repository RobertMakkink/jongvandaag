// Redactiepassen: een pas met QR-code waarmee iedereen kan nagaan dat de houder voor de redactie werkt.
// De QR-code wijst naar /pas/<code>. Die pagina laat zien of de pas geldig, verlopen of ingetrokken is.
// De pasfoto staat in de database (dus ook in de back-up) en wordt gewist zodra de pas wordt ingetrokken.
import crypto from "node:crypto";
import sharp from "sharp";
import qrcode from "qrcode-generator";
import { config } from "./config.js";
import { db } from "./db.js";
import { nlDay } from "./util.js";

db.exec(`
CREATE TABLE IF NOT EXISTS passes (
  id INTEGER PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,          -- controlecode (8 tekens), staat op de pas en in de QR-code
  name TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'Redacteur',
  valid_until TEXT NOT NULL,          -- YYYY-MM-DD, geldig tot en met die dag
  photo BLOB,                         -- pasfoto, JPEG 600×800
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  created_by TEXT,
  revoked_at TEXT,
  revoked_by TEXT,
  revoke_note TEXT
);
`);

// Pasnummer: willekeurig (JV-482731), zodat niemand aan het nummer kan zien hoeveel passen er zijn.
// Oudere databases hebben deze kolom nog niet: toevoegen en de bestaande passen ook een nummer geven.
if (!db.prepare("PRAGMA table_info(passes)").all().some((c) => c.name === "number")) db.exec("ALTER TABLE passes ADD COLUMN number TEXT");
db.exec("CREATE UNIQUE INDEX IF NOT EXISTS idx_passes_number ON passes(number)");
function nieuwNummer() {
  for (;;) {
    const n = `JV-${crypto.randomInt(100000, 1000000)}`;
    if (!db.prepare("SELECT 1 FROM passes WHERE number = ?").get(n)) return n;
  }
}
for (const { id } of db.prepare("SELECT id FROM passes WHERE number IS NULL").all()) db.prepare("UPDATE passes SET number = ? WHERE id = ?").run(nieuwNummer(), id);

// Zonder tekens die op elkaar lijken (0/O, 1/I/L), zodat overtypen makkelijk is
const ALFABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
const CODE_LENGTE = 8;
export const ROLLEN = ["Hoofdredacteur", "Eindredacteur", "Redacteur", "Verslaggever", "Fotograaf", "Videograaf", "Correspondent", "Stagiair"];
const MAX_JAREN = 3;

const nieuweCode = () => Array.from({ length: CODE_LENGTE }, () => ALFABET[crypto.randomInt(ALFABET.length)]).join("");

/** Code zoals de gebruiker hem typt of scant (met streepjes, spaties, kleine letters) → "K7QM2XPA", of null. */
export function normCode(s) {
  const c = String(s || "").toUpperCase().replace(/[^0-9A-Z]/g, "");
  return c.length === CODE_LENGTE && [...c].every((ch) => ALFABET.includes(ch)) ? c : null;
}
/** Zo staat de code op de pas: K7QM-2XPA */
export const mooieCode = (code) => `${code.slice(0, 4)}-${code.slice(4)}`;
export const pasNummer = (p) => p.number;
export const controleUrl = (p) => `${config.siteUrl}/pas/${p.code.toLowerCase()}`;
export const siteHost = () => { try { return new URL(config.siteUrl).host.replace(/^www\./, ""); } catch { return config.siteUrl; } };

/** geldig | verlopen | ingetrokken | onbekend */
export function statusVan(p, vandaag = nlDay()) {
  if (!p) return "onbekend";
  if (p.revoked_at) return "ingetrokken";
  if (p.valid_until < vandaag) return "verlopen";
  return "geldig";
}

const VELDEN = "id, code, number, name, role, valid_until, created_at, created_by, revoked_at, revoked_by, revoke_note, photo IS NOT NULL AS has_photo";
export const lijst = () => db.prepare(`SELECT ${VELDEN} FROM passes ORDER BY revoked_at IS NOT NULL, valid_until < ?, name`).all(nlDay());
export const opId = (id) => db.prepare(`SELECT ${VELDEN} FROM passes WHERE id = ?`).get(Number(id)) || null;
export function opCode(code) {
  const c = normCode(code);
  return c ? db.prepare(`SELECT ${VELDEN} FROM passes WHERE code = ?`).get(c) || null : null;
}
export const fotoVan = (id) => db.prepare("SELECT photo FROM passes WHERE id = ?").get(Number(id))?.photo || null;

/** Standaard geldig tot: precies een jaar vanaf vandaag. */
export function standaardTot(vandaag = nlDay()) {
  const [y, m, d] = vandaag.split("-");
  return `${Number(y) + 1}-${m}-${m === "02" && d === "29" ? "28" : d}`;
}
function maxTot(vandaag = nlDay()) {
  const [y, m, d] = vandaag.split("-");
  return `${Number(y) + MAX_JAREN}-${m}-${d}`;
}

/** Controleert naam, functie en datum. Geeft { name, role, validUntil } of { fout }. */
function gegevens({ name, role, validUntil }, vandaag = nlDay()) {
  name = String(name || "").replace(/\s+/g, " ").trim();
  role = String(role || "").replace(/\s+/g, " ").trim() || "Redacteur";
  validUntil = String(validUntil || "").trim();
  if (name.length < 2 || name.length > 50) return { fout: "Vul een naam in van 2 tot 50 tekens." };
  if (role.length < 2 || role.length > 40) return { fout: "Vul een functie in van 2 tot 40 tekens." };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(validUntil) || Number.isNaN(Date.parse(`${validUntil}T12:00:00Z`))) return { fout: "Kies tot wanneer de pas geldig is." };
  if (validUntil < vandaag) return { fout: "De datum 'geldig tot' ligt in het verleden." };
  if (validUntil > maxTot(vandaag)) return { fout: `Een pas is maximaal ${MAX_JAREN} jaar geldig. Verleng hem later als dat nodig is.` };
  return { name, role, validUntil };
}

/** Pasfoto uit het formulier (data-URL, al bijgesneden in de browser) → nette JPEG zonder metadata. */
export async function verwerkFoto(dataUrl) {
  const m = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl || ""));
  if (!m) return { fout: "De foto kon niet worden gelezen. Kies een JPG- of PNG-bestand." };
  const buf = Buffer.from(m[2], "base64");
  if (buf.length > 2_500_000) return { fout: "De foto is te groot." };
  try {
    const foto = await sharp(buf, { limitInputPixels: 40_000_000 }).rotate()
      .resize(600, 800, { fit: "cover", position: "attention" })
      .flatten({ background: "#ffffff" })
      .jpeg({ quality: 86, mozjpeg: true }).toBuffer();
    return { foto };
  } catch {
    return { fout: "De foto kon niet worden gelezen. Kies een JPG- of PNG-bestand." };
  }
}

/** Nieuwe pas. Geeft { pas } of { fout }. */
export function maak(invoer, { foto = null, door = null } = {}) {
  const g = gegevens(invoer);
  if (g.fout) return g;
  for (let i = 0; i < 5; i++) {
    const code = nieuweCode();
    if (db.prepare("SELECT 1 FROM passes WHERE code = ?").get(code)) continue;
    const r = db.prepare("INSERT INTO passes (code, number, name, role, valid_until, photo, created_by) VALUES (?,?,?,?,?,?,?)")
      .run(code, nieuwNummer(), g.name, g.role, g.validUntil, foto, door);
    return { pas: opId(r.lastInsertRowid) };
  }
  return { fout: "Er ging iets mis bij het maken van een code. Probeer het nog een keer." };
}

/** Naam, functie, datum of foto aanpassen (de code blijft hetzelfde, dus de geprinte QR-code blijft werken). */
export function wijzig(id, invoer, { foto = null } = {}) {
  const p = opId(id);
  if (!p) return { fout: "Deze pas bestaat niet meer." };
  if (p.revoked_at) return { fout: "Een ingetrokken pas kun je niet meer aanpassen. Maak een nieuwe pas." };
  const g = gegevens(invoer);
  if (g.fout) return g;
  db.prepare("UPDATE passes SET name = ?, role = ?, valid_until = ? WHERE id = ?").run(g.name, g.role, g.validUntil, p.id);
  if (foto) db.prepare("UPDATE passes SET photo = ? WHERE id = ?").run(foto, p.id);
  return { pas: opId(p.id) };
}

/** Intrekken is definitief: de controlepagina zegt daarna "ingetrokken" en de foto wordt gewist. */
export function trekIn(id, { door = null, reden = "" } = {}) {
  const p = opId(id);
  if (!p || p.revoked_at) return false;
  db.prepare("UPDATE passes SET revoked_at = ?, revoked_by = ?, revoke_note = ?, photo = NULL WHERE id = ?")
    .run(new Date().toISOString(), door, String(reden || "").trim().slice(0, 200) || null, p.id);
  return true;
}

/** Helemaal weg: de controlepagina zegt daarna dat de pas niet bestaat. */
export const verwijder = (id) => db.prepare("DELETE FROM passes WHERE id = ?").run(Number(id)).changes > 0;

/** QR-code als SVG (zwart op wit, met witte rand zodat elke scanner hem leest). */
export function qrSvg(tekst, { label = "QR-code" } = {}) {
  const q = qrcode(0, "M");
  q.addData(tekst);
  q.make();
  const n = q.getModuleCount(), rand = 4;
  let d = "";
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (!q.isDark(r, c)) continue;
      let w = 1;
      while (c + w < n && q.isDark(r, c + w)) w++;
      d += `M${c + rand} ${r + rand}h${w}v1h-${w}z`;
      c += w - 1;
    }
  }
  const z = n + 2 * rand;
  const lab = String(label).replace(/[<>&"]/g, "");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${z} ${z}" shape-rendering="crispEdges" role="img" aria-label="${lab}"><rect width="${z}" height="${z}" fill="#fff"/><path d="${d}" fill="#141218"/></svg>`;
}
