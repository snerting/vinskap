import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("offers the Vinmonopolet fallback from labels without discarding a scanned barcode", async () => {
  const source = await readFile(new URL("../app/WineScanDialog.tsx", import.meta.url), "utf8");
  const labelsStart = source.indexOf('{mode === "labels"');
  const labelsEnd = source.indexOf('{mode === "analysis"', labelsStart);
  const labelsSource = source.slice(labelsStart, labelsEnd);
  const identifyStart = source.indexOf("const identifyVinmonopoletUrl");
  const identifyEnd = source.indexOf("const vinmonopoletSubmit", identifyStart);
  const identifySource = source.slice(identifyStart, identifyEnd);

  assert.notEqual(labelsStart, -1, "expected the label-capture screen");
  assert.notEqual(labelsEnd, -1, "expected the analysis screen after label capture");
  assert.match(labelsSource, /Bruk Vinmonopolet-lenke/);
  assert.doesNotMatch(labelsSource, /setCode\(""\)/);

  assert.notEqual(identifyStart, -1, "expected the Vinmonopolet identification callback");
  assert.notEqual(identifyEnd, -1, "expected the Vinmonopolet submit callback");
  assert.doesNotMatch(identifySource, /setCode\(""\)/);
  assert.match(identifySource, /body:\s*JSON\.stringify\(\{[\s\S]*barcode[\s\S]*vinmonopoletUrl:\s*url[\s\S]*\}\)/);
});

test("only offers label-image fallback when a Vinmonopolet lookup has no candidates", async () => {
  const source = await readFile(new URL("../app/WineScanDialog.tsx", import.meta.url), "utf8");
  const candidatesStart = source.indexOf('{mode === "candidates"');
  const candidatesEnd = source.indexOf('{mode === "inventory"', candidatesStart);
  const candidatesSource = source.slice(candidatesStart, candidatesEnd);

  assert.notEqual(candidatesStart, -1, "expected the candidate results screen");
  assert.notEqual(candidatesEnd, -1, "expected the complete candidate results screen");
  assert.match(candidatesSource, /identification\.candidates\.length === 0 && <button[^>]*>[\s\S]*?Bruk etikettbilder<\/button>/);
});

test("pastes a validated Vinmonopolet product URL with inline accessible feedback", async () => {
  const source = await readFile(new URL("../app/WineScanDialog.tsx", import.meta.url), "utf8");
  const formStart = source.indexOf('{mode === "vinmonopolet"');
  const formEnd = source.indexOf('{mode === "vinmonopoletError"', formStart);
  const formSource = source.slice(formStart, formEnd);
  const clipboardReadPattern = /navigator\.clipboard(?:\?\.)?\.?readText\s*\(\s*\)/;
  const clipboardRead = source.search(clipboardReadPattern);
  const extraction = source.indexOf("extractVinmonopoletProductUrl", clipboardRead);
  const fieldUpdate = source.indexOf("setVinmonopoletUrl", extraction);

  assert.notEqual(formStart, -1, "expected the Vinmonopolet URL form");
  assert.notEqual(formEnd, -1, "expected the complete Vinmonopolet URL form");

  const pasteButton = [...formSource.matchAll(/<button\b[^>]*>[\s\S]*?<\/button>/gi)]
    .map((match) => match[0])
    .find((button) => /lim inn/i.test(button) && /(utklippstavl|clipboard|lenke)/i.test(button));
  assert.ok(pasteButton, "expected an accessible Vinmonopolet URL paste button");
  assert.match(pasteButton, /\btype="button"/);

  assert.notEqual(clipboardRead, -1, "expected the URL paste action to read clipboard text");
  assert.notEqual(extraction, -1, "expected clipboard text to pass through the Vinmonopolet URL extractor");
  assert.ok(extraction > clipboardRead, "expected extraction after reading the clipboard text");
  assert.ok(fieldUpdate > extraction, "expected only the extracted URL to update the field");
  assert.match(formSource, /onPaste=\{handleVinmonopoletPaste\}/);
  assert.match(source, /Direkte tilgang ble blokkert[\s\S]{0,120}Ctrl\+V/);
  assert.match(formSource, /role="alert"/);
});

