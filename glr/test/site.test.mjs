// The site end to end: pages, sign-in and roles, uploads, overlay results, officials' tools, schedules and widgets.
import { test } from "node:test";
import assert from "node:assert/strict";
import { makeSite, raceExport, week, text, ADMIN_ROLE } from "./helpers.mjs";

const seeded = async (n = 3) => { const s = makeSite(); for (let i = 0; i < n; i++) await s.addRace({ sub: 1000 + i, date: week(i) }); return s; };
const overlayRace = (sub, extra = {}) => ({
  type: "vspeed_overlay_result", version: 1, subsessionId: sub, leagueId: 4242, track: "Test Oval", startTime: new Date().toISOString(),
  laps: 100, cautions: 2, cautionLaps: 8, leadChanges: 3, official: false,
  results: [0, 1, 2].map(i => ({ custId: 100 + i, name: "Racer " + "ABC"[i], carNumber: String(i + 1), car: "Test Car", carClass: "",
    finish: i + 1, classPos: i + 1, start: i + 1, laps: 100, lapsLed: i ? 0 : 100, incidents: 0, bestLapMs: 30000, bestLapNum: 4,
    intervalMs: i * 1000, lapsDown: 0, reasonOut: "Running" })), ...extra });

test("public pages open without signing in", async () => {
  const s = await seeded();
  for (const p of ["/", "/test-cup", "/test-cup/standings", "/test-cup/schedule", "/test-cup/stats", "/test-cup/drivers",
    "/test-cup/rules", "/test-cup/penalties", "/results/1000", "/drivers/100", "/drivers", "/schedule", "/test-cup/embed",
    "/test-cup/widget/standings", "/test-cup/widget/schedule", "/test-cup/widget/results"]) {
    const { status } = await s.page(p);
    assert.equal(status, 200, p);
  }
  assert.equal((await s.page("/results/5")).status, 404);
  assert.equal((await s.page("/drivers/1")).status, 404);
  const series = (await s.json("/api/series")).series;
  assert.equal(series[0].slug, "test-cup");
});

test("standings page shows the leader", async () => {
  const s = await seeded();
  const t = text((await s.page("/test-cup/standings")).html);
  assert.match(t, /1 1 Racer A 120/);
});

test("uploads need a signed-in official", async () => {
  const s = makeSite();
  assert.equal((await s.upload(raceExport({ sub: 1, date: week(0) }))).status, 401);
  assert.equal(await s.signIn(), 302);
  const up = await s.upload(raceExport({ sub: 1, date: week(0) }));
  assert.equal(up.status, 200, JSON.stringify(up.body));
  assert.equal((await s.json("/api/results/1")).event.status, "official");
});

test("league members without a role sign in as drivers, not officials", async () => {
  const s = await seeded(1);
  await s.signIn({ id: "9", roles: [], nick: "Fan" });
  const me = (await s.json("/api/me")).user;
  assert.equal(me.official, false);
  assert.equal((await s.upload(raceExport({ sub: 5, date: week(5) }))).status, 403);
  assert.equal((await s.page("/history")).status, 404);
  assert.ok(!(await s.page("/")).html.includes("Upload results"));
});

test("a series official can only change their own series", async () => {
  const s = await seeded(1);
  await s.addRace({ sub: 2000, date: week(0), league: 5555, leagueName: "GLR Other SERIES", season: 600 });
  await s.signIn({ id: "2", roles: ["222222"], nick: "Cup Official" });     // signs in once, so an admin can assign them
  await s.signIn({ id: "1", roles: [ADMIN_ROLE], nick: "Test Admin" });
  await s.post("/settings", { theme: "glr", short: "GLR", official_role: "222222" });
  await s.post("/accounts", { action: "direct", id: "2", series: "4242" });
  await s.signIn({ id: "2", roles: ["222222"], nick: "Cup Official" });
  assert.ok((await s.page("/test-cup/rules")).html.includes("Save rules"));
  assert.ok(!(await s.page("/other/rules")).html.includes("Save rules"));
  const other = await s.upload(raceExport({ sub: 2001, date: week(1), league: 5555, leagueName: "GLR Other SERIES", season: 600 }));
  assert.equal(other.body.ok, false);
});

