// Instellingen uit .env (of de omgeving). Zie .env.example voor uitleg per instelling.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

// Minimale .env-lezer, zodat er geen extra pakket nodig is.
const envFile = path.join(ROOT, ".env");
if (fs.existsSync(envFile)) {
  for (const line of fs.readFileSync(envFile, "utf8").split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
    if (!m || line.trim().startsWith("#")) continue;
    let v = m[2];
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    if (process.env[m[1]] === undefined) process.env[m[1]] = v;
  }
}

const env = (k, d) => (process.env[k] !== undefined && process.env[k] !== "" ? process.env[k] : d);
const num = (k, d) => Number(env(k, d));

const dataDir = path.resolve(ROOT, env("DATA_DIR", "storage"));

export const config = {
  port: num("PORT", 3000),
  siteUrl: env("SITE_URL", "http://localhost:3000").replace(/\/$/, ""),
  siteName: env("SITE_NAME", "JongVandaag"),
  tagline: env("SITE_TAGLINE", "Nieuws door en voor jongeren"),
  contactEmail: env("CONTACT_EMAIL", ""),
  editorName: env("EDITOR_NAME", ""),       // hoofdredacteur (verantwoordelijk voor de inhoud)
  publisherName: env("PUBLISHER_NAME", ""), // uitgever (persoon of bedrijf)
  kvk: env("KVK_NUMBER", ""),

  dataDir,
  dbFile: path.join(dataDir, "jongvandaag.db"),
  mediaDir: path.join(dataDir, "media"),

  // AI (Claude API)
  anthropicKey: env("ANTHROPIC_API_KEY", ""),
  model: env("AI_MODEL", "claude-sonnet-5-5"), // ~3 cent per artikel (Haiku ~0,2 cent, Opus ~6 cent)
  effort: env("AI_EFFORT", "medium"),
  // Nadenken vóór het schrijven kost verborgen uitvoer-tokens. "uit" = niet nadenken (Sonnet en Haiku), ongeveer de helft goedkoper.
  thinking: env("AI_NADENKEN", "uit") === "aan" ? "aan" : "uit",
  // Korte automatische meldingen (2-4 zinnen) schrijft het goedkope model
  modelShort: env("AI_MODEL_KORT", "claude-haiku-5-5"),
  shortSources: env("KORT_BRONNEN", "p2000,ns,nlalert,aardbeving").split(",").map((s) => s.trim()).filter(Boolean),
  useFallbacks: env("AI_FALLBACKS", "true") === "true",

  // "review": redactie keurt elk artikel goed voordat het online komt (geen AI-label nodig).
  // "auto":   artikelen gaan direct online, met een AI-label (verplicht onder de EU AI-verordening).
  publishMode: env("PUBLISH_MODE", "review") === "auto" ? "auto" : "review",

  adminUser: env("ADMIN_USER", "redactie"),
  adminPassword: env("ADMIN_PASSWORD", ""),

  // Foto's
  pexelsKey: env("PEXELS_API_KEY", ""),
  pixabayKey: env("PIXABAY_API_KEY", ""),

  // Planning: elke dag meer berichten
  startPerDay: num("START_PER_DAY", 200),
  growthPerDay: num("GROWTH_PER_DAY", 25),
  maxPerDay: num("MAX_PER_DAY", 1000),
  maxItemAgeHours: num("MAX_ITEM_AGE_HOURS", 48),
  maxPerRun: num("MAX_PER_RUN", 30),
  sources: env("SOURCES", "alles").split(",").map((s) => s.trim()).filter(Boolean),

  // Snelheid: als eerste zijn
  fastSources: env("FAST_SOURCES", "politie,om,knmi,rijksoverheid").split(",").map((s) => s.trim()).filter(Boolean),
  fastIntervalMin: num("FAST_INTERVAL_MIN", 1),
  intervalMin: num("FETCH_INTERVAL_MIN", 5),
  spreadEveryMin: num("SPREAD_EVERY_MIN", 3),
  breakingMinutes: num("BREAKING_MINUTES", 90),
  concurrency: Math.max(1, num("AI_CONCURRENCY", 6)),
  aiSpeed: env("AI_SPEED", "standard") === "fast" ? "fast" : "standard",
  ntfyUrl: env("NTFY_URL", ""),
  indexNowKey: env("INDEXNOW_KEY", ""),

  // Vindbaarheid: verificatiecodes van Google Search Console en Bing Webmaster Tools, en je sociale profielen
  // WhatsApp-tiplijn: telefoonnummer met landcode, zonder + of spaties (bv. 31612345678)
  whatsappTip: env("WHATSAPP_TIP", "").replace(/[^0-9]/g, ""),
  googleVerification: env("GOOGLE_SITE_VERIFICATION", ""),
  bingVerification: env("BING_SITE_VERIFICATION", ""),
  socialLinks: env("SOCIAL_LINKS", "").split(",").map((s) => s.trim()).filter((s) => /^https:\/\//.test(s)),

  userAgent: env("FETCH_USER_AGENT", `JongVandaagBot/1.0 (+${env("SITE_URL", "https://jongvandaag.nl")})`),
};

fs.mkdirSync(config.mediaDir, { recursive: true });
