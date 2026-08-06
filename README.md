# Vinskapet

Vinskapet er en mobilførst, installerbar webapp for privat vinbeholdning i en husstand. Den viktigste invariant-en er at hver flaske lagres individuelt, mens like produkter og årganger presenteres som et samlet antall. Det gir enkel oversikt uten å miste historikk eller samtidighetssikkerhet.

## Kom i gang lokalt

Krav: Node.js 22.13 eller nyere.

```bash
npm ci
cp .env.example .env.local
npm run dev
```

Åpne adressen som vises i terminalen. Lokal utvikling bruker en avgrenset demobruker, lokalt D1-lager og representative eksempeldata. Eksternt produktoppslag er valgfritt; uten `PRODUCT_API_USER_AGENT` fungerer de lokale demokodene og den manuelle registreringsflyten fortsatt.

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

## Arkitektur

- **App:** TypeScript, React 19 og Vinext/Vite med serverruter for Cloudflare Workers.
- **Database:** Cloudflare D1 (relasjonell SQLite) med Drizzle-skjema og versjonert migrasjon i `drizzle/`.
- **Autentisering:** Hosted Sign in with ChatGPT/SIWC. Serveren stoler bare på de plattformsignerte brukerheaderne. Lokal demobruker aktiveres kun utenfor produksjon.
- **Autorisasjon:** Hver privat lesing og skriving avgrenser på `cellar_id` og verifiserer medlemskap på serveren. Produkter er også knyttet til et vinskap, slik at brukerrettelser ikke lekker til andre husstander.
- **Flere vinskap:** En bruker kan eie flere vinskap og samtidig være medlem av andres. Aktivt vinskap kan byttes i appen og huskes på enheten.
- **Skanning:** `@zxing/browser` bruker mobilkameraet. Manuell strekkode er alltid tilgjengelig ved avvist tillatelse, ugyldig kode eller manglende kamera.
- **PWA:** Manifest, maskable ikoner, service worker og en ærlig frakoblet-side. API-svar og private HTML-sider caches ikke av service workeren.
- **Synkronisering:** Bekreftede mutasjoner henter ny tilstand umiddelbart. Aktive klienter oppdaterer i tillegg ved synlighetsendring og hvert 30. sekund.

## Datamodell og samtidighet

Kjernetabellene dekker brukere, vinskap, medlemskap, invitasjoner, produkter, årganger, drikkeperioder, individuelle flasker, konsumhistorikk, vurderinger, samlinger og produktcache.

Samme strekkode gir ett produkt **per vinskap**, men kan ha mange rader i `wine_vintages`. En flaske peker alltid til nøyaktig én årgang. Dermed kan for eksempel samme EAN lagres som både 2019 og 2021 uten feilaktig sammenslåing.

«Drikk én» velger én tilgjengelig flaske og kjører en D1-batch med:

1. betinget opprettelse av konsumhistorikk bare hvis flasken fortsatt er tilgjengelig;
2. betinget statusendring av den samme flasken;
3. kontroll av at nøyaktig én rad ble endret.

En samtidig nummer-to-operasjon får `409 Conflict` og oppdatert beholdning, aldri negativt antall. Angring er tillatt i 15 minutter og tilbakefører både flaske og historikkpost.

## Produktdata

Integrasjonen ligger bak `ProductProvider` og kan byttes uten å endre skanneflyten. Valgt førstekilde er [Open Food Facts API v3](https://openfoodfacts.github.io/documentation/docs/Product-Opener/api/):

- databasen er ODbL og innholdet DBCL; bilder er normalt CC BY-SA og må attribueres etter gjeldende vilkår;
- produktlesing krever ikke API-nøkkel, men krever identifiserende `User-Agent`;
- dokumentert grense er 15 produktoppslag per minutt per IP, og tjenesten kan svare `503` ved global belastning;
- dataene er brukerbidrag og behandles derfor bare som forslag som medlemmet må kontrollere;
- vellykkede oppslag caches i D1 i 30 dager.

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
- D1-foreign keys, unike indekser og checks beskytter sentrale invariants.

## Begrensninger i første versjon

- Appen oppretter en sikker invitasjonslenke, men sender ikke e-post selv. Lenken kan kopieres og sendes i ønsket kanal.
- D1 har ikke Supabase Realtime; klientene synkroniserer etter handling, ved fokus og hvert 30. sekund.
- Eksterne vinmetadata har ujevn dekning. Manuell registrering er derfor en permanent hovedflyt, ikke bare en nødløsning.
- Kamera krever HTTPS eller localhost og en nettleser med `getUserMedia`.
