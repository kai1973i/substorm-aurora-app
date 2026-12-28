import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { updateStormConnection } from "../src/lib/storm-connection.ts";

test("Sturm-Verbindungsstatus bestätigt nach Unterbrechung keinen Abruf", () => {
  assert.equal(updateStormConnection("online", true), "online");
  assert.equal(updateStormConnection("online", false), "offline");
  assert.equal(updateStormConnection("offline", false), "offline");
  assert.equal(updateStormConnection("offline", true), "reconnected");
  assert.equal(updateStormConnection("reconnected", true), "reconnected");
  assert.equal(updateStormConnection("reconnected", false), "offline");
});

test("Hinweis ist auf das gemeinsame Sturm-Layout begrenzt und reagiert auf Browserereignisse", () => {
  const layout = readFileSync(new URL("../src/app/sturm/layout.tsx", import.meta.url), "utf8");
  const root = readFileSync(new URL("../src/app/layout.tsx", import.meta.url), "utf8");
  const notice = readFileSync(
    new URL("../src/components/StormConnectionNotice.tsx", import.meta.url),
    "utf8",
  );
  assert.match(layout, /<StormConnectionNotice\s*\/>/);
  assert.match(layout, /\{children\}/);
  assert.doesNotMatch(root, /StormConnectionNotice/);
  for (const event of ["offline", "online"]) {
    assert.ok(notice.includes(`addEventListener("${event}", update)`));
    assert.ok(notice.includes(`removeEventListener("${event}", update)`));
  }
  assert.match(notice, /navigator\.onLine/);
  assert.match(notice, /role="status"/);
  assert.match(notice, /nicht aktualisiert/);
});
