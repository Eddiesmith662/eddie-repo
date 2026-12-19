// Catching up, step 4 of driver onboarding (Dec 2026): for Admins, who has signed in but not registered, and who said
// yes to military or first responder and doesn't have the GLR Warrior role yet (it's given by hand); for Series
// Directors, last season's drivers who didn't sign up again, to take the series' Discord role off by hand.
// Discord is faked here: nothing leaves the PC.
import { test } from "node:test";
import assert from "node:assert/strict";
import { makeSite, week, text, ADMIN_ROLE } from "./helpers.mjs";

const plain = h => text(h).replace(/&#39;/g, "'").replace(/&amp;/g, "&").replace(/&quot;/g, '"');
const R = { verified: "500001", unverified: "500002", pit: "500004", cup: "500003", warrior: "700007", race: "333333" };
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
    const m = path.match(/^\/guilds\/g\/members\/(\d+)\/roles\/\d+$/);
    return m ? new Response(null, { status: (d.status[m[1]] || {})[method] || 204 }) : new Response("{}", { status: 404 });
  };
  s.env.DISCORD_BOT_TOKEN = "good-token";
  return d;
}
async function setup() {
  const s = makeSite();
  await s.addRace({ sub: 1000, date: week(0), order: [0, 1, 2, 3] });          // last season: Racer A..D, cust 100..103
  await s.addRace({ sub: 1001, date: week(1), order: [1, 0, 2] });
  const d = discord(s);
  await s.signIn(ADMIN);
  await s.post("/settings", { theme: "glr", short: "GLR", steward_role: R.race, producer_role: "", official_role: "" });
  await s.post("/settings", { action: "roles", verified_role: R.verified, unverified_role: R.unverified, pitcrew_role: R.pit, warrior_role: R.warrior });
  await s.post("/settings", { action: "registration", registration_open: "on" });
  d.calls.length = 0;
  return { s, d };
}

