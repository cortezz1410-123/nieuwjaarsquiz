# De Grote Vrienden Nieuwjaarsquiz

Quiz-app voor een avond met vrienden rond oud en nieuw. Elk team antwoordt op zijn eigen gsm, zonder account.

- Teams: open de link of scan de QR-code op het tv-scherm.
- Quizmaster: open de pagina met `#jury` achter de link en typ de pincode.
- Oefenen zonder pincode: zet `?oefen#jury` achter de link.
- Servertest: zet `?diag` achter de link.

De app is een kopie van een kerstquiz, met eigen vragen, foto's, tekeningen en pincode. De twee quizzen bewaren hun gegevens apart en storen elkaar niet, ook niet op hetzelfde toestel.

## Vóór het feest

- **Speelduur:** kies in het jurypaneel bij **Alles klaar?** of je alles speelt (± 2,5 uur), kort speelt (zonder reservevragen) of **één uur** speelt met een kleinere keuze van rondes.
- **Muziek:** bij sommige vragen speelt de jury zelf een liedje af. Het jurypaneel zegt welk, met een link naar YouTube en Spotify. Gebruik een ander toestel dan de tv, want de titel verklapt het antwoord. Teams en tv zien de titel niet.
- **Reserve op papier:** open `vragen.html`, typ de pincode en kies **Afdrukken of bewaren als pdf**. Je krijgt de vragen met antwoorden, woordkaartjes, bladen per team en een scoreblad, voor als het internet uitvalt.

## Op de avond zelf

- Laat elk toestel de pagina herladen als er net iets aan de quiz gewijzigd is. Oude en nieuwe versies zien elkaar niet.
- Kijk in het jurypaneel bij **Alles klaar?** of servers, teams, tv en geluid in orde zijn. Browsers spelen pas geluid na één klik op het tv-scherm.
- Meerkeuze en waar/niet waar sluiten **vanzelf** drie seconden nadat elk team gekozen heeft. Getypte antwoorden wachten op de timer of de jury. Uitzetten kan onder de timer.
- De **aftelklok naar middernacht** staat onderaan in het jurypaneel, en het laatste halfuur van het jaar bovenaan. Een open vraag gaat in pauze. Om 0.00 uur knalt de kurk; daarna speel je gewoon verder. Met **Proef** zie je de laatste 20 seconden.
- Na de vriendenronde toont **Toon wie wat schreef** per vraag de antwoorden van alle teams.
- Na elke ronde staat er hoelang het nog duurt, met een knop **Naar de finale** om vroeger te stoppen.
- Staat er **gsm niet verbonden** bij een team, laat dat team de pagina dan opnieuw openen.
- Maak je een nieuwe code, dan gaan open gsm's en tv-schermen vanzelf mee; teams tikken enkel nog op Meedoen.
- Valt een gsm uit? Open op een andere gsm de teamlink en typ de **overnamecode**. Die staat in het jurypaneel bij Teams.
- Kwam een antwoord te laat binnen, dan staat er bij de jury een knop **Toch meetellen**.
- Toon de oplossingen na een ronde **één voor één**: de labels van de teams vallen op tv bij hun antwoord, daarna lopen de foute glazen leeg en blijft het juiste vol. Elke gsm toont dan of het team juist was.
- De knoppen op het tv-scherm (geluid, jury) verschijnen als je de muis beweegt.
- Net na het sluiten van een vraag zijn de juryknoppen even grijs: dan komen de laatste antwoorden binnen.
- **Oplossing nu tonen** (na het sluiten van een vraag) toont meteen het juiste antwoord op tv en gsm. Na de ronde komen dan alleen de overige oplossingen aan de beurt.
- **Pauze** verbergt de vraag en zet de klok stil. Met **Verder spelen** gaat alles verder waar het stopte.
- Na de finale kan elke gsm de eindstand als afbeelding bewaren.
- Een dubbelklik telt als één klik, zodat je geen vraag of plaats overslaat.

## Online zetten

De quiz draait gratis op GitHub Pages. Eén keer instellen volstaat:

1. Ga in deze repository naar **Settings** en dan **Pages**.
2. Kies bij **Source** voor **Deploy from a branch**.
3. Kies de branch **main** en de map **/ (root)** en klik op **Save**.

Na een minuut of twee staat de quiz op `https://<jouw naam>.github.io/nieuwjaarsquiz/`.

## Vragen wijzigen

