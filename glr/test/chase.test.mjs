// The Chase (Dec 23, 2026): GLR dropped its three elimination rounds for the 2026 NASCAR format.
//   Regular season: 45 for the win, 42 for second, one less per place after. 1 for pole, 1 for leading a lap, 1 for
//   leading the most laps. After race 10 the top 12 on points are reset to 1,000 and race the last 5 for the title.
//   Every win is worth 2 bonus points: regular-season wins are added at the reset, a Chase win straight away.
//   No eliminations and no final: the most points after the last race is champion. A win doesn't get a driver in.
// Made-up drivers: Racer A is 100, Racer B 101, ... Racer N 113.
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseExport } from "../src/parse.js";
import { computeStandings, cleanRules, CHASE_PLAYOFFS, POINT_PRESETS } from "../src/standings.js";
import { saveRules } from "../src/db.js";
import { makeSite, raceExport, week, text } from "./helpers.mjs";

const plain = h => text(h).replace(/&#39;/g, "'").replace(/&amp;/g, "&").replace(/&quot;/g, '"');
const asEvent = t => { const ev = parseExport(t), race = ev.sessions.find(s => s.name === "race");
  return { subsession_id: ev.subsessionId, start_time: ev.startTime, track: ev.track, results: race.results.map(r => ({ cust_id: r.custId, name: r.name, car_number: r.carNumber, car_class: r.carClass,
    finish_pos: r.finish, class_pos: r.classPos, start_pos: r.start, laps: r.laps, laps_led: r.lapsLed, incidents: r.incidents, best_lap_ms: r.bestLapMs, reason_out: r.reasonOut,
    laps_down: r.lapsDown, class_laps_down: r.classLapsDown, league_points: r.leaguePoints })) }; };
const P = POINT_PRESETS.chase;
const RULES = cleanRules({ points: { source: "table", table: P.table, others: P.others }, bonus: P.bonus, playoffs: CHASE_PLAYOFFS });
const A = [...Array(14).keys()];                        // Racer A first ... Racer N last
const swap = (o, i) => [o[i], ...o.filter(x => x !== o[i])];             // driver i wins, the rest keep their order
// the season used below: Racer A wins races 1-9; Racer N (last every other week) wins race 10
const orders = n => [...Array(n)].map((_, i) => i < 9 ? A : i === 9 ? swap(A, 13) : A);
const season = (n, order = orders(n)) => order.map((o, i) => asEvent(raceExport({ sub: 1000 + i, date: week(i), order: o })));
const chase = st => st.groups[0].playoffs.current, at = (rd, cust) => rd.rows.find(r => r.custId === cust);

test("the Chase preset: 45, 42, 41 and one less each place; pole, lap led and most laps led are 1 each", () => {
  assert.deepEqual([P.table.slice(0, 5), P.table[42], P.table.length, P.others], [[45, 42, 41, 40, 39], 1, 43, 1]);
  assert.deepEqual(P.bonus, { win: 0, pole: 1, led: 1, mostLed: 1, fastLap: 0 });
  assert.deepEqual(CHASE_PLAYOFFS, { enabled: true, regularRaces: 10, minStarts: 7, field: 12, seedBonus: [], winBonus: 2, winIn: false,
    rounds: [{ name: "Chase", races: 5, drivers: 12, reset: 1000, bonuses: true, winAdvances: false, missMustWin: false, finale: false, winPts: true }] });
  // a winner from pole who led the most laps: 45 + 1 + 1 + 1
  const reg = computeStandings(RULES, season(1)).groups[0].regular;
  assert.deepEqual(reg.slice(0, 3).map(r => r.points), [48, 42, 41]);
});

test("the top 12 on points make it; a regular-season win doesn't get a driver in", () => {
  const st = computeStandings(RULES, season(10)), g = st.groups[0];
  // Racer N won race 10 but is 13th on points: not in
  const n = g.regular.find(r => r.custId === 113);
  assert.deepEqual([n.wins, n.pos, n.inField], [1, 13, false]);
  assert.deepEqual(g.regular.filter(r => r.inField).map(r => r.custId), [100, 101, 102, 103, 104, 105, 106, 107, 108, 109, 110, 111]);
  // before the tenth race it's still the regular season
  assert.equal(computeStandings(RULES, season(9)).groups[0].playoffs.started, false);
});

test("the reset: 1,000 plus 2 for each regular-season win", () => {
  const rd = chase(computeStandings(RULES, season(10)));
  assert.deepEqual([rd.name, rd.rows.length, rd.ran, rd.races, rd.last, rd.finale], ["Chase", 12, 0, 5, true, false]);
  assert.deepEqual([at(rd, 100).points, at(rd, 100).bonus], [1018, 18]);       // nine wins
  assert.deepEqual([at(rd, 101).points, at(rd, 101).bonus], [1000, 0]);
  assert.deepEqual(rd.rows.slice(0, 2).map(r => [r.custId, r.behind]), [[100, 0], [101, 18]]);
});

test("a win in the Chase adds 2 straight away, for Chase drivers only; everyone scores race points as usual", () => {
  // race 11: Racer B wins from pole (45 + 3) and gets 2 more for the win
  let rd = chase(computeStandings(RULES, season(11, [...orders(10), swap(A, 1)])));
  assert.deepEqual([at(rd, 101).roundPts, at(rd, 101).bonus, at(rd, 101).points], [48, 2, 1050]);
  assert.deepEqual([at(rd, 100).roundPts, at(rd, 100).bonus, at(rd, 100).points], [42, 18, 1060]);
  assert.deepEqual(rd.rows.slice(0, 2).map(r => [r.custId, r.behind]), [[100, 0], [101, 10]]);
  assert.ok(rd.rows.every(r => !r.status && r.toCut == null), "nobody is cut or marked in a round decided on points");
  // race 12: Racer N, who isn't in the Chase, wins. No Chase driver gets the 2; Racer A is second for 42
  const st = computeStandings(RULES, season(12, [...orders(10), swap(A, 1), swap(A, 13)]));
  rd = chase(st);
  assert.deepEqual([at(rd, 100).points, at(rd, 100).bonus], [1060 + 42, 18]);
  assert.equal(at(rd, 113), undefined);
  // the drivers outside the Chase keep their own standings on season points, from 13th
  const others = st.groups[0].playoffs.others;
  assert.deepEqual(others.map(r => r.custId).sort(), [112, 113]);
  assert.ok(others.find(r => r.custId === 113).points > others.find(r => r.custId === 112).points);
});

test("no final: the most points after race 15 is champion", () => {
  // Racer B wins all five Chase races: 1000 + 5 x 48 + 5 x 2 = 1250; Racer A: 1018 + 5 x 42 = 1228
  const five = [...orders(10), ...Array(5).fill(swap(A, 1))];
  const rd = chase(computeStandings(RULES, season(15, five)));
  assert.equal(rd.complete, true);
  assert.deepEqual(rd.rows.slice(0, 2).map(r => [r.custId, r.points, r.status]), [[101, 1250, "Champion"], [100, 1228, ""]]);
  assert.equal(rd.rows.filter(r => r.status).length, 1);
  // not decided until the last race is run
  assert.ok(chase(computeStandings(RULES, season(14, five.slice(0, 14)))).rows.every(r => !r.status));
});

test("level on points at the end: shown as tied for the title, for the officials to settle", () => {
  const two = cleanRules({ ...RULES, playoffs: { ...CHASE_PLAYOFFS, regularRaces: 2, minStarts: 0, field: 2, rounds: [{ ...CHASE_PLAYOFFS.rounds[0], races: 2, drivers: 2 }] } });
  const ab = [0, 1], ba = [1, 0];
  const rd = chase(computeStandings(two, [ab, ba, ab, ba].map((o, i) => asEvent(raceExport({ sub: 1000 + i, date: week(i), order: o })))));
  assert.deepEqual(rd.rows.map(r => [r.points, r.status]), [[1052 + 42, "Tied for the title"], [1052 + 42, "Tied for the title"]]);
});

test("on the site: the Rules tab's Chase button, saving the format, and the standings through the season", async () => {
  const s = makeSite();
  const five = [...orders(10), swap(A, 1)];
  for (let i = 0; i < 11; i++) await s.addRace({ sub: 1000 + i, date: week(i), order: five[i] });
  await s.signIn();
  const form = (await s.page("/test-cup/rules")).html;
  assert.match(form, /<button type="button" class="btn ghost" id="chase">Fill in the NASCAR Chase format<\/button>/);
  assert.match(form, /data-preset="chase">NASCAR Chase<\/button>/);
  assert.match(form, /name="r0_winpts"/);
  // what the button fills in, saved through the form
  const fields = [["source", "table"], ["table", P.table.join(", ")], ["others", "1"], ["b_pole", "1"], ["b_led", "1"], ["b_mostLed", "1"], ["drops", "0"], ["byClass", "on"], ["ties", "share"],
    ...five.map((_, i) => ["count", String(1000 + i)]), ["po", "on"], ["regularRaces", "10"], ["minStarts", "7"], ["field", "12"], ["winBonus", "2"], ["seedBonus", ""],
    ["r0_name", "Chase"], ["r0_races", "5"], ["r0_drivers", "12"], ["r0_reset", "1000"], ["r0_bonuses", "on"], ["r0_winpts", "on"]];
  assert.match(plain((await s.post("/test-cup/rules", fields)).html), /Saved/);
  const saved = JSON.parse(s.DB.raw.prepare("SELECT rules FROM season_rules WHERE season_id = 500").get().rules);
  assert.deepEqual(cleanRules(saved).playoffs, { ...CHASE_PLAYOFFS, out: [] });
  const rules = plain((await s.page("/test-cup/rules")).html);
  assert.match(rules, /after 10 regular-season races, 12 drivers with at least 7 starts go into the playoffs: the top on points\. Bonus points: 2 per win \(regular-season wins are added when the points are reset; a win in the playoffs is added straight away\)\./);
  // the 2 per win is listed with the other bonuses too (Arca Sportsman, Dec 23, 2026: it looked missing there)
  assert.match(rules, /Bonus points: \+1 for pole, \+1 for leading a lap, \+1 for most laps led, \+2 for a win, counted in the playoffs: regular-season wins are added when the points are reset, and a win in the playoffs straight away\./);
  assert.match(rules, /Chase 5 12 1000 Added Most points is champion · A win adds 2 straight away/);
  // the standings after race 11
  let page = plain((await s.page("/test-cup/standings")).html);
  assert.match(page, /Chase - after race 1 of 5/);
  assert.match(page, /No eliminations: the most points after the last race is champion\. A win is worth 2 bonus points\./);
  assert.match(page, /Pos \+\/– # Driver Pts Behind Bonus/);
  assert.doesNotMatch(page, /To cut|go through to the next round/);
  assert.match(page, /Racer A 1060 18/);
  assert.match(page, /Racer B 1050 -10 2/);
  // and at the end of the season
  for (let i = 11; i < 15; i++) await s.addRace({ sub: 1000 + i, date: week(i), order: swap(A, 1) });
  await saveRules(s.DB, 500, { ...saved, skip: [] }, "test");
  page = plain((await s.page("/test-cup/standings")).html);
  assert.match(page, /Chase \(final\)/);
  assert.match(page, /Racer B 1250 .{0,40}Champion/);
});

test("either Chase button fills in the whole format, and the form says where the 2 points per win is", async () => {
  // Dec 23, 2026: the points button named NASCAR Chase only filled in the race points, so the 2 per win looked missing
  // (it's the playoff section's Bonus per win box, not the Win box under Bonus points).
  const s = makeSite();
  await s.addRace({ sub: 1000, date: week(0) });
  await s.signIn();
  const form = (await s.page("/test-cup/rules")).html;
  assert.match(form, /if\(b\.dataset\.preset==='chase'&&window\.fillChase\)window\.fillChase\(\);/);       // the points button fills the playoff boxes too
  assert.match(form, /window\.fillChase=\(\)=>\{fillPlayoffs\(\{"enabled":true,"regularRaces":10,"minStarts":7,"field":12,"seedBonus":\[\],"winBonus":2,"winIn":false,/);
  assert.match(form, /document\.getElementById\('chase'\)\.onclick=\(\)=>\{const p=document\.querySelector\('\[data-preset=chase\]'\);if\(p\)p\.click\(\);else window\.fillChase\(\);\};/);
  const page = plain(form);
  assert.match(page, /Where the 2 points per win is: the Bonus per win box just below, not the Win box under "Bonus points \(each race\)", which stays 0\./);
  assert.match(page, /Bonus per win \(playoff points\)/);
  // the page's scripts are sound JavaScript
  for (const m of form.matchAll(/<script>([\s\S]*?)<\/script>/g)) assert.doesNotThrow(() => new Function(m[1]), m[1].slice(0, 60));
});
