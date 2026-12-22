# JongVandaag

Nieuwssite door en voor jongeren, met een eigen pagina voor **elke provincie, gemeente en woonplaats** in Nederland (12 provincies, 342 gemeenten en 2.503 woonplaatsen), bijvoorbeeld `/flevoland`, `/almere` en `/lelystad`.

Een achtergrondproces haalt nieuw nieuws op uit 17 open bronnen, de snelste elke 2 minuten. Claude (AI van Anthropic) herschrijft dat volledig in de stijl van jongeren. Het systeem koppelt elk artikel aan de juiste plaatsen, zoekt er een rechtenvrije foto bij en zet het klaar voor de redactie. Elke dag komen er meer artikelen bij, tot het maximum dat je instelt.

---

## Wat zit erin

| Onderdeel | Wat het doet |
|---|---|
| **Voorpagina** | Een groot hoofdverhaal, een "Net binnen"-lijst, een lopende nieuwsbalk, een klikbare kaart van Nederland, "Wordt nu veel gelezen" en blokken per rubriek |
| **Plaatspagina's** | Een pagina voor elke provincie, gemeente en woonplaats, met een kaartje, plaatsen in de buurt, een RSS-feed en een knop "Maak dit mijn plek" |
| **Artikelen** | Delen via WhatsApp, "Meer uit [plaats]", gerelateerd nieuws en een tipblok |
| **Rubrieken** | 112, Binnenland, Politiek, Geld & werk, Wonen, School, Gezondheid, OV & verkeer, Klimaat, Tech, Sport en Cultuur |
| **Tip de redactie** | Een formulier waarmee jongeren zelf nieuws kunnen insturen ("door jongeren") |
| **Redactiescherm** `/redactie` | Artikelen nalezen, aanpassen en goedkeuren, ook op je telefoon. Hier zie je ook de tips en de status van de site |
| **Redactiepassen** `/redactie/passen` | Beheerders maken een pas met foto en QR-code om te printen. De QR-code wijst naar `/pas/<code>`, waar iedereen ziet of de pas geldig, verlopen of ingetrokken is |
| **SEO** | Een sitemap, een Google News-sitemap, gestructureerde data voor nieuwsartikelen, RSS en nette URL's. Lege plaatspagina's krijgen `noindex` |
| **Privacy** | Geen cookies en geen trackers. Lettertypes en foto's komen van je eigen server |
| **Licht/donker** | Volgt de instelling van de telefoon, met een knop om te wisselen |

## Bronnen (en waarom alleen deze)

Alle 17 bronnen vallen onder CC0. Bij CC0 hoef je geen bron te vermelden. Lezers zien de bron dus niet, alleen de redactie ziet hem in het redactiescherm om feiten na te kijken.

| Sleutel | Bron | Waar gaat het over |
|---|---|---|
| `politie` | Politie (api.politie.nl) | 112, misdaad, getuigenoproepen, met locatie |
| `om` | Openbaar Ministerie | Strafzaken, eisen, uitspraken, vaak lokaal |
| `knmi` | KNMI | Weerwaarschuwingen: code geel, oranje en rood |
| `rijksoverheid` | Rijksoverheid | Kabinet, nieuwe regels, burgemeesters |
| `cvte` | College voor Toetsen en Examens | Eindexamens |
| `onderwijsinspectie` | Inspectie van het Onderwijs | Scholen |
| `arbeidsinspectie` | Nederlandse Arbeidsinspectie | Werk, bijbanen, uitbuiting |
| `ilt` | Inspectie Leefomgeving en Transport | Verkeer, e-steps, scooters, milieu |
| `rdi` | Rijksinspectie Digitale Infrastructuur | Online, telecom, 5G |
| `nvwa` | NVWA | Voedsel, terugroepacties, dieren |
| `igj` | Inspectie Gezondheidszorg en Jeugd | Zorg, jeugdzorg |
| `zorginstituut` | Zorginstituut Nederland | Zorgverzekering en basispakket |
| `nctv` | NCTV | Terrorisme en dreigingsniveau |
| `sodm` | Staatstoezicht op de Mijnen | Gaswinning en aardbevingen in Groningen |
| `dji` | Dienst Justitiële Inrichtingen | Gevangenissen |
| `inspectie-jenv` | Inspectie Justitie en Veiligheid | Politie, justitie |
| `koninklijkhuis` | Koninklijk Huis | De koninklijke familie |

Samen leveren de bronnen ongeveer 40 tot 60 berichten per dag op. De meeste komen van de politie, het OM en de Rijksoverheid. Een deel ervan laat de AI weg omdat het te dun is.

Artikelen van NOS, AD, De Telegraaf en andere media worden **niet** overgenomen. Daar zit auteursrecht op, ook als je ze herschrijft.

Wil je een bron toevoegen? Staat de site op hetzelfde platform als rijksoverheid.nl en staat er "CC0" op de pagina `/copyright`, dan is het één regel in `src/sources/index.js`. Voor andere bronnen maak je een bestand naar het voorbeeld van `politie.js`. Gebruik alleen bronnen met een open licentie.

