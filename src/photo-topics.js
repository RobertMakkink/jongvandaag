// Onderwerpen voor Nederlandse nieuwsfoto's.
//  - re:     herkent het onderwerp in de (Engelse) fotozoekterm van de AI en in de Nederlandse titel/tags
//  - word:   Nederlands woord om samen met een plaatsnaam te zoeken ("Lelystad station")
//  - must:   een van deze woorden moet in de fototitel of -categorieën staan (zo valt er niets geks tussen)
//  - cats:   categorieën op Wikimedia Commons met alleen Nederlandse foto's van dit onderwerp
// De volgorde telt bij gelijkspel: specifiek gaat voor algemeen.

export const TOPICS = {
  tankstation: { re: /\b(gas station|petrol station|filling station|fuel station|tankstation|benzinestation|benzinepomp|tankshop)/i, word: "tankstation", must: /tankstation|benzinestation|petrol station|filling station|gas station|tankshop/i,
    cats: ["Petrol stations in the Netherlands"] },
  metro: { re: /\b(metro\b|metrostation|subway|underground station|metro station)/i, word: "metrostation", must: /metro/i,
    cats: ["Metro Amsterdam stations", "Rotterdam Metro"] },
  motor: { re: /\b(motorcycle|motorbike|motor\b|motoren|motorclub|motorrijder|biker)/i, word: "motor", must: /motor/i,
    cats: ["Motorcycles in the Netherlands"] },
  speeltuin: { re: /\b(playground|speeltuin|skatepark|trapveld)/i, word: "speeltuin", must: /speeltuin|playground|skatepark/i,
    cats: ["Playgrounds in the Netherlands"] },
  zwembad: { re: /\b(swimming pool|zwembad)/i, word: "zwembad", must: /zwembad|swimming pool|pool/i,
    cats: ["Swimming pools in the Netherlands"] },
  strand: { re: /\b(beach|strand|kust\b|coast)/i, word: "strand", must: /strand|beach/i,
    cats: ["Beaches of the Netherlands"] },
  brug: { re: /\b(bridge|brug\b|bruggen)/i, word: "brug", must: /brug|bridge/i,
    cats: ["Bridges in the Netherlands"] },
  geloof: { re: /\b(church|kerk\b|kerken|mosque|moskee|synagog|religion|geloof)/i, word: "kerk", must: /kerk|church|moskee|mosque|synago/i,
    cats: ["Mosques in the Netherlands", "Churches in the Netherlands"] },
  vuurwerk: { re: /\b(fireworks?|vuurwerk|jaarwisseling|oud en nieuw|oudejaars)/i, word: "vuurwerk", must: /vuurwerk|firework/i,
    cats: ["Fireworks in the Netherlands"] },
  brand: { re: /\b(fire\b|fires\b|firefight|firemen|brand\b|branden\b|brandje|brandweer|vlammen|uitslaand|smoke|rookontwikkel)/i, word: "brandweer", must: /brandweer|fire/i,
    cats: ["Fire engines of the Netherlands", "Fire stations in the Netherlands"] },
  ambulance: { re: /\b(ambulance|traumaheli|lifeliner|gewond|injur|reanim|paramedic)/i, word: "ambulance", must: /ambulance|lifeliner|trauma|helicopter|heli\b/i,
    cats: ["Ambulances in the Netherlands", "Air ambulances of the Netherlands", "Ambulance stations in the Netherlands"] },
  ongeluk: { re: /\b(crash|accident|ongeval|ongeluk|aanrijding|collision|botsing|verongelukt)/i, word: "politie", must: /politie|police|ambulance/i,
    cats: ["Police automobiles in the Netherlands", "Ambulances in the Netherlands"] },
  trein: { re: /\b(train\b|trains\b|trein|treinen|railway|rail\b|spoor|(?<!(gas|petrol|police|fire|bus|metro|subway|power|radio|weather|filling|fuel|service|charging|tank|space|polling|lifeboat) )station\b|treinstation|sprinter|intercity|ns\b|prorail|perron|platform)/i, word: "station", must: /station|trein|train|spoor|rail|\bns\b|sprinter|intercity|virm|icm|slt|flirt|icng|perron|platform/i,
    cats: ["Nederlandse Spoorwegen", "Train stations in the Netherlands"] },
  snelweg: { re: /\b(highway|motorway|snelweg|traffic|verkeer|file\b|files\b|filedruk|rijksweg|rijkswaterstaat|road\b|roads|wegwerk|asfalt|vrachtwagen|(?<!fire )truck|lorry|flitspaal|speed camera|rijbewijs|driving licen)/i, word: "snelweg", must: /snelweg|motorway|rijksweg|highway|weg\b|road|flitspaal|speed camera|traffic/i,
    cats: ["Motorways in the Netherlands", "Speed cameras in the Netherlands", "Trucks in the Netherlands"] },
  ov: { re: /\b(bus\b|buses|busje|tram|metro|openbaar vervoer|public transport|ov\b|ov-)/i, word: "bus", must: /bus|tram|metro/i,
    cats: ["VDL buses in the Netherlands", "Bus stations in the Netherlands", "Trams in the Netherlands"] },
  fiets: { re: /\b(bike|bikes|bicycle|cycling|cyclist|fiets|e-bike|scooter|brommer|fatbike)/i, word: "fiets", must: /fiets|bicycle|bike|cycle|cycling/i,
    cats: ["Bicycle parking in the Netherlands", "Cycling infrastructure in the Netherlands", "Bicycles in the Netherlands"] },
  rechtbank: { re: /\b(court|courthouse|judge|gavel|rechtbank|rechter|vonnis|veroordeel|celstraf|taakstraf|strafzaak|rechtszaak|openbaar ministerie|officier van justitie|hoger beroep|justitie)/i, word: "rechtbank", must: /rechtbank|gerechtshof|paleis van justitie|courthouse|court ?house|rechtspraak/i,
    cats: ["Courthouses in the Netherlands"] },
  gevangenis: { re: /\b(prison|jail|gevangenis|penitentiair|detentie|gedetineerd|tbs)/i, word: "gevangenis", must: /gevangenis|prison|penitentiair|detention|jail|\bpi\b/i,
    cats: ["Prisons in the Netherlands"] },
  politie: { re: /\b(police|politie|police station|agent|arrest|aangehouden|aanhouding|verdacht|suspect|crime|criminal|misdrijf|drug|cocaine|cocaïne|hennep|cannabis|xtc|wapen|weapon|gun\b|steek|schiet|shooting|stabbing|overval|robbery|inbraak|burglar|diefstal|theft|stolen|gestolen|fraude|fraud|oplicht|scam|explosie|explosion|plofkraak|granaat|police tape|blue light|zwaailicht|moord|murder|doodgeschoten|vermist|missing|getuige|witness|opsporing)/i, word: "politie", must: /politie|police/i,
    cats: ["Police automobiles in the Netherlands", "Police vehicles of the Netherlands", "Police stations in the Netherlands"] },
  ziekenhuis: { re: /\b(hospital|ziekenhuis|zorg|health|medic|doctor|huisarts|nurse|verpleeg|patiënt|patient|ggz|vaccin|virus|griep|flu\b|ziekte|disease|apotheek|pharmacy|medicijn|medicine|ehbo)/i, word: "ziekenhuis", must: /ziekenhuis|hospital|medisch|medical|\bumc\b|gasthuis|zorg/i,
    cats: ["Hospitals in the Netherlands"] },
  universiteit: { re: /\b(universit|hogeschool|campus|studenten|student loan|studiefinanciering|collegegeld)/i, word: "universiteit", must: /universit|hogeschool|campus|uithof|science park|twente/i,
    cats: ["Utrecht Science Park", "University of Twente"] },
  school: { re: /\b(school|classroom|klas\b|klaslokaal|onderwijs|education|leerling|pupil|leraar|teacher|docent|examen|exam\b|exams|mbo|vmbo|havo|vwo|basisschool|middelbare|huiswerk|homework|schoolbord|blackboard)/i, word: "school", must: /school|scholen|college|lyceum|onderwijs|école/i,
    cats: ["Primary schools in the Netherlands"] },
  woning: { re: /\b(house|houses|housing|home\b|homes|woning|huis\b|huizen|huur|rent\b|rental|apartment|appartement|flat\b|flats\b|nieuwbouw|construction|bouwplaats|bouwen|makelaar|hypotheek|mortgage|real estate|vastgoed|dakloos|homeless)/i, word: "woningen", must: /woning|huis|huizen|house|appartement|apartment|flat|nieuwbouw|terraced|construction|bouwplaats|bouw/i,
    cats: ["Terraced houses in the Netherlands", "Apartment buildings in the Netherlands", "Construction sites in the Netherlands"] },
  koning: { re: /\b(king\b|queen|royal|koning|koningin|prinses|prins\b|palace|paleis|koningsdag|oranje)/i, word: "paleis", must: /paleis|palace|huis ten bosch|noordeinde/i,
    cats: ["Huis ten Bosch", "Noordeinde Palace", "Royal Palace of Amsterdam"] },
  politiek: { re: /\b(parliament|politic|politiek|government|kabinet|minister|tweede kamer|eerste kamer|kamerled|binnenhof|verkiezing|election|stembus|ballot|vote|voting|regering|coalitie|partij|wetsvoorstel|law\b|laws\b|wet\b|wetten)/i, word: "Binnenhof", must: /binnenhof|parlement|parliament|ridderzaal|tweede kamer|house of representatives/i,
    cats: ["Binnenhof", "Ridderzaal", "Tweede Kamer"] },
  gemeente: { re: /\b(city hall|town hall|gemeente|stadhuis|gemeentehuis|gemeenteraad|burgemeester|wethouder|municipal|mayor|provincie|province|provinciehuis)/i, word: "stadhuis", must: /stadhuis|gemeentehuis|raadhuis|city hall|town hall/i,
    cats: ["Town halls in the Netherlands"] },
  weer: { re: /\b(weather|weer\b|storm|stormy|wind\b(?! ?(turbine|farm|park|mill|molen))|windy|rain|regen|onweer|thunder|lightning|bliksem|snow|sneeuw|ijzel|ice\b|ijs\b|glad\b|gladheid|heat|hitte|knmi|code oranje|code geel|code rood|mist\b|fog\b|hagel|hail|clouds|wolken|sky\b|lucht\b)/i, word: "sneeuw", must: /sneeuw|snow|storm|regen|rain|wolken|clouds|cloud|mist|fog|ijs\b|ice\b|sky|lucht|onweer|thunder/i,
    cats: ["Clouds in the Netherlands", "Snow in the Netherlands", "Storms in the Netherlands"] },
  water: { re: /\b(flood|overstroming|dijk|dike|dyke|hoogwater|high water|river|rivier|canal|kanaal|gracht|sluis|lock\b|waterschap|zeespiegel|sea level|droogte|drought)/i, word: "dijk", must: /dijk|dike|dyke|rivier|river|kanaal|canal|sluis|lock|waal|maas|rijn|ijssel/i,
    cats: ["Dikes in the Netherlands", "Rivers of the Netherlands"] },
  energie: { re: /\b(wind turbine|wind farm|windmolen|windturbine|windpark|solar|zonnepane|zonnepark|energy|energie|stroom|electricity|power line|pylon|hoogspanning|stroomnet|netcongestie|gaswinning|aardgas|natural gas|warmtepomp|heat pump)/i, word: "windmolens", must: /wind|zonne|solar|hoogspanning|pylon|turbine/i,
    cats: ["Wind farms in the Netherlands", "Wind turbines in the Netherlands", "Solar panels in the Netherlands"] },
  natuur: { re: /\b(climate|klimaat|nature|natuur|forest|bos\b|bossen|tree\b|trees|boom|bomen|dune|duin|heath|heide|stikstof|nitrogen|biodivers|bird|vogel|wildlife|wolf|wolven)/i, word: "natuur", must: /natuur|nature|bos\b|bossen|forest|heide|heath|duin|dune|reserve|national park|nationaal park/i,
    cats: ["Nature reserves in the Netherlands", "Forests in the Netherlands"] },
  landbouw: { re: /\b(farm|farmer|boer\b|boeren|landbouw|agricult|cow\b|cows|koe\b|koeien|cattle|vee\b|veehouder|pig\b|pigs|varken|chicken|kip\b|kippen|tractor|trekker|melk|milk|stal\b|barn|akker|field)/i, word: "boerderij", must: /boerderij|farm|koe|cow|cattle|tractor|weiland|akker|sheep|schapen/i,
    cats: ["Cattle in the Netherlands", "Farms in the Netherlands", "Tractors in the Netherlands"] },
  winkel: { re: /\b(food|voedsel|eten\b|supermarkt|supermarket|groceries|boodschappen|nvwa|horeca|restaurant|cafe\b|café|snackbar|terras|winkel|shop|shopping|winkelstraat|store)/i, word: "winkelstraat", must: /supermarkt|supermarket|albert heijn|jumbo|lidl|aldi|plus\b|dirk|winkel|shop|markt|market/i,
    cats: ["Supermarkets in the Netherlands", "Shopping streets in the Netherlands", "Markets in the Netherlands"] },
  haven: { re: /\b(port\b|harbou?r|haven|ship|schip|schepen|boat|boot\b|vessel|container|cargo|binnenvaart|ferry|veerpont|kustwacht|coast guard)/i, word: "haven", must: /haven|harbou?r|port|schip|ship|boot|boat/i,
    cats: ["Port of Rotterdam", "Ports and harbours in the Netherlands"] },
  vliegen: { re: /\b(airport|schiphol|plane|airplane|aircraft|vliegtuig|vliegveld|luchthaven|flight|vlucht|airline|klm)/i, word: "vliegveld", must: /airport|vliegveld|luchthaven|schiphol|aircraft|vliegtuig|klm|transavia|boeing|airbus/i,
    cats: ["Amsterdam Airport Schiphol", "Eindhoven Airport"] },
  defensie: { re: /\b(army|military|soldier|defensie|leger\b|militair|krijgsmacht|navy|marine\b|f-35|tank\b|tanks\b|marechaussee|nato|navo|kazerne|barracks)/i, word: "kazerne", must: /kazerne|barracks|army|landmacht|marechaussee|defensie|military|militair/i,
    cats: ["Military vehicles of the Netherlands", "Koninklijke Marechaussee"] },
  geld: { re: /\b(money|geld|euro|coins|munten|tax\b|taxes|belasting|bank\b|banks|salary|salaris|loon\b|wage|toeslag|uitkering|inflatie|inflation|prijzen|prices|budget|begroting|schuld|debt|pension|pensioen|wallet|portemonnee|pinautomaat|atm\b|economie|economy)/i, word: "geld", must: /geld|money|euro|bank|munt|coin|banknote|biljet|belastingdienst/i,
    cats: ["Euro coins (1 euro)", "Euro banknotes", "Belastingdienst"] },
  werk: { re: /\b(work\b|werk\b|job\b|jobs|baan\b|banen|werknemer|employee|factory|fabriek|warehouse|magazijn|distributiecentrum|arbeidsinspectie|kantoor|office|uitzend|staking|strike)/i, word: "bedrijventerrein", must: /fabriek|factory|bedrijf|business park|bedrijventerrein|industr|magazijn|warehouse|kantoor|office|truck|vrachtwagen/i,
    cats: ["Business parks in the Netherlands", "Factories in the Netherlands", "Trucks in the Netherlands"] },
  tech: { re: /\b(computer|laptop|internet|cyber|hack|phone|smartphone|telefoon|mobiel|app\b|apps\b|data\b|datacenter|online|ai\b|artificial|kunstmatige|social media|tiktok|instagram|snapchat|game\b|gaming|screen|scherm|chip|server)/i, word: "datacenter", must: /datacenter|data cent|computer|server/i,
    cats: ["Data centers in the Netherlands"], anywhere: true },
  sport: { re: /\b(sport|football|voetbal|soccer|stadium|stadion|schaats|skating|hockey|tennis|wielren|cycling race|zwem|swim|marathon|gym\b|sportschool|eredivisie|knvb)/i, word: "stadion", must: /stadion|stadium|arena|sport|ijsbaan|ice rink|velodrome/i,
    cats: ["Johan Cruijff ArenA", "Ice rinks in the Netherlands", "Sports venues in the Netherlands"] },
  cultuur: { re: /\b(festival|concert|music|muziek|theater|theatre|cinema|bioscoop|film\b|movie|kunst|book\b|books|boek|bibliotheek|library|podium|stage)/i, word: "theater", must: /theater|theatre|schouwburg|bioscoop|cinema|pathé|bibliotheek|library|concertgebouw|podium/i,
    cats: ["Theaters in the Netherlands", "Cinemas in the Netherlands", "Libraries in the Netherlands"] },
  dieren: { re: /\b(animal|dier\b|dieren|dog\b|dogs|hond|cat\b|cats\b|kat\b|katten|horse|paard|dierenasiel|shelter|zoo\b|dierentuin|pet\b|pets|huisdier)/i, word: "dieren", must: /hond|dog|paard|horse|kat\b|cat\b|dier|animal|sheep|schaap|schapen/i,
    cats: ["Sheep in the Netherlands", "Horses of the Netherlands", "Dogs of the Netherlands"] },
  nederland: { re: /\b(netherlands|nederland|dutch|holland)\b/i, word: "centrum", must: /centrum|markt|plein|square|centre|center|gracht|canal|windmill|molen|polder/i,
    cats: ["Canals in the Netherlands", "Windmills in the Netherlands", "Polders in the Netherlands"] },
};

