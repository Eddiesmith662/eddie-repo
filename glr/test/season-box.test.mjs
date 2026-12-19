// One season box on every tab of a series (Dec 2026). Picking a season switches the whole series to it and the tab
// links carry the choice; the season being raced opens by default, and the upcoming season only when it's picked.
// (ARCA, Dec 19, 2026: a season added ahead of time showed up on the Rules tab and nowhere else.)
import { test } from "node:test";
import assert from "node:assert/strict";
import { makeSite, week, text } from "./helpers.mjs";

const plain = h => text(h).replace(/&#39;/g, "'").replace(/&amp;/g, "&").replace(/&quot;/g, '"');
const TABS = ["", "/schedule", "/standings", "/stats", "/drivers", "/rules", "/penalties", "/director"];
const box = html => { const m = html.match(/<form class="season" method="get"><select name="season"[^>]*>(.*?)<\/select>/s); return m ? [...m[1].matchAll(/<option value="([^"]*)"( selected)?>([^<]*)<\/option>/g)].map(o => `${o[1]}|${o[3]}${o[2] ? "|picked" : ""}`) : null; };
const UP = -4242;          // the upcoming season's stand-in number: minus the league's ID

// Test Cup with an old season (2 races), the season being raced (1 race), and an upcoming season added ahead of time
async function setup() {
  const s = makeSite();
  await s.addRace({ sub: 900, date: week(-30), season: 400, seasonName: "Test Cup Season 0", order: [5, 6, 7], track: "Old Oval" });
  await s.addRace({ sub: 901, date: week(-29), season: 400, seasonName: "Test Cup Season 0", order: [6, 5, 7], track: "Old Road" });
  await s.addRace({ sub: 1000, date: new Date(Date.now() - 7 * 864e5).toISOString(), order: [0, 1, 2, 5], track: "Now Oval" });       // season 500, "Test Cup Season 1"
  await s.signIn();
  await s.post("/test-cup/rules", { action: "season_add", name: "2027 Season 1" });
  return s;
}

test("the season box is on every tab, lists every season with the upcoming one last, and opens on the season being raced", async () => {
  const s = await setup();
  for (const t of TABS) {
    const html = (await s.page("/test-cup" + t)).html, opts = box(html);
    assert.ok(opts, `no season box on ${t || "results"}`);
    const want = ["500|Test Cup Season 1|picked", "400|Test Cup Season 0", `${UP}|2027 Season 1 (upcoming)`];
    assert.deepEqual(opts, ["/stats", "/drivers"].includes(t) ? [...want, "all|All seasons"] : want, t || "results");
  }
  // a visitor gets the same box (without the Director tab)
  s.cookie = "";
  for (const t of TABS.slice(0, 7)) assert.ok(box((await s.page("/test-cup" + t)).html), t || "results");
});

test("picking a season carries to every other tab", async () => {
  const s = await setup();
  for (const t of TABS) {
    const html = (await s.page(`/test-cup${t}?season=400`)).html;
    assert.ok(box(html).includes("400|Test Cup Season 0|picked"), t || "results");
    for (const k of ["", "/schedule", "/standings", "/stats", "/drivers", "/rules", "/penalties", "/director"])
      assert.ok(html.includes(`href="/test-cup${k}?season=400"`), `${t || "results"} -> ${k || "results"}`);
  }
  // the season being raced is the default: its links carry it too, so the choice never drifts
  assert.ok((await s.page("/test-cup/standings")).html.includes('href="/test-cup/schedule?season=500"'));
});

test("each tab shows the picked season: a past one, the one being raced, and the upcoming one", async () => {
  const s = await setup();
  const see = async path => plain((await s.page("/test-cup" + path)).html);
  // Results
  assert.match(await see(""), /Test Cup Season 1 .* Now Oval/);
  assert.doesNotMatch(await see(""), /Old Oval/);
  assert.match(await see("?season=400"), /Test Cup Season 0 .* Old Road .* Old Oval/);
  assert.match(await see(`?season=${UP}`), /2027 Season 1 No races yet in 2027 Season 1\. It's the upcoming season: its results start with its first race\./);
  // Standings
  assert.match(await see("/standings"), /Test Cup Season 1 .* Racer A/);
  assert.match(await see("/standings?season=400"), /Test Cup Season 0 .* Racer G/);
  assert.match(await see(`/standings?season=${UP}`), /2027 Season 1 No races yet in 2027 Season 1\. Its standings start with its first race\./);
  // Stats: per season, or every season
  assert.match(await see("/stats"), /Test Cup Season 1 · 1 race/);
  assert.match(await see("/stats?season=400"), /Test Cup Season 0 · 2 races/);
  assert.match(await see("/stats?season=all"), /All seasons · 3 races/);
  assert.match(await see(`/stats?season=${UP}`), /2027 Season 1 · 0 races/);
  // Drivers: who raced that season, or everyone
  assert.match(await see("/drivers"), /4 drivers: everyone who raced in Test Cup Season 1\. Pick "All seasons" above for everyone who has raced in Test Cup\./);
  assert.match(await see("/drivers?season=400"), /3 drivers: everyone who raced in Test Cup Season 0\./);
  assert.doesNotMatch(await see("/drivers?season=400"), /Racer A/);
  assert.match(await see("/drivers?season=all"), /6 drivers: everyone who has raced in Test Cup\./);
  assert.match(await see(`/drivers?season=${UP}`), /0 drivers: everyone who raced in 2027 Season 1\./);
  // Rules and Penalties already followed it
  assert.match(await see(`/rules?season=${UP}`), /2027 Season 1/);
  assert.match(await see("/penalties?season=400"), /Test Cup Season 0/);
});

test("the Drivers tab: the entry list is with the upcoming season, and drivers added by hand aren't shown in a past season", async () => {
  const s = await setup();
  const d = n => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
  await s.post("/test-cup/signups", { action: "round", name: "2027 Season 1", keep_date: d(-5), keep_time: "00:01", open_date: d(-2), open_time: "00:01" });
  await s.post("/test-cup/signups", { action: "add", cust: "100", number: "1", commitment: "full" });
  await s.post("/test-cup/drivers", { cust: "888001", name: "Added By Hand", number: "88" });
  const see = async q => plain((await s.page("/test-cup/drivers" + q)).html);
  assert.match(await see(`?season=${UP}`), /2027 Season 1 entry list 1 driver signed up/);
  assert.match(await see(`?season=${UP}`), /Added By Hand/);
  assert.match(await see(""), /Signups for 2027 Season 1: see its entry list \./);
  assert.doesNotMatch(await see(""), /entry list 1 driver signed up/);
  assert.match(await see(""), /Added By Hand/);                       // the season being raced lists them too
  assert.doesNotMatch(await see("?season=400"), /Added By Hand|entry list 1 driver signed up/);
  assert.match(await see("?season=all"), /Added By Hand/);
  // the data address keeps the whole list, whatever the box says
  assert.equal((await s.json("/api/series/test-cup/drivers?season=400")).drivers.length, 6);
});

test("a series with one season has no box and looks as it did", async () => {
  const s = makeSite();
  await s.addRace({ sub: 1000, date: week(0), track: "Only Oval" });
  await s.signIn();
  for (const t of TABS) assert.equal(box((await s.page("/test-cup" + t)).html), null, t || "results");
  assert.match(plain((await s.page("/test-cup/drivers")).html), /10 drivers: everyone who has raced in Test Cup\./);
  assert.match(plain((await s.page("/test-cup")).html), /Test Cup Season 1 .* Only Oval/);
  assert.ok((await s.page("/test-cup")).html.includes('href="/test-cup/standings"'));
});
