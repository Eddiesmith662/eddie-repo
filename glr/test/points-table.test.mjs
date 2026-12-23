// One points table on the site (Nov 2026): the Grand National's iRacing points copied into its rules, so races sent by
// the overlay or race control score at once (Phoenix, Nov 8 2026: an overlay race marked official scored 0 for everyone
// under "iRacing points"). The overlay reads the same table for its live points.
import { test } from "node:test";
import assert from "node:assert/strict";
import { makeSite, text } from "./helpers.mjs";
import { computeStandings } from "../src/standings.js";

const VSPEED = [46, 42, ...Array.from({ length: 41 }, (_, i) => 41 - i)];      // P1 46, P2 42, P3 41 … P43 1

test("own table: a car with 0 laps scores nothing when ticked, and bonuses for leading", () => {
  const rows = [
    { cust_id: 1, finish_pos: 1, laps: 100, laps_led: 60, name: "A" },
    { cust_id: 2, finish_pos: 2, laps: 100, laps_led: 5, name: "B" },
    { cust_id: 3, finish_pos: 3, laps: 99, laps_led: 0, name: "C" },
    { cust_id: 4, finish_pos: 4, laps: 0, laps_led: 0, name: "D" }];
  const ev = { subsession_id: 1, start_time: "2026-11-09T01:00:00Z", results: rows };
  const pts = z => Object.fromEntries(computeStandings({ points: { source: "table", table: VSPEED, zeroLaps: z }, bonus: { led: 1, mostLed: 1 } }, [ev])
    .groups[0].regular.map(x => [x.name, x.points]));
  assert.deepEqual(pts(true), { A: 48, B: 43, C: 41, D: 0 });
  assert.equal(pts(false).D, 40);
});

test("the rules form saves the box, the Rules tab says so, and the overlay can read the table", async () => {
  const s = makeSite();
  await s.addRace({ sub: 1000, date: new Date(Date.now() - 864e5).toISOString() });
  await s.signIn();
  assert.equal((await s.json("/api/series/test-cup/points")).source, "iracing");
  const r = await s.post("/test-cup/rules", { source: "table", table: VSPEED.join(", "), others: "0", zero_laps: "on", b_led: "1", b_mostLed: "1" });
  assert.notEqual(r.status, 500);
  // the Rules tab shows the table as a grid, one box per place
  const tab = (await s.page("/test-cup/rules")).html;
  assert.match(text(tab), /Points: by finishing position\. Places after 43rd score nothing\. A car with 0 laps scores nothing\. 1st 46 2nd 42 3rd 41 4th 40 /);
  assert.match(text(tab), / 11th 33 12th 32 13th 31 .* 43rd 1 /);
  assert.equal(tab.split('<div class="pg">')[1].split("</div>")[0].split("<span>").length - 1, 43);
  const api = await s.json("/api/series/test-cup/points");
  assert.equal(api.source, "table");
  assert.deepEqual(api.table.slice(0, 4), [46, 42, 41, 40]);
  assert.equal(api.zeroLaps, true);
  assert.deepEqual(api.bonus, { win: 0, pole: 0, led: 1, mostLed: 1, fastLap: 0 });
  // the rest of the rules the overlay scores with: drop weeks, classes, ties and the playoff format (no driver names)
  assert.deepEqual([api.drops, api.byClass, api.ties], [0, false, "share"]);
  assert.equal(api.playoffs.enabled, false);
  await s.post("/test-cup/rules", { source: "table", table: "40, 35", others: "1", drops: "2", byClass: "on", ties: "wins", po: "on", regularRaces: "20", field: "10", minStarts: "3",
    winIn: "on", seedBonus: "15, 10, 8", winBonus: "5", r0_name: "Round of 10", r0_races: "3", r0_drivers: "10", r1_name: "Final 4", r1_races: "1", r1_drivers: "4", r1_final: "on" });
  // a driver the stewards took out of the playoffs: named in the rules, never in this answer
  const row = s.DB.raw.prepare("SELECT season_id, rules FROM season_rules").get(), rules = JSON.parse(row.rules);
  rules.playoffs.out = [{ cust: 101, reason: "Withdrew" }];
  s.DB.raw.prepare("UPDATE season_rules SET rules = ? WHERE season_id = ?").run(JSON.stringify(rules), row.season_id);
  const full = await s.json("/api/series/test-cup/points");
  assert.deepEqual([full.drops, full.byClass, full.ties], [2, true, "wins"]);
  assert.deepEqual([full.playoffs.enabled, full.playoffs.field, full.playoffs.regularRaces, full.playoffs.minStarts, full.playoffs.winIn, full.playoffs.winBonus], [true, 10, 20, 3, true, 5]);
  assert.deepEqual(full.playoffs.seedBonus, [15, 10, 8]);
  assert.deepEqual(full.playoffs.rounds, [{ name: "Round of 10", races: 3, drivers: 10 }, { name: "Final 4", races: 1, drivers: 4 }]);
  assert.deepEqual(Object.keys(full.playoffs).sort(), ["enabled", "field", "minStarts", "regularRaces", "rounds", "seedBonus", "winBonus", "winIn"]);
  for (const r of full.playoffs.rounds) assert.deepEqual(Object.keys(r).sort(), ["drivers", "name", "races"]);
  assert.equal(/Withdrew|"out"|101/.test(JSON.stringify(full)), false);
  assert.equal((await s.go("/api/series/nope/points")).status, 404);
});

