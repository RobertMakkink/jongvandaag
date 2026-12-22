// De redactie zichtbaar maken: auteursprofielen (/team), correcties bij artikelen (/correcties)
// en aanmeldingen van nieuwe vrijwilligers (/vrijwilliger).
import { config } from "./config.js";
import { db } from "./db.js";
import { slugify } from "./util.js";

db.exec(`
CREATE TABLE IF NOT EXISTS authors (
  id INTEGER PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'Redacteur',
  bio TEXT NOT NULL DEFAULT '',
  place TEXT,                         -- woonplaats of regio (los te kiezen)
  email TEXT,                         -- openbaar e-mailadres (los te kiezen)
  username TEXT,                      -- account in de redactie: eigen artikelen en "nagelezen door"
  pass_id INTEGER,                    -- redactiepas (passes.id)
  photo BLOB,                         -- JPEG 600×800
  visible INTEGER NOT NULL DEFAULT 0, -- staat op /team
  sort INTEGER NOT NULL DEFAULT 100,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE TABLE IF NOT EXISTS corrections (
  id INTEGER PRIMARY KEY,
  article_id INTEGER NOT NULL REFERENCES articles(id) ON DELETE CASCADE,
  kind TEXT NOT NULL DEFAULT 'correctie',   -- correctie | aanvulling
  note TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  created_by TEXT
);
CREATE INDEX IF NOT EXISTS idx_corrections_article ON corrections(article_id);
CREATE INDEX IF NOT EXISTS idx_corrections_date ON corrections(created_at DESC);
CREATE TABLE IF NOT EXISTS volunteers (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  phone TEXT,
  age INTEGER,
  place TEXT,
  roles TEXT NOT NULL DEFAULT '[]',
  message TEXT NOT NULL,
  links TEXT,
  status TEXT NOT NULL DEFAULT 'nieuw',     -- nieuw | contact | aangenomen | afgewezen
  note TEXT,                                -- intern
  author_id INTEGER,
  handled_by TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
`);
if (!db.prepare("PRAGMA table_info(articles)").all().some((c) => c.name === "author_id")) db.exec("ALTER TABLE articles ADD COLUMN author_id INTEGER");
db.exec("CREATE INDEX IF NOT EXISTS idx_articles_author ON articles(author_id, status, published_at DESC)");

