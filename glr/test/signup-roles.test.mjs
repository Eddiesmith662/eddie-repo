// Series signups, step 3 of driver onboarding (Dec 2026): full or part time, the series' own question, the Pit Crew
// check, the series' Discord role given on approval and taken off on a decline or release, and signups closing by
// themselves when the season is over. Discord is faked here: nothing leaves the PC.
import { test } from "node:test";
import assert from "node:assert/strict";
import { makeSite, week, text, ADMIN_ROLE } from "./helpers.mjs";
import { retrySeriesRoles, closeFinishedRounds, cleanQuestion } from "../src/signups.js";

const plain = h => text(h).replace(/&#39;/g, "'").replace(/&amp;/g, "&").replace(/&quot;/g, '"');
const R = { verified: "500001", unverified: "500002", pit: "500004", cup: "500003" };
const ADMIN = { id: "1", roles: [ADMIN_ROLE], nick: "Test Admin" };
const who = (n, nick, roles = []) => ({ id: String(600000000 + n), roles, nick });
const dayStr = n => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
const P = "/test-cup/signups";

function discord(s) {
  const d = { calls: [], status: {} }, real = globalThis.fetch;
  globalThis.fetch = async (u, init = {}) => {
    u = String(u);
    const auth = (init.headers && init.headers.authorization) || "";
    if (!auth.startsWith("Bot ")) return real(u, init);
    const path = u.replace("https://discord.com/api/v10", ""), method = init.method || "GET";
    d.calls.push(`${method} ${path}`);
    return /^\/guilds\/g\/members\/\d+\/roles\/\d+$/.test(path) ? new Response(null, { status: d.status[method] || 204 }) : new Response("{}", { status: 404 });
  };
  s.env.DISCORD_BOT_TOKEN = "good-token";
  return d;
}
// a series with last season's races, its Discord role set, and signups open to everyone
async function setup({ pitcrew = false, role = true } = {}) {
  const s = makeSite();
  await s.addRace({ sub: 1000, date: week(0) });                 // Racer A..J are cust 100..109
  const d = discord(s);
  await s.signIn(ADMIN);
  await s.post("/settings", { action: "roles", verified_role: R.verified, unverified_role: R.unverified, pitcrew_role: R.pit });
  await s.post("/test-cup/edit", { short_name: "Test Cup", slug: "test-cup", teams_form: "1", driver_role: role ? R.cup : "", ...(pitcrew ? { needs_pitcrew: "on" } : {}) });
  await s.post(P, { action: "round", name: "2027 Season 1", keep_date: dayStr(-5), keep_time: "00:01", open_date: dayStr(-2), open_time: "00:01" });
  s.rid = s.DB.raw.prepare("SELECT id FROM signup_rounds ORDER BY id DESC").get().id;
  s.as = async (n, nick, cust, roles) => { await s.signIn(who(n, nick, roles)); if (cust) await s.post("/me/driver", { cust: String(cust) }); };
  s.sign = (num, extra = {}) => s.post("/signup", { action: "signup", [`s_${s.rid}`]: "1", [`n_${s.rid}`]: String(num), [`c_${s.rid}`]: "full", ...extra });
  s.row = cust => s.DB.raw.prepare("SELECT * FROM signups WHERE cust_id = ? ORDER BY id DESC").get(cust);
  d.calls.length = 0;
  return { s, d };
}
const give = n => `PUT /guilds/g/members/${600000000 + n}/roles/${R.cup}`, take = n => `DELETE /guilds/g/members/${600000000 + n}/roles/${R.cup}`;

test("a signup says full time or part time, and answers the series' own question when it has one", async () => {
  const { s } = await setup();
  await s.as(1, "Racer B", 101);
  // the form asks; nothing is saved without it
  let page = (await s.page("/signup")).html;
  assert.match(page, new RegExp(`<select name="c_${s.rid}"><option value="">Choose</option><option value="full">Full time \\(7 or more races\\)</option><option value="part">Part time \\(3 or more races\\)</option>`));
  assert.doesNotMatch(page, new RegExp(`name="a_${s.rid}"`));
  let r = await s.sign(24, { [`c_${s.rid}`]: "" });
  assert.match(plain(r.html), /Test Cup: say whether you'll race full time or part time\./);
  assert.match(r.html, new RegExp(`name="n_${s.rid}" inputmode="numeric" maxlength="4" value="24"`));         // what they typed is kept
  assert.equal(s.row(101), undefined);
  assert.match(plain((await s.sign(24, { [`c_${s.rid}`]: "part" })).html), /Test Cup: #24 is yours, waiting for the Series Director's approval\./);
  assert.deepEqual([s.row(101).commitment, s.row(101).answer], ["part", ""]);
  assert.match(plain((await s.page("/signup")).html), /#24 · Part time Waiting for the Series Director/);
  // while it's waiting they can change it
  await s.sign(24, { [`c_${s.rid}`]: "full" });
  assert.equal(s.row(101).commitment, "full");
  // the Series Director sets a question: two answers at least, and drivers must pick one of them
  await s.signIn(ADMIN);
  assert.match(plain((await s.post(P, { action: "question", question: "Which car?", options: "Only one" })).html), /Give the question at least two answers, one per line\./);
  r = await s.post(P, { action: "question", question: "Which class and car?", options: "GTP - Fast One\nGT3 - Nice One\n\nGT3 - Nice One\n" });
  assert.match(plain(r.html), /Saved the question\./);
  assert.match(plain(r.html), /Asked now: Which class and car\? \(2 answers\)\./);
  assert.deepEqual(cleanQuestion("  A   question ", "x\n y \nx").options, ["x", "y"]);
  await s.as(2, "Racer C", 102);
  page = (await s.page("/signup")).html;
  assert.match(page, new RegExp(`Which class and car\\? <select name="a_${s.rid}"><option value="">Choose</option><option>GTP - Fast One</option><option>GT3 - Nice One</option>`));
  assert.match(plain((await s.sign(7)).html), /Test Cup: answer the question: Which class and car\?/);
  assert.match(plain((await s.sign(7, { [`a_${s.rid}`]: "A made-up car" })).html), /answer the question/);
  assert.match(plain((await s.sign(7, { [`a_${s.rid}`]: "GT3 - Nice One" })).html), /Test Cup: #7 is yours/);
  assert.deepEqual([s.row(102).commitment, s.row(102).answer], ["full", "GT3 - Nice One"]);
  // the director sees both, on the page and in the download
  await s.signIn(ADMIN);
  const adm = plain((await s.page(P)).html);
  assert.match(adm, /7 Racer C Full time · GT3 - Nice One/);
  assert.match(adm, /24 Racer B Full time /);
  assert.equal((await s.page(P + ".csv")).html, "Number,Driver,iRacing ID,Status,Full or part time,Answer\r\n7,Racer C,102,Waiting,Full time,GT3 - Nice One\r\n24,Racer B,101,Waiting,Full time,\r\n");
  // removing the question stops asking
  assert.match(plain((await s.post(P, { action: "question", question: "", options: "" })).html), /Saved: no question is asked\./);
  assert.doesNotMatch((await s.page("/signup")).html, /name="a_/);
});

test("a series that needs Pit Crew membership refuses a driver without the Pit Crew role; a director can still add them", async () => {
  const { s } = await setup({ pitcrew: true });
  await s.as(1, "Racer B", 101);
  let page = plain((await s.page("/signup")).html);
  assert.match(page, /Needs an active Pit Crew membership\. You don't have the Pit Crew role in Discord, so you can't sign up for this series yet\. Join or renew at goatlockerracing\.org\/pit-crew \./);
  assert.match(plain((await s.sign(24)).html), /Test Cup: this series needs an active Pit Crew membership, and you don't have the Pit Crew role in Discord\./);
  assert.equal(s.row(101), undefined);
  // with the role, signing up works
  await s.as(2, "Racer C", 102, [R.pit]);
  page = plain((await s.page("/signup")).html);
  assert.match(page, /Needs an active Pit Crew membership\. You have the Pit Crew role in Discord\./);
  assert.match(plain((await s.sign(7)).html), /Test Cup: #7 is yours/);
  // the director is told, and signing a driver up themself skips the check
  await s.signIn(ADMIN);
  assert.match(plain((await s.page(P)).html), /This series needs Pit Crew membership\. A driver without the Pit Crew role in Discord can't sign themself up\./);
  assert.match(plain((await s.post(P, { action: "add", cust: "101", number: "24", commitment: "part" })).html), /Added Racer B, #24\./);
  assert.deepEqual([s.row(101).status, s.row(101).commitment], ["approved", "part"]);
  // a series that doesn't need it never looks
  const open = await setup();
  await open.s.as(1, "Racer B", 101);
  assert.doesNotMatch(plain((await open.s.page("/signup")).html), /Pit Crew/);
  assert.match(plain((await open.s.sign(24)).html), /#24 is yours/);
});

test("approving a signup gives the series' Discord role; declining or releasing takes it off; nothing else touches it", async () => {
  const { s, d } = await setup();
  await s.as(1, "Racer B", 101); await s.sign(24);
  await s.as(2, "Racer C", 102); await s.sign(7);
  assert.equal(d.calls.length, 0);                              // signing up gives nothing
  await s.signIn(ADMIN);
  const id = c => s.row(c).id;
  // approve: the role is given, and the director is told
  let r = await s.post(P, { action: "approve", id: String(id(101)) });
  assert.match(plain(r.html), /Approved Racer B, #24\. They have the Test Cup role in Discord\./);
  assert.deepEqual(d.calls, [give(1)]);
  assert.deepEqual([s.row(101).role_want, s.row(101).role_ok], ["give", 1]);
  assert.match(plain(r.html), /24 Racer B 101 Full time Approved Given/);
  // changing their number asks nothing of Discord
  d.calls.length = 0;
  await s.post(P, { action: "number", id: String(id(101)), number: "42" });
  assert.equal(d.calls.length, 0);
  // decline: the role comes off
  r = await s.post(P, { action: "decline", id: String(id(102)), reason: "Not this season" });
  assert.match(plain(r.html), /Declined Racer C\. #7 is free\. The Test Cup role was taken off in Discord\./);
  assert.deepEqual(d.calls, [take(2)]);
  // release: the role comes off
  d.calls.length = 0;
  r = await s.post(P, { action: "release", id: String(id(101)) });
  assert.match(plain(r.html), /Released #42\. Racer B is off the entry list\. The Test Cup role was taken off in Discord\./);
  assert.deepEqual(d.calls, [take(1)]);
  // the driver sees it on their own page; History has it
  d.calls.length = 0;
  await s.as(1, "Racer B", 101); await s.sign(24);
  await s.signIn(ADMIN); await s.post(P, { action: "approve", id: String(id(101)) });
  await s.as(1, "Racer B", 101);
  assert.match(plain((await s.page("/signup")).html), /#24 · Full time Approved To change it, ask the Series Director\. The Test Cup role in Discord: Given/);
  await s.signIn(ADMIN);
  const hist = plain((await s.page("/history")).html);
  assert.match(hist, /Discord role given to Racer B \(Test Cup\)/);
  assert.match(hist, /Discord role taken off Racer C \(Test Cup\)/);
  // only the series' own role was ever asked for
  assert.ok(d.calls.every(c => c.endsWith("/" + R.cup)));
  // a series with no drivers' role set: approving gives nothing, and says nothing about Discord
  const bare = await setup({ role: false });
  await bare.s.as(1, "Racer B", 101); await bare.s.sign(24);
  await bare.s.signIn(ADMIN);
  r = await bare.s.post(P, { action: "approve", id: String(bare.s.row(101).id) });
  assert.match(plain(r.html), /Approved Racer B, #24\. 2027 Season 1/);
  assert.match(plain(r.html), /No Discord role is set for Test Cup's drivers, so approving a signup gives no role\./);
  assert.equal(bare.d.calls.length, 0);
});

test("when Discord can't give the series role, the approval stands and the role follows", async () => {
  const { s, d } = await setup();
  await s.as(1, "Racer B", 101); await s.sign(24);
  await s.signIn(ADMIN);
  d.status = { PUT: 503 };
  let r = await s.post(P, { action: "approve", id: String(s.row(101).id) });
  assert.match(plain(r.html), /Approved Racer B, #24\. The Discord role wasn't given: Discord is busy \(503\)\. The site will keep trying\./);
  assert.deepEqual([s.row(101).status, s.row(101).role_ok, s.row(101).role_retry], ["approved", 0, 1]);
  assert.match(plain(r.html), /Approved Not given yet Discord is busy \(503\)\. Try again/);
  assert.deepEqual(await retrySeriesRoles(s.env, s.DB), { tried: 1, done: 0 });
  d.status = {};
  assert.deepEqual(await retrySeriesRoles(s.env, s.DB), { tried: 1, done: 1 });
  assert.equal(s.row(101).role_ok, 1);
  // the role can't be given (403): the director presses Try again once it's fixed in Discord
  await s.as(2, "Racer C", 102); await s.sign(7);
  await s.signIn(ADMIN);
  d.status = { PUT: 403 };
  r = await s.post(P, { action: "approve", id: String(s.row(102).id) });
  assert.match(plain(r.html), /The Discord role wasn't given: Discord wouldn't let the bot change that role/);
  assert.deepEqual(await retrySeriesRoles(s.env, s.DB), { tried: 0, done: 0 });
  d.status = {};
  assert.match(plain((await s.post(P, { action: "role", id: String(s.row(102).id) })).html), /Given: Racer C has the Test Cup role in Discord\./);
  // a role that was waiting to come off isn't taken once the driver is approved again
  d.status = { DELETE: 503 };
  await s.post(P, { action: "release", id: String(s.row(102).id) });
  const old = s.row(102).id;
  d.status = {}; d.calls.length = 0;
  await s.post(P, { action: "add", cust: "102", number: "7" });
  assert.deepEqual(d.calls, [give(2)]);
  assert.deepEqual(await retrySeriesRoles(s.env, s.DB), { tried: 1, done: 1 });
  assert.deepEqual(d.calls, [give(2)]);                         // the old "take" was dropped, not sent
  assert.equal(s.DB.raw.prepare("SELECT role_ok FROM signups WHERE id = ?").get(old).role_ok, 1);
});

test("a driver the director signs up before they've signed in gets the role when they register", async () => {
  const { s, d } = await setup();
  await s.post("/settings", { action: "registration", registration_open: "on" });
  // Racer D (103) has never signed in: approved, but the site doesn't know their Discord account
  let r = await s.post(P, { action: "add", cust: "103", number: "4" });
  assert.match(plain(r.html), /Added Racer D, #4\. The Discord role wasn't given: They haven't signed in to GLR HUB yet/);
  assert.equal(d.calls.length, 0);
  // they sign in and register as themself: Verified and the series role arrive together
  await s.signIn(who(4, "Racer D"));
  r = await s.post("/register", { action: "register", who: "cust:103", name: "Racer D", military: "no" });
  assert.match(plain(r.html), /You're registered\./);
  assert.deepEqual(d.calls.sort(), [`DELETE /guilds/g/members/600000004/roles/${R.unverified}`, `PUT /guilds/g/members/600000004/roles/${R.verified}`, give(4)].sort());
  assert.equal(s.row(103).role_ok, 1);
  // once registration is open, someone who hasn't registered is sent to register before signing up
  await s.as(5, "Racer E");
  const page = await s.page("/signup");
  assert.match(plain(page.html), /First: register Registering is one page, once\./);
  assert.match(plain((await s.sign(5)).html), /Register first: it's one page, once\./);
  assert.equal(s.row(104), undefined);
});

test("signups close by themselves when the season's last scheduled race is official, once", async () => {
  const { s } = await setup();
  const round = () => s.DB.raw.prepare("SELECT closed_at, auto_closed_at FROM signup_rounds WHERE id = ?").get(s.rid);
  const et = n => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
  // no schedule on the site: left to the director
  assert.deepEqual(await closeFinishedRounds(s.DB), []);
  // a two-race season on the schedule: nothing closes while a race has no results, or only provisional ones
  await s.post("/test-cup/schedule", { bulk: [`${et(-1)}, 8:00 PM, First Oval`, `${et(6)}, 8:00 PM, Last Oval`].join("\n") });
  assert.deepEqual(await closeFinishedRounds(s.DB), []);
  const lines = s.DB.raw.prepare("SELECT id, track FROM schedule ORDER BY starts_at").all();
  await s.addRace({ sub: 3000, date: new Date(Date.now() - 864e5).toISOString(), season: 501, seasonName: "2027 Season 1", track: "First Oval" });
  s.DB.raw.prepare("UPDATE schedule SET subsession_id = 3000 WHERE id = ?").run(lines[0].id);
  assert.deepEqual(await closeFinishedRounds(s.DB), []);                       // the first race is official, the last isn't run
  await s.addRace({ sub: 3001, date: new Date(Date.now() + 6 * 864e5).toISOString(), season: 501, seasonName: "2027 Season 1", track: "Last Oval" });
  s.DB.raw.prepare("UPDATE schedule SET subsession_id = 3001 WHERE id = ?").run(lines[1].id);
  s.DB.raw.prepare("UPDATE events SET status = 'provisional' WHERE subsession_id = 3001").run();
  assert.deepEqual(await closeFinishedRounds(s.DB), []);                       // provisional results don't end the season
  assert.equal(round().closed_at, null);
  // the last race becomes official: opening the Sign up page closes the season's signups and History says why
  s.DB.raw.prepare("UPDATE events SET status = 'official' WHERE subsession_id = 3001").run();
  assert.match(plain((await s.page("/signup")).html), /No series is taking signups right now\./);
  assert.ok(round().closed_at && round().auto_closed_at);
  await s.signIn(ADMIN);
  assert.match(plain((await s.page("/history")).html), /Signups closed by themselves for 2027 Season 1: the season's last scheduled race is official/);
  assert.match(plain((await s.page(P)).html), /2027 Season 1: signups are closed\./);
  // a director who reopens them keeps them open: it only happens once
  await s.post(P, { action: "reopen" });
  assert.deepEqual(await closeFinishedRounds(s.DB), []);
  assert.equal(round().closed_at, null);
  // last season's own races never count as this season's last race
  const other = await setup();
  await other.s.post("/test-cup/schedule", { bulk: `${et(-1)}, 8:00 PM, Old Finale` });
  await other.s.addRace({ sub: 3100, date: new Date(Date.now() - 864e5).toISOString(), track: "Old Finale" });       // season 500, last season
  other.s.DB.raw.prepare("UPDATE schedule SET subsession_id = 3100").run();
  assert.deepEqual(await closeFinishedRounds(other.s.DB), []);
});
