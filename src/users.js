// Redactieleden: elk een eigen account. Wachtwoorden worden veilig opgeslagen (scrypt met zout), nooit leesbaar.
//  - beheerder: mag alles, ook gebruikers aanmaken en verwijderen
//  - redacteur: mag artikelen keuren en schrijven
// Het account uit .env (ADMIN_USER / ADMIN_PASSWORD) is altijd beheerder en kan niet verwijderd worden,
// zodat je jezelf nooit buitensluit.
import crypto from "node:crypto";
import { config } from "./config.js";
import { db } from "./db.js";

db.exec(`
CREATE TABLE IF NOT EXISTS editors (
  id INTEGER PRIMARY KEY,
  username TEXT NOT NULL UNIQUE COLLATE NOCASE,
  name TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'redacteur',   -- beheerder | redacteur
  salt TEXT NOT NULL,
  hash TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  created_by TEXT,
  last_login TEXT
);
`);

const hashPw = (pw, salt) => crypto.scryptSync(String(pw), salt, 64).toString("hex");
const eq = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };

// Inloggen gebeurt bij elk verzoek (de browser stuurt naam + wachtwoord steeds mee): uitkomst 5 minuten onthouden
const cache = new Map();
const cacheKey = (u, p) => crypto.createHash("sha256").update(`${u}\u0000${p}`).digest("hex");

/** Klopt deze naam + dit wachtwoord? Geeft { username, name, role } of null. */
export function checkLogin(username, password) {
  if (!username || !password) return null;
  const k = cacheKey(username, password);
  const hit = cache.get(k);
  if (hit && Date.now() - hit.at < 5 * 60_000) return hit.user;
  let user = null;
  if (config.adminPassword && eq(String(username).toLowerCase(), String(config.adminUser).toLowerCase()) && eq(password, config.adminPassword)) {
    user = { username: config.adminUser, name: config.editorName || config.adminUser, role: "beheerder", root: true };
  } else {
    const row = db.prepare("SELECT * FROM editors WHERE username = ? AND active = 1").get(String(username));
    if (row && eq(hashPw(password, row.salt), row.hash)) user = { username: row.username, name: row.name, role: row.role };
  }
  if (user) {
    cache.set(k, { at: Date.now(), user });
    if (!user.root) db.prepare("UPDATE editors SET last_login = ? WHERE username = ?").run(new Date().toISOString(), user.username);
  }
  return user;
}

export function passwordProblem(pw) {
  if (String(pw).length < 12) return "Het wachtwoord moet minimaal 12 tekens hebben.";
  if (/^(.)\1+$/.test(pw) || /^(1234|abcd|wachtwoord|password|qwerty)/i.test(pw)) return "Kies een minder voorspelbaar wachtwoord.";
  return null;
}
export const suggestPassword = () => crypto.randomBytes(12).toString("base64url");

export function listEditors() {
  return db.prepare("SELECT id, username, name, role, active, created_at, created_by, last_login FROM editors ORDER BY active DESC, name").all();
}
export function addEditor({ username, name, role = "redacteur", password, by }) {
  username = String(username || "").trim().toLowerCase();
  if (!/^[a-z0-9._-]{3,30}$/.test(username)) return "Gebruikersnaam: 3 tot 30 tekens, alleen letters, cijfers, punt, streepje of liggend streepje.";
  if (username === String(config.adminUser).toLowerCase()) return "Die naam is al in gebruik.";
  if (db.prepare("SELECT 1 FROM editors WHERE username = ?").get(username)) return "Die naam is al in gebruik.";
  const problem = passwordProblem(password);
  if (problem) return problem;
  const salt = crypto.randomBytes(16).toString("hex");
  db.prepare("INSERT INTO editors (username, name, role, salt, hash, created_by) VALUES (?,?,?,?,?,?)")
    .run(username, String(name || username).trim().slice(0, 60), role === "beheerder" ? "beheerder" : "redacteur", salt, hashPw(password, salt), by || null);
  return null;
}
export function setPassword(username, password) {
  const problem = passwordProblem(password);
  if (problem) return problem;
  const salt = crypto.randomBytes(16).toString("hex");
  const r = db.prepare("UPDATE editors SET salt = ?, hash = ? WHERE username = ?").run(salt, hashPw(password, salt), username);
  cache.clear();
  return r.changes ? null : "Dit account kun je hier niet wijzigen (het hoofdaccount staat in .env).";
}
export function updateEditor(id, { role, active }) {
  if (role) db.prepare("UPDATE editors SET role = ? WHERE id = ?").run(role === "beheerder" ? "beheerder" : "redacteur", id);
  if (active !== undefined) db.prepare("UPDATE editors SET active = ? WHERE id = ?").run(active ? 1 : 0, id);
  cache.clear();
}
export function removeEditor(id) {
  db.prepare("DELETE FROM editors WHERE id = ?").run(id);
  cache.clear();
}
/** Weergavenaam bij een gebruikersnaam (voor "geclaimd door"). */
export function displayName(username) {
  if (!username) return "";
  if (String(username).toLowerCase() === String(config.adminUser).toLowerCase()) return config.editorName || config.adminUser;
  return db.prepare("SELECT name FROM editors WHERE username = ?").get(username)?.name || username;
}

/** Een vrije gebruikersnaam bij een naam: "Sanne de Vries" → "sanne.devries" (of sanne.devries2, …). */
export function freeUsername(name) {
  const woorden = String(name || "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9 ]+/g, " ").trim().split(/\s+/).filter(Boolean);
  let basis = woorden.length > 1 ? `${woorden[0]}.${woorden.slice(1).join("")}` : woorden[0] || "redacteur";
  basis = basis.slice(0, 26).replace(/[.]+$/, "");
  if (basis.length < 3) basis = `${basis}.jv`;
  for (let i = 1; ; i++) {
    const u = i === 1 ? basis : `${basis}${i}`;
    if (u.toLowerCase() !== String(config.adminUser).toLowerCase() && !db.prepare("SELECT 1 FROM editors WHERE username = ?").get(u)) return u;
  }
}
/** Alle accounts waaraan je iets kunt koppelen, met het hoofdaccount uit .env voorop. */
export function allAccounts() {
  return [
    { username: config.adminUser, name: config.editorName || config.adminUser, role: "beheerder", root: true },
    ...listEditors().filter((u) => u.active).map((u) => ({ username: u.username, name: u.name, role: u.role })),
  ];
}
export const accountExists = (username) => allAccounts().some((u) => u.username.toLowerCase() === String(username || "").toLowerCase());
