// Wat er gebeurt bij een ernstige P2000-alarmering: meteen een melding, en een kort breaking-bericht in Snel keuren.
// Bij hele grote incidenten (zeer grote brand, explosie, GRIP, trein- of vliegtuigongeluk...) wordt het bericht
// meteen een liveblog; nieuwe alarmeringen voor hetzelfde incident komen er als voorstel in.
import { db } from "./db.js";
import { breakingFromIncident } from "./pipeline.js";
import { notifyIncident } from "./notify.js";
import { startLive, suggest } from "./live.js";

const SUPER = /GRIP|Zeer grote brand|Explosie|Instorting|gevaarlijke stoffen|trein|vliegtuig|NL-Alert/i;
const hhmm = (iso) => new Date(iso).toLocaleTimeString("nl-NL", { timeZone: "Europe/Amsterdam", hour: "2-digit", minute: "2-digit" });
const articleOf = (inc) => (inc.source_item_id ? db.prepare("SELECT id FROM articles WHERE source_item_id = ? AND status != 'rejected'").get(inc.source_item_id)?.id : null);

export async function onSevereIncident(inc) {
  notifyIncident(inc);
  if (process.env.P2000_ARTIKEL === "uit") return;
  try {
    await breakingFromIncident(inc);
    const fresh = db.prepare("SELECT * FROM p2000_incidents WHERE id = ?").get(inc.id);
    const id = articleOf(fresh);
    if (id && (SUPER.test(inc.kind) || inc.messages >= 10)) {
      startLive(id);
      suggest(id, `${hhmm(inc.first_at)}: Hulpdiensten worden gealarmeerd voor een ${inc.kind.toLowerCase()} in ${inc.town}${inc.street ? ` (${inc.street})` : ""}.`, "P2000");
    }
  } catch (e) { console.error("P2000-artikel:", e.message); }
}

/** Een al gemeld incident wordt groter: voorstel voor het liveblog (of: maak er alsnog een liveblog van). */
export async function onIncidentUpdate(inc, before) {
  const id = articleOf(inc);
  if (!id) return;
  const services = JSON.parse(inc.services || "[]"), was = JSON.parse(before.services || "[]");
  const nieuw = services.filter((s) => !was.includes(s));
  const lines = [];
  if (inc.kind !== before.kind) lines.push(`De hulpdiensten schalen op: het incident in ${inc.town} is nu een ${inc.kind.toLowerCase()}.`);
  if (nieuw.includes("traumaheli")) lines.push(`Er is een traumahelikopter opgeroepen.`);
  else if (nieuw.length) lines.push(`Ook ${nieuw.join(" en ")} ${nieuw.length > 1 ? "zijn" : "is"} opgeroepen.`);
  if (!lines.length) return;
  if (SUPER.test(inc.kind) || inc.messages >= 10) startLive(id);
  suggest(id, `${hhmm(inc.last_at)}: ${lines.join(" ")}`, "P2000");
}
