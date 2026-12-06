// The points check (Nov 2026): the Director tab says when races are scoring nothing under iRacing's points, and when
// the series' own table and iRacing's points have stopped agreeing. New series start on our own points table.
import { test } from "node:test";
import assert from "node:assert/strict";
import { makeSite, week, text, ADMIN_ROLE } from "./helpers.mjs";
import { pointsHealth } from "../src/pointscheck.js";
import { computeStandings, cleanRules } from "../src/standings.js";

const ADMIN = { id: "1", roles: [ADMIN_ROLE], nick: "Test Admin" };
const table = first => [first, ...Array.from({ length: 9 }, (_, i) => 39 - i)].join(", ");       // the helper's files give 40, 39, 38…
async function setup() {
  const s = makeSite();
  await s.addRace({ sub: 1000, date: week(-2) });
  await s.signIn(ADMIN);
  s.dir = async () => text((await s.page("/test-cup/director")).html);
  // the Rules form, with every race ticked as counting
  s.rules = async (t, subs = [1000]) => { const fd = new URLSearchParams({ source: "table", table: t, others: "0" }); for (const x of subs) fd.append("count", String(x));
    const r = await s.go("/test-cup/rules", { method: "POST", body: fd, headers: { origin: "https://glrhub.app", "content-type": "application/x-www-form-urlencoded" } }); assert.equal(r.status, 200); return r; };
  return s;
}

test("pointsHealth: unscored races under iRacing's points; differences under our own table", () => {
  const row = (cust, pos, lp, extra = {}) => ({ cust_id: cust, name: `D${cust}`, finish_pos: pos, class_pos: pos, laps: 50, laps_led: 0, league_points: lp, car_class: "", ...extra });
  const file = { subsession_id: 1, start_time: "2026-11-01T00:00:00Z", track: "A", source: "iracing-json", results: [row(1, 1, 46), row(2, 2, 42), row(3, 3, 41)] };
  const overlay = { subsession_id: 2, start_time: "2026-11-08T00:00:00Z", track: "B", source: "overlay", results: [row(1, 1, null), row(2, 2, null)] };
  const empty = { subsession_id: 3, start_time: "2026-11-15T00:00:00Z", track: "C", source: "iracing-json", results: [row(1, 1, 0), row(2, 2, 0)] };
  const run = (rules, extras) => { const r = cleanRules(rules); return pointsHealth(r, [file, overlay, empty], computeStandings(r, [file, overlay, empty]), extras); };
  // iRacing's points: the overlay's race and the file with no points both score nothing
  let h = run({ points: { source: "iracing" } });
  assert.equal(h.iracing, true);
  assert.deepEqual(h.unscored.map(e => e.subsession_id), [2, 3]);
  assert.deepEqual(h.drift, []);
  // our own table that matches the file: nothing to say (and races with no iRacing points are never compared)
  h = run({ points: { source: "table", table: [46, 42, 41] } });
  assert.deepEqual([h.iracing, h.unscored.length, h.drift.length], [false, 0, 0]);
  // a table that doesn't: which race, how many, and examples
  h = run({ points: { source: "table", table: [50, 42, 40] } });
  assert.deepEqual(h.drift.map(d => [d.event.subsession_id, d.n, d.of]), [[1, 2, 3]]);
  assert.match(h.drift[0].examples[0], /^P1 D1: 50 here, 46 in iRacing$/);
  // iRacing's pole point is in the qualifying session: a pole bonus here matches it
  const pole = { ...file, results: [row(1, 1, 46, { start_pos: 1 }), row(2, 2, 42, { start_pos: 2 }), row(3, 3, 41, { start_pos: 3 })] };
  const r = cleanRules({ points: { source: "table", table: [46, 42, 41] }, bonus: { pole: 1 } });
  assert.equal(pointsHealth(r, [pole], computeStandings(r, [pole]), {}).drift.length, 1);
  assert.equal(pointsHealth(r, [pole], computeStandings(r, [pole]), { qual: new Map([[1, new Map([[1, 1]])]]) }).drift.length, 0);
  // a race the stewards changed, and differences already looked at, stay quiet; a new count speaks up again
  const off = { points: { source: "table", table: [50, 42, 40] } };
  assert.equal(run(off, { judged: new Set([1]) }).drift.length, 0);
  assert.equal(run(off, { ok: new Map([[1, 2]]) }).drift.length, 0);
  assert.equal(run(off, { ok: new Map([[1, 1]]) }).drift.length, 1);
});