1. Open `vragen.html` achter de link van de quiz en typ de pincode.
2. Pas de tekst aan. De pagina meldt meteen wat er niet klopt.
3. Klik op **Versleutelen en vragen.js downloaden**.
4. Zet dat bestand op GitHub in de map `js`, over het oude `vragen.js`.

Doe dit niet tijdens een quiz. Bewaar de leesbare vragen nooit op GitHub.

| `kind` van de ronde | Wat een vraag nodig heeft |
| --- | --- |
| `mc` (meerkeuze) | `q`, `opts`, `a` (0 = A, 1 = B, …), `show` |
| `tf` (waar of niet waar) | `q`, `a` (`true` of `false`), `show` |
| `open` | `q`, `show` en `acc` (lijst juiste antwoorden), `num` (een getal) of `all` (lijst van onderdelen, elk met zijn juiste antwoorden) |
| `tie` (schiftingsvraag) | `q`, `num`, `show` |
| `act` (doe-ronde) | geen vragen, wel `items` met `id`, `label` en `max` |
| `fam` (vriendenronde) | geen vragen, wel `prompts` met `id` en `q` |

Extra velden: `img` (foto), `pts` (punten), `dbt` (antwoorden die de jury moet beoordelen) en `res: true` (reservevraag, valt weg bij 'Kort spelen'), `late: true` (de foto verklapt het antwoord en komt pas bij de oplossing) en `play` (muziek die de jury afspeelt: `nummer`, `van`, `zoek` en `zonder`, de vraag als er geen muziek is). Elk `id` komt maar één keer voor.

Bij een ronde zet je met `joker: true` of teams er hun joker mogen inzetten, en met `uur` hoeveel vragen of spelletjes meedoen als je één uur speelt. Rondes zonder `uur` vallen dan weg.

Elke ronde krijgt vanzelf een kleur, een tekening en een indeling, volgens haar nummer. Wil je een andere, zet dan `theme` bij de ronde: `wereld`, `belgie`, `menu`, `theater`, `tafel`, `disco`, `toren`, `masker`, `loper` of `finale`.

De soort vraag bepaalt hoe de antwoorden op tv staan: champagneglazen (`mc`), borden (`mc` met `tafel`), enveloppen (`mc` met `loper`), maskers (`fam`), twee kanten die klinken (`tf`), een toneel (`open` met `theater`), een champagnetoren (`open` met `toren` en 6 tot 21 vragen), een menukaart (andere `open`) of een knallende fles (`tie`).

## Hoe het werkt

| Bestand | Inhoud |
| --- | --- |
| `js/vragen.js` | de versleutelde vragen en antwoorden |
| `js/net.js` | verbinding, versleuteling, opslag, pincode en quizcode |
| `js/app.js` | spelverloop, punten en alle schermen |
| `js/thema.js` | per ronde een thema met een eigen tekening, en de glazen, maskers, spiegelbol, fles en toren; de kleuren staan in `css/quiz.css` bij `[data-theme]` |
| `js/beheer.js` | de pagina `vragen.html` |
| `js/afdruk.js` | de quiz op papier |
| `js/qr.js` | QR-code |
| `css/quiz.css` | alle stijlen en animaties; op tv groeien vraag en antwoorden vanzelf tot ze net passen (`fitTv` in `js/app.js`) |
| `img` | de foto's bij de vragen; makers en licenties staan in [FOTOS.md](FOTOS.md) |
| `gala` | glitter voor de achtergronden, zelf gemaakt |
| `fonts` | de lettertypes Limelight en Jost |

Alles wat tijdens de quiz over de (openbare) servers gaat, is versleuteld met een sleutel uit de quizcode. Jury- en tv-schermen aanvaarden scores alleen van toestellen waarop de pincode gebruikt is.

Wijzig je een bestand in `js` of `css`, verhoog dan het getal achter `?v=` in `index.html` en `vragen.html`, zodat elk toestel de nieuwe versie laadt.

## Tests

Hiervoor heb je Node.js nodig. De tests spelen de quiz na in een echte browser, met eigen testservers.

```bash
npm install
npx playwright install chromium
npm test
```

Foto's: Flickr, CC BY 2.0 (zie [FOTOS.md](FOTOS.md)).

Lettertypes: Limelight en Jost, SIL Open Font License (zie `fonts`).

QR-code: QRCode for JavaScript, Copyright (c) 2009 Kazuhiko Arase, MIT-licentie.
