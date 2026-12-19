// Schedule lines keep their season (Dec 2026, part 2 of the season box). Until then the Schedule tab worked a line's
// season out from dates every time. Now: races added go into the season the box shows, a line's season can be changed
// on its Edit line, a race with results is in its results' season, and older lines are placed once by the old date rule.
import { test } from "node:test";
import assert from "node:assert/strict";
import { makeSite, text } from "./helpers.mjs";
import { scheduleSeasons } from "../src/db.js";
import { closeFinishedRounds } from "../src/signups.js";

const plain = h => text(h).replace(/&#39;/g, "'").replace(/&amp;/g, "&").replace(/&quot;/g, '"');
const day = n => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10), ago = n => new Date(Date.now() - n * 864e5).toISOString();
const UP = -4242;
const lines = s => Object.fromEntries(s.DB.raw.prepare("SELECT track, season FROM schedule ORDER BY starts_at").all().map(r => [r.track, r.season]));
const see = async (s, path) => plain((await s.page("/test-cup/schedule" + path)).html);

// Test Cup: season 500 being raced (one race, 14 days ago), and an upcoming season added ahead of time
async function setup() {
  const s = makeSite();
  await s.addRace({ sub: 1000, date: ago(14), track: "First Oval" });
  await s.signIn();
  await s.post("/test-cup/rules", { action: "season_add", name: "2027 Season 1" });
  return s;
}

test("races added go into the season the box shows, however far ahead they are", async () => {
  const s = await setup();
  // the season being raced is what opens, so that's where these go
  let r = await s.post("/test-cup/schedule", { date: day(7), time: "20:00", track: "Now Oval" });
  assert.match(decodeURIComponent(r.location), /Added Now Oval to Test Cup Season 1\./);
  // the upcoming season picked in the box: a pasted season goes into it, even a race only two weeks out
  r = await s.post(`/test-cup/schedule?season=${UP}`, { bulk: `${day(14)}, 8:00 PM, Early Oval\n${day(60)}, 8:00 PM, Later Oval` });
  assert.match(decodeURIComponent(r.location), /season=-4242&done=Added 2 races to 2027 Season 1\./);
  assert.deepEqual(lines(s), { "Now Oval": 500, "Early Oval": UP, "Later Oval": UP });
  const now = await see(s, ""), next = await see(s, `?season=${UP}`);
  assert.match(now, /Test Cup Season 1 1 race .* Now Oval Next race/);
  assert.doesNotMatch(now, /Early Oval|Later Oval/);
  assert.match(now, /Add races to Test Cup Season 1 Races added here go into Test Cup Season 1, the season picked in the box above\./);
  assert.match(next, /2027 Season 1 2 races .* Early Oval .* Later Oval/);
  assert.match(next, /Next race: Now Oval, .{5,40}, in Test Cup Season 1 \./);
  assert.match(next, /Add races to 2027 Season 1/);
  // History says which season
  assert.match(plain((await s.page("/history")).html), /2 races added to the schedule \(2027 Season 1\)/);
});

test("a line's season can be changed on its Edit line; a race with results has no choice", async () => {
  const s = await setup();
  await s.post("/test-cup/schedule", { bulk: `${day(-14)}, 8:00 PM, First Oval\n${day(30)}, 8:00 PM, Wrong Place Oval` });
  const id = s.DB.raw.prepare("SELECT id FROM schedule WHERE track = 'Wrong Place Oval'").get().id;
  const html = (await s.page("/test-cup/schedule")).html;
  assert.equal((html.match(/<select name="season">/g) || []).length, 1);                      // not on First Oval: it has results
  assert.match(html, /<option value="500" selected>Test Cup Season 1<\/option><option value="-4242">2027 Season 1 \(upcoming\)<\/option>/);
  await s.post("/test-cup/schedule", { edit: id, date: day(30), time: "20:00", track: "Wrong Place Oval", season: String(UP) });
  assert.equal(lines(s)["Wrong Place Oval"], UP);
  assert.doesNotMatch(await see(s, ""), /Wrong Place Oval Edit/);
  assert.match(await see(s, `?season=${UP}`), /2027 Season 1 1 race .* Wrong Place Oval/);
  // a season that isn't this series' is ignored
  await s.post("/test-cup/schedule", { edit: id, date: day(30), time: "20:00", track: "Wrong Place Oval", season: "999" });
  assert.equal(lines(s)["Wrong Place Oval"], UP);
});

test("lines from before this are placed once by the old date rule, and stay put", async () => {
  const s = await setup();
  const put = (n, track) => s.DB.raw.prepare("INSERT INTO schedule (series_id, starts_at, track, created_at, created_by) VALUES (4242, ?, ?, ?, 'test')")
    .run(new Date(Date.now() + n * 864e5).toISOString(), track, new Date().toISOString());
  put(-14, "First Oval"); put(-7, "Missed Oval"); put(7, "Next Oval"); put(60, "Far Oval"); put(67, "Farther Oval");
  await see(s, "");
  // results -> that season; close behind it -> the season being raced; more than five weeks on -> the upcoming season
  // (a race with results is in its results' season, whatever the line says, so nothing is stored for it)
  assert.deepEqual(lines(s), { "First Oval": null, "Missed Oval": 500, "Next Oval": 500, "Far Oval": UP, "Farther Oval": UP });
  // moving a date later doesn't move a line out of its season any more
  const id = s.DB.raw.prepare("SELECT id FROM schedule WHERE track = 'Next Oval'").get().id;
  await s.post("/test-cup/schedule", { edit: id, date: day(100), time: "20:00", track: "Next Oval" });
  assert.equal(lines(s)["Next Oval"], 500);
});

