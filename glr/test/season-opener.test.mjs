// Which race starts the upcoming season (Dec 21, 2026). The first results file of a new iRacing season takes over the
// season a director prepared ahead of time, with its rules, teams and schedule. An exhibition or test season run before
// the real one would have taken it too. Now the schedule decides: when the upcoming season has races on its schedule,
// only a race within a day and a half of one of them is its first race. And on opening night the overlay's results,
// which carry no iRacing season, go into the upcoming season if the race is on its schedule, not into last season.
import { test } from "node:test";
import assert from "node:assert/strict";
import { makeSite, text } from "./helpers.mjs";
import { importOverlay } from "../src/db.js";
import { parseOverlay } from "../src/parse.js";

const plain = h => text(h).replace(/&#39;/g, "'").replace(/&amp;/g, "&").replace(/&quot;/g, '"');
const day = n => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10), at = n => new Date(Date.now() + n * 864e5).toISOString();
const UP = -4242;
const seasons = s => s.DB.raw.prepare("SELECT id, name, missed_up FROM seasons WHERE series_id = 4242 ORDER BY id").all().map(x => `${x.id}: ${x.name}${x.missed_up ? " (missed)" : ""}`);
const raceSeason = (s, sub) => s.DB.raw.prepare("SELECT season_id FROM events WHERE subsession_id = ?").get(sub).season_id;
const rulesOn = s => s.DB.raw.prepare("SELECT season_id FROM season_rules ORDER BY season_id").all().map(x => x.season_id);
const lines = s => Object.fromEntries(s.DB.raw.prepare("SELECT track, season FROM schedule ORDER BY starts_at").all().map(r => [r.track, r.season]));
const overlay = (sub, when, track = "Opener Oval") => parseOverlay({ type: "vspeed_overlay_result", version: 1, subsessionId: sub, leagueId: 4242, track, startTime: when, laps: 100, official: false,
  results: [0, 1].map(i => ({ custId: 100 + i, name: "Racer " + "AB"[i], carNumber: String(i + 1), car: "Test Car", carClass: "", finish: i + 1, classPos: i + 1, start: i + 1, laps: 100, lapsLed: i ? 0 : 100,
    incidents: 0, bestLapMs: 30000, bestLapNum: 4, intervalMs: i * 1000, lapsDown: 0, reasonOut: "Running" })) });

// Test Cup: season 500 with a race 30 days ago; "2027 Season 1" added ahead of time with its own rules; and, unless
// told otherwise, its schedule: Opener Oval 2 days ago, Second Oval in 5 days
async function setup({ schedule = true } = {}) {
  const s = makeSite();
  await s.addRace({ sub: 1000, date: at(-30), track: "Old Finale" });
  await s.signIn();
  await s.post("/test-cup/rules", { action: "season_add", name: "2027 Season 1" });
  s.DB.raw.prepare("INSERT INTO season_rules (season_id, rules, updated_at) VALUES (?, '{\"points\":[50,40]}', ?)").run(UP, new Date().toISOString());
  if (schedule) await s.post(`/test-cup/schedule?season=${UP}`, { bulk: `${day(-2)}, 8:00 PM, Opener Oval\n${day(5)}, 8:00 PM, Second Oval` });
  return s;
}
const opener = (s, o = {}) => s.addRace({ sub: 2000, date: at(-2), season: 501, seasonName: "Test Cup Season 2", track: "Opener Oval", ...o });

test("an exhibition from a new iRacing season, not on the upcoming season's schedule, is its own season", async () => {
  const s = await setup();
  const r = await s.addRace({ sub: 1900, date: at(-12), season: 499, seasonName: "Winter Exhibition", track: "Exhibition Oval" });
  assert.equal(r.missedUpcoming, "2027 Season 1");
  assert.equal(r.tookOver, "");
  assert.deepEqual(seasons(s), ["-4242: 2027 Season 1", "499: Winter Exhibition (missed)", "500: Test Cup Season 1"]);
  assert.deepEqual(rulesOn(s), [UP]);                                           // the prepared rules are still the upcoming season's
  assert.deepEqual(lines(s), { "Opener Oval": UP, "Second Oval": UP });
  // then the real opener arrives on its scheduled night and takes over, as before
  const o = await opener(s);
  assert.equal(o.tookOver, "2027 Season 1");
  assert.deepEqual(seasons(s), ["499: Winter Exhibition (missed)", "500: Test Cup Season 1", "501: Test Cup Season 2"]);
  assert.deepEqual(rulesOn(s), [501]);
  assert.deepEqual(lines(s), { "Opener Oval": 501, "Second Oval": 501 });
});

test("the opener on its scheduled night takes over; with no schedule on the upcoming season any new season does, as before", async () => {
  const s = await setup();
  assert.equal((await opener(s)).tookOver, "2027 Season 1");
  assert.deepEqual(rulesOn(s), [501]);
  const t = await setup({ schedule: false });
  const r = await t.addRace({ sub: 1900, date: at(-12), season: 499, seasonName: "Whatever Comes First", track: "Any Oval" });
  assert.equal(r.tookOver, "2027 Season 1");
  assert.deepEqual(rulesOn(t), [499]);
});

