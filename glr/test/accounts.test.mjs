// Discord accounts and drivers: asked once after signing in, disputes go to an admin, the Accounts page, My races.
// Every person here is made up.
import { test } from "node:test";
import assert from "node:assert/strict";
import { makeSite, week, text, ADMIN_ROLE } from "./helpers.mjs";
import { normName, fileProtest, addDecision, mergeDrivers } from "../src/db.js";

const ADMIN = { id: "1", roles: [ADMIN_ROLE], nick: "Test Admin" };
const member = (id, nick) => ({ id, roles: [], nick });

async function site() {
  const s = makeSite();
  await s.signIn(ADMIN);
  await s.addRace({ sub: 9001, date: week(0) });      // Racer A ... Racer J, cust 100 ... 109
  return s;
}
// sign in and return where the site sends them
async function signInTo(s, who, back = "") {
  s.who = who; s.cookie = "";
  const r = await s.go("/login" + (back ? "?back=" + encodeURIComponent(back) : ""));
  const state = new URL(r.headers.get("location")).searchParams.get("state");
  return (await s.go("/auth/callback?code=x&state=" + state)).headers.get("location");
}

test("names for matching drop car numbers and tags from Discord nicknames", () => {
  assert.equal(normName("Racer C #3"), "racer c");
  assert.equal(normName("[GLR] Racer_C 12"), "racer c");
  assert.equal(normName("Rácer Ç (crew chief)"), "racer c");
});

test("asked which driver once, after the first sign-in, with a guess from the nickname", async () => {
  const s = await site();
  const to = await signInTo(s, member("20", "Racer C #3"), "/test-cup");
  assert.equal(to, "/me/driver?first=1&back=%2Ftest-cup");
  const p = await s.page(to);
  assert.match(text(p.html), /Which driver are you\? .*One quick question, only this once/);
  assert.match(p.html, /value="racer c"/);                      // pre-filled with the nickname guess
  assert.match(p.html, /name="cust" value="102"/);              // Racer C is offered
  assert.doesNotMatch(p.html, /name="cust" value="101"/);       // ...and not every "Racer"
  const r = await s.post("/me/driver", { cust: "102", back: "/test-cup" });
  assert.equal(r.status, 303);
  assert.equal(r.location, "https://glrhub.app/test-cup");
  assert.match((await s.page("/")).html, /href="\/me">My races</);
  assert.equal(await signInTo(s, member("20", "Racer C #3"), "/test-cup"), "/test-cup");   // not asked again
});

test("I don't race: never asked again, and no My races", async () => {
  const s = await site();
  await signInTo(s, member("21", "Crew Person"));
  assert.equal((await s.post("/me/driver", { cust: "0", back: "/" })).status, 303);
  assert.equal(await signInTo(s, member("21", "Crew Person")), "/");
  assert.doesNotMatch((await s.page("/")).html, /My races/);
  assert.match((await s.go("/me")).headers.get("location"), /\/me\/driver/);
});

test("not asked on the way to allowing race control or the overlay", async () => {
  const s = await site();
  assert.equal(await signInTo(s, member("22", "Racer D"), "/overlay/link?code=ABCD-EFGH"), "/overlay/link?code=ABCD-EFGH");
});