Bijvoorbeeld het RIVM, DUO en de Kansspelautoriteit zitten er bewust niet in: die behouden hun auteursrecht.

## Redactie en de AI-regels

Sinds 2 augustus 2026 moet AI-tekst over nieuws volgens de Europese AI-verordening (artikel 50) herkenbaar zijn als AI. Dat hoeft niet als een mens het artikel nakijkt en de redactie er verantwoordelijk voor is.

- **`PUBLISH_MODE=review`** (standaard): elk artikel wacht in `/redactie` tot iemand het goedkeurt. Goedgekeurde artikelen krijgen **geen** AI-label en verschijnen onder "Redactie JongVandaag".
- **`PUBLISH_MODE=auto`**: artikelen gaan direct online, met een korte AI-melding onderaan.

Tip: laat een paar jongeren als redacteur meedraaien. Ze krijgen dezelfde login, lezen mee, passen koppen aan en keuren goed. Dat is ook echt "door jongeren".

---

## Snel installeren (aanrader)

Op een verse Hetzner-server (Ubuntu of de app "Docker CE"), ingelogd als root. Eerst geef je de server leestoegang tot de privé-repository:

```bash
ssh-keygen -t ed25519 -f ~/.ssh/github -N "" -C "jongvandaag-server"
```

```bash
cat ~/.ssh/github.pub
```

Zet die regel op GitHub bij de repository: **Settings → Deploy keys → Add deploy key**, zonder schrijfrechten. Daarna haal je de code op:

```bash
GIT_SSH_COMMAND="ssh -i ~/.ssh/github -o StrictHostKeyChecking=accept-new" git clone git@github.com:RobertMakkink/jongvandaag.git
```

Dan installeer je alles in één keer:

```bash
cd jongvandaag && git config core.sshCommand "ssh -i ~/.ssh/github" && bash scripts/install.sh
```

Het script stelt een paar vragen: domein, hoofdredacteur, e-mail en API-sleutel. Daarna doet het de rest:

- Docker installeren als dat nog niet is gebeurd
- `.env` invullen, met een sterk wachtwoord en een geheime meldingen-link
- de firewall instellen, zodat alleen poort 22, 80 en 443 openstaan
- de site en de nieuwsmachine starten
- het **startpakket** toevoegen: 14 artikelen met foto's die klaarstaan in `/redactie`
- een **dagelijkse back-up** inplannen in `/root/jongvandaag-backups`
- alles controleren, en je login en de DNS-instructies laten zien

Later updaten doe je met `bash scripts/update.sh`.

## Installeren op je eigen server (stap voor stap)

Je hebt nodig:

- een Linux-server (VPS) met minimaal 1 GB geheugen
- Docker
- je domeinnaam

### 1. DNS

Laat bij je domeinprovider `jongvandaag.nl` en `www.jongvandaag.nl` met een A-record naar het IP-adres van je server wijzen.

### 2. Docker installeren (eenmalig)

```bash
curl -fsSL https://get.docker.com | sh
```

### 3. Bestanden op de server zetten en instellen

Haal de code op en maak je instellingenbestand:

```bash
git clone https://github.com/RobertMakkink/jongvandaag.git
```

```bash
cd jongvandaag && cp .env.example .env && nano .env
```

Vul in `.env` minimaal deze waarden in:

- `ADMIN_PASSWORD`: een lang wachtwoord (minimaal 12 tekens)
- `ANTHROPIC_API_KEY`: aan te maken op console.anthropic.com
- `EDITOR_NAME`: naam van de hoofdredacteur (komt op `/colofon`)
- `CONTACT_EMAIL`: een e-mailadres waarop lezers je kunnen bereiken

Foto's werken zonder sleutel. Pexels en Pixabay zijn optioneel.

### 4. Starten

```bash
docker compose up -d --build
```

Caddy vraagt automatisch een HTTPS-certificaat aan. Na een minuut staat de site op https://jongvandaag.nl.

### 5. Controleren

```bash
docker compose run --rm web npm run check
```

Daarna log je in op **https://jongvandaag.nl/redactie** met `ADMIN_USER` en `ADMIN_PASSWORD`.

### Handige commando's

Logboek van de nieuwsmachine bekijken:

```bash
docker compose logs -f worker
```

Alles herstarten, bijvoorbeeld na een wijziging in `.env`:

```bash
docker compose restart
```

Updaten nadat je nieuwe bestanden hebt neergezet:

```bash
docker compose up -d --build
```

Back-up maken van de database en de foto's:

```bash
docker run --rm -v jongvandaag_storage:/data -v $PWD:/backup alpine tar czf /backup/backup-$(date +%F).tgz -C /data .
```

## Checklist: live gaan