test("a new series' very first race always takes its First season, schedule or not", async () => {
  const s = makeSite();
  await s.signIn();
  await s.post("/series/add", { id: "7000", short_name: "New Cup", slug: "new-cup", name: "GLR New Cup" });
  await s.post("/new-cup/schedule", { bulk: `${day(20)}, 8:00 PM, Planned Oval` });
  const r = await s.addRace({ sub: 7001, date: at(-1), league: 7000, leagueName: "GLR New Cup", season: 7100, seasonName: "New Cup Season 1", track: "Surprise Oval" });
  assert.equal(r.missedUpcoming, "");
  assert.deepEqual(s.DB.raw.prepare("SELECT id FROM seasons WHERE series_id = 7000").all().map(x => x.id), [7100]);
});

test("an opener run on another night: it's kept apart, the Director tab says so, and one button on its race page fixes it", async () => {
  const s = await setup();
  await opener(s, { date: at(-6) });                                            // four days before the schedule said
  assert.deepEqual(seasons(s), ["-4242: 2027 Season 1", "500: Test Cup Season 1", "501: Test Cup Season 2 (missed)"]);
  const dir = plain((await s.page("/test-cup/director")).html);
  assert.match(dir, /Test Cup Season 2 is a new iRacing season that wasn't on 2027 Season 1's schedule ?, so the site kept it as a season of its own and 2027 Season 1 is still waiting\./);
  const race = (await s.page("/results/2000")).html;
  assert.match(plain(race), /Is this the start of 2027 Season 1\?/);
  assert.match(race, /name="action" value="starts"/);
  // other races don't offer it
  assert.doesNotMatch((await s.page("/results/1000")).html, /name="action" value="starts"/);
  assert.match(plain((await s.post("/results/1000", { action: "starts" })).html), /This race's season can't start an upcoming season\./);
  // a driver doesn't see it
  s.cookie = "";
  assert.doesNotMatch((await s.page("/results/2000")).html, /value="starts"/);
  await s.signIn();
  const done = plain((await s.post("/results/2000", { action: "starts" })).html);
  assert.match(done, /Done: Test Cup Season 2 is the season that was prepared as 2027 Season 1\. Its rules, teams and schedule are on it now\./);
  assert.deepEqual(seasons(s), ["500: Test Cup Season 1", "501: Test Cup Season 2"]);
  assert.deepEqual(rulesOn(s), [501]);
  assert.deepEqual(lines(s), { "Opener Oval": 501, "Second Oval": 501 });
  assert.doesNotMatch((await s.page("/results/2000")).html, /value="starts"/);
  assert.doesNotMatch(plain((await s.page("/test-cup/director")).html), /is a new iRacing season that wasn't on/);
  assert.match(plain((await s.page("/history")).html), /Test Cup Season 2 made the season prepared as 2027 Season 1, by hand/);
});

test("History says what a new season's first file did when it's uploaded", async () => {
  const { raceExport } = await import("./helpers.mjs");
  const s = await setup();
  await s.upload(raceExport({ sub: 1900, date: at(-12), season: 499, seasonName: "Winter Exhibition", track: "Exhibition Oval" }));
  await s.upload(raceExport({ sub: 2000, date: at(-2), season: 501, seasonName: "Test Cup Season 2", track: "Opener Oval" }));
  const h = plain((await s.page("/history")).html);
  assert.match(h, /Results uploaded: Exhibition Oval\. It's from a new iRacing season that isn't on 2027 Season 1's schedule, so it's a season of its own \(Winter Exhibition\)/);
  assert.match(h, /Results uploaded: Opener Oval\. It's the first race of a new iRacing season, which took over 2027 Season 1 as Test Cup Season 2/);
});

test("opening night from the overlay: a race on the upcoming season's schedule goes into it, and the iRacing file takes over from there", async () => {
  const s = await setup();
  const r = await importOverlay(s.DB, overlay(2000, at(-2)), "overlay:1:Booth");
  assert.equal(r.ok, true);
  assert.equal(r.upcoming, "2027 Season 1");
  assert.equal(raceSeason(s, 2000), UP);                                         // not last season's
  assert.equal(s.DB.raw.prepare("SELECT COUNT(*) AS n FROM events WHERE season_id = 500").get().n, 1);
  // the new season is the one that opens now, with the provisional race in its standings
  const st = plain((await s.page("/test-cup/standings")).html);
  assert.match(st, /2027 Season 1/);
  assert.match(st, /Racer A/);
  // an upcoming season with a race in it can't be removed
  await s.post("/test-cup/rules", { action: "season_remove" });
  assert.ok(seasons(s).includes("-4242: 2027 Season 1"));
  // the iRacing file for that race: the season takes iRacing's name and keeps the race, rules and schedule
  const o = await opener(s);
  assert.equal(o.tookOver, "2027 Season 1");
  assert.equal(raceSeason(s, 2000), 501);
  assert.deepEqual(seasons(s), ["500: Test Cup Season 1", "501: Test Cup Season 2"]);
  assert.deepEqual(rulesOn(s), [501]);
  assert.deepEqual(lines(s), { "Opener Oval": 501, "Second Oval": 501 });
});

test("the overlay on a night that isn't on the upcoming season's schedule files under the season being raced, as before", async () => {
  const s = await setup();
  const r = await importOverlay(s.DB, overlay(1500, at(-20), "Late Finale"), "overlay:1:Booth");
  assert.equal(r.upcoming, "");
  assert.equal(raceSeason(s, 1500), 500);
  const t = await setup({ schedule: false });
  await importOverlay(t.DB, overlay(2000, at(-2)), "overlay:1:Booth");
  assert.equal(raceSeason(t, 2000), 500);
});