// Korte omschrijving per onderwerp, voor de AI die het foto-onderwerp kiest
export const TOPIC_LABELS = {
  tankstation: "tankstation / benzinepomp", metro: "metro / metrostation", motor: "motoren, motorclubs", speeltuin: "speeltuin, skatepark",
  zwembad: "zwembad", strand: "strand, kust", brug: "brug", geloof: "kerk, moskee, geloof", vuurwerk: "vuurwerk, jaarwisseling",
  brand: "brandweer (brandweerwagen, kazerne)", ambulance: "ambulance, traumahelikopter", ongeluk: "verkeersongeluk (politie/ambulance op straat)",
  trein: "trein, treinstation, spoor, NS", snelweg: "snelweg, auto's, verkeer, vrachtwagens", ov: "bus, tram, busstation",
  fiets: "fiets, fietspad, fietsenstalling, scooter", rechtbank: "rechtbank, rechtszaak, straf", gevangenis: "gevangenis",
  politie: "politie (politieauto, politiebureau)", ziekenhuis: "ziekenhuis, zorg", universiteit: "universiteit, hogeschool, campus",
  school: "school, basisschool, onderwijs", woning: "huizen, woningbouw, huur", koning: "koningshuis, paleis",
  politiek: "landelijke politiek (Binnenhof, Tweede Kamer)", gemeente: "gemeente, stadhuis, gemeenteraad", weer: "weer (wolken, sneeuw, storm)",
  water: "dijk, rivier, kanaal, water", energie: "windmolens, zonnepanelen, energie", natuur: "natuur, bos, heide", landbouw: "boerderij, koeien, landbouw",
  winkel: "winkel, supermarkt, markt, eten", haven: "haven, schip", vliegen: "vliegveld, vliegtuig", defensie: "leger, defensie, marechaussee",
  geld: "geld, euro's, belasting, bank", werk: "werk, bedrijf, fabriek, magazijn", tech: "tech, internet, computers", sport: "sport, stadion",
  cultuur: "cultuur, theater, bioscoop, bibliotheek", dieren: "dieren, paarden, honden", nederland: "algemeen Nederlands (grachten, molens, polder)",
};

