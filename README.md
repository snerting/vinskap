# Vinskapet

Vinskapet er en mobilførst, installerbar webapp for privat vinbeholdning i en husstand. Den viktigste invariant-en er at hver flaske lagres individuelt, mens like produkter og årganger presenteres som et samlet antall. Det gir enkel oversikt uten å miste historikk eller samtidighetssikkerhet.

## Kom i gang lokalt

Krav: Node.js 22.13 eller nyere.

```bash
npm ci
cp .env.example .env.local
npm run dev
```

Åpne adressen som vises i terminalen. Lokal utvikling bruker en avgrenset demobruker, lokalt D1-lager, lokal R2-emulering og representative eksempeldata. Eksternt produktoppslag er valgfritt; uten `PRODUCT_API_USER_AGENT` fungerer de lokale demokodene og den manuelle registreringsflyten fortsatt.

Etikettanalyse er valgfritt lokalt. Legg `OPENAI_API_KEY` i `.env.local` for en eksplisitt manuell live-test. Ikke legg nøkkelen i kildekode, terminalutskrift eller commit. Standardmodellene er `gpt-5.6-luna` og ett kontrollert fallback til `gpt-5.6-terra`. Uten lokal nøkkel viser appen en kontrollert melding og beholder manuell registrering.

Nyttige demokoder:

- `7090057530011` – kjent rødvin
- `7090057530028` – kjent hvitvin

Kvalitetskontroller:

```bash
npm run typecheck
npm run lint
npm test
npm run build
```

De vanlige testene bruker syntetiske, representative bildefixtures og mocker alle Responses API-kall. De dekker blant annet flere kandidater, `insufficient_image`, `not_found`, timeout, rate limit, ugyldig struktur, fallback, cachetreff, flere årganger per strekkode og vinskapavgrensning. `npm test` gjør aldri et ekte OpenAI-kall. En live-test må gjøres manuelt i lokalappen med egen `.env.local`; den er bevisst ikke en del av testskriptene.

Det lokale prøvevinskapet starter tomt. Sett `SEED_DEMO_DATA=true` i `.env.local` bare når du uttrykkelig vil fylle det med demodata.

## Arkitektur

- **App:** TypeScript, React 19 og Vinext/Vite med serverruter for Cloudflare Workers.
- **Database:** Cloudflare D1 (relasjonell SQLite) med Drizzle-skjema og versjonert migrasjon i `drizzle/`.
- **Bilder:** Private etikettbilder ligger i R2-bindingen `LABEL_IMAGES`. D1 lagrer bare R2-nøkkel, vinskap/eier, bildetype, MIME-type, størrelse, SHA-256 og tidspunkt.
- **Autentisering:** Hosted Sign in with ChatGPT/SIWC. Serveren stoler bare på de plattformsignerte brukerheaderne. Lokal demobruker aktiveres kun utenfor produksjon.
- **Autorisasjon:** Hver privat lesing og skriving avgrenser på `cellar_id` og verifiserer medlemskap på serveren. Produkter er også knyttet til et vinskap, slik at brukerrettelser ikke lekker til andre husstander.
- **Flere vinskap:** En bruker kan eie flere vinskap og samtidig være medlem av andres. Aktivt vinskap kan byttes i appen og huskes på enheten.
- **Skanning:** `@zxing/browser` bruker mobilkameraet. Etter strekkoden kan brukeren ta front-, bak- og ekstra etikettbilder. Manuell strekkode og manuell vinregistrering er alltid tilgjengelig ved avvist tillatelse, ugyldig kode, manglende kamera eller analysefeil.
- **PWA:** Manifest, maskable ikoner, service worker og en ærlig frakoblet-side. API-svar og private HTML-sider caches ikke av service workeren.
- **Synkronisering:** Bekreftede mutasjoner henter ny tilstand umiddelbart. Aktive klienter oppdaterer i tillegg ved synlighetsendring og hvert 30. sekund.

## Datamodell og samtidighet

Kjernetabellene dekker brukere, vinskap, medlemskap, invitasjoner, produkter, årganger, drikkeperioder, individuelle flasker, konsumhistorikk, vurderinger, samlinger og produktcache. Tilleggsmodellen lagrer analysekjøringer, private bildemetadata, normaliserte kandidater/kilder og brukerbekreftelser. Den komplette, versjonerte kandidatresponsen beholdes som JSON for etterprøvbarhet og kontrollert schemaoppgradering.

