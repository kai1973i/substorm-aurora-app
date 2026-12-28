import { test } from "node:test";
import assert from "node:assert/strict";
import { formatLocalTime, localTimeSuffix } from "../src/lib/display-time.ts";

test("Ortszeit formats winter and summer time in a German zone", () => {
  assert.equal(formatLocalTime("2026-01-15T12:00:00Z", "Europe/Berlin"), "15.01.2026, 13:00 MEZ");
  assert.equal(formatLocalTime("2026-07-15T12:00:00Z", "Europe/Berlin"), "15.07.2026, 14:00 MESZ");
});

test("Ortszeit returns null for invalid values or unknown zones and stays off by default", () => {
  assert.equal(formatLocalTime("not-a-date", "Europe/Berlin"), null);
  assert.equal(formatLocalTime("2026-01-15T12:00:00Z", "Not/AZone"), null);
  assert.equal(localTimeSuffix("2026-01-15T12:00:00Z", false, "Europe/Berlin"), "");
  assert.equal(
    localTimeSuffix("2026-01-15T12:00:00Z", true, "Europe/Berlin"),
    " · Ortszeit 15.01.2026, 13:00 MEZ",
  );
});
