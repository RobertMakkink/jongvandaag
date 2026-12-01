// Rubrieken van de site, met kleur en emoji.
export const CATEGORIES = {
  "112": { label: "112", long: "112 & misdaad", color: "#FF3B30", emoji: "🚨" },
  binnenland: { label: "Binnenland", long: "Binnenland", color: "#6B4CFF", emoji: "🇳🇱" },
  politiek: { label: "Politiek", long: "Politiek & Den Haag", color: "#0EA5E9", emoji: "🏛️" },
  geld: { label: "Geld & werk", long: "Geld, werk & studie", color: "#16A34A", emoji: "💸" },
  wonen: { label: "Wonen", long: "Wonen", color: "#F59E0B", emoji: "🏠" },
  onderwijs: { label: "School", long: "School & studie", color: "#EC4899", emoji: "🎓" },
  zorg: { label: "Gezondheid", long: "Gezondheid & zorg", color: "#14B8A6", emoji: "🩺" },
  verkeer: { label: "OV & verkeer", long: "OV & verkeer", color: "#EAB308", emoji: "🚆" },
  klimaat: { label: "Klimaat", long: "Klimaat & weer", color: "#22C55E", emoji: "🌍" },
  tech: { label: "Tech", long: "Tech & online", color: "#8B5CF6", emoji: "📱" },
  sport: { label: "Sport", long: "Sport", color: "#F97316", emoji: "⚽" },
  cultuur: { label: "Cultuur", long: "Cultuur & uitgaan", color: "#E11D48", emoji: "🎧" },
};
export const CATEGORY_KEYS = Object.keys(CATEGORIES);
export const cat = (k) => CATEGORIES[k] || CATEGORIES.binnenland;
