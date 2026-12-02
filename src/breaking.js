// Wat er gebeurt bij een ernstige P2000-alarmering: meteen een melding, en een kort breaking-bericht in Snel keuren.
import { breakingFromIncident } from "./pipeline.js";
import { notifyIncident } from "./notify.js";

export async function onSevereIncident(inc) {
  notifyIncident(inc);
  if (process.env.P2000_ARTIKEL !== "uit") breakingFromIncident(inc).catch((e) => console.error("P2000-artikel:", e.message));
}
