// A series' race night (Dec 21, 2026): picked on Edit series, shown under the series' name as "Monday nights".
import { test } from "node:test";
import assert from "node:assert/strict";
import { makeSite, week, text, ADMIN_ROLE } from "./helpers.mjs";

const plain = h => text(h).replace(/&#39;/g, "'").replace(/&amp;/g, "&").replace(/&quot;/g, '"');
const day = s => s.DB.raw.prepare("SELECT race_day FROM series WHERE id = 4242").get().race_day;
const EDIT = { short_name: "Test Cup", slug: "test-cup" };

async function setup() {
  const s = makeSite();
  await s.addRace({ sub: 1000, date: week(0) });
  await s.signIn();
  return s;
}

test("Edit series has a race night box; the night shows under the series' name on every tab", async () => {
  const s = await setup();
  const edit = (await s.page("/test-cup/edit")).html;
  assert.match(edit, /<select id="rd" name="race_day"><option value="">Not set<\/option><option value="Monday">Monday nights<\/option>/);
  assert.equal((edit.match(/ nights<\/option>/g) || []).length, 7);
  // not set: nothing shows
  assert.doesNotMatch((await s.page("/")).html, /class="cday"/);
  assert.doesNotMatch(plain((await s.page("/test-cup")).html), / nights/);
  await s.post("/test-cup/edit", { ...EDIT, race_day: "Tuesday" });
  assert.equal(day(s), "Tuesday");
  for (const t of ["", "/schedule", "/standings", "/stats", "/drivers", "/rules", "/penalties"])
    assert.match((await s.page("/test-cup" + t)).html, /<br><b class="rday">Tuesday nights<\/b>/, t || "results");
  assert.match(plain((await s.page("/test-cup")).html), /GLR Test Cup SERIES .*Tuesday nights/);
  assert.match((await s.page("/test-cup/edit")).html, /<option value="Tuesday" selected>Tuesday nights<\/option>/);
  assert.match(plain((await s.page("/history")).html), /Race night set to Tuesday nights/);
  // visitors see it too
  s.cookie = "";
  assert.match(plain((await s.page("/test-cup")).html), /Tuesday nights/);
  // and it's on the series' card in the Series List (home page)
  assert.match((await s.page("/")).html, /<div class="full">GLR Test Cup SERIES<\/div><div class="cday">Tuesday nights<\/div>/);
});

test("it can be cleared, a made-up day is ignored, and saving other things leaves it alone", async () => {
  const s = await setup();
  await s.post("/test-cup/edit", { ...EDIT, race_day: "Friday" });
  await s.post("/test-cup/edit", { ...EDIT });                                   // a form without the box (an older page)
  assert.equal(day(s), "Friday");
  await s.post("/test-cup/edit", { ...EDIT, race_day: "Caturday" });
  assert.equal(day(s), "");
  await s.post("/test-cup/edit", { ...EDIT, race_day: "Friday" });
  await s.post("/test-cup/edit", { ...EDIT, race_day: "" });
  assert.equal(day(s), "");
  assert.doesNotMatch(plain((await s.page("/test-cup")).html), / nights/);
  assert.match(plain((await s.page("/history")).html), /Race night cleared/);
});

test("someone who can't edit the series can't set it", async () => {
  const s = await setup();
  await s.signIn({ id: "700000001", roles: [], nick: "Racer A" });
  await s.post("/test-cup/edit", { ...EDIT, race_day: "Monday" });
  assert.equal(day(s), "");
});

test("the Series List is in the order of the week: Monday nights first, no night last, same night by name", async () => {
  const s = makeSite();
  const add = (league, name, sub) => s.addRace({ sub, date: week(0), league, leagueName: `GLR ${name} SERIES`, season: league + 1, seasonName: `${name} Season 1` });
  await add(5001, "Alpha Cup", 5101); await add(5002, "Bravo Cup", 5102); await add(5003, "Charlie Cup", 5103); await add(5004, "Delta Cup", 5104); await add(5005, "Echo Cup", 5105);
  await s.signIn();
  const slug = Object.fromEntries(s.DB.raw.prepare("SELECT short_name, slug FROM series").all().map(r => [r.short_name, r.slug]));
  const set = (name, d) => s.post(`/${slug[name]}/edit`, { short_name: name, slug: slug[name], race_day: d });
  const order = async () => [...(await s.page("/")).html.matchAll(/<a class="card[^"]*" href="\/[^"]+">(?:<div class="slogo">.*?<\/div>)?<b>([^<]+)<\/b>/g)].map(m => m[1]);
  assert.deepEqual(await order(), ["Alpha Cup", "Bravo Cup", "Charlie Cup", "Delta Cup", "Echo Cup"]);        // nothing picked: by name, as before
  await set("Echo Cup", "Monday"); await set("Alpha Cup", "Sunday"); await set("Delta Cup", "Wednesday"); await set("Bravo Cup", "Wednesday");
  assert.deepEqual(await order(), ["Echo Cup", "Bravo Cup", "Delta Cup", "Alpha Cup", "Charlie Cup"]);
  // past series keep their own list underneath, untouched
  s.DB.raw.prepare("UPDATE series SET past = 1 WHERE short_name = 'Echo Cup'").run();
  assert.deepEqual(await order(), ["Bravo Cup", "Delta Cup", "Alpha Cup", "Charlie Cup", "Echo Cup"]);
});