test("the Director tab: a season on iRacing's points, and races scoring nothing", async () => {
  const s = await setup();
  let page = await s.dir();
  assert.match(page, /Nothing waiting/);
  assert.match(page, /Test Cup Season 1 takes its points from iRacing.s results files\. A race sent by the overlay or race control scores 0/);
  // a file iRacing wrote with no points in it: everyone scores 0, and the tab says so
  await s.addRace({ sub: 1001, date: week(-1), points: [] });
  page = await s.dir();
  assert.match(page, /1 race is scoring 0 points for everyone\./);
  assert.match(page, /Test Oval iRacing.s file has no points in it/);
  assert.doesNotMatch(page, /Nothing waiting/);
  // our own table scores it: nothing left to say
  await s.rules(table(40), [1000, 1001]);
  page = await s.dir();
  assert.doesNotMatch(page, /scoring 0 points|takes its points from iRacing/);
  assert.match(page, /Nothing waiting/);
  assert.equal((await s.json("/api/standings/test-cup")).groups[0].regular[0].points, 80);        // both races scored from the table
  // on its own table now: the Rules form no longer offers iRacing's points (Dec 2026)
  assert.doesNotMatch(text((await s.page("/test-cup/rules")).html), /Points only arrive with the uploaded iRacing results file/);
});

test("the Director tab: our own table and iRacing's points don't agree, and Leave as it is", async () => {
  const s = await setup();
  await s.rules(table(40));
  assert.doesNotMatch(await s.dir(), /don.t agree/);
  await s.rules(table(50));
  let page = await s.dir();
  assert.match(page, /points table and iRacing.s points don.t agree in 1 race/);
  assert.match(page, /Test Oval : 1 of 10 results differ\. P1 Racer A: 50 here, 40 in iRacing/);
  // only the series' Series Directors and Admins can answer it
  const admin = s.who;
  await s.signIn({ id: "9", roles: [], nick: "Racer Ray" });
  assert.equal((await s.post("/test-cup/director", { action: "drift_ok", sub: "1000", n: "1" })).status, 404);
  await s.signIn(admin);
  assert.match(await s.dir(), /don.t agree/);
  page = text((await s.post("/test-cup/director", { action: "drift_ok", sub: "1000", n: "1" })).html);
  assert.match(page, /Left as it is/);
  assert.doesNotMatch(page, /don.t agree/);
  assert.match(text((await s.page("/history")).html), /Points check: 1 result that differ/);
  // the table changes again and two results differ: it's back
  await s.rules("50, 30, 38, 37, 36, 35, 34, 33, 32, 31");
  assert.match(await s.dir(), /2 of 10 results differ/);
  // several races: one button for all of them
  await s.addRace({ sub: 1001, date: week(-1) });
  await s.rules("50, 30, 38, 37, 36, 35, 34, 33, 32, 31", [1000, 1001]);
  assert.match(await s.dir(), /don.t agree in 2 races.*Leave all 2 as they are/);
  page = text((await s.post("/test-cup/director", { action: "drift_ok_all" })).html);
  assert.match(page, /Left as they are/);
  assert.doesNotMatch(page, /don.t agree/);
});

test("a new series starts on our own points table", async () => {
  const s = await setup();
  assert.equal((await s.post("/series/add", { id: "7777", short_name: "Trucks", slug: "", name: "" })).status, 303);
  const api = await s.json("/api/series/trucks/points");
  assert.deepEqual([api.source, api.table.length, api.table[0], api.table[1], api.table[42]], ["table", 43, 46, 42, 1]);
  assert.deepEqual(api.bonus, { win: 0, pole: 0, led: 0, mostLed: 0, fastLap: 0 });
  // a past series has no season to score
  assert.equal((await s.post("/series/add", { id: "", past: "on", short_name: "Dirt", slug: "", name: "" })).status, 303);
  assert.equal(s.DB.raw.prepare("SELECT COUNT(*) AS n FROM season_rules WHERE season_id > 1000000000 OR season_id < -1000000000").get().n, 0);
});