test("overlay results come in provisional and an official makes them official", async () => {
  const s = await seeded(1);
  await s.signIn();
  const keys = await s.post("/keys", { name: "Test Producer" });
  const key = keys.html.match(/vsglr_[0-9a-f]{48}/)[0];
  const send = async body => { const r = await s.go("/api/overlay/results", { method: "POST", body: JSON.stringify(body), headers: { authorization: "Bearer " + key, "content-type": "application/json" } }); return { status: r.status, body: await r.json() }; };
  assert.equal((await s.go("/api/overlay/check", { headers: { authorization: "Bearer vsglr_" + "0".repeat(48) } })).status, 401);
  assert.equal((await send({ ...overlayRace(3000), leagueId: 77 })).body.ok, false);   // a league that isn't on the site
  assert.equal((await send(overlayRace(3000))).status, 200);
  assert.equal((await s.json("/api/results/3000")).event.status, "provisional");
  await s.post("/results/3000", { action: "official" });
  assert.equal((await s.json("/api/results/3000")).event.status, "official");
  assert.equal((await send(overlayRace(3000))).body.skipped, true);                    // can't overwrite official results
});

test("fixing a result, then removing the race", async () => {
  const s = await seeded(2);
  await s.signIn();
  const r = await s.post("/results/1001", { cust: "100", finish_pos: "3", reason: "Penalty for jumping the start" });
  assert.match(text(r.html), /Fixed:/);
  assert.match(text((await s.page("/results/1001")).html), /Penalty for jumping the start/);
  const del = await s.post("/results/1001", { action: "delete" });
  assert.equal(del.status, 303);
  assert.equal((await s.page("/results/1001")).status, 404);
  assert.match(text((await s.page("/history")).html), /Race removed/);
});

test("schedule lines are added and results attach to the line they belong to", async () => {
  const s = makeSite();
  await s.addRace({ sub: 1, date: week(0) });
  await s.signIn();
  const day = n => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
  await s.post("/test-cup/schedule", { bulk: `${day(-7)}, 8:00 PM, Test Oval\n${day(14)}, 8:00 PM, Other Oval, Playoffs: Round of 12` });
  let races = (await s.json("/api/series/test-cup/schedule")).races;
  assert.equal(races.length, 2);
  assert.equal(races[1].notes, "Playoffs: Round of 12");
  await s.addRace({ sub: 2, date: new Date(Date.parse(races[0].startsAt) + 10 * 60000).toISOString() });   // goes green 10 minutes after the listed time
  races = (await s.json("/api/series/test-cup/schedule")).races;
  assert.equal(races[0].subsessionId, 2);
});

test("the site theme can be changed by an admin", async () => {
  const s = await seeded(1);
  assert.ok((await s.page("/")).html.includes("glrhub-logo-dark.svg"));  // GLR theme by default
  await s.signIn();
  await s.post("/settings", { theme: "vspeed" });
  assert.ok(!(await s.page("/")).html.includes("glrhub-logo-dark.svg"));
});

test("the GLR theme has a Dark switch that's remembered", async () => {
  const s = await seeded(1);
  let html = (await s.page("/test-cup/standings")).html;
  assert.ok(html.includes('id="modeSw"'));
  assert.ok(html.includes('<html lang="en" class="dark">'));          // dark is how the site opens
  s.cookie = "glr_mode=light";                                        // someone who switched to light keeps light
  html = (await s.page("/test-cup/standings")).html;
  assert.ok(!html.includes('<html lang="en" class="dark">'));
  s.cookie = "glr_mode=dark";
  html = (await s.page("/test-cup/standings")).html;
  assert.ok(html.includes('<html lang="en" class="dark">'));
  // widgets for other websites and OBS don't follow the switch
  assert.ok(!(await s.page("/test-cup/widget/standings")).html.includes('class="dark"'));
  assert.equal((await s.go("/theme/glr-logo-dark.png")).status, 200);
  await s.signIn();
  await s.post("/settings", { theme: "vspeed" });                    // the VSPEED theme is dark already: no switch
  assert.ok(!(await s.page("/")).html.includes('id="modeSw"'));
});

test("a race's page has Stewards' report and File a protest buttons under its heading", async () => {
  const s = await seeded(2);
  let html = (await s.page("/results/1001")).html;
  const acts = h => h.split('<p class="racts">')[1].split("</p>")[0];
  assert.ok(html.indexOf('<p class="racts">') < html.indexOf("<table"), "the buttons come before the results table");
  assert.ok(acts(html).includes('<a class="btn ghost" href="/results/1001/stewards">Stewards\' report</a>'));
  assert.ok(acts(html).includes('<a class="btn ghost" href="/results/1001/stewards#file">File a protest</a>'));
  assert.ok(html.includes('id="file"') === false && (await s.page("/results/1001/stewards")).html.includes('<h2 id="file">File a protest</h2>'));
  // with a decision on the race, the button says so; the line at the bottom is still there
  await s.signIn();
  await s.post("/results/1001/stewards", { action: "decide", cust: "103", kind: "warning", reason: "Blocking" });
  html = (await s.page("/results/1001")).html;
  assert.ok(acts(html).includes("Stewards' report · 1 decision</a>"));
  assert.ok(html.includes('<p class="stw"><a href="/results/1001/stewards">Stewards\' report</a> · 1 decision'));
});

