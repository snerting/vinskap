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
  const formStart = source.indexOf('{mode === "form"');
  const formEnd = source.indexOf("</form>", formStart);
  const formSource = source.slice(formStart, formEnd);

  assert.notEqual(pickerStart, -1, "expected a registration tag picker");
  assert.match(pickerSource, /Søk eller opprett merkelapp/);
  assert.match(pickerSource, /aria-pressed=\{selected\}/);
  assert.match(pickerSource, /Opprett «\{query\.trim\(\)\}»/);

  assert.notEqual(formStart, -1, "expected the editable wine form");
  assert.match(formSource, /<PurchaseFields/);
  assert.match(formSource, /<RegistrationTagPicker/);
  assert.ok(formSource.indexOf("<RegistrationTagPicker") > formSource.indexOf("<PurchaseFields"));

  assert.match(saveSource, /tagIds:\s*selectedTagIds/);
  assert.match(saveSource, /newTagNames/);
  assert.match(knownSource, /tagIds:\s*selectedTagIds/);
  assert.match(knownSource, /newTagNames/);
  assert.match(appSource, /<WineScanDialog[\s\S]*tags=\{data\.tags\}/);
});
