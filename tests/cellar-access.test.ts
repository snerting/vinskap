import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
  accessRoleLabel,
  canEditCellar,
  canManageCellarAccess,
  isShareAccessRole,
} from "../lib/cellar-access";

test("cellar roles distinguish write access from view-only access", () => {
  assert.equal(canEditCellar("owner"), true);
  assert.equal(canEditCellar("member"), true);
  assert.equal(canEditCellar("viewer"), false);
  assert.equal(canEditCellar("unknown"), false);
  assert.equal(canManageCellarAccess("owner"), true);
  assert.equal(canManageCellarAccess("member"), false);
  assert.equal(canManageCellarAccess("viewer"), false);
});

test("only supported invitation roles are accepted", () => {
  assert.equal(isShareAccessRole("member"), true);
  assert.equal(isShareAccessRole("viewer"), true);
  assert.equal(isShareAccessRole("owner"), false);
  assert.equal(isShareAccessRole("editor"), false);
  assert.equal(accessRoleLabel("owner"), "Eier");
  assert.equal(accessRoleLabel("member"), "Kan administrere");
  assert.equal(accessRoleLabel("viewer"), "Kun visning");
});

test("all cellar mutation endpoints require write access", async () => {
  const files = [
    "../app/api/actions/route.ts",
    "../app/api/label-images/route.ts",
    "../app/api/label-images/[id]/route.ts",
    "../app/api/lookup/[barcode]/route.ts",
    "../app/api/wine-identification/route.ts",
  ];
  const sources = await Promise.all(files.map((file) => readFile(new URL(file, import.meta.url), "utf8")));
  for (const [index, source] of sources.entries()) {
    assert.match(source, /requireCellarEditor/, `${files[index]} should enforce write access`);
  }
  assert.match(sources[0], /action === "updateMemberRole"/);
  assert.match(sources[0], /action === "removeMember"/);
  assert.match(sources[0], /DELETE FROM memberships/);
  assert.match(sources[0], /requireCellarOwner/);
});
