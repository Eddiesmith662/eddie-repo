// Driver registration (Dec 2026), step 2 of driver onboarding: a driver registers once on the site and the site's bot
// gives them Verified in Discord and takes off Unverified. Discord is faked here: nothing leaves the PC.
import { test } from "node:test";
import assert from "node:assert/strict";
import { makeSite, week, text, ADMIN_ROLE } from "./helpers.mjs";
import { retryPendingRoles } from "../src/register.js";
import { botTiming } from "../src/bot.js";

const plain = h => text(h).replace(/&#39;/g, "'").replace(/&amp;/g, "&");
const R = { verified: "500001", unverified: "500002", pit: "500004", warrior: "700007", bot: "900009" };
const OWNER = { id: "42", roles: [], nick: "The Owner" }, ADMIN = { id: "1", roles: [ADMIN_ROLE], nick: "Test Admin" };
const NEW = { id: "600000001", roles: [], nick: "New Driver" }, OLD = { id: "600000002", roles: [], nick: "Old Hand" };

// a fake GLR Discord for the bot: records what the bot is asked to do, and can refuse or stay silent
function discord(s, over = {}) {
  const d = { calls: [], status: {}, slow: false, ...over };
  const real = globalThis.fetch;
  globalThis.fetch = async (u, init = {}) => {
    u = String(u);
    const auth = (init.headers && init.headers.authorization) || "";
    if (!auth.startsWith("Bot ")) return real(u, init);
    const path = u.replace("https://discord.com/api/v10", ""), method = init.method || "GET";
    d.calls.push(`${method} ${path}`);
    if (d.slow) return new Promise((_, no) => init.signal.addEventListener("abort", () => no(Object.assign(new Error("timeout"), { name: "TimeoutError" }))));
    const m = path.match(/^\/guilds\/g\/members\/(\d+)\/roles\/(\d+)$/);
    if (m) return new Response(null, { status: (d.status[m[1]] || {})[method] || d.status[method] || 204 });
    return new Response("{}", { status: 404 });
  };
  s.env.DISCORD_BOT_TOKEN = "good-token";
  return d;
}
// a site with an Overlord, the roles saved and the bot set up; registration closed until a test opens it
async function setup({ open = false, xs = "" } = {}) {
  const s = makeSite();
  s.env.OVERLORD_ID = "42";
  await s.addRace({ sub: 1000, date: week(0) });                 // Racer A..J are cust 100..109
  const d = discord(s);
  await s.signIn(OWNER);
  await s.post("/settings", { action: "roles", verified_role: R.verified, unverified_role: R.unverified, pitcrew_role: R.pit });
  if (open || xs) await s.post("/settings", { action: "registration", ...(open ? { registration_open: "on" } : {}), xs_link: xs });
  d.calls.length = 0;
  return { s, d };
}
const reg = (s, id) => s.DB.raw.prepare("select * from registrations where discord_id = ?").get(id);
const FORM = { action: "register", name: "New Driver", cust: "777001", military: "no", branch: "" };

test("registration is closed until the Overlord opens it; only the Overlord can try it before then", async () => {
  const { s, d } = await setup();
  // a visitor and a driver: the page says it isn't open, there's no Register link, and a post does nothing
  s.cookie = "";
  let page = await s.page("/register");
  assert.match(plain(page.html), /Registration on GLR HUB isn't open yet\./);
  assert.doesNotMatch(page.html, /href="\/register"|<form/);
  await s.signIn(NEW);
  assert.match(plain((await s.post("/register", FORM)).html), /isn't open yet/);
  assert.equal(reg(s, "600000001"), undefined);
  assert.equal(d.calls.length, 0);
  // the Overlord sees the form, with a note that drivers can't
  await s.signIn(OWNER);
  page = await s.page("/register");
  assert.match(plain(page.html), /Not open to drivers yet\. Only you \(the Overlord\) can use this page, to try it\./);
  assert.match(page.html, /name="military" value="yes"/);
  // opening it needs the Verified role and the bot; then the menu shows Register to people who haven't registered
  const bare = makeSite(); bare.env.OVERLORD_ID = "42"; await bare.signIn(OWNER);
  assert.match(plain((await bare.post("/settings", { action: "registration", registration_open: "on", xs_link: "" })).html), /Save the Verified role first/);
  assert.match(plain((await s.post("/settings", { action: "registration", registration_open: "on", xs_link: "http://nope" })).html), /should start with https:\/\//);
  assert.match(plain((await s.post("/settings", { action: "registration", registration_open: "on", xs_link: "" })).html), /Saved\. Registration is open\./);
  assert.match(plain((await s.page("/history")).html), /Driver registration opened/);
  s.cookie = "";
  assert.match((await s.page("/")).html, /<a href="\/register">Register<\/a>/);
  assert.match(plain((await s.page("/register")).html), /Sign in with the Discord account you use in the GLR server/);
});

test("a new driver registers: a driver record is made, Verified is given and Unverified taken off, and they leave the Register menu", async () => {
  const { s, d } = await setup({ open: true });
  await s.signIn(NEW);
  assert.match((await s.page("/")).html, /<a href="\/register">Register<\/a>/);
  // what's missing is said plainly and nothing is saved
  assert.match(plain((await s.post("/register", { ...FORM, military: "" })).html), /Answer the military or first responder question, Yes or No\./);
  assert.match(plain((await s.post("/register", { ...FORM, cust: "abc" })).html), /Enter your iRacing ID/);
  assert.match(plain((await s.post("/register", { ...FORM, name: "x" })).html), /Enter your name\./);
  assert.equal(reg(s, "600000001"), undefined);
  assert.equal(d.calls.length, 0);
  const r = await s.post("/register", { ...FORM, military: "yes", branch: "Army" });
  assert.match(plain(r.html), /You're registered\. The Verified role is yours in the GLR Discord\./);
  assert.match(plain(r.html), /You're registered as New Driver, iRacing ID 777001/);
  assert.match(plain(r.html), /Verified role in Discord: Given/);
  // exactly two things were asked of Discord: Verified on, Unverified off, for this person
  assert.deepEqual(d.calls, [`PUT /guilds/g/members/600000001/roles/${R.verified}`, `DELETE /guilds/g/members/600000001/roles/${R.unverified}`]);
  const row = reg(s, "600000001");
  assert.deepEqual([row.cust_id, row.name, row.military, row.branch, !!row.roles_at, row.roles_error], [777001, "New Driver", 1, "Army", true, ""]);
  assert.equal(s.DB.raw.prepare("select name from drivers where cust_id = 777001").get().name, "New Driver");
  assert.equal(s.DB.raw.prepare("select cust_id from driver_links where discord_id = '600000001'").get().cust_id, 777001);
  assert.doesNotMatch((await s.page("/")).html, /<a href="\/register">Register<\/a>/);
  // changing the registration later saves it and asks nothing more of Discord
  d.calls.length = 0;
  assert.match(plain((await s.post("/register", { action: "register", name: "New Driver Jr", military: "no", branch: "Army" })).html), /Saved\./);
  assert.deepEqual([reg(s, "600000001").name, reg(s, "600000001").military, reg(s, "600000001").branch], ["New Driver Jr", 0, ""]);
  assert.equal(d.calls.length, 0);
  // removing a race doesn't delete a registered driver who hasn't raced yet
  await s.signIn(ADMIN);
  await s.post("/results/1000", { action: "delete" });
  assert.equal(s.DB.raw.prepare("select count(*) n from drivers where cust_id = 777001").get().n, 1);
});

test("a driver who has raced registers as themself; an iRacing ID someone else holds waits for an Admin", async () => {
  const { s, d } = await setup({ open: true });
  // Old Hand is already linked to Racer B (101): the form shows that driver and asks for no ID
  await s.signIn(OLD);
  await s.post("/me/driver", { cust: "101", back: "/" });
  let page = (await s.page("/register")).html;
  assert.match(plain(page), /iRacing driver: Racer B , iRacing ID 101\. Not you\?/);
  assert.doesNotMatch(page, /name="cust"/);
  assert.match(plain((await s.post("/register", { action: "register", name: "Old Hand", military: "no" })).html), /You're registered as Old Hand, iRacing ID 101/);
  assert.equal(reg(s, "600000002").cust_id, 101);
  // New Driver types Racer B's ID: not registered, no role, and the Admins get a dispute
  d.calls.length = 0;
  await s.signIn(NEW);
  const r = await s.post("/register", { ...FORM, cust: "101" });
  assert.match(plain(r.html), /already linked to another Discord account, so an Admin will check it\. You're not registered yet/);
  assert.equal(reg(s, "600000001"), undefined);
  assert.equal(d.calls.length, 0);
  assert.equal(s.DB.raw.prepare("select count(*) n from link_claims where discord_id = '600000001' and cust_id = 101 and status = 'open'").get().n, 1);
  // typing the ID of a driver who has raced and isn't linked to anyone links to that driver (their name stays iRacing's)
  assert.match(plain((await s.post("/register", { ...FORM, cust: "102" })).html), /You're registered as New Driver, iRacing ID 102/);
  assert.equal(s.DB.raw.prepare("select name from drivers where cust_id = 102").get().name, "Racer C");
});

test("when Discord can't give the role, the registration stands and the role follows", async () => {
  const { s, d } = await setup({ open: true });
  // not in the Discord server yet (404): registered, told why, nothing to retry until they press Try again
  d.status = { PUT: 404 };
  await s.signIn(NEW);
  let r = await s.post("/register", FORM);
  assert.match(plain(r.html), /You're registered, but the Discord role hasn't been given yet: That person isn't in the Discord server, or the role is gone\./);
  assert.match(plain(r.html), /Verified role in Discord: Not yet/);
  assert.match(r.html, /<button class="btn">Try again<\/button>/);
  assert.deepEqual([!!reg(s, "600000001").roles_at, reg(s, "600000001").roles_retry], [false, 0]);
  assert.deepEqual(await retryPendingRoles(s.env, s.DB), { tried: 0, done: 0 });
  d.status = {};
  assert.match(plain((await s.post("/register", { action: "roles" })).html), /The Verified role is yours in the GLR Discord\./);
  assert.equal(!!reg(s, "600000001").roles_at, true);
  // Discord busy or silent: the timed job tries again by itself
  d.status = { PUT: 503 };
  await s.signIn(OLD);
  r = await s.post("/register", { ...FORM, name: "Old Hand", cust: "777002" });
  assert.match(plain(r.html), /hasn't been given yet: Discord is busy \(503\)\. The site will keep trying\./);
  assert.equal(reg(s, "600000002").roles_retry, 1);
  assert.deepEqual(await retryPendingRoles(s.env, s.DB), { tried: 1, done: 0 });
  d.status = {};
  assert.deepEqual(await retryPendingRoles(s.env, s.DB), { tried: 1, done: 1 });
  assert.deepEqual([!!reg(s, "600000002").roles_at, reg(s, "600000002").roles_error], [true, ""]);
  assert.deepEqual(await retryPendingRoles(s.env, s.DB), { tried: 0, done: 0 });
  // Verified given but Unverified refused: said, and tried again
  d.status = { DELETE: 503 };
  await s.signIn({ id: "600000003", roles: [], nick: "Third" });
  r = await s.post("/register", { ...FORM, name: "Third One", cust: "777003" });
  assert.match(plain(r.html), /Verified was given, but Unverified couldn't be taken off: Discord is busy/);
  assert.equal(reg(s, "600000003").roles_retry, 1);
  // History (the Overlord's) says what happened, without the military answer
  await s.signIn(OWNER);
  const hist = plain((await s.page("/history")).html);
  assert.match(hist, /New Driver registered as a driver: New Driver \(iRacing ID 777001\)/);
  assert.match(hist, /Couldn't give New Driver the Verified role in Discord/);
  assert.match(hist, /Verified role given in Discord to New Driver/);
  assert.doesNotMatch(hist, /military|Army|first responder/i);
});

test("the Xtreme Scoring tick box is asked only when its link is set", async () => {
  const { s } = await setup({ open: true, xs: "https://example.com/xs" });
  await s.signIn(NEW);
  const page = (await s.page("/register")).html;
  assert.match(page, /<input type="checkbox" name="xs" required> I've made my <a href="https:\/\/example\.com\/xs"/);
  assert.match(plain((await s.post("/register", FORM)).html), /Tick the box to say you've made your Xtreme Scoring account\./);
  assert.equal(reg(s, "600000001"), undefined);
  assert.match(plain((await s.post("/register", { ...FORM, xs: "on" })).html), /You're registered\./);
  assert.equal(reg(s, "600000001").xs, 1);
  const none = await setup({ open: true });
  await none.s.signIn(NEW);
  assert.doesNotMatch((await none.s.page("/register")).html, /name="xs"/);
});

test("Registrations: Admins see who registered, the private answer and the role; nobody else does", async () => {
  const { s, d } = await setup({ open: true });
  d.status = { "600000002": { PUT: 503 } };
  await s.signIn(NEW);
  await s.post("/register", { ...FORM, military: "yes", branch: "Navy" });
  await s.signIn(OLD);
  await s.post("/register", { ...FORM, name: "Old Hand", cust: "777002" });
  // a driver, and someone not signed in, can't open the list; the answer isn't on the public driver page or its data
  assert.equal((await s.page("/registrations")).status, 404);
  s.cookie = "";
  assert.equal((await s.page("/registrations")).status, 302);
  assert.doesNotMatch((await s.page("/drivers/777001")).html, /Navy|military|first responder/i);
  assert.doesNotMatch(JSON.stringify(await s.json("/api/drivers/777001")), /Navy|military/i);
  await s.signIn(ADMIN);
  let page = plain((await s.page("/registrations")).html);
  assert.match(page, /2 registered · 1 said yes to military or first responder \(the GLR Warrior role is given by hand in Discord\) · 1 still waiting for the Verified role\./);
  assert.match(page, /New Driver .* iRacing ID 777001 Yes · Navy Given/);
  assert.match(page, /Old Hand .* iRacing ID 777002 No Not yet Discord is busy \(503\)\. Try again/);
  assert.match((await s.page("/accounts")).html, /<a href="\/registrations">Registrations<\/a>/);
  // an Admin presses Try again for the one who's waiting
  d.status = {}; d.calls.length = 0;
  page = plain((await s.post("/registrations", { action: "roles", id: "600000002" })).html);
  assert.match(page, /Given: Old Hand has the Verified role\./);
  assert.deepEqual(d.calls, [`PUT /guilds/g/members/600000002/roles/${R.verified}`, `DELETE /guilds/g/members/600000002/roles/${R.unverified}`]);
  assert.match(page, /0 still waiting/);
  // the site never asks Discord for any role but those two
  assert.ok(d.calls.every(c => c.endsWith(R.verified) || c.endsWith(R.unverified)));
});
