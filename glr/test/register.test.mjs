// Registration (Dec 2026), step 2 of driver onboarding: the first time someone signs in they say who they are, once,
// and the site's bot gives them Verified in Discord and takes off Unverified. Three choices: "I've raced in GLR" (pick
// yourself), "I'm new to GLR" (iRacing ID), "I don't race". It took over the old "Which driver are you?" page
// (Dec 19, 2026). Discord is faked here: nothing leaves the PC.
import { test } from "node:test";
import assert from "node:assert/strict";
import { makeSite, week, text, ADMIN_ROLE } from "./helpers.mjs";
import { retryPendingRoles } from "../src/register.js";

const plain = h => text(h).replace(/&#39;/g, "'").replace(/&amp;/g, "&").replace(/&quot;/g, '"');
const R = { verified: "500001", unverified: "500002", pit: "500004" };
const OWNER = { id: "42", roles: [], nick: "The Owner" }, ADMIN = { id: "1", roles: [ADMIN_ROLE], nick: "Test Admin" };
const NEW = { id: "600000001", roles: [], nick: "New Driver" }, OLD = { id: "600000002", roles: [], nick: "Racer B" }, CREW = { id: "600000003", roles: [], nick: "Booth Voice" };

// a fake GLR Discord for the bot: records what the bot is asked to do, and can refuse or stay silent
function discord(s, over = {}) {
  const d = { calls: [], status: {}, ...over };
  const real = globalThis.fetch;
  globalThis.fetch = async (u, init = {}) => {
    u = String(u);
    const auth = (init.headers && init.headers.authorization) || "";
    if (!auth.startsWith("Bot ")) return real(u, init);
    const path = u.replace("https://discord.com/api/v10", ""), method = init.method || "GET";
    d.calls.push(`${method} ${path}`);
    const m = path.match(/^\/guilds\/g\/members\/(\d+)\/roles\/(\d+)$/);
    if (m) return new Response(null, { status: (d.status[m[1]] || {})[method] || d.status[method] || 204 });
    return new Response("{}", { status: 404 });
  };
  s.env.DISCORD_BOT_TOKEN = "good-token";
  return d;
}
// a site with an Overlord, the roles saved and the bot set up; registration closed until a test opens it
async function setup({ open = false } = {}) {
  const s = makeSite();
  s.env.OVERLORD_ID = "42";
  await s.addRace({ sub: 1000, date: week(0) });                 // Racer A..J are cust 100..109
  const d = discord(s);
  await s.signIn(OWNER);
  await s.post("/settings", { action: "roles", verified_role: R.verified, unverified_role: R.unverified, pitcrew_role: R.pit });
  if (open) await s.post("/settings", { action: "registration", registration_open: "on" });
  d.calls.length = 0;
  return { s, d };
}
const reg = (s, id) => s.DB.raw.prepare("select * from registrations where discord_id = ?").get(id);
const link = (s, id) => (s.DB.raw.prepare("select cust_id from driver_links where discord_id = ?").get(id) || {}).cust_id;
const GAVE = id => [`PUT /guilds/g/members/${id}/roles/${R.verified}`, `DELETE /guilds/g/members/${id}/roles/${R.unverified}`];
const FRESH = { action: "register", who: "new", new_cust: "777001", name: "New Driver", military: "no", branch: "" };
const where = async (s, who) => { s.who = who; s.cookie = ""; const r = await s.go("/login"); const st = new URL(r.headers.get("location")).searchParams.get("state"); return (await s.go("/auth/callback?code=x&state=" + st)).headers.get("location"); };

test("registration is closed until the Overlord opens it; until then the first sign-in asks the old question", async () => {
  const { s, d } = await setup();
  s.cookie = "";
  let page = await s.page("/register");
  assert.match(plain(page.html), /Registration on GLR HUB isn't open yet\./);
  assert.doesNotMatch(page.html, /href="\/register"|<form/);
  assert.match(page.html, /<a href="\/login">Sign in<\/a>/);            // while it's closed the link just says Sign in
  // a first sign-in still lands on "Which driver are you?", which still works, and a post to Register does nothing
  assert.match(await where(s, NEW), /^\/me\/driver\?first=1/);
  assert.match(plain((await s.page("/me/driver?first=1&back=/")).html), /Which driver are you\?/);
  assert.match(plain((await s.post("/register", FRESH)).html), /isn't open yet/);
  assert.equal(reg(s, NEW.id), undefined);
  assert.equal(d.calls.length, 0);
  // the Overlord sees the page, with a note that nobody else can
  await s.signIn(OWNER);
  page = await s.page("/register");
  assert.match(plain(page.html), /Not open to everyone yet\. Only you \(the Overlord\) can use this page, to try it\./);
  assert.match(page.html, /name="who" value="none"/);
  // opening it needs the Verified role and the bot; then the menu shows Register to people who haven't registered
  const bare = makeSite(); bare.env.OVERLORD_ID = "42"; await bare.signIn(OWNER);
  assert.match(plain((await bare.post("/settings", { action: "registration", registration_open: "on" })).html), /Save the Verified role first/);
  assert.match(plain((await s.post("/settings", { action: "registration", registration_open: "on" })).html), /Saved\. Registration is open\./);
  assert.match(plain((await s.page("/history")).html), /Driver registration opened/);
  // a visitor has one link, and it now says what it's for; Register is in the menu only for someone signed in
  s.cookie = "";
  const home = (await s.page("/")).html;
  assert.match(home, /<a href="\/login">Sign in \/ Register<\/a>/);
  assert.doesNotMatch(home, /<a href="\/register">/);
  assert.match(plain((await s.page("/register")).html), /Sign in with the Discord account you use in the GLR server/);
});

test("once it's open, the first sign-in and \"Not you?\" both lead to the Register page", async () => {
  const { s } = await setup({ open: true });
  // a first sign-in: sent to "which driver", which hands on to Register and keeps where they were going
  const to = await where(s, NEW);
  assert.match(to, /^\/me\/driver\?first=1&back=/);
  const r = await s.go(to);
  assert.equal(r.status, 302);
  const u = new URL(r.headers.get("location"));
  assert.deepEqual([u.pathname, u.searchParams.get("first"), u.searchParams.get("change"), u.searchParams.get("back")], ["/register", "1", "1", "/"]);
  const page = (await s.page(u.pathname + u.search)).html;
  assert.match(plain(page), /One page, only this once/);
  assert.match(page, /name="who" value="new"/);
  assert.match(page, /name="who" value="none"/);
  assert.match(page, />Ask me later<\/a>/);
  // the search box is filled with their Discord name, so someone who has raced sees themself straight away
  await where(s, OLD);
  const mine = (await s.page("/register?first=1")).html;
  assert.match(mine, /name="q" value="racer b"/i);
  assert.match(mine, /<input type="radio" name="who" value="cust:101" checked required> <span><b>Racer B<\/b>/);
});

test("\"I'm new to GLR\": a driver record is made, Verified is given and Unverified taken off, and Register leaves the menu", async () => {
  const { s, d } = await setup({ open: true });
  await s.signIn(NEW);
  assert.match((await s.page("/")).html, /<a href="\/register">Register<\/a>/);
  // what's missing is said plainly, nothing is saved, and what they typed is kept
  assert.match(plain((await s.post("/register", { ...FRESH, who: "" })).html), /Say who you are: pick yourself from the list, or "I'm new to GLR", or "I don't race"\./);
  assert.match(plain((await s.post("/register", { ...FRESH, military: "" })).html), /Answer the military or first responder question, Yes or No\./);
  const bad = await s.post("/register", { ...FRESH, new_cust: "abc" });
  assert.match(plain(bad.html), /Enter your iRacing ID/);
  assert.match(bad.html, /name="who" value="new" checked/);
  assert.match(plain((await s.post("/register", { ...FRESH, name: "x" })).html), /Enter your name\./);
  assert.equal(reg(s, NEW.id), undefined);
  assert.equal(d.calls.length, 0);
  const r = await s.post("/register", { ...FRESH, military: "yes", branch: "Army" });
  assert.match(plain(r.html), /You're registered\. The Verified role is yours in the GLR Discord\./);
  assert.match(plain(r.html), /You're registered as New Driver \( New Driver , iRacing ID 777001\)/);
  assert.match(plain(r.html), /Verified role in Discord: Given/);
  assert.deepEqual(d.calls, GAVE(NEW.id));                    // exactly two things asked of Discord, for this person
  const row = reg(s, NEW.id);
  assert.deepEqual([row.cust_id, row.name, row.military, row.branch, !!row.roles_at, row.roles_error], [777001, "New Driver", 1, "Army", true, ""]);
  assert.equal(s.DB.raw.prepare("select name from drivers where cust_id = 777001").get().name, "New Driver");
  assert.equal(link(s, NEW.id), 777001);
  assert.doesNotMatch((await s.page("/")).html, /<a href="\/register">Register<\/a>/);
  // afterwards the page shows who they are and doesn't ask again; changing an answer asks nothing more of Discord
  const again = (await s.page("/register")).html;
  assert.match(plain(again), /You are: New Driver , iRacing ID 777001\. Not you\?/);
  assert.doesNotMatch(again, /name="who"/);
  d.calls.length = 0;
  assert.match(plain((await s.post("/register", { action: "register", name: "New Driver Jr", military: "no", branch: "Army" })).html), /Saved\./);
  assert.deepEqual([reg(s, NEW.id).name, reg(s, NEW.id).military, reg(s, NEW.id).branch, reg(s, NEW.id).cust_id], ["New Driver Jr", 0, "", 777001]);
  assert.equal(d.calls.length, 0);
  // removing a race doesn't delete a registered driver who hasn't raced yet
  await s.signIn(ADMIN);
  await s.post("/results/1000", { action: "delete" });
  assert.equal(s.DB.raw.prepare("select count(*) n from drivers where cust_id = 777001").get().n, 1);
});

test("\"I've raced in GLR\": pick yourself from the list; a driver someone else holds waits for an Admin", async () => {
  const { s, d } = await setup({ open: true });
  await s.signIn(OLD);
  let r = await s.post("/register", { action: "register", who: "cust:101", name: "Bee", military: "no" });
  assert.match(plain(r.html), /You're registered as Bee \( Racer B , iRacing ID 101\)/);
  assert.deepEqual([reg(s, OLD.id).cust_id, link(s, OLD.id)], [101, 101]);
  assert.deepEqual(d.calls, GAVE(OLD.id));
  assert.equal(s.DB.raw.prepare("select name from drivers where cust_id = 101").get().name, "Racer B");      // the driver keeps iRacing's name
  // New Driver picks Racer B too: not registered, no role, and the Admins get a dispute. Their answers are kept.
  d.calls.length = 0;
  await s.signIn(NEW);
  r = await s.post("/register", { action: "register", who: "cust:101", name: "New Driver", military: "yes", branch: "Navy", q: "racer b" });
  assert.match(plain(r.html), /Racer B is already linked to another Discord account, so an Admin will check it\. You're not registered yet/);
  assert.match(plain(r.html), /Waiting for an Admin: you said you're Racer B/);
  assert.match(r.html, /name="military" value="yes" checked/);
  assert.equal(reg(s, NEW.id), undefined);
  assert.equal(link(s, NEW.id), undefined);
  assert.equal(d.calls.length, 0);
  assert.equal(s.DB.raw.prepare("select count(*) n from link_claims where discord_id = ? and cust_id = 101 and status = 'open'").get(NEW.id).n, 1);
  // a made-up driver number is refused
  assert.match(plain((await s.post("/register", { action: "register", who: "cust:999999", name: "New Driver", military: "no" })).html), /Pick yourself from the list\./);
  // "I'm new" with the ID of a driver who has raced and isn't linked: they become that driver
  assert.match(plain((await s.post("/register", { ...FRESH, new_cust: "102" })).html), /You're registered as New Driver \( Racer C , iRacing ID 102\)/);
  assert.match(plain((await (async () => { await s.signIn(OWNER); return s.page("/history"); })()).html), /New Driver linked to driver Racer C/);
});

test("\"I don't race\": registered and Verified, with no driver; they can become a driver later", async () => {
  const { s, d } = await setup({ open: true });
  await s.signIn(CREW);
  const r = await s.post("/register", { action: "register", who: "none", name: "Booth Voice", military: "yes", branch: "Coast Guard" });
  assert.match(plain(r.html), /You're registered\. The Verified role is yours in the GLR Discord\./);
  assert.match(plain(r.html), /You're registered as Booth Voice \(someone who doesn't race\)/);
  assert.doesNotMatch(plain(r.html), /sign up for your series|series signups aren't open/);        // nothing about series for someone who doesn't race
  assert.deepEqual(d.calls, GAVE(CREW.id));
  assert.deepEqual([reg(s, CREW.id).cust_id, reg(s, CREW.id).military, reg(s, CREW.id).branch, link(s, CREW.id)], [0, 1, "Coast Guard", 0]);
  assert.equal(s.DB.raw.prepare("select count(*) n from drivers where cust_id = 0").get().n, 0);
  assert.doesNotMatch((await s.page("/")).html, /<a href="\/register">Register<\/a>|>My races</);
  // later they start racing: "Not you?" opens the choices again, and they pick themself
  const change = (await s.page("/register?change=1")).html;
  assert.match(change, /name="who" value="none" checked/);
  d.calls.length = 0;
  assert.match(plain((await s.post("/register", { action: "register", change: "1", who: "cust:103", name: "Booth Voice", military: "yes", branch: "Coast Guard" })).html), /Saved\./);
  assert.deepEqual([reg(s, CREW.id).cust_id, link(s, CREW.id)], [103, 103]);
  assert.equal(d.calls.length, 0);
  assert.match((await s.page("/")).html, />My races</);
});

test("people who answered the old question aren't forced through anything: Register is one press for them", async () => {
  const { s, d } = await setup();                              // closed: the old page is still in use
  await s.signIn(OLD);
  await s.post("/me/driver", { cust: "101", back: "/" });
  await s.signIn(CREW);
  await s.post("/me/driver", { cust: "0", back: "/" });
  await s.signIn(OWNER);
  await s.post("/settings", { action: "registration", registration_open: "on" });
  // signing in again goes where they were going, not to Register; Register is in their menu
  assert.equal(await where(s, OLD), "/");
  const page = (await s.page("/register")).html;
  assert.match((await s.page("/")).html, /<a href="\/register">Register<\/a>/);
  assert.match(plain(page), /You are: Racer B , iRacing ID 101\. Not you\?/);
  assert.doesNotMatch(page, /name="who"/);
  assert.match(plain((await s.post("/register", { action: "register", name: "Racer B", military: "no" })).html), /You're registered as Racer B \( Racer B , iRacing ID 101\)/);
  assert.equal(await where(s, CREW), "/");
  assert.match(plain((await s.page("/register")).html), /You are: someone who doesn't race\. Not you\?/);
  assert.match(plain((await s.post("/register", { action: "register", name: "Booth Voice", military: "no" })).html), /You're registered as Booth Voice \(someone who doesn't race\)/);
  assert.deepEqual(d.calls, [...GAVE(OLD.id), ...GAVE(CREW.id)]);
  // the old "Not you?" address now opens the choices on the Register page
  const r = await s.go("/me/driver?back=/me");
  assert.equal(r.status, 302);
  assert.equal(r.headers.get("location").replace("https://glrhub.app", ""), "/register?change=1&back=%2Fme");
});

test("when Discord can't give the role, the registration stands and the role follows", async () => {
  const { s, d } = await setup({ open: true });
  // not in the Discord server yet (404): registered, told why, nothing to retry until they press Try again
  d.status = { PUT: 404 };
  await s.signIn(NEW);
  let r = await s.post("/register", FRESH);
  assert.match(plain(r.html), /You're registered, but the Discord role hasn't been given yet: That person isn't in the Discord server, or the role is gone\./);
  assert.match(plain(r.html), /Verified role in Discord: Not yet/);
  assert.match(r.html, /<button class="btn">Try again<\/button>/);
  assert.deepEqual([!!reg(s, NEW.id).roles_at, reg(s, NEW.id).roles_retry], [false, 0]);
  assert.deepEqual(await retryPendingRoles(s.env, s.DB), { tried: 0, done: 0 });
  d.status = {};
  assert.match(plain((await s.post("/register", { action: "roles" })).html), /The Verified role is yours in the GLR Discord\./);
  assert.equal(!!reg(s, NEW.id).roles_at, true);
  // Discord busy: the timed job tries again by itself
  d.status = { PUT: 503 };
  await s.signIn(OLD);
  r = await s.post("/register", { ...FRESH, name: "Old Hand", new_cust: "777002" });
  assert.match(plain(r.html), /hasn't been given yet: Discord is busy \(503\)\. The site will keep trying\./);
  assert.equal(reg(s, OLD.id).roles_retry, 1);
  assert.deepEqual(await retryPendingRoles(s.env, s.DB), { tried: 1, done: 0 });
  d.status = {};
  assert.deepEqual(await retryPendingRoles(s.env, s.DB), { tried: 1, done: 1 });
  assert.deepEqual([!!reg(s, OLD.id).roles_at, reg(s, OLD.id).roles_error], [true, ""]);
  assert.deepEqual(await retryPendingRoles(s.env, s.DB), { tried: 0, done: 0 });
  // Verified given but Unverified refused: said, and tried again
  d.status = { DELETE: 503 };
  await s.signIn(CREW);
  r = await s.post("/register", { action: "register", who: "none", name: "Booth Voice", military: "no" });
  assert.match(plain(r.html), /Verified was given, but Unverified couldn't be taken off: Discord is busy/);
  assert.equal(reg(s, CREW.id).roles_retry, 1);
  // History (the Overlord's) says what happened, without the military answer
  await s.signIn(OWNER);
  const hist = plain((await s.page("/history")).html);
  assert.match(hist, /New Driver registered as a driver: New Driver \(iRacing ID 777001\)/);
  assert.match(hist, /Booth Voice registered: Booth Voice, doesn't race/);
  assert.match(hist, /Couldn't give New Driver the Verified role in Discord/);
  assert.match(hist, /Verified role given in Discord to New Driver/);
  assert.doesNotMatch(hist, /military|Army|first responder/i);
});

test("the Register page asks nothing about Xtreme Scoring", async () => {
  const { s } = await setup({ open: true });
  await s.signIn(NEW);
  assert.doesNotMatch((await s.page("/register")).html, /xtreme|name="xs"/i);
  await s.signIn(OWNER);
  assert.doesNotMatch((await s.page("/settings")).html, /xtreme|xs_link/i);
});

test("Registrations: Admins see who registered, the private answer and the role; nobody else does", async () => {
  const { s, d } = await setup({ open: true });
  d.status = { [OLD.id]: { PUT: 503 } };
  await s.signIn(NEW);
  await s.post("/register", { ...FRESH, military: "yes", branch: "Navy" });
  await s.signIn(OLD);
  await s.post("/register", { ...FRESH, name: "Old Hand", new_cust: "777002" });
  await s.signIn(CREW);
  await s.post("/register", { action: "register", who: "none", name: "Booth Voice", military: "no" });
  // a driver, and someone not signed in, can't open the list; the answer isn't on the public driver page or its data
  assert.equal((await s.page("/registrations")).status, 404);
  s.cookie = "";
  assert.equal((await s.page("/registrations")).status, 302);
  assert.doesNotMatch((await s.page("/drivers/777001")).html, /Navy|military|first responder/i);
  assert.doesNotMatch(JSON.stringify(await s.json("/api/drivers/777001")), /Navy|military/i);
  await s.signIn(ADMIN);
  let page = plain((await s.page("/registrations")).html);
  assert.match(page, /3 registered · 1 said yes to military or first responder \(the GLR Warrior role is given by hand in Discord\) · 1 still waiting for the Verified role\./);
  assert.match(page, /New Driver .* iRacing ID 777001 Yes · Navy Given/);
  assert.match(page, /Old Hand .* iRacing ID 777002 No Not yet Discord is busy \(503\)\. Try again/);
  assert.match(page, /Booth Voice Doesn't race No Given/);
  assert.match((await s.page("/accounts")).html, /<a href="\/registrations">Registrations<\/a>/);
  // an Admin presses Try again for the one who's waiting
  d.status = {}; d.calls.length = 0;
  page = plain((await s.post("/registrations", { action: "roles", id: OLD.id })).html);
  assert.match(page, /Given: Old Hand has the Verified role\./);
  assert.deepEqual(d.calls, GAVE(OLD.id));
  assert.match(page, /0 still waiting/);
  assert.ok(d.calls.every(c => c.endsWith(R.verified) || c.endsWith(R.unverified)));     // never any role but those two
});

test("the site owner can remove a registration: signed out, unlinked, Verified off, and asked to register again", async () => {
  // Dec 20, 2026: asked for after the signups dry run, to try registering again with the same Discord account
  const { s, d } = await setup({ open: true });
  await s.signIn(OLD);
  await s.post("/register", { action: "register", who: "cust:101", name: "Racer B", military: "no", branch: "" });
  assert.equal(link(s, OLD.id), 101);
  const oldCookie = s.cookie;
  d.calls.length = 0;
  // an Admin who isn't the owner has no Remove link and can't post it
  await s.signIn(ADMIN);
  assert.doesNotMatch((await s.page("/registrations")).html, /name="action" value="remove"/);
  assert.match(plain((await s.post("/registrations", { action: "remove", id: OLD.id })).html), /Only the site owner can remove a registration\./);
  assert.ok(reg(s, OLD.id));
  // the owner: a Remove link on every row but their own
  await s.signIn(OWNER);
  await s.post("/register", { action: "register", who: "none", name: "The Owner", military: "no", branch: "" });
  d.calls.length = 0;
  const html = (await s.page("/registrations")).html;
  assert.equal((html.match(/name="action" value="remove"/g) || []).length, 1);
  assert.match(plain((await s.post("/registrations", { action: "remove", id: OWNER.id })).html), /You can't remove your own registration here/);
  const done = plain((await s.post("/registrations", { action: "remove", id: OLD.id })).html);
  assert.match(done, /Removed Racer B's registration\. They're signed out and will be asked to register the next time they sign in\. Verified is off in Discord\./);
  assert.equal(reg(s, OLD.id), undefined);
  assert.equal(link(s, OLD.id), undefined);
  assert.deepEqual(d.calls, [`DELETE /guilds/g/members/${OLD.id}/roles/${R.verified}`, `PUT /guilds/g/members/${OLD.id}/roles/${R.unverified}`]);
  assert.match(plain((await s.page("/history")).html), /Registration removed: Racer B \(Racer B\)\. Verified taken off in Discord/);
  // the driver and its results stay
  assert.match(plain((await s.page("/drivers/101")).html), /Racer B/);
  // their old sign-in is dead, and signing in again lands on Register, which works as it did the first time
  s.cookie = oldCookie;
  assert.doesNotMatch((await s.page("/")).html, /Sign out/);
  assert.match(await where(s, OLD), /^\/me\/driver\?first=1/);
  d.calls.length = 0;
  await s.post("/register", { action: "register", who: "cust:101", name: "Racer B", military: "no", branch: "" });
  assert.equal(link(s, OLD.id), 101);
  assert.deepEqual(d.calls, GAVE(OLD.id));
  // removing someone who isn't registered says so
  await s.signIn(OWNER);
  assert.match(plain((await s.post("/registrations", { action: "remove", id: "600000999" })).html), /That person isn't registered\./);
});

test("removing a registration when Discord refuses: the registration still goes, and the page says to fix the role by hand", async () => {
  const { s, d } = await setup({ open: true });
  await s.signIn(NEW);
  await s.post("/register", FRESH);
  d.status[NEW.id] = { DELETE: 403 };
  await s.signIn(OWNER);
  const done = plain((await s.post("/registrations", { action: "remove", id: NEW.id })).html);
  assert.match(done, /Removed New Driver's registration\..* Their Discord roles weren't changed \(.+\): take Verified off by hand\./);
  assert.equal(reg(s, NEW.id), undefined);
});