test("the Rules form starts our own points table with the GLR table, and keeps a table that was saved", async () => {
  const s = makeSite();
  await s.addRace({ sub: 1000, date: new Date(Date.now() - 7 * 864e5).toISOString() });
  await s.signIn();
  const glr = "46, 42, 41, 40, 39, 38, 37, 36, 35, 34, 33, 32, 31, 30, 29, 28, 27, 26, 25, 24, 23, 22, 21, 20, 19, 18, 17, 16, 15, 14, 13, 12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1";
  let html = (await s.page("/test-cup/rules")).html;
  assert.ok(html.includes(`name="table" value="${glr}"`), "the form starts with the GLR table");
  assert.match(text(html), /Filled in with the GLR table/);
  // it's only a starting value: the series still scores with iRacing's points until someone saves it
  assert.equal((await s.json("/api/series/test-cup/points")).source, "iracing");
  assert.deepEqual((await s.json("/api/series/test-cup/points")).table, []);
  // saved as it stands: the series scores with it
  await s.post("/test-cup/rules", { source: "table", table: glr, others: "0" });
  const api = await s.json("/api/series/test-cup/points");
  assert.deepEqual([api.source, api.table.length, api.table[0], api.table[1], api.table[42]], ["table", 43, 46, 42, 1]);
  // a table someone changed stays as they left it, with no note
  await s.post("/test-cup/rules", { source: "table", table: "50, 40, 30", others: "5" });
  html = (await s.page("/test-cup/rules")).html;
  assert.ok(html.includes(`name="table" value="50, 40, 30"`));
  assert.doesNotMatch(text(html), /Filled in with the GLR table/);
});

test("qualifying points go by starting spot, within the class in a multi-class race", () => {
  const row = (id, name, cls, fin, start, more = {}) => ({ cust_id: id, name, car_class: cls, finish_pos: fin, start_pos: start, laps: 50, laps_led: 0, ...more });
  const rows = [row(1, "A", "GTP", 1, 3), row(2, "B", "GTP", 2, 1), row(3, "C", "GTD", 3, 5), row(4, "D", "GTD", 4, 4),
    row(5, "E", "GTD", 5, 6, { dq: true }), row(6, "F", "GTD", 6, 0)];
  const ev = { subsession_id: 1, start_time: "2026-12-06T01:00:00Z", results: rows };
  const rules = { points: { source: "table", table: [350, 320, 300, 280] }, qualifying: [35, 32], bonus: { pole: 5 } };
  const st = computeStandings(rules, [ev]);
  const pts = Object.fromEntries(st.groups.flatMap(g => g.regular.map(x => [x.name, x.points])));
  // GTP: B started ahead of A. GTD: D started ahead of C; E started 3rd in class (past the list) and is disqualified;
  // F has no starting spot (a car that joined late), so no qualifying points
  assert.deepEqual(pts, { A: 350 + 32, B: 320 + 35 + 5, C: 350 + 32, D: 320 + 35 + 5, E: 0, F: 280 });
  const gtp = st.groups.find(g => g.carClass === "GTP").races[0].points;
  assert.deepEqual(gtp[2].bonusReasons, ["+5 Pole", "+35 Qualifying (started 1st)"]);
  assert.deepEqual(gtp[1].bonusReasons, ["+32 Qualifying (started 2nd)"]);
  // overall standings: one starting order for everyone
  const all = Object.fromEntries(computeStandings({ ...rules, byClass: false }, [ev]).groups[0].regular.map(x => [x.name, x.points]));
  assert.deepEqual(all, { A: 350 + 32, B: 320 + 35 + 5, C: 300, D: 280, E: 0, F: 0 });
  // no list: nothing changes
  assert.equal(computeStandings({ points: rules.points }, [ev]).groups[0].regular.find(x => x.name === "B").points, 320);
});

