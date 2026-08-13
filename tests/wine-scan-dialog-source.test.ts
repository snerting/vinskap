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