test("Settings: the GLR Warrior role is only read; it can't be a driver role, and the bot is warned off it", async () => {
  const { s } = await setup();
  assert.match((await s.page("/settings")).html, new RegExp(`name="warrior_role" value="${R.warrior}"`));
  assert.match(plain((await s.page("/history")).html), new RegExp(`GLR Warrior role \\(Discord\\) set to ${R.warrior}`));
  assert.match(plain((await s.post("/settings", { action: "roles", verified_role: R.warrior, unverified_role: "", pitcrew_role: R.pit, warrior_role: R.warrior })).html), /have to be different roles/);
  assert.match(plain((await s.post("/settings", { action: "roles", verified_role: R.verified, unverified_role: "", pitcrew_role: R.pit, warrior_role: R.race })).html), /The GLR Warrior role can't be the Race Control role/);
  assert.match(plain((await s.post("/test-cup/edit", { short_name: "Test Cup", slug: "test-cup", teams_form: "1", driver_role: R.warrior })).html), /That's the GLR Warrior role\. The site never gives staff or Pit Crew roles\. Nothing was saved\./);
});

test("Registrations lists who said yes and has no GLR Warrior role yet, and who has signed in without registering", async () => {
  const { s, d } = await setup();
  const register = (n, nick, roles, f) => s.signIn(who(n, nick, roles)).then(() => s.post("/register", { action: "register", who: "none", name: nick, military: "no", ...f }));
  await register(1, "Vet Without", [], { military: "yes", branch: "Army" });
  await register(2, "Vet With", [R.warrior], { military: "yes", branch: "Navy" });
  await register(3, "Civilian", []);
  await register(4, "Vet Away", [], { military: "yes", branch: "Marine" });
  s.DB.raw.prepare("DELETE FROM sessions WHERE discord_id = '600000004'").run();          // hasn't used the site lately: roles not known
  await s.signIn(who(5, "Just Looking"));                                                  // signed in, pressed "Ask me later"
  await s.signIn(who(6, "Racer B")); await s.post("/me/driver", { cust: "101" });          // answered the old question only
  s.DB.raw.prepare("DELETE FROM registrations WHERE discord_id = '600000006'").run();
  d.calls.length = 0;
  await s.signIn(ADMIN);
  const html = (await s.page("/registrations")).html, page = plain(html);
  // the to-do list: only the one who said yes and is known not to have the role
  assert.match(page, /GLR Warrior role to give by hand \(1\) They said yes to military or first responder and don't have the GLR Warrior role in Discord\. Check each one, then give the role in Discord yourself\. The site never gives it\./);
  const todo = plain(html.split('id="warrior"')[1].split('id="unregistered"')[0]);
  assert.match(todo, /Vet Without Vet Without 600000001 Army/);
  assert.doesNotMatch(todo, /Vet With 600000002|Civilian/);
  assert.match(todo, /Not known for 1: Vet Away\. The site only sees a person's Discord roles while they're signed in/);
  // the full table says it per person
  assert.match(page, /Vet Without .* Yes · Army no GLR Warrior role/);
  assert.match(page, /Vet With .* Yes · Navy has GLR Warrior/);
  assert.match(page, /Vet Away .* Yes · Marine role not known/);
  // signed in, not registered: the two who haven't, with what the site knows about them; the Admin too
  const un = plain(html.split('id="unregistered"')[1].split('id="all"')[0]);
  assert.match(un, /Signed in, not registered \(3\)/);
  assert.match(un, /Just Looking 600000005 Hasn't said/);
  assert.match(un, /Racer B 600000006 Racer B/);
  assert.doesNotMatch(un, /Civilian|Vet With/);
  assert.match(page, /Registered \(4\)/);
  // looking at the list asks nothing of Discord, and the site never touches the GLR Warrior role
  assert.equal(d.calls.length, 0);
  // without the role saved on Settings, the page says where to set it
  await s.post("/settings", { action: "roles", verified_role: R.verified, unverified_role: R.unverified, pitcrew_role: R.pit, warrior_role: "" });
  assert.match(plain((await s.page("/registrations")).html), /Save the GLR Warrior role on Settings and this lists everyone who said yes/);
});

test("a Series Director takes the series role off last season's drivers who didn't sign up again, by hand", async () => {
  const { s, d } = await setup();
  await s.post("/test-cup/edit", { short_name: "Test Cup", slug: "test-cup", teams_form: "1", driver_role: R.cup });
  // Racer A, B and C have accounts; Racer D never signed in. Racer A signs up again.
  for (const [n, nick, cust] of [[1, "Racer A", 100], [2, "Racer B", 101], [3, "Racer C", 102]]) { await s.signIn(who(n, nick)); await s.post("/register", { action: "register", who: `cust:${cust}`, name: nick, military: "no" }); }
  await s.signIn(ADMIN);
  await s.post(P, { action: "round", name: "2027 Season 1", keep_date: dayStr(-5), keep_time: "00:01", open_date: dayStr(-2), open_time: "00:01" });
  await s.post(P, { action: "add", cust: "100", number: "1" });
  d.calls.length = 0;
  let html = (await s.page(P)).html, away = () => plain(html.split('id="away"')[1].split("<h2")[0]);
  assert.match(away(), /Raced last season, not signed up \(3\) Drivers keep the Test Cup role in Discord between seasons\./);
  assert.match(away(), /Racer B 2 Take the role off/);
  assert.match(away(), /Racer C 2 Take the role off/);
  assert.match(away(), /Racer D 1 Never signed in to GLR HUB: take it off in Discord/);
  assert.doesNotMatch(away(), /Racer A/);
  assert.equal(d.calls.length, 0);                              // looking at the list does nothing
  // one driver
  html = (await s.post(P, { action: "clear", cust: "101" })).html;
  assert.match(plain(html), /Taken off: Racer B no longer has the Test Cup role in Discord\./);
  assert.deepEqual(d.calls, [`DELETE /guilds/g/members/600000002/roles/${R.cup}`]);
  assert.match(away(), /Racer B 2 Taken off/);
  // a driver who signed up, or isn't on the list, or has no account, can't be cleared
  assert.match(plain((await s.post(P, { action: "clear", cust: "100" })).html), /That driver isn't on the list/);
  assert.match(plain((await s.post(P, { action: "clear", cust: "103" })).html), /Racer D has never signed in to GLR HUB, so the site doesn't know their Discord account\. Take the role off in Discord\./);
  // Discord refuses: it's said, and the button stays
  d.status = { "600000003": { DELETE: 403 } }; d.calls.length = 0;
  html = (await s.post(P, { action: "clear", cust: "102" })).html;
  assert.match(plain(html), /The role wasn't taken off Racer C: Discord wouldn't let the bot change that role/);
  assert.match(away(), /Racer C 2 Not taken off Discord wouldn't let the bot .* Take the role off/);
  d.status = {};
  // "all" does the ones still to do, and only those
  await s.signIn(who(4, "Racer D")); await s.post("/register", { action: "register", who: "cust:103", name: "Racer D", military: "no" });
  await s.signIn(ADMIN);
  d.calls.length = 0;
  html = (await s.page(P)).html;
  assert.match(html, /Take the role off all 2<\/button>/);
  html = (await s.post(P, { action: "clear_all" })).html;
  assert.match(plain(html), /Taken off 2 drivers\./);
  assert.deepEqual(d.calls.sort(), [`DELETE /guilds/g/members/600000003/roles/${R.cup}`, `DELETE /guilds/g/members/600000004/roles/${R.cup}`]);
  assert.ok(d.calls.every(c => c.endsWith("/" + R.cup)));        // only ever the series' own role
  assert.doesNotMatch(html, /Take the role off all/);
  // a cleared driver who signs up later gets the role back on approval
  d.calls.length = 0;
  assert.match(plain((await s.post(P, { action: "add", cust: "101", number: "2" })).html), /Added Racer B, #2\. They have the Test Cup role in Discord\./);
  assert.deepEqual(d.calls, [`PUT /guilds/g/members/600000002/roles/${R.cup}`]);
  assert.doesNotMatch(plain((await s.page(P)).html.split('id="away"')[1].split("<h2")[0]), /Racer B/);
  const hist = plain((await s.page("/history")).html);
  assert.match(hist, /Discord role taken off Racer B \(Test Cup\): didn't sign up for 2027 Season 1/);
  assert.match(hist, /Couldn't take off Racer C's Discord role \(Test Cup\)/);
  // a Series Director of another series can't do it here
  await s.signIn(who(9, "Stranger"));
  assert.equal((await s.post(P, { action: "clear_all" })).status, 404);
});