test("a driver someone else has goes to an admin, who decides", async () => {
  const s = await site();
  await signInTo(s, member("30", "Racer E"));
  await s.post("/me/driver", { cust: "104", back: "/" });
  await signInTo(s, member("31", "Racer E Real"));
  const r = await s.post("/me/driver", { cust: "104", back: "/" });
  assert.equal(r.status, 200);
  assert.match(text(r.html), /Waiting for an admin: you said you're Racer E/);
  assert.doesNotMatch((await s.page("/")).html, /My races/);    // nothing changes until an admin decides

  assert.equal((await s.page("/accounts")).status, 404);         // admins only
  await s.signIn(ADMIN);
  const acc = await s.page("/accounts");
  assert.match(text(acc.html), /Disputes .*Racer E Real Racer E Racer E/);
  const id = acc.html.match(/name="claim" value="(\d+)"/)[1];
  assert.match(text((await s.post("/accounts", { claim: id, action: "approve" })).html), /Approved: Racer E Real is now Racer E/);
  assert.match(text((await s.page("/accounts")).html), /Disputes None/);
  assert.match(text((await s.page("/history")).html), /Admin gave driver Racer E to Racer E Real \(was linked to Racer E\)/);
  assert.match(await signInTo(s, member("30", "Racer E")), /^\/me\/driver/);    // the one moved off is asked again
  assert.doesNotMatch(await signInTo(s, member("31", "Racer E Real")), /me\/driver/);
});

test("admins set and remove links on the Accounts page; officials see the link on driver pages, nobody else", async () => {
  const s = await site();
  await signInTo(s, member("40", "Somebody"));
  await s.post("/me/driver", { cust: "0", back: "/" });
  await s.signIn(ADMIN);
  assert.match(text((await s.post("/accounts", { action: "set", id: "40", driver: "Racer F (105)" })).html), /Set: Somebody is Racer F/);
  assert.match(text((await s.page("/drivers/105")).html), /Discord: Somebody/);
  assert.match(text((await s.post("/accounts", { action: "set", id: "40", driver: "Nobody Like This" })).html), /Couldn.{1,6}t tell which driver/);
  assert.match(text((await s.post("/accounts", { action: "unlink", id: "40" })).html), /Unlinked Somebody/);
  assert.match(text((await s.page("/drivers/105")).html), /Discord: not linked/);
  await signInTo(s, member("41", "Racer G"));
  assert.doesNotMatch((await s.page("/drivers/105")).html, /Discord:/);
  s.cookie = "";
  assert.doesNotMatch((await s.page("/drivers/105")).html, /Discord:/);
});

test("My races: their races, protests by or against them, and decisions about them", async () => {
  const s = await site();
  await fileProtest(s.DB, { sub: 9001, filedBy: "discord:9:x", filer: 101, against: 103, lap: "lap 4", what: "Pushed me wide", video: "" });
  await addDecision(s.DB, { sub: 9001, protestId: null, cust: 103, kind: "time", amount: 5, reason: "Avoidable contact" }, "discord:1:Test Admin");
  await signInTo(s, member("50", "Racer D"));
  await s.post("/me/driver", { cust: "103", back: "/" });
  const t = text((await s.page("/me")).html);
  assert.match(t, /My races Racer D/);
  assert.match(t, /Test Oval/);
  assert.match(t, /#2 Racer B protests #4 Racer D/);
  assert.match(t, /Avoidable contact/);
});

test("a link follows a driver merged into another record", async () => {
  const s = await site();
  await s.addRace({ sub: 9002, date: week(1), order: [20, 21] });      // Racer U (120), a second record
  await signInTo(s, member("60", "Racer U"));
  await s.post("/me/driver", { cust: "120", back: "/" });
  await mergeDrivers(s.DB, 100, 120, "test");
  assert.match((await s.page("/")).html, /My races/);
  assert.match(text((await s.page("/me")).html), /iRacing ID 100/);
});

test("series directors: one Discord role, and an admin assigns each director their series", async () => {
  const s = await site();
  await s.addRace({ sub: 9100, date: week(0), league: 5555, leagueName: "GLR Other SERIES", season: 600 });
  const OFFICIAL = "333333", dir = { id: "70", roles: [OFFICIAL], nick: "Cup Director" };
  // until the Series Director role is saved on Settings, nobody is a director, even assigned
  await signInTo(s, dir);
  await s.post("/me/driver", { cust: "0", back: "/" });
  await s.signIn(ADMIN);
  assert.match(text((await s.post("/accounts", { action: "direct", id: "70", series: "4242" })).html), /Set: Cup Director directs Test Cup/);
  assert.match(text((await s.page("/accounts")).html), /Not active yet: the Series Director role hasn.{1,6}t been saved/);
  await signInTo(s, dir);
  assert.ok(!(await s.page("/test-cup/rules")).html.includes("Save rules"));
  await s.signIn(ADMIN);
  assert.equal((await s.post("/settings", { theme: "glr", short: "GLR", steward_role: "", producer_role: "", official_role: OFFICIAL })).html.includes("Saved"), true);
  assert.match(text((await s.page("/test-cup/edit")).html), /Series directors: Cup Director/);
  assert.doesNotMatch((await s.page("/test-cup/edit")).html, /role_id|old role/);                 // the old per-series role box is gone
  await signInTo(s, dir);
  assert.ok((await s.page("/test-cup/rules")).html.includes("Save rules"));          // their series
  assert.ok(!(await s.page("/other/rules")).html.includes("Save rules"));            // not another
  assert.match((await s.page("/")).html, /href="\/history">History/);

  // the assignment without the role does nothing; the role without an assignment does nothing
  await signInTo(s, { id: "70", roles: [], nick: "Cup Director" });
  assert.ok(!(await s.page("/test-cup/rules")).html.includes("Save rules"));
  await s.signIn(ADMIN);
  assert.match(text((await s.page("/accounts")).html), /No Series Director role when the site last checked \(.*ET ?\): not active\. Check now/);
  // Check now asks Discord straight away, with that person's own sign-in: still no role, then the role is given
  assert.match(text((await s.post("/accounts", { action: "recheck", id: "70" })).html), /Cup Director doesn.{1,6}t have the Series Director role in Discord right now/);
  const adminWho = s.who; s.who = dir;                                    // Discord now says they have the role
  const ok = await s.post("/accounts", { action: "recheck", id: "70" });
  s.who = adminWho;
  assert.match(text(ok.html), /Set: Discord says Cup Director has the Series Director role now/);
  assert.doesNotMatch(text((await s.page("/accounts")).html), /not active/);
  s.DB.raw.prepare("DELETE FROM sessions WHERE discord_id = '70'").run();
  assert.match(text((await s.post("/accounts", { action: "recheck", id: "70" })).html), /isn.{1,6}t signed in to the site right now/);
  await signInTo(s, { id: "70", roles: [], nick: "Cup Director" });
  await s.signIn(ADMIN);
  await s.post("/accounts", { action: "undirect", id: "70", series: "4242" });
  await signInTo(s, dir);
  assert.ok(!(await s.page("/test-cup/rules")).html.includes("Save rules"));
  assert.doesNotMatch((await s.page("/")).html, /History/);
  await s.signIn(ADMIN);
  assert.match(text((await s.page("/history")).html), /Admin removed Cup Director as a Series Director of Test Cup/);
});

test("the race control Allow page explains the roles in today's words, and says it isn't the overlay", async () => {
  const s = await site();
  const code = (await (await s.go("/api/rc/link", { method: "POST", body: "{}", headers: { "content-type": "application/json", authorization: "x" } })).json()).code;
  await signInTo(s, member("80", "No Roles"));
  assert.match(text((await s.page("/rc/link?code=" + code)).html), /Race control needs the Race Control role, or the Series Director role with a series assigned to you\. Ask an Admin\./);
  await s.signIn(ADMIN);
  const t = text((await s.page("/rc/link?code=" + code)).html);
  assert.match(t, /Race control \(stewarding, not the broadcast overlay\)/);
  assert.match(t, /keeps working while you have the Race Control role in the league.s Discord, or the Series Director role there with a series an Admin has assigned you\./);
});

test("driver info: the linked driver writes it, everyone sees it, the API has it, only allowed people can change it", async () => {
  const s = await site();
  await signInTo(s, member("90", "Racer C"));
  await s.post("/me/driver", { cust: "102", back: "/" });
  assert.match((await s.page("/drivers/102")).html, /Edit my info/);
  assert.match((await s.page("/me")).html, /href="\/drivers\/102\/info">Edit my info/);
  const r = await s.post("/drivers/102/info", { team: "Test Motorsports", sponsor: "Made-Up Parts Co", hometown: "Springfield, IL", bio: "Racing since 2019.\nLoves short tracks. <b>bold?</b>" });
  assert.match(text(r.html), /Saved\. It.{1,6}s on the driver page now/);
  s.cookie = "";                                                                   // the public
  const p = await s.page("/drivers/102");
  assert.match(text(p.html), /Team Test Motorsports · Sponsor Made-Up Parts Co · Hometown Springfield, IL/);
  assert.match(p.html, /Loves short tracks\. &lt;b&gt;bold\?&lt;\/b&gt;/);          // shown as text, never as markup
  assert.doesNotMatch(p.html, /Edit my info|Edit info/);
  const api = await s.json("/api/drivers/102");
  assert.deepEqual([api.driver.profile.team, api.driver.profile.hometown], ["Test Motorsports", "Springfield, IL"]);
  assert.equal((await s.go("/drivers/102/info")).status, 302);                     // signed out: sign in first

  await signInTo(s, member("91", "Racer D"));                                       // another driver can't
  await s.post("/me/driver", { cust: "103", back: "/" });
  assert.equal((await s.page("/drivers/102/info")).status, 404);
  assert.equal((await s.post("/drivers/102/info", { team: "Hacked" })).status, 404);
  await s.signIn(ADMIN);                                                            // an admin can, and it's in History
  assert.match(text((await s.post("/drivers/102/info", { team: "", sponsor: "Made-Up Parts Co", hometown: "Springfield, IL", bio: "" })).html), /Saved/);
  const h = text((await s.page("/history")).html);
  assert.match(h, /Racer C updated their driver info \(team, sponsor, hometown, bio\)/);
  assert.match(h, /Test Admin updated Racer C.{1,6}s driver info \(team, bio\)/);
  assert.equal((await s.json("/api/drivers/102")).driver.profile.team, "");
});

test("a current series names its Series Directors under its name, for everyone", async () => {
  const s = await site();
  await s.addRace({ sub: 9100, date: week(0), league: 5555, leagueName: "GLR Other SERIES", season: 600 });
  const OFFICIAL = "333333", a = { id: "70", roles: [OFFICIAL], nick: "Cup Director" }, b = { id: "71", roles: [OFFICIAL], nick: "Second Director" };
  await signInTo(s, a);
  await s.post("/me/driver", { cust: "102", back: "/" });                 // the driver Racer C: shown by that name
  await signInTo(s, b);
  await s.post("/me/driver", { cust: "0", back: "/" });                   // doesn't race: shown by their Discord name
  await s.signIn(ADMIN);
  await s.post("/accounts", { action: "direct", id: "70", series: "4242" });
  await s.post("/accounts", { action: "direct", id: "71", series: "4242" });
  // nobody is a director until the Series Director role is saved on Site settings
  assert.doesNotMatch(text((await s.page("/test-cup")).html), /Series Director/);
  await s.post("/settings", { theme: "glr", short: "GLR", steward_role: "", producer_role: "", official_role: OFFICIAL });
  await signInTo(s, a); await signInTo(s, b);                             // the site reads their roles again when they next use it
  s.cookie = "";                                                          // a visitor who isn't signed in
  for (const p of ["/test-cup", "/test-cup/standings", "/test-cup/schedule"]) assert.match(text((await s.page(p)).html), /Series Directors: Racer C, Second Director/, p);
  assert.doesNotMatch(text((await s.page("/other")).html), /Series Director/);       // a series with nobody assigned: no line
  assert.doesNotMatch(JSON.stringify(await s.json("/api/series/test-cup")), /Racer C|Second Director|directors/);
  // someone the site last saw without the role in Discord isn't named
  await signInTo(s, { ...a, roles: [] });
  s.cookie = "";
  const t = text((await s.page("/test-cup")).html);
  assert.match(t, /Series Director: Second Director/);
  assert.doesNotMatch(t, /Racer C,/);
  // a finished series doesn't name anyone
  s.DB.raw.prepare("UPDATE series SET past = 1 WHERE id = 4242").run();
  assert.doesNotMatch(text((await s.page("/test-cup")).html), /Series Director/);
});
