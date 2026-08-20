import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

async function render(path = "/") {
  const workerUrl = new URL("../dist/server/index.js", import.meta.url);
  workerUrl.searchParams.set("test", `${process.pid}-${Date.now()}`);
  const { default: worker } = await import(workerUrl.href);
  return worker.fetch(
    new Request(`http://localhost${path}`, { headers: { accept: "text/html" } }),
    { ASSETS: { fetch: async () => new Response("Not found", { status: 404 }) } },
    { waitUntil() {}, passThroughOnException() {} },
  );
}

test("server-renders the Vinskapet application shell", async () => {
  const response = await render();
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type") ?? "", /^text\/html\b/i);
  const html = await response.text();
  assert.match(html, /<html[^>]+lang="nb"/i);
  assert.match(html, /<title>Vinskapet/);
  assert.match(html, /Åpner vinskapet/);
  const head = html.match(/<head\b[^>]*>([\s\S]*?)<\/head>/i)?.[1];
  assert.ok(head, "expected a rendered document head");
  assert.match(head, /<link rel="manifest" href="\/manifest\.webmanifest"\s*\/?>/i);
  assert.equal(html.match(/<link\b[^>]*\brel="manifest"[^>]*>/gi)?.length, 1);
  assert.doesNotMatch(html, /codex-preview|Your site is taking shape|react-loading-skeleton/i);
});

test("ships an installable Norwegian PWA manifest", async () => {
  const manifest = JSON.parse(await readFile(new URL("../public/manifest.webmanifest", import.meta.url), "utf8"));
  assert.equal(manifest.name, "Vinskapet");
  assert.equal(manifest.lang, "nb-NO");
  assert.equal(manifest.display, "standalone");
  assert.ok(manifest.icons.some((icon) => icon.sizes === "512x512" && icon.purpose.includes("maskable")));
});

test("syncs on open and only refreshes again when the user asks", async () => {
  const source = await readFile(new URL("../app/VinskapetApp.tsx", import.meta.url), "utf8");

  assert.match(source, /queueMicrotask\(\(\) => void load\(\)\)/);
  assert.doesNotMatch(source, /visibilitychange/);
  assert.doesNotMatch(source, /window\.setInterval/);
  assert.match(source, /syncing \? "Oppdaterer" : "Oppdater"/);
  assert.match(source, /Dra ned for å oppdatere/);
  assert.match(source, /touchmove/);
});

test("places the install card above the account card in Profile", async () => {
  const source = await readFile(new URL("../app/VinskapetApp.tsx", import.meta.url), "utf8");
  const installCard = source.indexOf('className="profile-card install-card"');
  const accountCard = source.indexOf('className="profile-card account-card"');

  assert.notEqual(installCard, -1, "expected the Profile install card");
  assert.notEqual(accountCard, -1, "expected the Profile account card");
  assert.ok(installCard < accountCard, "expected the install card directly before the account card");
});

