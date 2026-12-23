// A series' full name, the line under its short name (Dec 23, 2026). It was iRacing's league name and nothing else;
// now one typed on Edit series is shown instead, and results files leave it alone.
import { test } from "node:test";
import assert from "node:assert/strict";
import { makeSite, week, text } from "./helpers.mjs";

const plain = h => text(h).replace(/&#39;/g, "'").replace(/&amp;/g, "&").replace(/&quot;/g, '"');
const EDIT = { short_name: "Test Cup", slug: "test-cup" };
const row = s => s.DB.raw.prepare("SELECT name, full_name FROM series WHERE id = 4242").get();

test("the full name can be typed on Edit series; it shows on the series' pages and its card, and results files don't change it", async () => {
  const s = makeSite();
  await s.addRace({ sub: 1000, date: week(0) });
  await s.signIn();
  // to begin with it's iRacing's league name, and the box is empty with that name as its hint
  assert.match((await s.page("/test-cup")).html, /<p class="sub">GLR Test Cup SERIES/);
  assert.match((await s.page("/test-cup/edit")).html, /name="full_name" value="" maxlength="120" placeholder="GLR Test Cup SERIES"/);
  await s.post("/test-cup/edit", { ...EDIT, full_name: "  The   Friday Night Test Cup " });
  assert.deepEqual({ ...row(s) }, { name: "GLR Test Cup SERIES", full_name: "The Friday Night Test Cup" });
  for (const t of ["", "/schedule", "/standings"]) assert.match((await s.page("/test-cup" + t)).html, /<p class="sub">The Friday Night Test Cup/, t || "results");
  assert.match((await s.page("/")).html, /<div class="full">The Friday Night Test Cup<\/div>/);
  assert.match((await s.page("/test-cup/edit")).html, /<p class="sub">The Friday Night Test Cup · iRacing league 4242/);
  assert.doesNotMatch(plain((await s.page("/test-cup")).html), /GLR Test Cup SERIES/);
  assert.match(plain((await s.page("/history")).html), /Full name set to "The Friday Night Test Cup"/);
  // a results file with a new league name: iRacing's name is kept up to date underneath, the typed one still shows
  await s.addRace({ sub: 1001, date: week(1), leagueName: "GLR Renamed Cup SERIES" });
  assert.deepEqual({ ...row(s) }, { name: "GLR Renamed Cup SERIES", full_name: "The Friday Night Test Cup" });
  assert.match((await s.page("/test-cup")).html, /<p class="sub">The Friday Night Test Cup/);
  // cleared: iRacing's current name shows again
  await s.post("/test-cup/edit", { ...EDIT, full_name: "" });
  assert.match((await s.page("/test-cup")).html, /<p class="sub">GLR Renamed Cup SERIES/);
  assert.match(plain((await s.page("/history")).html), /Full name cleared: iRacing's league name shows again/);
  // a form without the box (an older page) leaves it alone, and someone who can't edit the series can't set it
  await s.post("/test-cup/edit", { ...EDIT, full_name: "Kept" });
  await s.post("/test-cup/edit", { ...EDIT });
  assert.equal(row(s).full_name, "Kept");
  await s.signIn({ id: "700000001", roles: [], nick: "Racer A" });
  await s.post("/test-cup/edit", { ...EDIT, full_name: "Hijacked" });
  assert.equal(row(s).full_name, "Kept");
});
