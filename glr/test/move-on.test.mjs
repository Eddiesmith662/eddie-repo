// "Move on to the next season" (Dec 23, 2026). Until its first results, the upcoming season was only ever one click
// away in the season box: every tab opened on the last season raced. A Series Director can now make the upcoming
// season the one that opens, before it has a race, and go back. Its first results still take it over as before.
import { test } from "node:test";
import assert from "node:assert/strict";
import { makeSite, text } from "./helpers.mjs";

const plain = h => text(h).replace(/&#39;/g, "'").replace(/&amp;/g, "&").replace(/&quot;/g, '"');
const day = n => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10), ago = n => new Date(Date.now() - n * 864e5).toISOString();
const UP = -4242;
const picked = html => { const m = html.match(/<form class="season" method="get"><select name="season"[^>]*>(.*?)<\/select>/s); const o = m && m[1].match(/<option value="([^"]*)" selected>([^<]*)</); return o ? `${o[1]}|${o[2]}` : null; };
const TABS = ["", "/schedule", "/standings", "/stats", "/drivers", "/rules", "/penalties", "/director"];

// Test Cup: season 500 finished (a race 20 days ago), and 2027 Season 1 added with two races on its schedule
async function setup() {
  const s = makeSite();
  await s.addRace({ sub: 1000, date: ago(20), track: "Finale Oval" });
  await s.signIn();
  await s.post("/test-cup/rules", { action: "season_add", name: "2027 Season 1" });
  await s.post(`/test-cup/schedule?season=${UP}`, { bulk: `${day(10)}, 8:00 PM, Opener Oval\n${day(17)}, 8:00 PM, Second Oval` });
  return s;
}

test("until the director moves on, every tab opens on the last season raced; after, on the upcoming one, for everyone", async () => {
  const s = await setup();
  for (const t of TABS) assert.equal(picked((await s.page("/test-cup" + t)).html), "500|Test Cup Season 1", t || "results");
  const rules = (await s.page("/test-cup/rules")).html;
  assert.match(rules, /name="action" value="season_lead"><p[^>]*><button class="btn">Move on to 2027 Season 1<\/button>/);
  const r = plain((await s.post("/test-cup/rules", { action: "season_lead" })).html);
  assert.match(r, /Moved on: every tab of Test Cup opens on 2027 Season 1 now\./);
  for (const t of TABS) assert.equal(picked((await s.page("/test-cup" + t)).html), `${UP}|2027 Season 1 (upcoming)`, t || "results");
  // what a visitor sees now
  s.cookie = "";
  assert.match(plain((await s.page("/test-cup")).html), /2027 Season 1 No races yet in 2027 Season 1\./);
  assert.match(plain((await s.page("/test-cup/standings")).html), /No races yet in 2027 Season 1\. Its standings start with its first race\./);
  assert.match(plain((await s.page("/test-cup/schedule")).html), /2027 Season 1 2 races .* Opener Oval Next race .* Second Oval/);
  // the last season is still one click away, with everything in it
  assert.match(plain((await s.page("/test-cup?season=500")).html), /Test Cup Season 1 .* Finale Oval/);
  assert.match(plain((await s.page("/test-cup/standings?season=500")).html), /Test Cup Season 1 .* Racer A/);
  await s.signIn();
  assert.match(plain((await s.page("/history")).html), /Moved on to 2027 Season 1: it opens first on every tab/);
});

test("going back, and the buttons the Rules tab shows at each point", async () => {
  const s = await setup();
  await s.post("/test-cup/rules", { action: "season_lead" });
  let rules = (await s.page("/test-cup/rules")).html;
  assert.match(plain(rules), /Test Cup has moved on to 2027 Season 1: every tab opens on it\./);
  assert.match(rules, /value="season_unlead"><button class="btn ghost">Go back to Test Cup Season 1<\/button>/);
  assert.doesNotMatch(rules, /value="season_lead"/);
  assert.match(plain((await s.post("/test-cup/rules", { action: "season_unlead" })).html), /Saved: the tabs open on the last season raced again, until 2027 Season 1 has results\./);
  assert.equal(picked((await s.page("/test-cup")).html), "500|Test Cup Season 1");
  assert.match((await s.page("/test-cup/rules")).html, /value="season_lead"/);
  // someone who can't edit the series can't move it on
  await s.signIn({ id: "700000001", roles: [], nick: "Racer A" });
  await s.post("/test-cup/rules", { action: "season_lead" });
  assert.equal(s.DB.raw.prepare("SELECT lead_up FROM series WHERE id = 4242").get().lead_up, 0);
});

test("the first results still do it by themselves, moved on or not, and the flag doesn't stick to the next upcoming season", async () => {
  // not moved on: the opener's results file makes the new season the one that opens
  const s = await setup();
  await s.addRace({ sub: 2000, date: new Date(Date.now() + 10 * 864e5).toISOString(), season: 501, seasonName: "Test Cup Season 2", track: "Opener Oval" });
  assert.equal(picked((await s.page("/test-cup")).html), "501|Test Cup Season 2");
  // moved on first: the same, and a season added afterwards doesn't open first by itself
  const t = await setup();
  await t.post("/test-cup/rules", { action: "season_lead" });
  await t.addRace({ sub: 2000, date: new Date(Date.now() + 10 * 864e5).toISOString(), season: 501, seasonName: "Test Cup Season 2", track: "Opener Oval" });
  assert.equal(picked((await t.page("/test-cup")).html), "501|Test Cup Season 2");
  assert.equal(t.DB.raw.prepare("SELECT lead_up FROM series WHERE id = 4242").get().lead_up, 0);
  await t.post("/test-cup/rules", { action: "season_add", name: "2027 Season 2" });
  assert.equal(picked((await t.page("/test-cup")).html), "501|Test Cup Season 2");
  // removing an upcoming season that was moved on to puts the tabs back, and clears the flag
  const u = await setup();
  await u.post("/test-cup/rules", { action: "season_lead" });
  await u.post("/test-cup/rules", { action: "season_remove" });
  assert.equal(u.DB.raw.prepare("SELECT lead_up FROM series WHERE id = 4242").get().lead_up, 0);
  assert.match(plain((await u.page("/test-cup")).html), /Test Cup Season 1 .* Finale Oval/);
});

test("what it refuses: no upcoming season, and a series whose only season it is", async () => {
  const s = makeSite();
  await s.addRace({ sub: 1000, date: ago(20) });
  await s.signIn();
  assert.match(plain((await s.post("/test-cup/rules", { action: "season_lead" })).html), /This series has no upcoming season\. Add it first\./);
  assert.doesNotMatch((await s.page("/test-cup/rules")).html, /value="season_lead"/);
  // a brand-new series: its First season is all it has, so there's nothing to move on from
  await s.post("/series/add", { id: "7000", short_name: "New Cup", slug: "new-cup", name: "GLR New Cup" });
  assert.doesNotMatch((await s.page("/new-cup/rules")).html, /value="season_lead"/);
  assert.match(plain((await s.post("/new-cup/rules", { action: "season_lead" })).html), /This is the series' only season, so it already opens first\./);
});