Samme strekkode gir ett produkt **per vinskap**, men kan ha mange rader i `wine_vintages`. En flaske peker alltid til nøyaktig én årgang. Dermed kan for eksempel samme EAN lagres som både 2019 og 2021 uten feilaktig sammenslåing.

Lukking lagres per årgang som en treverdi: skrukork, ikke skrukork eller ikke oppgitt. Det gjør at eldre rader kan forbli ukjente, samtidig som vinskapet kan filtreres presist på registrert lukking.

«Drikk én» velger én tilgjengelig flaske og kjører en D1-batch med:

1. betinget opprettelse av konsumhistorikk bare hvis flasken fortsatt er tilgjengelig;
2. betinget statusendring av den samme flasken;
3. kontroll av at nøyaktig én rad ble endret.

En samtidig nummer-to-operasjon får `409 Conflict` og oppdatert beholdning, aldri negativt antall. Angring er tillatt i 15 minutter og tilbakefører både flaske og historikkpost.

## Etikettidentifikasjon

Klienten re-enkoder hvert bilde til JPEG før opplasting. Det fjerner normalt EXIF-data og begrenser dimensjon og filstørrelse. En lett Canvas-kontroll vurderer minimumsoppløsning, mørke, utbrente områder, større gjenskinn, fokus/kantstyrke og om etiketten ser ut til å fylle nok av bildet. Myke varsler kan overstyres fordi kontrollen bare er en indikator; modellen kan fortsatt returnere `insufficient_image`.

Serveren verifiserer faktisk JPEG/PNG/WebP-signatur, størrelse, medlemskap og vinskap før privat R2-lagring. Bilder kan bare leses gjennom en autentisert rute som gjentar medlemskontrollen. R2-nøkler og bilder returneres aldri i bootstrap-data for andre vinskap.

Etter en ferdig AI-analyse slettes bakside- og ekstrabilder fra R2. Ved registrering beholdes første frontetikett midlertidig som mulig oversiktsbilde; hvis registreringen fullføres, beskytter serveren bildet som vinproduktet faktisk refererer til. Avbrytes flyten, fjernes også det midlertidige frontbildet. Når analysen kun brukes til å finne en eksisterende flaske, slettes bare de nye bildene som ble lastet opp til akkurat den analysen. Et eksisterende oversiktsbilde berøres aldri av en ny analyse.

Et oversiktsbilde kan bare settes fra et frontetikettbilde som den innloggede brukeren selv har lastet opp i det aktive vinskapet. Bilder fra produktcache, AI-resultater, eksterne kilder eller andre brukere kopieres ikke inn. Bildet kan senere byttes eller fjernes fra vindetaljene uten å kjøre en ny analyse. Ved et vellykket bytte beholdes det gamle bildet helt til databasen peker på det nye; deretter ryddes det gamle private bildet hvis ingen vin lenger bruker det. Små metadata om analysekjøringen beholdes for deduplisering og etterprøvbarhet.

Analysen bruker OpenAI Responses API kun på serveren, med:

- `detail: "original"` for liten etikettekst;
- `store: false`;
- et strengt, versjonert Structured Outputs-skjema;
- `web_search` i automatisk modus, med promptregel om søk bare når etikett og databasekontekst ikke er nok;
- Luna som standard og maksimalt ett Terra-fallback ved ugyldig struktur, tvetydighet, lav pålitelighet eller motstridende kilder;
- korte svar og lav reasoning-innsats for å begrense kostnad og ventetid.

Pålitelighet vises som høy, middels eller lav ut fra konkrete grunner – aldri som en modellprosent. Eksterne felt peker til lagrede kilder som vises som klikkbare lenker. Samme bildehash, strekkode, vinskap, promptversjon og skjemaversjon dedupliseres, mens bekreftede strekkoder normalt treffes i D1 ved neste skanning uten et nytt modellkall. Manuelt bekreftede produktdata og drikkevinduer overskrives ikke av senere analyse.

## Produktdata