test("a driver files a protest and a steward decides it", async () => {
  const s = await seeded(2);
  // admin sets the race control role
  await s.signIn();
  await s.post("/settings", { theme: "glr", short: "GLR", steward_role: "333333" });
  // a driver (Racer C, cust 102) signs in, links once and files
  await s.signIn({ id: "50", roles: [], nick: "Driver C" });
  let r = await s.post("/results/1001/stewards", { action: "protest", against: "101", lap: "12", what: "Turned me in turn 3 without a lift." });
  assert.match(text(r.html), /First pick which driver you are/);        // not linked yet: no driver to file as
  r = await s.post("/results/1001/stewards", { action: "link", cust: "102" });
  assert.match(text(r.html), /Linked/);
  r = await s.post("/results/1001/stewards", { action: "protest", against: "101", lap: "12", what: "Turned me in turn 3 without a lift." });
  assert.match(text(r.html), /Protest filed/);
  const pid = Number(text(r.html).match(/number (\d+)/)[1]);
  // nobody outside the protest sees it: not someone who isn't signed in, not another driver
  s.cookie = "";
  let pub = text((await s.page("/results/1001/stewards")).html);
  assert.doesNotMatch(pub, /Racer C protests|Protest \d|without a lift|No protests filed/);
  assert.match(pub, /Protests are shown only to the stewards and to the drivers in them\. Sign in to see one that involves you\./);
  await s.signIn({ id: "51", roles: [], nick: "Driver D" });
  await s.post("/results/1001/stewards", { action: "link", cust: "103" });
  pub = text((await s.page("/results/1001/stewards")).html);
  assert.doesNotMatch(pub, /Racer C protests|Protest \d|without a lift/);
  assert.match(pub, /There are none here that involve you\./);
  // the driver it's against sees who protested them, but not what was written; the one who filed it sees it all
  await s.signIn({ id: "52", roles: [], nick: "Driver B" });
  await s.post("/results/1001/stewards", { action: "link", cust: "101" });
  pub = text((await s.page("/results/1001/stewards")).html);
  assert.match(pub, /Racer C protests #2 Racer B/);
  assert.ok(!pub.includes("without a lift"));
  await s.signIn({ id: "50", roles: [], nick: "Driver C" });
  assert.match(text((await s.page("/results/1001/stewards")).html), /Racer C protests #2 Racer B.*without a lift/);
  // a driver can't decide; a steward (race control role) can
  await s.signIn({ id: "50", roles: [], nick: "Driver C" });
  assert.equal((await s.post("/results/1001/stewards", { action: "decide", protest: String(pid), cust: "101", kind: "positions", amount: "3", reason: "x" })).status, 404);
  await s.signIn({ id: "60", roles: ["333333"], nick: "Steward" });
  assert.ok((await s.page("/protests")).html.includes(`stewards#p${pid}`));
  r = await s.post("/results/1001/stewards", { action: "decide", protest: String(pid), cust: "101", kind: "positions", amount: "3", reason: "Avoidable contact" });
  assert.match(text(r.html), /Decision saved: Racer B: Moved back 3 places/);
  assert.match(text(r.html), /Racer C protests #2 Racer B.*without a lift/);       // the steward sees the protest and its text
  // the decision is public, but not that a protest led to it
  const keep = s.cookie; s.cookie = "";
  pub = text((await s.page("/results/1001/stewards")).html);
  assert.match(pub, /Moved back 3 places.*Avoidable contact/);
  assert.doesNotMatch(pub, /\(protest \d+\)|Racer C protests/);
  s.cookie = keep;
  assert.match(text((await s.page("/results/1001/stewards")).html), /\(protest \d+\)/);
  const ev = (await s.json("/api/results/1001")).event;
  assert.equal(ev.sessions.race.find(x => x.cust_id === 101).finish_pos, 5);
  assert.equal(ev.decisions[0].made_by, undefined);                  // steward names stay off the public data
  assert.equal((await listStatus(s, pid)), "decided");
  // the standings follow: Racer B scored 5th place points in race 2
  const st = (await s.json("/api/standings/test-cup")).groups[0].regular;
  assert.equal(st.find(x => x.custId === 101).points, 39 + 36);
  // a steward of the race control role can't edit the series
  assert.ok(!(await s.page("/test-cup/rules")).html.includes("Save rules"));
  // take it back: the result goes back and the protest reopens
  const did = s.DB.raw.prepare("select id from decisions").get().id;
  await s.post("/results/1001/stewards", { action: "undo", id: String(did) });
  assert.equal((await s.json("/api/results/1001")).event.sessions.race.find(x => x.cust_id === 101).finish_pos, 2);
  assert.equal((await listStatus(s, pid)), "open");
});

const listStatus = async (s, id) => s.DB.raw.prepare("select status from protests where id = ?").get(id).status;

test("points penalties and disqualifications from the stewards, and decisions survive a re-upload", async () => {
  const s = await seeded(2);
  await s.signIn();                                                    // admin: a steward everywhere
  await s.post("/results/1001/stewards", { action: "decide", cust: "103", kind: "points", amount: "10", reason: "Rough driving" });
  await s.post("/results/1001/stewards", { action: "decide", cust: "100", kind: "dq", reason: "Car failed inspection" });
  let st = (await s.json("/api/standings/test-cup")).groups[0].regular;
  assert.equal(st.find(x => x.custId === 100).points, 40);             // race 1 only
  assert.equal(st.find(x => x.custId === 103).points, 37 + 38 - 10);   // moved up to 3rd in race 2 (38), minus 10
  assert.match(text((await s.page("/test-cup/penalties")).html), /Stewards: Rough driving/);
  // the results file comes in again: the decisions still apply
  await s.upload(raceExport({ sub: 1001, date: week(1) }));
  const race = (await s.json("/api/results/1001")).event.sessions.race;
  assert.equal(race.find(x => x.cust_id === 100).reason_out, "Disqualified");
  assert.equal(race[0].cust_id, 101);
  // the driver page shows the place after the stewards
  assert.match(text((await s.page("/drivers/100")).html), /Disqualified/);
});

test("a driver can't protest a race they weren't in, and can withdraw their own", async () => {
  const s = await seeded(1);
  await s.addRace({ sub: 2000, date: week(3), order: [20, 21, 22] });
  await s.signIn({ id: "70", roles: [], nick: "Driver U" });
  await s.post("/results/2000/stewards", { action: "link", cust: "120" });
  let r = await s.page("/results/1000/stewards");
  assert.match(text(r.html), /wasn't in this race/);
  r = await s.post("/results/2000/stewards", { action: "protest", against: "", lap: "", what: "Big crash on the restart, needs a look." });
  const pid = Number(text(r.html).match(/number (\d+)/)[1]);
  await s.post("/results/2000/stewards", { action: "withdraw", id: String(pid) });
  assert.equal(await listStatus(s, pid), "withdrawn");
});

test("the one-time drop weeks change sets 2 on every season, once", async () => {
  const { setDropWeeksOnce } = await import("../src/db.js");
  const s = await seeded(3);
  await s.addRace({ sub: 2000, date: week(0), league: 5555, leagueName: "GLR Other SERIES", season: 600 });
  s.DB.raw.prepare("INSERT INTO season_rules (season_id, rules) VALUES (600, ?)").run(JSON.stringify({ bonus: { win: 3 } }));
  s.DB.raw.prepare("DELETE FROM site_settings WHERE key = 'once_drops_2'").run();   // as on the live site before the change
  await setDropWeeksOnce(s.DB);
  const rules = id => JSON.parse(s.DB.raw.prepare("SELECT rules FROM season_rules WHERE season_id = ?").get(id).rules);
  assert.equal(rules(500).drops, 2);
  assert.equal(rules(600).drops, 2);
  assert.equal(rules(600).bonus.win, 3);                                   // the rest of a season's rules stay
  const a = (await s.json("/api/standings/test-cup")).groups[0].regular.find(x => x.custId === 100);
  assert.equal(a.points, 40);                                              // 3 races, 2 dropped
  s.DB.raw.prepare("UPDATE season_rules SET rules = ? WHERE season_id = 500").run(JSON.stringify({ drops: 0 }));
  await setDropWeeksOnce(s.DB);                                            // already done: changes nothing
  assert.equal(rules(500).drops, 0);
  await s.signIn();
  assert.match(text((await s.page("/history")).html), /Drop weeks set to 2 for Test Cup Season 1/);
});

test("officials take a driver out of the playoffs on the Rules page, and saving the rules keeps it", async () => {
  const s = await seeded(3);
  await s.signIn();
  let r = await s.post("/test-cup/rules", { action: "out_add", cust: "101", reason: "Withdrew from the playoffs" });
  assert.equal(r.status, 200);   // playoffs are off: the list only shows once they're on, but the choice is kept
  const { GLR_PLAYOFFS } = await import("../src/standings.js");
  const form = [["source", "iracing"], ["drops", "0"], ["byClass", "on"], ["ties", "share"], ...[1000, 1001, 1002].map(x => ["count", String(x)]),
    ["po", "on"], ["winIn", "on"], ["regularRaces", "10"], ["minStarts", "0"], ["field", "4"], ["winBonus", "3"], ["seedBonus", "5, 3, 1"],
    ["r0_name", "Final"], ["r0_races", "1"], ["r0_drivers", "4"], ["r0_reset", "1000"], ["r0_win", "on"], ["r0_final", "on"]];
  r = await s.post("/test-cup/rules", form);
  assert.match(text(r.html), /Saved/);
  const page = text((await s.page("/test-cup/rules")).html);
  assert.match(page, /Not in the playoffs .*Racer B Withdrew from the playoffs/);
  assert.match(text((await s.page("/test-cup/standings")).html), /Out: Withdrew from the playoffs/);
  r = await s.post("/test-cup/rules", { action: "out_remove", cust: "101" });
  assert.match(text(r.html), /Put back/);
  assert.match(text((await s.page("/history")).html), /Taken out of the playoffs: Racer B/);
  assert.ok(GLR_PLAYOFFS.winIn);
});

test("the GLR theme's site is called GLR HUB: in the header and the browser tab", async () => {
  const s = await seeded(1);
  const home = (await s.page("/")).html;
  assert.match(home, /<title>GLR HUB<\/title>/);
  // the header shows the GLRHUB.APP logo (the goat head, a red slash and the name): one picture for dark mode, one for light
  assert.match(home, /<a class="brand" href="\/"><img class="on-light" src="\/theme\/glrhub-logo-light\.svg" alt="GLRHUB\.APP" width="255" height="56"><img class="on-dark" src="\/theme\/glrhub-logo-dark\.svg" alt="GLRHUB\.APP" width="255" height="56"><\/a>/);
  for (const f of ["glrhub-logo-dark.svg", "glrhub-logo-light.svg"]) {
    const r = await s.go("/theme/" + f), svg = await r.text();
    assert.equal(r.status, 200);
    assert.equal(r.headers.get("content-type"), "image/svg+xml");
    assert.match(svg, /^<svg [^>]*aria-label="GLRHUB\.APP"/);
    assert.ok(svg.length < 40000, "small enough to sit in the header of every page");
  }
  assert.match((await s.page("/test-cup/standings")).html, /<title>Test Cup standings · GLR HUB<\/title>/);
  await s.signIn();
  await s.post("/settings", { theme: "vspeed" });                    // other leagues' theme: no GLR HUB
  assert.ok(!(await s.page("/")).html.includes("GLR HUB"));
});

test("the old address: pages forward to glrhub.app, programs are still answered there", async () => {
  const worker = (await import("../src/index.js")).default;
  const s = await seeded(1);
  const old = (path, init = {}) => worker.fetch(new Request("https://vspeedlivetiming.app" + path, init), s.env, { waitUntil() {} });
  let r = await old("/glr/test-cup/standings?season=500");
  assert.equal(r.status, 301);
  assert.equal(r.headers.get("location"), "https://glrhub.app/test-cup/standings?season=500");
  assert.equal((await old("/glr")).headers.get("location"), "https://glrhub.app/");
  assert.equal((await old("/glr/test-cup/widget/standings")).headers.get("location"), "https://glrhub.app/test-cup/widget/standings");
  // an overlay on an older version, sending results with its key, to the old address
  await s.signIn();
  const key = (await s.post("/keys", { name: "Old Overlay" })).html.match(/vsglr_[0-9a-f]{48}/)[0];
  r = await old("/glr/api/overlay/check", { headers: { authorization: "Bearer " + key } });
  assert.equal(r.status, 200);
  // race control on an older version signing in at the old address: the Allow link points to glrhub.app
  const link = await (await old("/glr/api/rc/link", { method: "POST", body: "{}" })).json();
  assert.match(link.url, /^https:\/\/glrhub\.app\/rc\/link\?code=/);
  assert.equal((await old("/somewhere-else")).status, 404);                 // the rest of that domain isn't ours
});

test("a steward never decides a protest they're in, or about their own car; another steward can", async () => {
  const s = await seeded(2);
  await s.signIn();
  await s.post("/settings", { theme: "glr", short: "GLR", steward_role: "333333" });
  // a steward who also races (Racer C) files a protest against Racer B
  const racingSteward = { id: "90", roles: ["333333"], nick: "Steward Who Races" };
  await s.signIn(racingSteward);
  await s.post("/results/1001/stewards", { action: "link", cust: "102" });
  let r = await s.post("/results/1001/stewards", { action: "protest", against: "101", lap: "lap 5", what: "Turned me in turn 3 without a lift." });
  const pid = Number(text(r.html).match(/number (\d+)/)[1]);
  // their own protest: no decision form, and the site refuses it anyway
  r = await s.page("/results/1001/stewards");
  assert.match(text(r.html), /You're involved in this protest, so another steward decides it/);
  assert.ok(!r.html.includes(`name="protest" value="${pid}"`));
  r = await s.post("/results/1001/stewards", { action: "decide", protest: String(pid), cust: "101", kind: "positions", amount: "3", reason: "x" });
  assert.match(text(r.html), /another steward decides it/);
  r = await s.post("/results/1001/stewards", { action: "close", id: String(pid) });
  assert.match(text(r.html), /another steward decides it/);
  // nor about their own car, with or without a protest; their car isn't even in the list
  r = await s.post("/results/1001/stewards", { action: "decide", cust: "102", kind: "warning", reason: "x" });
  assert.match(text(r.html), /your own car: another steward makes decisions about you/);
  assert.ok(!/<option value="102"/.test((await s.page("/results/1001/stewards")).html));
  assert.equal(s.DB.raw.prepare("SELECT COUNT(*) AS n FROM decisions").get().n, 0);
  // another steward decides it, and the racing steward can't take that back
  await s.signIn({ id: "91", roles: ["333333"], nick: "Other Steward" });
  r = await s.post("/results/1001/stewards", { action: "decide", protest: String(pid), cust: "101", kind: "positions", amount: "3", reason: "Avoidable contact" });
  assert.match(text(r.html), /Decision saved/);
  await s.signIn(racingSteward);
  const did = s.DB.raw.prepare("SELECT id FROM decisions").get().id;
  r = await s.post("/results/1001/stewards", { action: "undo", id: String(did) });
  assert.match(text(r.html), /another steward decides it/);
  assert.equal(s.DB.raw.prepare("SELECT COUNT(*) AS n FROM decisions").get().n, 1);
});

test("a schedule line offers Upload results as soon as its start time has passed, not 4 hours later", async () => {
  // Next Gen AM, Kansas, Dec 15, 2026: the race was over and the line had no link, because it waited 4 hours
  const s = makeSite();
  const et = ms => { const p = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit", hour: "numeric", minute: "2-digit", hour12: true }).formatToParts(new Date(ms));
    const g = t => p.find(x => x.type === t).value; return `${g("year")}-${g("month")}-${g("day")}, ${g("hour")}:${g("minute")} ${g("dayPeriod")}`; };
  await s.signIn();
  await s.addRace({ sub: 1000, date: new Date(Date.now() - 14 * 864e5).toISOString(), track: "First Oval" });
  await s.post("/test-cup/schedule", { bulk: [`${et(Date.now() - 3600e3)}, Just Run Oval`, `${et(Date.now() + 3600e3)}, Soon Oval`, `${et(Date.now() - 7 * 864e5)}, Missed Oval`].join("\n") });
  const row = (html, track) => (html.split("<tr>").find(r => r.includes(track)) || "").split("</tr>")[0];
  let html = (await s.page("/test-cup/schedule")).html;
  // started an hour ago: still the next race, and the file can go up now
  assert.match(row(html, "Just Run Oval"), /Next race/);
  assert.match(row(html, "Just Run Oval"), /Upload results<input type="file" accept="\.json,\.csv" data-sched="\d+" hidden>/);
  assert.doesNotMatch(row(html, "Just Run Oval"), /Results not in yet/);
  // not started yet: no link; a week old: asks for results, as before
  assert.doesNotMatch(row(html, "Soon Oval"), /data-sched|Upload results/);
  assert.match(row(html, "Missed Oval"), /Results not in yet<\/span>\s*<label class="up"/);
  // someone who can't change the series never sees a link
  s.cookie = "";
  html = (await s.page("/test-cup/schedule")).html;
  assert.doesNotMatch(html, /data-sched/);
  assert.match(row(html, "Just Run Oval"), /Next race/);
});

test("the Schedule tab lists the season in order, first race to last, with past seasons folded away", async () => {
  const s = makeSite(), day = n => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
  await s.signIn();
  await s.addRace({ sub: 900, date: new Date(Date.now() - 200 * 864e5).toISOString(), season: 400, seasonName: "Test Cup Season 0", track: "Old Oval" });
  await s.addRace({ sub: 1000, date: new Date(Date.now() - 14 * 864e5).toISOString(), track: "First Oval" });
  // lines from before schedule lines had a season of their own (Dec 2026): put in without one, and placed by date when read
  for (const [n, track] of [[-200, "Old Oval"], [-14, "First Oval"], [-7, "Missed Oval"], [7, "Next Oval"], [14, "Last Oval"], [90, "New Season Oval"]])
    s.DB.raw.prepare("INSERT INTO schedule (series_id, starts_at, track, created_at, created_by) VALUES (4242, ?, ?, ?, 'test')").run(new Date(Date.parse(day(n) + "T00:00:00Z") + 25 * 3600e3).toISOString(), track, new Date().toISOString());
  const html = (await s.page("/test-cup/schedule")).html, page = text(html);
  assert.doesNotMatch(page, /Upcoming|Completed/);
  // this season: one table, in date order, numbered, the next race marked, a missed one asking for results
  const at = w => page.indexOf(w);
  assert.match(page, /Test Cup Season 1 4 races Race When Track Layout Length Winner Notes/);
  assert.ok(at("First Oval") < at("Missed Oval") && at("Missed Oval") < at("Next Oval") && at("Next Oval") < at("Last Oval"), page);
  assert.match(page, /Missed Oval .{0,80}Results not in yet/);
  assert.match(page, /Next Oval Next race/);
  assert.equal((page.match(/Next race/g) || []).length, 1);
  // races more than five weeks after the season's last one are the next season's
  // (with no upcoming season added they show as "Not in a season yet"; the Rules tab's Add season takes them)
  assert.match(page, /Not in a season yet 1 race These are too far after Test Cup Season 1 to be part of it\..* Race When .* New Season Oval/);
  assert.ok(at("Last Oval") < at("New Season Oval"));
  // the season that's over isn't on this page: it's its own choice in the season box (Dec 2026; it used to be folded away underneath)
  assert.doesNotMatch(page, /Old Oval|Earlier seasons/);
  assert.match(html, /<select name="season"/);
  const old = text((await s.page("/test-cup/schedule?season=400")).html);
  assert.match(old, /Test Cup Season 0 1 race Race When/);
  assert.doesNotMatch(old, /First Oval|New Season Oval/);
  assert.match(old, /Next race: Next Oval, .{5,40}, in Test Cup Season 1 \./);             // the next race is in another season: it says where
  // once a Series Director adds the next season, its races are under it and not under the season being raced
  await s.post("/test-cup/rules", { action: "season_add", name: "2027 Season 1" });
  assert.doesNotMatch(text((await s.page("/test-cup/schedule")).html), /New Season Oval|Next season/);
  assert.match(text((await s.page("/test-cup/schedule?season=-4242")).html), /2027 Season 1 1 race Race When .* New Season Oval/);
});

test("playoff standings say how many of the round's races are run: 'Round of 8 - after race 1 of 2'", async () => {
  // Dec 2026: the ARCA standings said "Round of 8 · race 2 of 2" after the round's first race (it counted the next race),
  // which read as if both races were run. The page and the widget now count the races run, like the Discord posts.
  const s = makeSite();
  await s.addRace({ sub: 1000, date: week(0) });
  await s.signIn();
  await s.post("/test-cup/rules", { count: "1000", source: "table", table: "40, 35, 30", others: "1", po: "on", regularRaces: "1", field: "8", minStarts: "1",
    r0_name: "Round of 8", r0_races: "2", r0_drivers: "8", r1_name: "Final 4", r1_races: "1", r1_drivers: "4", r1_final: "on" });
  for (const p of ["/test-cup/standings", "/test-cup/widget/standings"]) assert.match(text((await s.page(p)).html), /Round of 8 - after race 0 of 2/, p);
  await s.addRace({ sub: 1001, date: week(1) });
  for (const p of ["/test-cup/standings", "/test-cup/widget/standings"]) {
    const t = text((await s.page(p)).html);
    assert.match(t, /Round of 8 - after race 1 of 2/, p);
    assert.doesNotMatch(t, /race 2 of 2/, p);
  }
});

// Gen 4, Dec 6, 2026: the Schedule page was the answer to the "Add race" form, and it reloads itself after
// "Upload results". Each reload sent the form again, so the race added last was added again with every upload.
test("saving on the Schedule tab loads a fresh page, so a reload can't add the race again", async () => {
  const s = makeSite();
  await s.addRace({ sub: 1, date: week(0) });
  await s.signIn();
  const day = n => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
  const r = await s.post("/test-cup/schedule", { date: day(7), time: "20:00", track: "Test Oval" });
  assert.equal(r.status, 303);                                          // not the page itself: nothing for a reload to send again
  const after = new URL(r.location);
  assert.equal(after.pathname, "/test-cup/schedule");
  for (let i = 0; i < 3; i++) {                                         // the fresh page, reloaded
    const p = await s.page(after.pathname + after.search);
    assert.equal(p.status, 200);
    assert.match(text(p.html), /Added Test Oval\./);
  }
  assert.equal((await s.json("/api/series/test-cup/schedule")).races.length, 1);
  // a pasted season, a change and a removal go the same way
  assert.equal((await s.post("/test-cup/schedule", { bulk: `${day(14)}, 8:00 PM, Other Oval` })).status, 303);
  const id = /name="remove" value="(\d+)"/.exec((await s.page("/test-cup/schedule")).html)[1];
  assert.equal((await s.post("/test-cup/schedule", { edit: id, date: day(8), time: "20:00", track: "Test Oval" })).status, 303);
  assert.equal((await s.post("/test-cup/schedule", { remove: id })).status, 303);
  assert.equal((await s.json("/api/series/test-cup/schedule")).races.length, 1);
  // a mistake still shows on the page, with nothing added
  const bad = await s.post("/test-cup/schedule", { date: "someday", time: "20:00", track: "Test Oval" });
  assert.equal(bad.status, 200);
  assert.match(text(bad.html), /isn(&#39;|')t a date/);
  // the message in the address can only be one of the page's own
  assert.doesNotMatch(text((await s.page("/test-cup/schedule?done=" + encodeURIComponent("Send your password to someone"))).html), /Send your password/);
});

test("the Results tab shows one season at a time, with the season box; races outside a season stay listed", async () => {
  const s = makeSite();
  for (let i = 0; i < 2; i++) await s.addRace({ sub: 1000 + i, date: week(i), track: "Old Oval" });
  // one season: everything as before, and no box
  let html = (await s.page("/test-cup")).html;
  assert.match(text(html), /Test Cup Season 1 Date Track/);
  assert.doesNotMatch(html, /<select name="season"/);
  // a new season starts: the tab opens on it, and the old one is a pick away
  await s.addRace({ sub: 2000, date: week(20), track: "New Oval", season: 501, seasonName: "Test Cup Season 2" });
  html = (await s.page("/test-cup")).html;
  let t = text(html);
  assert.match(html, /<select name="season"[^>]*><option value="501" selected>Test Cup Season 2<\/option><option value="500">Test Cup Season 1<\/option><\/select>/);
  assert.match(t, /New Oval/);
  assert.doesNotMatch(t, /Old Oval/);
  t = text((await s.page("/test-cup?season=500")).html);
  assert.match(t, /Old Oval/);
  assert.doesNotMatch(t, /New Oval/);
  assert.match(text((await s.page("/test-cup?season=999")).html), /New Oval/);          // a season it doesn't have: the newest
  // the pick carries to the other tabs, and back from them
  assert.match((await s.page("/test-cup?season=500")).html, /href="\/test-cup\/standings\?season=500"/);
  assert.match((await s.page("/test-cup/standings?season=500")).html, /class="" href="\/test-cup\?season=500"/);
  // a race outside every season is listed whichever season is picked
  await s.addRace({ sub: 3000, date: week(30), track: "Stray Oval", season: 0, seasonName: "" });
  for (const p of ["/test-cup", "/test-cup?season=500"]) assert.match(text((await s.page(p)).html), /Other races.*Stray Oval/, p);
  assert.match(text((await s.page("/test-cup")).html), /New Oval/);
});