test("prefills the editable purchase price from a Vinmonopolet candidate", async () => {
  const source = await readFile(new URL("../app/WineScanDialog.tsx", import.meta.url), "utf8");
  const formHelperStart = source.indexOf("function suggestedPurchasePrice");
  const formHelperEnd = source.indexOf("function formFromProduct", formHelperStart);
  const formHelperSource = source.slice(formHelperStart, formHelperEnd);
  const chooseStart = source.indexOf("const chooseCandidate");
  const chooseEnd = source.indexOf("const openManual", chooseStart);
  const chooseSource = source.slice(chooseStart, chooseEnd);
  const formStart = source.indexOf('{mode === "form"');
  const formEnd = source.indexOf("</form>", formStart);
  const formSource = source.slice(formStart, formEnd);

  assert.notEqual(formHelperStart, -1, "expected a Vinmonopolet price formatter");
  assert.match(formHelperSource, /candidate\.vinmonopoletPriceNok/);
  assert.match(formHelperSource, /purchasePrice:\s*includeVinmonopoletPrice\s*\?\s*suggestedPurchasePrice\(candidate\)\s*:\s*""/);

  assert.notEqual(chooseStart, -1, "expected the candidate selection callback");
  assert.match(chooseSource, /formFromCandidate\(candidate,\s*identificationOrigin\s*===\s*"vinmonopolet"\)/);

  assert.notEqual(formStart, -1, "expected the editable wine form");
  assert.match(formSource, /<PurchaseFields/);
  assert.match(formSource, /purchasePrice=\{form\.purchasePrice\}/);
  assert.match(formSource, /onPurchasePriceChange=\{\(purchasePrice\)\s*=>\s*\{\s*setForm/);
  assert.match(formSource, /Endre den til det du faktisk betalte/);
});

test("offers merkelapper beside purchase details and saves them with the wine", async () => {
  const source = await readFile(new URL("../app/WineScanDialog.tsx", import.meta.url), "utf8");
  const appSource = await readFile(new URL("../app/VinskapetApp.tsx", import.meta.url), "utf8");
  const pickerStart = source.indexOf("function RegistrationTagPicker");
  const pickerEnd = source.indexOf("export default function WineScanDialog", pickerStart);
  const pickerSource = source.slice(pickerStart, pickerEnd);
  const saveStart = source.indexOf("const saveWine");
  const saveEnd = source.indexOf("const front", saveStart);
  const saveSource = source.slice(saveStart, saveEnd);
  const knownStart = source.indexOf("const addKnown");
  const knownEnd = source.indexOf("const captureImage", knownStart);
  const knownSource = source.slice(knownStart, knownEnd);
  const lookupStart = source.indexOf("const lookup = useCallback");
  const lookupEnd = source.indexOf("useEffect(() =>", lookupStart);
  const lookupSource = source.slice(lookupStart, lookupEnd);
  const chooseKnownStart = source.indexOf("const chooseKnownVintage");
  const chooseKnownEnd = source.indexOf("const openNewerVintage", chooseKnownStart);
  const chooseKnownSource = source.slice(chooseKnownStart, chooseKnownEnd);
  const formStart = source.indexOf('{mode === "form"');
  const formEnd = source.indexOf("</form>", formStart);
  const formSource = source.slice(formStart, formEnd);

  assert.notEqual(pickerStart, -1, "expected a registration tag picker");
  assert.match(pickerSource, /Søk eller opprett merkelapp/);
  assert.match(pickerSource, /aria-pressed=\{selected\}/);
  assert.match(pickerSource, /Opprett «\{query\.trim\(\)\}»/);
  assert.match(pickerSource, /Kopierte merkelapper kan fjernes før lagring/);
  assert.doesNotMatch(pickerSource, /existingTagIds|allerede lagt til|Allerede på vinen/);

  assert.notEqual(formStart, -1, "expected the editable wine form");
  assert.match(formSource, /<PurchaseFields/);
  assert.match(formSource, /<RegistrationTagPicker/);
  assert.ok(formSource.indexOf("<RegistrationTagPicker") > formSource.indexOf("<PurchaseFields"));

  assert.match(saveSource, /tagIds:\s*selectedTagIds/);
  assert.match(saveSource, /newTagNames/);
  assert.match(lookupSource, /setSelectedTagIds\(firstVintage\?\.tagIds \?\? \[\]\)/);
  assert.match(chooseKnownSource, /setSelectedTagIds\(vintage\.tagIds\)/);
  assert.match(knownSource, /tagIds:\s*selectedTagIds/);
  assert.doesNotMatch(knownSource, /selectedKnownWine\?\.tagIds|new Set/);
  assert.match(knownSource, /newTagNames/);
  assert.match(appSource, /<WineScanDialog[\s\S]*tags=\{data\.tags\}/);
});

test("hydrates and saves the selected known vintage review fields", async () => {
  const source = await readFile(new URL("../app/WineScanDialog.tsx", import.meta.url), "utf8");
  const lookupStart = source.indexOf("const lookup = useCallback");
  const lookupEnd = source.indexOf("useEffect(() =>", lookupStart);
  const lookupSource = source.slice(lookupStart, lookupEnd);
  const knownStart = source.indexOf('{mode === "known"');
  const knownEnd = source.indexOf('{mode === "labels"', knownStart);
  const knownSource = source.slice(knownStart, knownEnd);
  const addStart = source.indexOf("const addKnown");
  const addEnd = source.indexOf("const captureImage", addStart);
  const addSource = source.slice(addStart, addEnd);

  assert.match(lookupSource, /setKnownVintageDraft\(draftFromKnownVintage\(firstVintage\)\)/);
  assert.match(knownSource, /onChange=\{\(\) => chooseKnownVintage\(vintage\)\}/);
  assert.match(knownSource, /Kontroller årgang og drikkeperiode/);
  assert.match(knownSource, /value=\{knownVintageDraft\.vintage\}/);
  assert.match(knownSource, /value=\{knownVintageDraft\.drinkStart\}/);
  assert.match(knownSource, /value=\{knownVintageDraft\.drinkEnd\}/);
  assert.match(addSource, /knownVintageId:\s*selected\.vintageId/);
  assert.match(addSource, /vintage:\s*knownVintageDraft\.vintage/);
  assert.match(addSource, /drinkStart:\s*knownVintageDraft\.drinkStart/);
  assert.match(addSource, /drinkEnd:\s*knownVintageDraft\.drinkEnd/);
});

test("copies the selected vintage Vinmonopolet link with accessible feedback", async () => {
  const source = await readFile(new URL("../app/WineScanDialog.tsx", import.meta.url), "utf8");
  const copyStart = source.indexOf("const copyKnownVinmonopoletUrl");
  const copyEnd = source.indexOf("const returnToVinmonopoletEntry", copyStart);
  const copySource = source.slice(copyStart, copyEnd);
  const knownStart = source.indexOf('{mode === "known"');
  const knownEnd = source.indexOf('{mode === "labels"', knownStart);
  const knownSource = source.slice(knownStart, knownEnd);

  assert.match(copySource, /navigator\.clipboard\?\.writeText/);
  assert.match(copySource, /navigator\.clipboard\.writeText\(url\)/);
  assert.match(knownSource, /selectedKnownVinmonopoletUrl &&/);
  assert.match(knownSource, /Kopier Vinmonopolet-lenke/);
  assert.match(knownSource, /aria-live="polite"/);
  assert.match(knownSource, /Vinmonopolet-lenken er kopiert/);
});

test("prefills and freshly imports a newer vintage while retaining the barcode", async () => {
  const source = await readFile(new URL("../app/WineScanDialog.tsx", import.meta.url), "utf8");
  const newerStart = source.indexOf("const openNewerVintage");
  const newerEnd = source.indexOf("const copyKnownVinmonopoletUrl", newerStart);
  const newerSource = source.slice(newerStart, newerEnd);
  const identifyStart = source.indexOf("const identifyVinmonopoletUrl");
  const identifyEnd = source.indexOf("const pasteVinmonopoletUrl", identifyStart);
  const identifySource = source.slice(identifyStart, identifyEnd);
  const chooseStart = source.indexOf("const chooseCandidate");
  const chooseEnd = source.indexOf("const submitManual", chooseStart);
  const chooseSource = source.slice(chooseStart, chooseEnd);
  const knownStart = source.indexOf('{mode === "known"');
  const knownEnd = source.indexOf('{mode === "labels"', knownStart);
  const knownSource = source.slice(knownStart, knownEnd);

  assert.match(newerSource, /newestVintageVinmonopoletUrl\(known\?\.vintages \?\? \[\]\)/);
  assert.match(newerSource, /setVinmonopoletUrl\(inheritedUrl \?\? ""\)/);
  assert.match(knownSource, /Legg til nyere årgang/);
  assert.ok(knownSource.indexOf('className={`different-vintage') > knownSource.indexOf('className="vintage-picker"'));
  assert.ok(knownSource.indexOf('className={`different-vintage') < knownSource.indexOf('className="known-vintage-review"'));
  assert.match(knownSource, /onPaste=\{handleVinmonopoletPaste\}/);
  assert.match(knownSource, /disabled=\{busy \|\| vinmonopoletPasteBusy \|\| !newerVinmonopoletUrlIsValid\}/);
  assert.match(knownSource, /identifyVinmonopoletUrl\(vinmonopoletUrl, true\)/);
  assert.match(identifySource, /\.\.\.\(code \? \{ barcode: code \} : \{\}\)/);
  assert.match(identifySource, /\.\.\.\(forceRefresh \? \{ forceRefresh: true \} : \{\}\)/);
  assert.match(chooseSource, /purchaseDate:\s*knownPurchase\.purchaseDate/);
  assert.match(chooseSource, /purchasePrice:\s*knownPurchase\.purchasePrice \|\| candidateForm\.purchasePrice/);
  assert.match(knownSource, /id="newer-vintage-url-local-error"/);
  assert.match(knownSource, /newer-vintage-url-local-error/);
});