// Algemene Nederlandse foto per rubriek, als het onderwerp niet te herkennen is
export const CATEGORY_TOPIC = {
  binnenland: "nederland", 112: "politie", politiek: "politiek", internationaal: null, geld: "geld", onderwijs: "school",
  wonen: "woning", zorg: "ziekenhuis", verkeer: "snelweg", klimaat: "energie", tech: "tech", sport: "sport", cultuur: "cultuur",
};

/** De best passende onderwerpen (max. 2) bij een artikel, plus het onderwerp van de rubriek. */
export function pickTopics({ query = "", title = "", tags = [], category = "" } = {}) {
  const other = `${title} ${(Array.isArray(tags) ? tags : []).join(" ")}`;
  const scored = Object.entries(TOPICS).map(([key, t], i) => {
    const score = (t.re.test(query) ? 2 : 0) + (t.re.test(other) ? 1 : 0);
    return { key, ...t, score, i };
  }).filter((t) => t.score > 0 && t.key !== "nederland")
    .sort((a, b) => b.score - a.score || a.i - b.i);
  // Tweede onderwerp alleen als het even sterk is ("fire truck": brand, niet ook verkeer)
  const picked = scored.slice(0, 2).filter((t, i) => i === 0 || t.score === scored[0].score);
  const fallback = CATEGORY_TOPIC[category] ?? (category === "internationaal" ? null : "nederland");
  return { topics: picked, fallback: fallback && !picked.some((t) => t.key === fallback) ? { key: fallback, ...TOPICS[fallback] } : null };
}