test("keeps Profile compact and provides dedicated searchable tag workflows", async () => {
  const source = await readFile(new URL("../app/VinskapetApp.tsx", import.meta.url), "utf8");

  assert.match(source, /className="profile-card tag-library-card"/);
  assert.match(source, /function TagManagerScreen\(/);
  assert.match(source, />Søk i merkelapper</);
  assert.match(source, /className="tag-picker-view"/);
  assert.match(source, />Søk eller opprett merkelapp</);
  assert.doesNotMatch(source, /showTagCreator|className="tag-picker"/);
});

test("opens wine tags as a dedicated, bounded subview of the wine dialog", async () => {
  const source = await readFile(new URL("../app/VinskapetApp.tsx", import.meta.url), "utf8");
  const styles = await readFile(new URL("../app/globals.css", import.meta.url), "utf8");
  const detailStart = source.indexOf("function WineDetail(");
  const detailEnd = source.indexOf("function ConsumptionReview(", detailStart);
  const detailSource = source.slice(detailStart, detailEnd);

  assert.match(detailSource, /showTagPicker \? tagPickerView/);
  assert.match(detailSource, /wine-detail-modal--tag-picker/);
  assert.match(detailSource, /backAction=\{showTagPicker\}/);
  assert.match(detailSource, /Endringene lagres med én gang\./);
  assert.match(detailSource, /action: "toggleTag", bottleId: tagBottle\.bottleId/);
  assert.match(detailSource, /action: "assignTag", bottleId: tagBottle\.bottleId/);
  assert.match(detailSource, /Merkelapper per flaske/);
  assert.match(detailSource, /Endringer på én flaske påvirker ikke de andre/);
  assert.match(detailSource, /className="tag-picker-view__footer"/);
  assert.doesNotMatch(detailSource, /showTagPicker && <div className="tag-picker-panel"/);
  assert.match(detailSource, /tagPickerScrollPositionRef\.current = detailModal\?\.scrollTop \?\? 0/);
  assert.match(detailSource, /detailModal\.scrollTop = tagPickerScrollPositionRef\.current/);
  assert.match(detailSource, /trigger\?\.focus\(\{ preventScroll: true \}\)/);
  assert.match(source, /if \(event\.defaultPrevented\) return;/);
  assert.match(styles, /\.wine-detail-modal--tag-picker \{[^}]*overflow: hidden/);
  assert.match(styles, /\.wine-detail-modal--tag-picker \{[^}]*grid-template-columns: minmax\(0, 1fr\)/);
  assert.match(styles, /\.tag-picker-view \{[^}]*min-width: 0/);
  assert.match(styles, /\.tag-picker-list \{[^}]*max-height: 304px;[^}]*overflow-y: auto/);
  assert.match(styles, /\.tag-picker-list \{[^}]*overscroll-behavior: contain/);
});

test("uses the cellar list as the active indicator and names each owner", async () => {
  const appSource = await readFile(new URL("../app/VinskapetApp.tsx", import.meta.url), "utf8");
  const routeSource = await readFile(new URL("../app/api/bootstrap/route.ts", import.meta.url), "utf8");
  const profileStart = appSource.indexOf("function ProfileScreen(");
  const profileEnd = appSource.indexOf("function TagManagerScreen(");
  const profileSource = appSource.slice(profileStart, profileEnd);

  assert.match(routeSource, /owner_user\.display_name AS ownerDisplayName/);
  assert.match(routeSource, /JOIN users owner_user ON owner_user\.id = c\.created_by/);
  assert.match(profileSource, /<small>Eier: \{cellar\.ownerDisplayName\}/);
  assert.match(profileSource, /aria-current=\{selected \? "true" : undefined\}/);
  assert.match(profileSource, /className="cellar-list__active"/);
  assert.doesNotMatch(profileSource, /aria-pressed=\{selected\}/);
  assert.doesNotMatch(profileSource, /<Check aria-label="Aktivt vinskap"/);
});

test("frames the former active-cellar card as a member overview", async () => {
  const source = await readFile(new URL("../app/VinskapetApp.tsx", import.meta.url), "utf8");
  const cardStart = source.indexOf('className="profile-card members-card"');
  const cardEnd = source.indexOf('className="profile-card theme-card"', cardStart);
  const memberCard = source.slice(cardStart, cardEnd);

  assert.notEqual(cardStart, -1, "expected a dedicated members card");
  assert.match(memberCard, />Tilgang</);
  assert.match(memberCard, />Medlemmer</);
  assert.match(memberCard, /member-list__owner/);
  assert.match(memberCard, /Fjern tilgang for/);
  assert.match(memberCard, /title="Fjern medlem"/);
  assert.match(memberCard, /Fjern tilgang<\/button>/);
  assert.doesNotMatch(memberCard, />Aktivt vinskap</);
});