test("the Rules form saves qualifying points; the Rules tab, the race's page and the overlay's address show them", async () => {
  const s = makeSite();
  await s.addRace({ sub: 1000, date: new Date(Date.now() - 864e5).toISOString(), order: [0, 1, 2], start: [1, 0, 2] });
  await s.signIn();
  assert.deepEqual((await s.json("/api/series/test-cup/points")).qualifying, []);
  assert.doesNotMatch(text((await s.page("/test-cup/rules")).html), /Qualifying points: by starting spot/);
  await s.post("/test-cup/rules", { source: "table", table: "350, 320, 300", others: "10", qualifying: "35, 32", count: "1000" });
  assert.deepEqual((await s.json("/api/series/test-cup/points")).qualifying, [35, 32]);
  const rules = (await s.page("/test-cup/rules")).html;
  assert.match(text(rules), /Points: by finishing position\. Every other finisher scores 10\. 1st 350 2nd 320 3rd 300 /);
  assert.match(text(rules), /Qualifying points: by starting spot\. Places after 2nd get none\. 1st 35 2nd 32 /);
  assert.match(rules, /name="qualifying" value="35, 32"/);
  assert.ok(rules.indexOf('name="qualifying"') < rules.indexOf("Bonus points (each race)"), "the box is in the Points section");
  const race = text((await s.page("/results/1000")).html);
  assert.match(race, /\+35 Qualifying \(started 1st\)/);
  assert.match(race, /Pts: the driver's race points \+ qualifying points/);
  const std = text((await s.page("/test-cup/standings")).html);
  assert.match(std, /Racer A.*382/);       // won from 2nd on the grid: 350 + 32
  // with a bonus and no qualifying points, the line names only the bonus
  await s.post("/test-cup/rules", { source: "table", table: "350, 320, 300", others: "10", b_led: "1", count: "1000" });
  assert.match(text((await s.page("/results/1000")).html), /Pts: the driver's race points \+ bonus points(?! \+)/);
});

test("iRacing's league points is only offered to a season already on it; once left, it can't be picked again", async () => {
  const s = makeSite();
  await s.addRace({ sub: 1000, date: new Date(Date.now() - 864e5).toISOString() });
  await s.signIn();
  // a season with no rules is scored by iRacing's points, so the choice is there
  let form = (await s.page("/test-cup/rules")).html;
  assert.match(form, /name="source" value="iracing" checked/);
  assert.match(text(form), /It's no longer offered/);
  // saving something else on that season keeps it on iRacing's points
  await s.post("/test-cup/rules", { source: "iracing", drops: "1", count: "1000" });
  assert.equal((await s.json("/api/series/test-cup/points")).source, "iracing");
  // moved to our own table: the choice is gone, and the form can't bring it back
  await s.post("/test-cup/rules", { source: "table", table: "40, 35, 30", count: "1000" });
  form = (await s.page("/test-cup/rules")).html;
  assert.doesNotMatch(form, /value="iracing"/);
  assert.match(form, /name="source" value="table" checked/);
  await s.post("/test-cup/rules", { source: "iracing", table: "40, 35, 30", count: "1000" });
  assert.equal((await s.json("/api/series/test-cup/points")).source, "table");
  await s.post("/test-cup/rules", { source: "field", count: "1000" });
  await s.post("/test-cup/rules", { source: "iracing", count: "1000" });
  assert.equal((await s.json("/api/series/test-cup/points")).source, "field");
});

test("the Rules form has US Open Wheel, IMSA and NASCAR buttons that fill in our own points table", async () => {
  const { POINT_PRESETS: P, GLR_TABLE } = await import("../src/standings.js");
  assert.deepEqual(Object.values(P).map(p => p.name), ["US Open Wheel", "IMSA", "NASCAR", "NASCAR Chase"]);     // NASCAR Chase: Dec 23, 2026, see chase.test.mjs
  assert.deepEqual([P.openwheel.table.slice(0, 11), P.openwheel.table.at(-1), P.openwheel.table.length, P.openwheel.others], [[50, 40, 35, 32, 30, 28, 26, 24, 22, 20, 19], 6, 24, 5]);
  assert.deepEqual(P.openwheel.bonus, { win: 0, pole: 1, led: 1, mostLed: 2, fastLap: 0 });
  assert.deepEqual([P.imsa.table.slice(0, 7), P.imsa.table.at(-1), P.imsa.table.length, P.imsa.others], [[350, 320, 300, 280, 260, 250, 240], 10, 30, 10]);
  assert.deepEqual([P.imsa.qualifying.slice(0, 7), P.imsa.qualifying.at(-1), P.imsa.qualifying.length], [[35, 32, 30, 28, 26, 25, 24], 1, 30]);
  assert.deepEqual([P.nascar.table, P.nascar.others, P.nascar.bonus], [GLR_TABLE, 0, { win: 0, pole: 1, led: 1, mostLed: 1, fastLap: 0 }]);
  const s = makeSite();
  await s.addRace({ sub: 1000, date: new Date(Date.now() - 864e5).toISOString() });
  await s.signIn();
  const form = (await s.page("/test-cup/rules")).html;
  for (const [k, p] of Object.entries(P)) assert.match(form, new RegExp(`<button type="button" class="btn ghost" data-preset="${k}">${p.name}</button>`));
  // the buttons only fill the form: every box they write to is on it, and what they fill in saves as an ordinary table
  for (const name of ["table", "others", "qualifying", "b_win", "b_pole", "b_led", "b_mostLed", "b_fastLap", "byClass"]) assert.match(form, new RegExp(`name="${name}"`));
  const p = P.openwheel;
  await s.post("/test-cup/rules", { source: "table", table: p.table.join(", "), others: String(p.others), qualifying: "", b_pole: "1", b_led: "1", b_mostLed: "2", count: "1000" });
  const api = await s.json("/api/series/test-cup/points");
  assert.deepEqual([api.source, api.table, api.others, api.bonus], ["table", p.table, 5, p.bonus]);
});

test("a driver's page and My races show the series' points for each race, not iRacing's", async () => {
  const s = makeSite();
  // race 1 has iRacing's points (40 for the win); race 2's file has none, like a race sent by the overlay
  await s.addRace({ sub: 1000, date: new Date(Date.now() - 8 * 864e5).toISOString() });
  await s.addRace({ sub: 1001, date: new Date(Date.now() - 864e5).toISOString(), points: [] });
  const row = (html, sub) => text(html.split(`/results/${sub}"`)[1].split("</tr>")[0]);
  // no rules yet: iRacing's league points, as on the race's own page
  let page = (await s.page("/drivers/100")).html;
  assert.ok(row(page, 1000).trim().endsWith(" 40"), row(page, 1000));
  // our own table with a bonus: 50 for the win + 1 for leading, in both races
  await s.signIn();
  await s.post("/test-cup/rules", [["source", "table"], ["table", "50, 45, 40"], ["others", "5"], ["b_led", "1"], ["count", "1000"], ["count", "1001"]]);
  page = (await s.page("/drivers/100")).html;
  assert.ok(row(page, 1000).trim().endsWith(" 51"), row(page, 1000));
  assert.ok(row(page, 1001).trim().endsWith(" 51"), row(page, 1001));
  assert.ok(row((await s.page("/drivers/101")).html, 1001).trim().endsWith(" 45"));
  // a points penalty shows too
  await s.post("/results/1001/stewards", { action: "decide", cust: "100", kind: "points", amount: "10", reason: "Rough driving" });
  assert.ok(row((await s.page("/drivers/100")).html, 1001).trim().endsWith(" 41"));
  // My races says the same
  await s.post("/results/1001/stewards", { action: "link", cust: "100" });
  const mine = (await s.page("/me")).html;
  assert.match(row(mine, 1001), / 41 Stewards/);
  assert.match(row(mine, 1000), / 51 Stewards/);
  // a race that doesn't count for points shows none
  await s.post("/test-cup/rules", [["source", "table"], ["table", "50, 45, 40"], ["others", "5"], ["b_led", "1"], ["count", "1001"]]);
  assert.ok(row((await s.page("/drivers/100")).html, 1000).trim().endsWith("Running"));
});