| ✔ | Wat |
|---|---|
| ☐ | Server met Docker draait en `jongvandaag.nl` + `www` wijzen ernaar (A-record) |
| ☐ | `.env` ingevuld: `ADMIN_PASSWORD`, `ANTHROPIC_API_KEY`, `EDITOR_NAME`, `CONTACT_EMAIL`, `SITE_URL=https://jongvandaag.nl` |
| ☐ | Maandlimiet ingesteld in de Anthropic Console |
| ☐ | `docker compose up -d --build` gedraaid en `npm run check` geeft geen ❌ |
| ☐ | Ingelogd op `/redactie` en het eerste artikel goedgekeurd |
| ☐ | Telefoonmelding (ntfy) werkt |
| ☐ | Sitemaps aangemeld in Google Search Console (`/sitemap.xml` en `/sitemap-news.xml`) |
| ☐ | Back-up ingesteld (zie hieronder) |

Let op: als `jongvandaag.nl` nu nog naar de oude WordPress-site wijst, verdwijnen de oude berichten zodra je de DNS omzet. Wil je die bewaren, maak dan eerst een export in WordPress (Extra → Exporteren).

## Foto's

Elk artikel krijgt automatisch een rechtenvrije sfeerfoto. Een API-sleutel is daarvoor niet nodig.

| Bron | Licentie | Sleutel nodig? |
|---|---|---|
| Openverse: StockSnap, Flickr en meer | Alleen CC0 en publiek domein | Nee |
| Wikimedia Commons | Alleen CC0 en publiek domein, en alleen foto's vanaf 2000 | Nee |
| Pexels / Pixabay | Eigen licentie, vrij te gebruiken | Ja, gratis (optioneel) |

Bij CC0 en publiek domein hoef je geen fotograaf te vermelden. De herkomst en licentie van elke foto worden intern bewaard en staan bij het artikel in het redactiescherm.

Foto's met mensen, portretten, kinderen, schilderijen en logo's worden automatisch overgeslagen. Zo komt er nooit een willekeurig gezicht naast een 112-bericht te staan. Vindt het systeem niets goeds, dan krijgt het artikel een gekleurde cover.

Bevalt een foto niet? Open het artikel in het redactiescherm en vul bij **Andere foto zoeken** een Engelse zoekterm in, bijvoorbeeld `train station` of `police car`. Artikelen die nog geen foto hebben, voorzie je alsnog van een foto met:

```bash
docker compose run --rm web npm run fotos
```

## Lokaal uitproberen zonder server

Hiervoor heb je Node.js 22.13 of nieuwer nodig.

```bash
npm install
```

Zet eerst een paar voorbeeldartikelen klaar. Ze zijn verzonnen en hebben een DEMO-label:

```bash
npm run demo
```

Start de website:

```bash
ADMIN_PASSWORD=test1234567890 npm start
```

Open daarna http://localhost:3000. Wil je ook de nieuwsmachine starten, doe dat in een tweede terminal:

```bash
npm run worker
```

De demo-artikelen haal je weg via **Redactie → Status → Demo-artikelen verwijderen**.

## Snel keuren (redactie)

Open **`/redactie/snel`**, of tik op de melding op je telefoon. Je ziet steeds één artikel helemaal, met onderaan grote knoppen:

- **✓ Online:** het artikel gaat online, of de AI-melding verdwijnt als het al online stond.
- **✗ Weg:** afwijzen of offline halen.
- **Later:** dit artikel even overslaan.
- **Bewerk:** het artikel aanpassen.

Je krijgt eerst het verse nieuws te zien en daarna het archief.

Met `PUBLISH_MODE=auto` gaat elk artikel meteen online, met een AI-melding. Zodra jij het goedkeurt, verdwijnt die melding. Zo ben je als eerste online en keur je daarna in je eigen tempo goed.

## RSS-feeds

| Feed | Adres |
|---|---|
| Al het nieuws | `/feed.xml` |
| Per rubriek | bijvoorbeeld `/rubriek/112/feed.xml` of `/rubriek/internationaal/feed.xml` |
| Per plaats | bijvoorbeeld `/almere/feed.xml` of `/flevoland/feed.xml` |

## Handige scripts