test("provides accessible accounting activity markers and a bottle detail dialog", async () => {
  const source = await readFile(new URL("../app/VinskapetApp.tsx", import.meta.url), "utf8");
  const chartStart = source.indexOf("function AccountingChart(");
  const chartEnd = source.indexOf("function BottleInfoCard(", chartStart);
  const chartSource = source.slice(chartStart, chartEnd);
  const dialogStart = source.indexOf("function AccountingActivityDialog(");
  const dialogEnd = source.indexOf("function WineAccounting(", dialogStart);
  const dialogSource = source.slice(dialogStart, dialogEnd);

  assert.notEqual(chartStart, -1, "expected the interactive accounting chart");
  assert.match(chartSource, /accounting-event-marker--\$\{activity\.kind\}/);
  assert.match(chartSource, /role="tooltip"/);
  assert.match(chartSource, /onKeyDown=\{\(event\) => moveMarkerFocus/);
  assert.match(chartSource, /aria-describedby=\{tooltipId\}/);
  assert.match(chartSource, /layoutAccountingActivityMarkers/);
  assert.match(chartSource, /markerSeparation = 66/);
  assert.match(chartSource, /tabIndex=\{index === safeActiveMarkerIndex \? 0 : -1\}/);
  assert.match(chartSource, /is-tooltip-dismissed/);
  assert.match(chartSource, />Velg for detaljer</);
  assert.match(chartSource, /accounting-chart__activity-rail--added/);
  assert.match(chartSource, /accounting-chart__activity-rail--consumed/);
  assert.doesNotMatch(chartSource, /accounting-chart__dot/);

  assert.notEqual(dialogStart, -1, "expected an accounting activity dialog");
  assert.match(dialogSource, /<Modal title=/);
  assert.match(dialogSource, /<WineArtwork wine=\{wine\}/);
  assert.match(dialogSource, /×\{wine\.quantity\}/);
  assert.match(dialogSource, /wine\.actors\.join/);
});

test("copies the wine name from the detail modal with accessible feedback", async () => {
  const source = await readFile(new URL("../app/VinskapetApp.tsx", import.meta.url), "utf8");
  const styles = await readFile(new URL("../app/globals.css", import.meta.url), "utf8");
  const detailStart = source.indexOf("function WineDetail(");
  const detailEnd = source.indexOf("function ConsumptionReview(", detailStart);
  const detailSource = source.slice(detailStart, detailEnd);

  assert.notEqual(detailStart, -1, "expected the wine detail modal");
  assert.match(detailSource, /await navigator\.clipboard\.writeText\(wine\.name\)/);
  assert.match(detailSource, /className=\{`icon-button detail-name-copy/);
  assert.match(detailSource, /type="button" onClick=\{\(\) => void copyWineName\(\)\}/);
  assert.match(detailSource, /aria-label=\{`Kopier navnet «\$\{wine\.name\}»`\}/);
  assert.match(detailSource, /role="status" aria-live="polite"/);
  assert.match(detailSource, /Navnet er kopiert\./);
  assert.match(detailSource, /Navnet kunne ikke kopieres\. Prøv igjen\./);
  assert.match(styles, /\.detail-name-row \{[^}]*display: flex/);
  assert.match(styles, /\.detail-name-copy\.is-copied/);
  assert.match(styles, /\.detail-name-copy\.is-error/);
});

test("pastes a clipboard image into the wine detail front label with accessible feedback", async () => {
  const source = await readFile(new URL("../app/VinskapetApp.tsx", import.meta.url), "utf8");
  const detailStart = source.indexOf("function WineDetail(");
  const detailEnd = source.indexOf("function ConsumptionReview(", detailStart);
  const detailSource = source.slice(detailStart, detailEnd);
  const managerStart = detailSource.indexOf('className="detail-image-manager"');
  const managerEnd = detailSource.indexOf("</section>", managerStart);
  const managerSource = detailSource.slice(managerStart, managerEnd);

  assert.notEqual(detailStart, -1, "expected the wine detail modal");
  assert.notEqual(managerStart, -1, "expected the front-label image manager");
  assert.notEqual(managerEnd, -1, "expected the complete front-label image manager");

  const pasteButton = [...managerSource.matchAll(/<button\b[^>]*>[\s\S]*?<\/button>/gi)]
    .map((match) => match[0])
    .find((button) => /lim inn/i.test(button) && /(utklippstavl|clipboard|bilde)/i.test(button));
  assert.ok(pasteButton, "expected an accessible clipboard-image paste button");
  assert.match(pasteButton, /\btype="button"/);

  const clipboardRead = /(?:navigator\.clipboard(?:\?\.)?\.?read\s*\(|\b(?:read|paste)\w*Clipboard\w*\s*\()/i;
  assert.match(detailSource, clipboardRead);
  assert.match(managerSource, /onChange=\{[\s\S]{0,300}replaceImage\s*\(/);
  assert.match(
    detailSource,
    /(?:navigator\.clipboard(?:\?\.)?\.?read\s*\(|\b(?:read|paste)\w*Clipboard\w*\s*\()[\s\S]{0,1400}(?:await\s+|void\s+)?(?:save|replace)\w*(?:Front|Image)\w*\s*\(/i,
    "expected the pasted image to use the existing front-image replacement pipeline",
  );
  assert.match(
    detailSource,
    /(?:navigator\.clipboard(?:\?\.)?\.?read\s*\(|\b(?:read|paste)\w*Clipboard\w*\s*\()[\s\S]{0,1800}set(?:ImageError|\w*Error|Message)\s*\(/i,
    "expected clipboard failures to reach visible feedback state",
  );
  assert.match(managerSource, /role="alert"/);
});

test("shows every saved wine source as a separate external link", async () => {
  const source = await readFile(new URL("../app/VinskapetApp.tsx", import.meta.url), "utf8");
  const styles = await readFile(new URL("../app/globals.css", import.meta.url), "utf8");
  const detailStart = source.indexOf("function WineDetail(");
  const detailEnd = source.indexOf("function ConsumptionReview(", detailStart);
  const detailSource = source.slice(detailStart, detailEnd);

  assert.match(detailSource, /wine\.sources/);
  assert.match(detailSource, /detailSources\.map\(\(source\) =>/);
  assert.match(detailSource, /kilder til vinopplysningene/);
  assert.match(detailSource, /href=\{source\.url\} target="_blank" rel="noreferrer"/);
  assert.match(detailSource, /<strong>\{source\.title\}<\/strong>/);
  assert.match(styles, /\.detail-sources a \{[^}]*display: flex/);
});

test("lets members edit bottle dates and the complete wine profile while preserving AI provenance", async () => {
  const source = await readFile(new URL("../app/VinskapetApp.tsx", import.meta.url), "utf8");
  const route = await readFile(new URL("../app/api/actions/route.ts", import.meta.url), "utf8");
  const styles = await readFile(new URL("../app/globals.css", import.meta.url), "utf8");
  const bottleStart = source.indexOf("function BottleInfoCard(");
  const bottleEnd = source.indexOf("function UnpricedBottleRow(", bottleStart);
  const bottleSource = source.slice(bottleStart, bottleEnd);
  const editStart = source.indexOf("function WineEditForm(");
  const editEnd = source.indexOf("function WineDetail(", editStart);
  const editSource = source.slice(editStart, editEnd);

  assert.match(bottleSource, /action: "updateBottleDetails"/);
  assert.match(bottleSource, />Kjøpsdato</);
  assert.match(bottleSource, />Lagt til</);
  assert.match(bottleSource, /> Rediger flaske</);
  assert.match(route, /action === "updateBottleDetails"/);

  assert.match(editSource, />Grunnopplysninger</);
  assert.match(editSource, />Strekkode /);
  assert.match(editSource, />Anbefalt drikkeperiode</);
  assert.match(editSource, />Smak og servering</);
  assert.match(editSource, />Oppbevaring og temperatur</);
  assert.match(source, /AI-generert · manuelt oppdatert/);
  assert.match(source, /productAiManualFields/);
  assert.match(source, /vintageAiManualFields/);
  assert.match(styles, /\.wine-edit-form \.wine-edit-form__actions\s*\{[^}]*position:\s*sticky/);
  assert.match(styles, /\.profile-ai-badge--updated/);
});

test("traps keyboard focus inside modal overlays", async () => {
  const source = await readFile(new URL("../app/VinskapetApp.tsx", import.meta.url), "utf8");
  const modalStart = source.indexOf("function Modal(");
  const modalEnd = source.indexOf("function WineArtwork(", modalStart);
  const modalSource = source.slice(modalStart, modalEnd);

  assert.match(modalSource, /event\.key !== "Tab"/);
  assert.match(modalSource, /querySelectorAll<HTMLElement>/);
  assert.match(modalSource, /last\.focus\(\)/);
  assert.match(modalSource, /first\.focus\(\)/);
  assert.match(modalSource, /aria-modal="true"/);
});