const nu = () => new Date().toISOString();
const schoon = (s, max) => String(s ?? "").replace(/\s+/g, " ").trim().slice(0, max);
const EMAIL = /^[^\s@<>"',;]+@[^\s@<>"',;]+\.[a-z]{2,}$/i;

// ---------- Auteurs ----------

export const ROLLEN = ["Hoofdredacteur", "Eindredacteur", "Redacteur", "Verslaggever", "Fotograaf", "Videograaf", "Correspondent", "Social media", "Stagiair"];
const VELDEN = "id, slug, name, role, bio, place, email, username, pass_id, visible, sort, created_at, updated_at, photo IS NOT NULL AS has_photo";

export const auteurs = ({ alleenZichtbaar = false } = {}) =>
  db.prepare(`SELECT ${VELDEN} FROM authors ${alleenZichtbaar ? "WHERE visible = 1" : ""} ORDER BY sort, name`).all();
export const auteur = (id) => (id ? db.prepare(`SELECT ${VELDEN} FROM authors WHERE id = ?`).get(Number(id)) || null : null);
export const auteurOpSlug = (slug) => db.prepare(`SELECT ${VELDEN} FROM authors WHERE slug = ?`).get(String(slug)) || null;
export const auteurOpPas = (passId) => db.prepare(`SELECT ${VELDEN} FROM authors WHERE pass_id = ?`).get(Number(passId)) || null;
export function auteurVanAccount(username) {
  if (!username) return null;
  return db.prepare(`SELECT ${VELDEN} FROM authors WHERE username = ? COLLATE NOCASE ORDER BY visible DESC LIMIT 1`).get(String(username)) || null;
}
export const fotoVan = (id) => db.prepare("SELECT photo FROM authors WHERE id = ?").get(Number(id))?.photo || null;
/** Adres van de foto, met de wijzigtijd erin zodat een nieuwe foto meteen zichtbaar is */
export const fotoUrl = (a) => (a?.has_photo ? `/team/${a.slug}/foto.jpg?v=${Date.parse(a.updated_at) || 0}` : null);

/**
 * Wie las dit artikel na? reviewed_by is een gebruikersnaam, of "Naam (telefoon)" als er gekeurd is
 * vanuit de melding op de telefoon (dat is altijd het hoofdaccount uit .env).
 */
export function nagelezenDoor(reviewedBy) {
  if (!reviewedBy) return null;
  const direct = auteurVanAccount(reviewedBy);
  if (direct) return direct;
  if (/\(telefoon\)$/.test(reviewedBy)) return auteurVanAccount(config.adminUser);
  return null;
}

function uniekeSlug(naam, behalveId = 0) {
  const basis = slugify(naam).slice(0, 60) || "auteur";
  for (let i = 1; ; i++) {
    const s = i === 1 ? basis : `${basis}-${i}`;
    if (!db.prepare("SELECT 1 FROM authors WHERE slug = ? AND id != ?").get(s, behalveId)) return s;
  }
}

/** Controleert de velden van een profiel. Geeft de nette waarden of { fout }. */
function profielGegevens(b, { beheerder = true } = {}) {
  const g = {
    name: schoon(b.name, 60),
    role: schoon(b.role, 40) || "Redacteur",
    bio: String(b.bio ?? "").replace(/\r/g, "").replace(/\n{3,}/g, "\n\n").trim().slice(0, 800),
    place: schoon(b.place, 80) || null,
    email: schoon(b.email, 100) || null,
  };
  if (g.name.length < 2) return { fout: "Vul een naam in." };
  if (g.email && !EMAIL.test(g.email)) return { fout: "Dat e-mailadres klopt niet." };
  if (beheerder) {
    g.username = schoon(b.username, 30) || null;
    g.pass_id = Number(b.pass_id) || null;
    g.visible = b.visible ? 1 : 0;
    g.sort = Math.max(0, Math.min(999, parseInt(b.sort, 10) || 100));
  }
  return g;
}

export function maakAuteur(b) {
  const g = profielGegevens(b);
  if (g.fout) return g;
  const r = db.prepare("INSERT INTO authors (slug, name, role, bio, place, email, username, pass_id, visible, sort) VALUES (?,?,?,?,?,?,?,?,?,?)")
    .run(uniekeSlug(g.name), g.name, g.role, g.bio, g.place, g.email, g.username, g.pass_id, g.visible, g.sort);
  return { auteur: auteur(r.lastInsertRowid) };
}

/** Profiel opslaan. Een redacteur mag alleen naam, functie, bio, plaats, e-mail en foto van zijn eigen profiel aanpassen. */
export function wijzigAuteur(id, b, { beheerder = true } = {}) {
  const a = auteur(id);
  if (!a) return { fout: "Dit profiel bestaat niet meer." };
  const g = profielGegevens(b, { beheerder });
  if (g.fout) return g;
  const slug = g.name !== a.name ? uniekeSlug(g.name, a.id) : a.slug;
  db.prepare("UPDATE authors SET slug = ?, name = ?, role = ?, bio = ?, place = ?, email = ?, updated_at = ? WHERE id = ?")
    .run(slug, g.name, g.role, g.bio, g.place, g.email, nu(), a.id);
  if (beheerder) db.prepare("UPDATE authors SET username = ?, pass_id = ?, visible = ?, sort = ? WHERE id = ?").run(g.username, g.pass_id, g.visible, g.sort, a.id);
  return { auteur: auteur(a.id), oudeSlug: slug !== a.slug ? a.slug : null };
}
export function zetFoto(id, foto) {
  db.prepare("UPDATE authors SET photo = ?, updated_at = ? WHERE id = ?").run(foto, nu(), Number(id));
}
export function verwijderAuteur(id) {
  db.prepare("UPDATE articles SET author_id = NULL WHERE author_id = ?").run(Number(id));
  db.prepare("UPDATE volunteers SET author_id = NULL WHERE author_id = ?").run(Number(id));
  return db.prepare("DELETE FROM authors WHERE id = ?").run(Number(id)).changes > 0;
}

// Oude adressen blijven werken als iemand een andere naam krijgt
db.exec("CREATE TABLE IF NOT EXISTS author_slugs (slug TEXT PRIMARY KEY, author_id INTEGER NOT NULL)");
export const onthoudOudeSlug = (slug, id) => db.prepare("INSERT OR REPLACE INTO author_slugs (slug, author_id) VALUES (?,?)").run(slug, id);
export const oudeSlug = (slug) => auteur(db.prepare("SELECT author_id FROM author_slugs WHERE slug = ?").get(String(slug))?.author_id);

/** Artikelen die deze auteur zelf schreef (online). */
export function artikelenVan(authorId, { limit = 20, offset = 0 } = {}) {
  return db.prepare("SELECT a.* FROM articles a WHERE a.status = 'published' AND a.author_id = ? ORDER BY COALESCE(a.news_date, a.published_at) DESC LIMIT ? OFFSET ?")
    .all(Number(authorId), limit, offset);
}
/** Artikelen die deze persoon nalas en goedkeurde (door AI geschreven, zonder eigen auteur). */
function nagelezenWaar(a) {
  if (!a.username) return null;
  const root = a.username.toLowerCase() === String(config.adminUser).toLowerCase();
  return { sql: `a.status = 'published' AND a.author_id IS NULL AND a.ai_label = 0 AND (a.reviewed_by = ? COLLATE NOCASE${root ? " OR a.reviewed_by LIKE '% (telefoon)'" : ""})`, args: [a.username] };
}
export function nagelezenVan(a, { limit = 20, offset = 0 } = {}) {
  const w = nagelezenWaar(a);
  if (!w) return [];
  return db.prepare(`SELECT a.* FROM articles a WHERE ${w.sql} ORDER BY COALESCE(a.news_date, a.published_at) DESC LIMIT ? OFFSET ?`).all(...w.args, limit, offset);
}
/** Hoeveel artikelen schreef en las iemand na? */
export function tellingen(a) {
  const geschreven = db.prepare("SELECT COUNT(*) n FROM articles WHERE status = 'published' AND author_id = ?").get(a.id).n;
  const w = nagelezenWaar(a);
  const nagelezen = w ? db.prepare(`SELECT COUNT(*) n FROM articles a WHERE ${w.sql}`).get(...w.args).n : 0;
  return { geschreven, nagelezen };
}

/** Het profiel bij een pas: bestaand (via de pas of het account), of een nieuw (verborgen) profiel met de gegevens van de pas. */
export function profielVoorPas(pas, { username = null, foto = null } = {}) {
  // Eerst een profiel dat al bij de pas of het account hoort, dan een los profiel met dezelfde naam (bv. na "Aannemen")
  let a = auteurOpPas(pas.id) || (username ? auteurVanAccount(username) : null)
    || db.prepare(`SELECT ${VELDEN} FROM authors WHERE pass_id IS NULL AND username IS NULL AND name = ? COLLATE NOCASE`).get(String(pas.name)) || null;
  if (!a) {
    a = maakAuteur({ name: pas.name, role: pas.role, pass_id: pas.id, username, visible: 0 }).auteur;
    if (foto) zetFoto(a.id, foto);
  } else {
    // De nieuwste pas hoort bij het profiel (bv. een nieuwe pas na een verloren pas)
    db.prepare("UPDATE authors SET pass_id = ?, username = COALESCE(?, username), updated_at = ? WHERE id = ?").run(pas.id, username, nu(), a.id);
    if (foto && !a.has_photo) zetFoto(a.id, foto);
  }
  return auteur(a.id);
}
/** Pas of account bestaat niet meer: koppeling weghalen (het profiel blijft). */
export const losVanPas = (passId) => db.prepare("UPDATE authors SET pass_id = NULL WHERE pass_id = ?").run(Number(passId));
export const losVanAccount = (username) => db.prepare("UPDATE authors SET username = NULL WHERE username = ? COLLATE NOCASE").run(String(username));
/** Profielen per pas (voor de lijst met passen). */
export function profielenPerPas() {
  return new Map(db.prepare(`SELECT ${VELDEN} FROM authors WHERE pass_id IS NOT NULL`).all().map((a) => [a.pass_id, a]));
}

/** Bij een nieuw concept: de schrijver is degene die het aanmaakt (als die een profiel heeft). */
export function zetSchrijver(articleId, username) {
  const a = auteurVanAccount(username);
  if (a) db.prepare("UPDATE articles SET author_id = ? WHERE id = ?").run(a.id, Number(articleId));
}

// ---------- Correcties ----------

export const SOORTEN = { correctie: "Correctie", aanvulling: "Aanvulling" };

export function correctiesBij(articleId) {
  return db.prepare("SELECT * FROM corrections WHERE article_id = ? ORDER BY created_at").all(Number(articleId));
}
export function voegCorrectieToe(articleId, { kind, note, door }) {
  note = String(note ?? "").replace(/\r/g, "").replace(/\s+/g, " ").trim().slice(0, 1000);
  if (note.length < 10) return "Schrijf in een zin wat er fout was en wat er nu klopt.";
  const soort = SOORTEN[kind] ? kind : "correctie";
  db.prepare("INSERT INTO corrections (article_id, kind, note, created_by) VALUES (?,?,?,?)").run(Number(articleId), soort, note, door || null);
  db.prepare("UPDATE articles SET updated_at = ? WHERE id = ?").run(nu(), Number(articleId));
  return null;
}
export const verwijderCorrectie = (id, articleId) =>
  db.prepare("DELETE FROM corrections WHERE id = ? AND article_id = ?").run(Number(id), Number(articleId)).changes > 0;
/** Alle correcties bij artikelen die online staan, nieuwste eerst. */
export function correctieLijst({ limit = 30, offset = 0 } = {}) {
  return db.prepare(`SELECT c.*, a.slug, a.title, a.category FROM corrections c JOIN articles a ON a.id = c.article_id
    WHERE a.status = 'published' ORDER BY c.created_at DESC LIMIT ? OFFSET ?`).all(limit, offset);
}

// ---------- Vrijwilligers ----------

export const TAKEN = {
  verslaggever: { label: "Verslaggever", uitleg: "Op pad, mensen spreken en zelf verhalen schrijven", rol: "Verslaggever" },
  foto: { label: "Foto en video", uitleg: "Fotograferen en filmen bij nieuws en evenementen", rol: "Fotograaf" },
  eindredactie: { label: "Eindredactie", uitleg: "Artikelen nalezen en verbeteren voordat ze online gaan", rol: "Eindredacteur" },
  correspondent: { label: "Correspondent", uitleg: "Het nieuws uit je eigen stad of dorp in de gaten houden", rol: "Correspondent" },
  social: { label: "Social media", uitleg: "Ons nieuws delen op Instagram en TikTok", rol: "Social media" },
};
export const STATUS = { nieuw: "Nieuw", contact: "In gesprek", aangenomen: "Aangenomen", afgewezen: "Afgewezen" };

/** Aanmelding controleren en opslaan. Geeft { id } of { fout }. */
export function meldAan(b) {
  const g = {
    name: schoon(b.name, 60),
    email: schoon(b.email, 100),
    phone: schoon(b.phone, 25) || null,
    age: parseInt(b.age, 10) || null,
    place: schoon(b.place, 80) || null,
    roles: [].concat(b.roles || []).filter((r) => TAKEN[r]),
    message: String(b.message ?? "").replace(/\r/g, "").trim().slice(0, 3000),
    links: schoon(b.links, 300) || null,
  };
  if (g.name.length < 2) return { fout: "Vul je naam in." };
  if (!EMAIL.test(g.email)) return { fout: "Vul een e-mailadres in waarop we je kunnen bereiken." };
  if (g.phone && !/^[+\d][\d ()-]{5,}$/.test(g.phone)) return { fout: "Dat telefoonnummer klopt niet. Je mag het ook leeg laten." };
  if (g.age !== null && (g.age < 12 || g.age > 99)) return { fout: "Vul je leeftijd in (of laat het vakje leeg)." };
  if (!g.roles.length) return { fout: "Kies minstens één ding dat je zou willen doen." };
  if (g.message.length < 20) return { fout: "Vertel in een paar zinnen iets over jezelf en waarom je mee wil doen." };
  if (!b.consent) return { fout: "Vink aan dat je 16 jaar of ouder bent, of dat je ouder of verzorger het goed vindt." };
  const r = db.prepare("INSERT INTO volunteers (name, email, phone, age, place, roles, message, links) VALUES (?,?,?,?,?,?,?,?)")
    .run(g.name, g.email, g.phone, g.age, g.place, JSON.stringify(g.roles), g.message, g.links);
  return { id: Number(r.lastInsertRowid), roles: g.roles, place: g.place };
}

export const aanmeldingen = () => db.prepare(`SELECT * FROM volunteers ORDER BY CASE status WHEN 'nieuw' THEN 0 WHEN 'contact' THEN 1 WHEN 'aangenomen' THEN 2 ELSE 3 END, created_at DESC`).all();
export const aanmelding = (id) => db.prepare("SELECT * FROM volunteers WHERE id = ?").get(Number(id)) || null;
export const nieuweAanmeldingen = () => db.prepare("SELECT COUNT(*) n FROM volunteers WHERE status = 'nieuw'").get().n;
export function zetStatus(id, status, door) {
  if (!STATUS[status]) return;
  db.prepare("UPDATE volunteers SET status = ?, handled_by = ?, updated_at = ? WHERE id = ?").run(status, door || null, nu(), Number(id));
}
export const zetNotitie = (id, note) => db.prepare("UPDATE volunteers SET note = ?, updated_at = ? WHERE id = ?").run(schoon(note, 500) || null, nu(), Number(id));
export const verwijderAanmelding = (id) => db.prepare("DELETE FROM volunteers WHERE id = ?").run(Number(id)).changes > 0;

/** Aannemen: status op aangenomen en (als dat nog niet bestaat) een profiel maken, eerst nog niet zichtbaar op /team. */
export function neemAan(id, door) {
  const v = aanmelding(id);
  if (!v) return null;
  let a = auteur(v.author_id);
  if (!a) {
    const eerste = JSON.parse(v.roles || "[]").map((r) => TAKEN[r]?.rol).find(Boolean) || "Redacteur";
    a = maakAuteur({ name: v.name, role: eerste, place: v.place, visible: 0 }).auteur;
    db.prepare("UPDATE volunteers SET author_id = ? WHERE id = ?").run(a.id, v.id);
  }
  zetStatus(v.id, "aangenomen", door);
  return { aanmelding: aanmelding(v.id), auteur: a };
}

/** Privacy: afgewezen aanmeldingen gaan na 6 maanden weg, aangenomen na 6 maanden ook (het profiel blijft). */
export function ruimOp() {
  const grens = new Date(Date.now() - 183 * 86400_000).toISOString();
  return db.prepare("DELETE FROM volunteers WHERE status IN ('afgewezen', 'aangenomen') AND updated_at < ?").run(grens).changes;
}
ruimOp();
setInterval(() => { try { ruimOp(); } catch { /* volgende keer */ } }, 24 * 3600_000).unref();
