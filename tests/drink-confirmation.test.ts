import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import DrinkBottleConfirmation, { type AvailableBottle } from "../app/DrinkBottleConfirmation";

const bottles: AvailableBottle[] = [
  { bottleId: "bottle-old", purchaseDate: "2026-06-01", priceNokOre: 29900, addedAt: "2026-06-01 10:00:00", addedBy: "Ada" },
  { bottleId: "bottle-new", purchaseDate: "2026-08-01", priceNokOre: 44900, addedAt: "2026-08-01 10:00:00", addedBy: "Bo" },
];

function submitButton(html: string): string {
  return html.match(/<button[^>]*type="submit"[^>]*>/)?.[0] ?? "";
}

test("multiple bottles require an explicit choice before drinking is confirmed", () => {
  let confirmations = 0;
  let cancellations = 0;
  const html = renderToStaticMarkup(createElement(DrinkBottleConfirmation, {
    bottles,
    busy: false,
    onCancel: () => { cancellations += 1; },
    onConfirm: () => { confirmations += 1; },
  }));

  assert.equal(html.match(/type="radio"/g)?.length, 2);
  assert.doesNotMatch(html, /checked=""/);
  assert.match(submitButton(html), /disabled=""/);
  assert.match(html, /Ingenting registreres før du bekrefter valget/);
  assert.match(html, />Avbryt</);
  assert.equal(confirmations, 0);
  assert.equal(cancellations, 0);
});

test("a single available bottle is selected but still needs confirmation", () => {
  const html = renderToStaticMarkup(createElement(DrinkBottleConfirmation, {
    bottles: [bottles[0]],
    busy: false,
    onCancel: () => undefined,
    onConfirm: () => undefined,
  }));

  assert.equal(html.match(/type="radio"/g)?.length, 1);
  assert.match(html, /checked=""/);
  assert.doesNotMatch(submitButton(html), /disabled=""/);
  assert.match(html, /Bekreft drukket/);
});