| Script | Wat het doet |
|---|---|
| `docker compose run --rm web npm run -s fotos` | Geeft alle artikelen zonder foto alsnog een rechtenvrije foto, ook artikelen die al online staan |
| `docker compose run -d --name jv-fotos web npm run -s fotos -- --alles` | Geeft álle artikelen een Nederlandse foto die bij het onderwerp past (vervangt ook bestaande foto's; volgen met `docker logs --tail 3 jv-fotos`) |
| `docker compose run --rm web npm run -s herindelen` | Verplaatst artikelen over het buitenland naar de rubriek Internationaal (met Haiku, kost minder dan $1) |

## Als eerste zijn

Zo komt nieuws zo snel mogelijk op de site:

| Wat | Instelling | Effect |
|---|---|---|
| Snelle bronnen vaak checken | `FAST_INTERVAL_MIN=2` | Politie, OM, KNMI en Rijksoverheid worden elke 2 minuten gecheckt |
| Vers nieuws voorrang | `BREAKING_MINUTES=90` | Berichten van minder dan 90 minuten oud worden meteen geschreven, de rest wordt over de dag verspreid |
| Meerdere tegelijk | `AI_CONCURRENCY=3` | Drie artikelen tegelijk schrijven |
| Snellere AI | `AI_SPEED=fast` | Tot 2,5× sneller, maar 2× zo duur. `AI_EFFORT=low` helpt ook |
| **Melding op je telefoon** | `NTFY_URL=…` | Je krijgt meteen een melding met een knop naar "goedkeuren". In de redactiestand is wachten op goedkeuring de grootste vertraging, dus dit levert het meeste op |
| Zoekmachines inseinen | `INDEXNOW_KEY=…` | Bing, Yandex en andere zoekmachines krijgen direct een seintje als er een artikel online komt |
| Google | – | Meld in Google Search Console de sitemaps `/sitemap.xml` en `/sitemap-news.xml` aan, en schrijf je in bij Google Nieuws (Publisher Center) |

Melding op je telefoon instellen:

1. Installeer de gratis app **ntfy** (iPhone of Android).
2. Verzin een lange, geheime naam, bijvoorbeeld `jongvandaag-x7k2p9q4`, en abonneer je daarop in de app.
3. Zet in `.env`: `NTFY_URL=https://ntfy.sh/jongvandaag-x7k2p9q4`
4. Herstart: `docker compose restart`

In het redactiescherm zie je bij **Status** hoeveel minuten er gemiddeld zitten tussen het bronbericht en het klaar artikel.

Eerlijk is eerlijk: grote media horen veel nieuws via eigen verslaggevers of het ANP, nog vóór de politie of het OM iets publiceert. Bij nieuws dat via deze officiële bronnen naar buiten komt, kun je wel heel snel zijn.

## Archief 2026 (nieuws van eerder dit jaar)

Met het archief krijgen de plaatspagina's meteen inhoud. Het script haalt alle berichten op vanaf een datum die je kiest, van de politie (via de API) en van de overheidssites (via hun sitemap). Daarna herschrijft het ze met het goedkope model **Claude Haiku 5.5**. Je kunt het zo starten:

```bash
docker compose run -d --name jv-archief web npm run -s archief -- --van 2026-01-01
```

Meekijken doe je met het commando hieronder. Met **Ctrl+C** stop je alleen het meekijken; het archief loopt dan gewoon door.

```bash
docker logs -f jv-archief
```

- **Eerlijke datums:** elk archiefartikel toont "Archief · nieuws van [datum]". De publicatiedatum is gewoon de dag waarop het archief is gevuld. Er wordt dus niets teruggedateerd.
- **AI-melding:** de archiefartikelen gaan direct online met een AI-melding, omdat niemand ze vooraf heeft nagelezen. In het redactiescherm onder **Archief** kun je ze alsnog nalezen en goedkeuren, dan verdwijnt de melding bij dat artikel.
- **Waar het verschijnt:** op `/archief`, in de rubrieken en op de plaatspagina's. Niet op de voorpagina, niet in "Net binnen" en niet in de nieuws-sitemap.
- **Budget:** het script stopt vanzelf bij `--budget 45` (in dollars). Voor ongeveer 4.500 artikelen met Haiku verwacht je zo'n $5 tot $15. Bij **Redactie → Status** zie je de voortgang en de kosten.
- **Hervatten:** stopt het script of herstart de server, start het dan gewoon opnieuw. Wat al klaar is, wordt overgeslagen.
- **Foto's:** standaard krijgen archiefartikelen een gekleurde cover. Met `--fotos` zoekt het script ook rechtenvrije foto's, maar dat duurt een stuk langer.
- **Duur:** in totaal ongeveer 2 tot 3 uur. Het ophalen kost ongeveer 45 minuten, het schrijven de rest.

Als het klaar is, ruim je de container op met `docker rm jv-archief`.

## Team, passen en accounts

Onder **🙋 Team** in de redactie staan de profielen van de redactie. Iedereen met een profiel kan zijn eigen naam, functie, foto en stukje "over mij" aanpassen. Beheerders zien alle profielen en de aanmeldingen van nieuwe vrijwilligers.

- **Pas, account en profiel horen bij elkaar.** Maak je onder 🪪 Passen een nieuwe pas, dan wordt er standaard meteen een account gemaakt (gebruikersnaam zoals `sanne.jansen`). Het wachtwoord zie je één keer: geef het persoonlijk door. Bestaat er al een account met precies dezelfde naam, dan wordt de pas daaraan gekoppeld. Je kunt ook "Geen account" kiezen of een bestaand account koppelen. Bij oude passen zonder account staat een knop **Account**.
- **Profiel op /team:** een profiel komt pas online als je "Zichtbaar op /team" aanvinkt. Doe dat alleen als die persoon het goed vindt. De pasfoto kan als profielfoto.
- **Namen boven artikelen:** schrijft iemand een artikel zelf (Nieuw artikel → zelf schrijven), dan staat er "Door" en de naam. Keurt iemand een AI-artikel goed, dan staat er "Nagelezen door" met naam en foto, en dat artikel komt op het profiel onder "Nagelezen". In de editor kun je de auteur ook zelf kiezen, maar alleen voor iemand die het artikel echt zelf schreef of grotendeels herschreef.
- **Correcties:** feitelijke fout verbeterd? Zet in de editor bij ✎ Correctie wat er fout was en wat er nu klopt. Dat komt onder het artikel, op `/correcties` en in de zoekmachinegegevens. Taalfouten hoef je niet te melden.
- **Vrijwilligers:** aanmelden kan op `/vrijwilliger`. Je krijgt een melding (zonder naam). Bij Team → Aanmeldingen klik je op Aannemen; daarna maak je de redactiepas, en daarmee meteen het account. Aanmeldingen worden zes maanden na aannemen of afwijzen vanzelf verwijderd.
- **Hoe wij werken** (`/hoe-wij-werken`) legt uit waar het nieuws vandaan komt, hoe jullie AI gebruiken en wat jullie doen bij fouten. Lees de tekst een keer door en pas hem aan als iets niet klopt (`src/views/team.js`).

## Elke dag meer berichten

| Instelling | Standaard | Betekenis |
|---|---|---|
| `START_PER_DAY` | 20 | Aantal artikelen op dag 1 |
| `GROWTH_PER_DAY` | 5 | Elke dag komen er zoveel bij |
| `MAX_PER_DAY` | 300 | Hoger gaat het niet |

Met deze standaard maakt de site op dag 10 65 artikelen en op dag 30 165. Het systeem spreidt ze over de dag.

Het aantal artikelen kan nooit hoger zijn dan wat de bronnen aanleveren: ongeveer 40 tot 60 per dag. Wil je alles meteen plaatsen, zet `START_PER_DAY` dan hoger dan dat, bijvoorbeeld op 100.

## Kosten

| Onderdeel | Kosten |
|---|---|
| Server | Een kleine VPS kost ongeveer €5 tot €10 per maand |
| Claude, `claude-sonnet-5-5` (standaard, zonder nadenken) | Ongeveer $0,015 per artikel: met €2 per dag ongeveer 90 tot 110 artikelen. Met `AI_NADENKEN=aan` ongeveer het dubbele per artikel |
| Korte meldingen (P2000, NS, NL-Alert, aardbevingen) | Met `claude-haiku-5-5`: ongeveer $0,002 per melding (`AI_MODEL_KORT`, welke bronnen: `KORT_BRONNEN`) |
| Claude, `claude-haiku-5-5` | Ongeveer $0,002 per artikel, wel eenvoudiger geschreven |
| Claude, `claude-opus-5-5` (beste kwaliteit) | Ongeveer $0,06 per artikel |
| Radar: officiële bron zoeken (Haiku) | Zoekopdrachten kosten 1 cent per stuk, ongeveer 5 cent per verhaal |
| Voorfilter, dubbel-check, foto kiezen (Haiku) | Fracties van een cent per bericht |
| Foto's (Openverse, Commons, Pexels, Pixabay) | Gratis |

Je kiest het model voor het schrijven met `AI_MODEL` in `.env`. Is het dagbudget op, dan gaan de belangrijkste berichten voor (P2000, nieuws op meerdere sites, daarna het nieuwste).

**Maandbudget**: de AI geeft nooit meer uit dan `AI_MAANDBUDGET` euro per kalendermaand (standaard 50). Dat is een harde grens voor alles: artikelen, radar, foto's, voorfilter, dubbel-check, archief, de scripts en de knoppen van de redactie. De AI stopt net vóór de grens (met een kleine marge voor aanvragen die nog bezig zijn). Je krijgt een melding bij 80% en als het op is. Wat er nog over is, wordt eerlijk verdeeld over de dagen die nog komen, zodat het geld niet halverwege de maand op is.

**Dagbudget**: daarnaast geeft de AI nooit meer uit dan `AI_DAGBUDGET` euro per dag (standaard 2). We rekenen voorzichtig met 1 dollar = 1 euro, dus de echte rekening blijft er altijd iets onder. Verdeling:

- Gewone artikelen stoppen bij 90% van het budget. De rest blijft in de rij en gaat de volgende dag verder (berichten ouder dan 48 uur vervallen).
- De radar zoekt zelf officiële bronnen tot 50% van het budget, zodat er altijd genoeg overblijft voor gewone artikelen.
- Breaking nieuws (P2000) en wat jullie zelf aanklikken gaan door tot 100%.
- Is het budget op, dan krijg je één melding op je telefoon.

Wat het precies kost, per onderdeel, zie je in de redactie onder **📊 Bezoekers → 🤖 AI-kosten**. Zet voor de zekerheid ook een maandlimiet in de Anthropic Console.

## Plaatsenlijst bijwerken

Gemeenten worden soms samengevoegd. De lijst komt uit de open PDOK Locatieserver en CBS-gegevens (CC0). Je werkt hem bij met:

```bash
npm run build:places
```

## Mappen

```
src/server.js        website en redactiescherm
src/worker.js        nieuwsmachine (draait continu)
src/pipeline.js      ophalen → herschrijven → plaatsen → foto → opslaan
src/writer.js        de AI-schrijfinstructies (hier pas je de toon aan)
src/sources/         nieuwsbronnen
src/places.js        provincies, gemeenten, woonplaatsen en plaatsherkenning
src/views/           alle pagina's (HTML)
public/              stijl, scripts, lettertypes, iconen
data/                plaatsen en kaart van Nederland
```

## Foto's

De site zoekt bij elk artikel een **Nederlandse** foto die bij het onderwerp past, op Wikimedia Commons:

1. de plek + het onderwerp (bv. station Lelystad bij treinnieuws uit Lelystad);
2. het onderwerp in Nederland (Nederlandse politieauto's, NS-treinen, het Binnenhof, een Nederlandse basisschool);
3. de plek zelf (bij 112-nieuws alleen herkenningspunten zoals het station of het centrum, nooit een woonhuis);
4. een Nederlandse foto die bij de rubriek past.

Er komen geen foto's met herkenbare mensen, geen foto's van een échte brand, ongeluk of misdaad (dat zet lezers op het verkeerde been), en geen oude archieffoto's. Buitenlands nieuws mag een buitenlandse foto krijgen.

Veel Nederlandse foto's hebben een **CC BY**- of **CC BY-SA**-licentie: gratis te gebruiken, mits de naam van de fotograaf erbij staat. Die staat daarom klein onder de foto ("Foto ter illustratie: Jan Jansen, CC BY-SA 4.0, via Wikimedia Commons"). Dat is een eis van de licentie, geen nieuwsbron. In de redactie kun je per artikel zelf zoeken ("station Almere", "politieauto") of automatisch een andere foto laten kiezen.

## Vindbaar in Google (SEO)

Wat de site zelf al doet:

- **Elke plaats en elke rubriek per plaats heeft een eigen pagina** met de zoekwoorden die mensen intypen: `/almere` ("Almere nieuws"), `/almere/112` ("112 Almere: politie, brand en ongelukken"), `/lelystad/verkeer`, `/utrecht/wonen`... Pagina's zonder (genoeg) nieuws krijgen `noindex`, zodat Google geen lege pagina's ziet.
- **Gestructureerde gegevens** (schema.org): NewsArticle met foto, datum, plaats en rubriek; kruimelpad; NewsMediaOrganization; CollectionPage met de artikelen. Zo kan Google je artikelen tonen in Top stories, Google Nieuws en Discover.
- **Grote foto's in Google Discover** (`max-image-preview:large`, foto's van 1200 px breed).
- **Sitemaps**: `/sitemap.xml` (overzicht) met pagina's, plaatsen, artikelen per maand (met foto's) en `/sitemap-news.xml` (Google Nieuws, laatste 48 uur).
- **Snel**: de hoofdfoto wordt vooraf geladen, kleinere foto's op de telefoon, lazy loading, compressie.
- **Interne links**: kruimelpad boven elk artikel, plaatsnamen in de tekst linken naar de plaatspagina, "Meer uit <plaats>".
- **Nette adressen**: geen dubbele pagina's (hoofdletters en een `/` aan het eind worden doorgestuurd), `www` → zonder `www`, altijd https.
- **IndexNow**: Bing (en dus ook ChatGPT-zoeken, DuckDuckGo en Ecosia) hoort meteen dat er een nieuw artikel is.