Integrasjonen ligger bak `ProductProvider` og kan byttes uten å endre skanneflyten. Valgt førstekilde er [Open Food Facts API v3](https://openfoodfacts.github.io/documentation/docs/Product-Opener/api/):

- databasen er ODbL og innholdet DBCL; bilder er normalt CC BY-SA og må attribueres etter gjeldende vilkår;
- produktlesing krever ikke API-nøkkel, men krever identifiserende `User-Agent`;
- dokumentert grense er 15 produktoppslag per minutt per IP, og tjenesten kan svare `503` ved global belastning;
- dataene er brukerbidrag og behandles derfor bare som forslag som medlemmet må kontrollere;
- vellykkede oppslag caches i D1 i 30 dager;
- et ufullstendig cachetreff som ikke er forsøkt utfylt den siste uken, kan få ett målrettet AI-kall som bare søker etter tomme felt; eksisterende cachefelt overskrives aldri av dette kallet;
- AI-genererte og cachede forslag merkes i grensesnittet, og cachetreff må vurderes som «Det stemmer» eller «Det stemmer ikke» før de kan lagres i vinskapet;
- hver bruker har én vurdering per cacheversjon. Cacheoppføringen fjernes når den har minst 10 vurderinger og «Det stemmer ikke» leder med minst 5. En beriket eller ordinært fornyet cacheversjon får et nytt vurderingsgrunnlag.

Alle brukerrettede fritekstfelt fra etikettanalyse og cacheutfylling instrueres eksplisitt returnert på norsk bokmål. Egennavn, appellasjoner, URL-er og ordrett etikettekst beholdes uoversatt.

[UPCitemDBs offisielle API-plan](https://www.upcitemdb.com/wp/docs/main/development/plan/) ble vurdert som mulig reservekilde, men er ikke aktivert i første versjon: gratiskvoten er 100 samlede kall per dag og 6 oppslag per minutt, og datalisensen er mindre egnet for en lokal, korrigerbar vinkatalog. Vivino og andre tjenester uten tillatt offentlig API skrapes ikke.

## Drikkeperiode

En manuelt angitt periode har alltid prioritet og overskrives aldri av senere oppslag. Open Food Facts leverer normalt ikke kuraterte drikkevinduer, så første versjon bruker forsiktige regler når årgang finnes:

- musserende: årgang til +4 år;
- vanlig hvit/rosé: årgang til +3 år;
- Riesling, Chenin, Chardonnay eller Bourgogne: +2 til +8 år;
- vanlig rød: +2 til +7 år;
- Cabernet, Nebbiolo, Barolo/Barbaresco, Brunello, Bordeaux, Rioja eller Syrah: +4 til +14 år;
- dessert- og sterkvin: +3 til +18 år;
- NV eller ukjent årgang: ingen beregnet periode.

Alle estimater merkes som estimat med lav eller middels sikkerhet og en forklaring. Reglene er produktveiledning, ikke fasit om vinens faktiske tilstand.

Status prioriteres slik: over anbefalt periode, slutt innen seks måneder, innenfor perioden, start i fremtiden, deretter ukjent. Derfor vises «Drikk snart» foran «Klar nå» når begge er sanne.

## Sikkerhet og miljø

- Hemmeligheter lagres aldri i repoet. `.env.example` inneholder bare eksempelverdier.
- Invitasjonstoken er 192-bit tilfeldig og bare SHA-256-hashen lagres. Lenken utløper etter syv dager og kan bindes til e-post.
- Produksjon har ingen demo-backdoor; manglende plattformidentitet gir `401`.
- Alle mutasjoner validerer lengder, typer, medlemskap og berørte radantall på serveren.
- Bilder, base64-innhold, full modellrequest og API-nøkkel logges ikke. Klienten kan ikke lese `OPENAI_API_KEY`.
- D1-foreign keys, unike indekser og checks beskytter sentrale invariants.

## Begrensninger i første versjon

- Appen oppretter en sikker invitasjonslenke, men sender ikke e-post selv. Lenken kan kopieres og sendes i ønsket kanal.
- D1 har ikke Supabase Realtime; klientene synkroniserer etter handling, ved fokus og hvert 30. sekund.
- Eksterne vinmetadata har ujevn dekning. Manuell registrering er derfor en permanent hovedflyt, ikke bare en nødløsning.
- Kamera krever HTTPS eller localhost og en nettleser med `getUserMedia`.
