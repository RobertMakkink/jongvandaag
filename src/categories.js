// Rubrieken van de site, met kleur en emoji. De volgorde hier is ook de volgorde in de rubriekenbalk.
// De sleutel (bijv. "binnenland") staat in de database en in de URL; de label is wat lezers zien.
export const CATEGORIES = {
  binnenland: { photo: "dutch canal houses", label: "Binnenland", long: "Binnenland", color: "#6B4CFF", emoji: "🇳🇱", hint: "algemeen nieuws uit Nederland dat niet beter in een andere rubriek past" },
  "112": { photo: "police car", label: "112", long: "112 & misdaad", color: "#FF3B30", emoji: "🚨", hint: "politie, misdaad, rechtszaken, ongelukken, brand" },
  politiek: { photo: "parliament building", label: "Politiek", long: "Politiek", color: "#0EA5E9", emoji: "🏛️", hint: "kabinet, Tweede Kamer, ministers, gemeentebestuur, burgemeesters, nieuwe wetten" },
  internationaal: { photo: "world flags", label: "Internationaal", long: "Internationaal", color: "#0891B2", emoji: "🌐", hint: "nieuws dat vooral over andere landen gaat: buitenland, EU, oorlog en vrede, staatsbezoeken, internationale samenwerking" },
  geld: { photo: "coins money", label: "Geld & werk", long: "Geld, werk & studie", color: "#16A34A", emoji: "💸", hint: "inkomen, bijbanen, belastingen, toeslagen, prijzen, bedrijven" },
  onderwijs: { photo: "school classroom", label: "School", long: "School & studie", color: "#EC4899", emoji: "🎓", hint: "scholen, examens, studenten, onderwijsbeleid" },
  wonen: { photo: "houses street", label: "Wonen", long: "Wonen", color: "#F59E0B", emoji: "🏠", hint: "huizen, huren, studentenkamers, buurt" },
  zorg: { photo: "hospital corridor", label: "Gezondheid", long: "Gezondheid & zorg", color: "#14B8A6", emoji: "🩺", hint: "gezondheid, zorg, eten en voedselveiligheid, mentale gezondheid" },
  verkeer: { photo: "train station", label: "OV & verkeer", long: "OV & verkeer", color: "#EAB308", emoji: "🚆", hint: "trein, bus, wegen, scooters, verkeersveiligheid" },
  klimaat: { photo: "nature landscape", label: "Klimaat", long: "Klimaat & weer", color: "#22C55E", emoji: "🌍", hint: "weer, weerwaarschuwingen, klimaat, natuur, dieren, energie" },
  tech: { photo: "smartphone", label: "Tech", long: "Tech & online", color: "#8B5CF6", emoji: "📱", hint: "internet, social media, privacy, telecom, gaming" },
  sport: { photo: "sports stadium", label: "Sport", long: "Sport", color: "#F97316", emoji: "⚽" },
  cultuur: { photo: "concert lights", label: "Cultuur", long: "Cultuur & uitgaan", color: "#E11D48", emoji: "🎧", hint: "muziek, festivals, film, uitgaan, koningshuis" },
};
export const CATEGORY_KEYS = Object.keys(CATEGORIES);
export const cat = (k) => CATEGORIES[k] || CATEGORIES.binnenland;