Wat jij één keer moet doen (pas als het domein werkt, dus na de DNS-wijziging bij STRATO):

1. **Google Search Console**: ga naar search.google.com/search-console, kies "URL-voorvoegsel", vul `https://jongvandaag.nl` in, kies "HTML-tag" en zet de code in `.env` bij `GOOGLE_SITE_VERIFICATION=`. Daarna `bash scripts/update.sh` en op "Verifiëren" klikken.
2. Dien in Search Console bij **Sitemaps** in: `sitemap.xml` en `sitemap-news.xml`.
3. **Bing Webmaster Tools** (bing.com/webmasters): "Importeren uit Google Search Console" is het snelst. Of de code in `BING_SITE_VERIFICATION=` zetten.
4. **Google Publisher Center** (publishercenter.google.com): voeg je publicatie toe, met logo en de rubrieken. Dat helpt voor Google Nieuws.
5. Zet je Instagram/TikTok/etc. in `SOCIAL_LINKS=` (met komma's).

Tips voor de redactie: een duidelijke kop met de plaatsnaam erin ("Brand in schuur in Dronten") scoort beter dan een vage kop, en hoe sneller na het nieuws, hoe beter (Top stories).

## Nieuwsradar

In de redactie onder **📡 Radar** zie je wat NOS (ook Jeugdjournaal) en de regionale omroepen publiceren: elke 3 minuten bijgewerkt, gegroepeerd per nieuwsonderwerp, met op hoeveel sites het staat.

- **Nog niet bij ons**: wat anderen hebben en wij (nog) niet.
- **⚡ Maak artikel van vrije bron**: als hetzelfde nieuws ook bij politie.nl, het OM of de overheid staat, schrijft de site er met één klik een eigen artikel van. Dat komt in Snel keuren.
- **✍️ Zelf schrijven**: maakt een concept dat je in je eigen woorden afmaakt (feiten zelf checken). Concepten staan onder "Concepten".
- Staat iets op **3 of meer sites** en hebben wij het nog niet, dan krijg je een melding op je telefoon (ntfy).

De radar bewaart alleen koppen en links, alleen voor de redactie. Er wordt niets van andere sites overgenomen of gepubliceerd: ook herschreven blijft hun tekst van hen. AD, NU.nl, RTL, Telegraaf, Volkskrant en NRC blokkeren automatisch lezen; die slaan we over. Extra feeds: `RADAR_FEEDS="Naam|https://...,Naam 2|https://..."` in `.env`. Uitzetten: `RADAR=uit`.

## P2000-ontvanger (live alarmeringen)

P2000 is het alarmeringsnetwerk van brandweer en hulpdiensten. Elke melding gaat via alle zendmasten tegelijk, dus **één ontvanger ontvangt heel Nederland**. Openbare P2000-sites (alarmeringen.nl, p2000.page) blokkeren automatisch ophalen, daarom gebruikt de site een eigen ontvanger. Die is ook nog eens het snelst: meldingen staan binnen seconden in de redactie.

Wat de site ermee doet:

- **Ernstig** (grote/zeer grote brand, middelbrand, explosie, instorting, gevaarlijke stoffen, ongeluk met trein of vliegtuig, persoon te water, GRIP): melding op je telefoon én meteen een kort breaking-bericht bovenaan Snel keuren (zonder huisnummer, zonder medische details).
- **Belangrijk** (woningbrand met spoed, beknelling, traumaheli, gaslek): zichtbaar in de radar.
- **Weg**: ambulanceritten, reanimaties, automatische brandmeldingen, kleine meldingen. Die worden niet eens bewaard.

### Zo zet je hem op

1. Koop een **RTL-SDR-stick met antenne** (bijv. "RTL-SDR Blog V4", ongeveer € 40) en gebruik een computer die altijd aan staat (Raspberry Pi 4/5, oude laptop of mini-pc met Linux). Zet de antenne zo hoog mogelijk bij een raam.
2. Maak op de server een geheime sleutel en zet die in `.env`:

   ```bash
   echo "P2000_TOKEN=$(openssl rand -hex 24)" >> .env && bash scripts/update.sh && grep P2000_TOKEN .env
   ```

3. Op de ontvanger-computer:

   ```bash
   sudo apt install -y rtl-sdr multimon-ng curl git
   git clone https://github.com/RobertMakkink/jongvandaag.git
   SITE=https://jongvandaag.nl TOKEN=<de sleutel> bash jongvandaag/scripts/p2000-ontvanger.sh
   ```

4. Automatisch starten na een herstart: zet in `crontab -e` de regel
   `@reboot SITE=https://jongvandaag.nl TOKEN=<de sleutel> bash /home/<jij>/jongvandaag/scripts/p2000-ontvanger.sh >> /tmp/p2000.log 2>&1`

Heb je toestemming van een P2000-dienst om hun feed te gebruiken (sommige bieden een betaald abonnement), zet die dan in `P2000_FEED=` (RSS). Uitzetten: `P2000=uit`. Alleen meldingen, geen automatisch bericht: `P2000_ARTIKEL=uit`.

## Nieuwe bronnen en instellingen

| Instelling in `.env` | Wat |
|---|---|
| `NS_API_KEY=` | Gratis sleutel van apiportal.ns.nl (product "Ns-App"): treinstoringen direct op de site |
| `P2000_TOKEN=` | Geheime sleutel voor de eigen P2000-ontvanger |
| `AI_MAANDBUDGET=50` | Maximaal aan AI per kalendermaand, in euro (harde grens) |
| `AI_DAGBUDGET=2` | Maximaal aan AI per dag, in euro (0 = alleen de maandgrens) |
| `AI_NADENKEN=uit` | Nadenken vóór het schrijven uit (standaard, ongeveer de helft goedkoper) of `aan` |
| `AI_MODEL_KORT=claude-haiku-5-5` | Model voor korte automatische meldingen (P2000, NS, NL-Alert, aardbevingen) |
| `RADAR_MODEL=` | Model voor het zoeken naar officiële bronnen (standaard `claude-haiku-5-5`; het artikel zelf schrijft `AI_MODEL`) |
| `WHATSAPP_TIP=` | Telefoonnummer voor tips via WhatsApp, met landcode zonder + (bv. 31612345678). Gebruik een apart nummer (bv. WhatsApp Business). |
| `RADAR_FEEDS=` | Extra feeds voor de radar, bv. lokale nieuwssites: `Naam|https://.../rss,...` |

Gemeenten, provincies, veiligheidsregio's en GGD'en: draai één keer `docker compose run --rm web npm run -s overheidsfeeds` (duurt 10-20 minuten). Daarna haalt de site hun nieuws vanzelf op.

Redactieleden toevoegen: **👥 Gebruikers** in de redactie (alleen voor beheerders).

## Liveblog

Bij groot nieuws dat zich ontwikkelt: open het artikel in de redactie en klik rechts op **"Maak er een liveblog van"**. Plaats updates via de rode **🔴 Live**-knop in het menu (werkt goed op je telefoon). Lezers zien de updates vanzelf binnenkomen (elke 20 seconden), de voorpagina toont een LIVE-balk, en Google krijgt het als liveblog (kans op het LIVE-label in Top stories).

Bij hele grote incidenten via P2000 (zeer grote brand, explosie, GRIP, trein- of vliegtuigongeluk) wordt het breaking-bericht automatisch een liveblog. Nieuwe alarmeringen ("traumaheli opgeroepen", opschaling) en nieuwe officiële berichten over hetzelfde nieuws komen erin als **voorstel**: pas de tekst aan en klik op Plaats. Klaar? "Liveblog afsluiten".

## Verkeersongelukken

Elke 3 minuten haalt de site de ongelukken op uit de open data van het NDW (Nationaal Dataportaal Wegverkeer): wat Rijkswaterstaat, provincies en gemeenten zelf melden. Ze staan in de radar bij "🚨 112 live", met weg en plaats (via PDOK). Meldt P2000 op dezelfde plek ook brandweer of een traumaheli, dan voegt de site ze samen en wordt het een ernstig incident (melding op je telefoon en meteen een breaking-bericht). Uitzetten: `NDW=uit`.

## 🤖 Schrijf nu met AI (radar)

Bij elk radarbericht dat wij nog niet hebben staat de knop **🤖 Schrijf nu met AI**:

1. Hebben we al een vrije bron (politie, OM, gemeente...)? Dan schrijft de site die meteen, vóór al het andere.
2. Anders zoekt de AI zelf op officiële websites (politie.nl, OM, gemeente, veiligheidsregio, Rijksoverheid, Rechtspraak) naar dezelfde gebeurtenis en schrijft vanuit die bron. De koppen van andere media zijn alleen een aanwijzing waar hij moet zoeken; hun tekst wordt niet gebruikt.
3. Geen officiële bron gevonden? Dan staat dat bij het bericht. Zelf checken (bellen of mailen), of later nog eens proberen.

Het artikel komt bovenaan Snel keuren en je krijgt de melding met ✓ Online. Kosten: ongeveer 10 tot 50 cent per keer.

## Meer en sneller plaatsen

Standaard (aan te passen in `.env`): 200 artikelen op de eerste dag, elke dag 25 meer, tot maximaal 1000 per dag. Snelle bronnen worden elke minuut gecheckt, de rest elke 5 minuten, en er worden 6 artikelen tegelijk geschreven. Een artikel kost met Opus ongeveer 2 tot 5 cent; bij 1000 per dag is dat 20 tot 50 dollar per dag. Zet `MAX_PER_DAY` lager als je dat te veel vindt. Nog sneller schrijven kan met `AI_SPEED=fast` (ongeveer 2,5 keer sneller, dubbele prijs).

De voorpagina laat niet alles zien: het grootste nieuws, een korte "Net binnen", en per rubriek een tegel ("23 vandaag") en drie verhalen. Al het nieuws op volgorde staat op /net-binnen; per onderwerp op de rubriekpagina's, met filter per provincie en "meest gelezen deze week".

## Live pagina's

Voorpagina, /net-binnen, rubrieken en alle plaats-, gemeente- en provinciepagina's kijken elke 10 seconden of er iets nieuws is. Nieuwe berichten schuiven er bovenaan in met een rood NIEUW-label; lezers hoeven niet te verversen.

- **Voorpagina = groot nieuws**: landelijk nieuws, nieuws dat op meerdere sites staat, liveblogs, politiek en buitenland. Klein lokaal nieuws staat op de plaatspagina's, de rubrieken en /net-binnen.
- **🚨 Live in de buurt** op elke plaatspagina: branden, ongelukken en gaslekken in die plaats of provincie (uit P2000 en NDW), zonder huisnummers en zonder medische meldingen.

### Automatisch: groot nieuws meteen maken

Staat een verhaal op 3 of meer nieuwssites en hebben wij het nog niet, dan start de site zelf "Schrijf nu met AI": eerst een vrije bron die we al hebben, anders zoekt de AI de officiële bron. Nog geen officiële bron? Na 20 minuten opnieuw, maximaal 3 keer. Instellen: `RADAR_AUTO_SITES=3` (vanaf hoeveel sites), uitzetten met `RADAR_AUTO=uit`.
