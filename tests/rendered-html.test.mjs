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
  assert.match(source, /className="tag-picker-panel"/);
  assert.match(source, />Søk eller opprett merkelapp</);
  assert.doesNotMatch(source, /showTagCreator|className="tag-picker"/);
});