test("the date rule by itself: what it places and what it leaves", () => {
  const at = n => new Date(Date.now() + n * 864e5).toISOString();
  const rows = [{ id: 1, starts_at: at(-200), subsession_id: 9, season_id: 400 }, { id: 2, starts_at: at(-193), subsession_id: null, season_id: null },
    { id: 3, starts_at: at(-14), subsession_id: 10, season_id: 500 }, { id: 4, starts_at: at(7), subsession_id: null, season_id: null },
    { id: 5, starts_at: at(90), subsession_id: null, season_id: null }];
  const real = [{ id: 500, name: "S1" }, { id: 400, name: "S0" }];
  // a missed race in an old season is that season's; a race to come is the current season's; far ahead needs the upcoming season
  assert.deepEqual([...scheduleSeasons(rows, real)], [[2, 400], [4, 500]]);
  assert.deepEqual([...scheduleSeasons(rows, [...real, { id: -1, name: "Next", upcoming: true }])], [[2, 400], [4, 500], [5, -1]]);
  // a new series: one season, no races yet, everything is its
  const fresh = [{ id: 1, starts_at: at(7), subsession_id: null, season_id: null }, { id: 2, starts_at: at(120), subsession_id: null, season_id: null }];
  assert.deepEqual([...scheduleSeasons(fresh, [{ id: -1, name: "First season", upcoming: true }])], [[1, -1], [2, -1]]);
  assert.deepEqual([...scheduleSeasons(fresh, [])], []);
});

test("the upcoming season's lines move to the new iRacing season with its first race, and removing it lets them go", async () => {
  const s = await setup();
  await s.post(`/test-cup/schedule?season=${UP}`, { bulk: `${day(-1)}, 8:00 PM, Opener Oval\n${day(6)}, 8:00 PM, Second Oval` });
  await s.post("/test-cup/schedule", { date: day(-40), time: "20:00", track: "Old Missed Oval" });
  await s.addRace({ sub: 2000, date: ago(1), season: 501, seasonName: "2027 Season 1", track: "Opener Oval" });
  assert.deepEqual(lines(s), { "Old Missed Oval": 500, "Opener Oval": 501, "Second Oval": 501 });
  assert.match(await see(s, ""), /2027 Season 1 2 races .* Opener Oval .* Second Oval Next race/);     // it's the season being raced now
  assert.match(await see(s, "?season=500"), /Test Cup Season 1 1 race .* Old Missed Oval/);

  // removing an upcoming season: its lines stay on the schedule, without a season
  const t = await setup();
  await t.post(`/test-cup/schedule?season=${UP}`, { date: day(90), time: "20:00", track: "Orphan Oval" });
  await t.post("/test-cup/rules", { action: "season_remove" });
  assert.equal(lines(t)["Orphan Oval"], null);
  assert.match(await see(t, ""), /Orphan Oval/);                              // one season again: the page as it was, nothing hidden
});

test("a schedule pasted into the season that's ending still follows the new season's first race", async () => {
  const s = await setup();
  await s.post("/test-cup/schedule", { bulk: `${day(-1)}, 8:00 PM, Opener Oval\n${day(6)}, 8:00 PM, Second Oval` });   // the box showed season 500
  assert.deepEqual(lines(s), { "Opener Oval": 500, "Second Oval": 500 });
  await s.addRace({ sub: 2000, date: ago(1), season: 501, seasonName: "2027 Season 1", track: "Opener Oval" });
  assert.deepEqual(lines(s), { "Opener Oval": 501, "Second Oval": 501 });
  assert.match(await see(s, ""), /2027 Season 1 2 races .* Opener Oval .* Second Oval/);
});

test("a series with one season: no box, lines placed by date, the page as before", async () => {
  const s = makeSite();
  await s.addRace({ sub: 1000, date: ago(14), track: "First Oval" });
  await s.signIn();
  const r = await s.post("/test-cup/schedule", { bulk: `${day(-14)}, 8:00 PM, First Oval\n${day(7)}, 8:00 PM, Next Oval\n${day(90)}, 8:00 PM, Far Oval` });
  assert.match(decodeURIComponent(r.location), /done=Added 3 races\.$/);
  const page = await see(s, "");
  assert.match(page, /Test Cup Season 1 2 races .* Next Oval Next race .* Next season 1 race .* Far Oval/);
  assert.doesNotMatch(page, /Add races to|name="season"/);
  assert.deepEqual(lines(s), { "First Oval": null, "Next Oval": 500, "Far Oval": null });
  // the next season is added: the far race joins it
  await s.post("/test-cup/rules", { action: "season_add", name: "2027 Season 1" });
  assert.match(await see(s, `?season=${UP}`), /2027 Season 1 1 race .* Far Oval/);
  assert.equal(lines(s)["Far Oval"], UP);
});

test("signups close on the new season's last race, not on a race still to run in the old one", async () => {
  const s = await setup();
  await s.post("/test-cup/signups", { action: "round", name: "2027 Season 1", keep_date: day(-5), keep_time: "00:01", open_date: day(-2), open_time: "00:01" });
  // the new season's only race is official; the old season still has one to run, later
  await s.post(`/test-cup/schedule?season=${UP}`, { date: day(-1), time: "20:00", track: "Opener Oval" });
  await s.post("/test-cup/schedule?season=500", { date: day(3), time: "20:00", track: "Old Finale Oval" });
  await s.addRace({ sub: 2000, date: ago(1), season: 501, seasonName: "2027 Season 1", track: "Opener Oval" });
  s.DB.raw.prepare("UPDATE schedule SET subsession_id = 2000 WHERE track = 'Opener Oval'").run();
  s.DB.raw.prepare("UPDATE schedule SET season = 500 WHERE track = 'Old Finale Oval'").run();       // a director put it back in the old season
  assert.equal((await closeFinishedRounds(s.DB)).length, 1);
});
