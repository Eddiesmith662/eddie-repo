// The GLR HUB Discord bot (Dec 2026), step 1 of driver onboarding: the site learns which Discord roles are the drivers'
// roles and can test what its bot may do. It gives no role to anyone yet. Discord is faked here: nothing leaves the PC.
import { test } from "node:test";
import assert from "node:assert/strict";
import { makeSite, week, text, ADMIN_ROLE } from "./helpers.mjs";
import { checkBot, giveRole, takeRole, botConfigured, botTiming } from "../src/bot.js";

// the page as a person reads it (apostrophes are written as &#39; in the page)
const plain = h => text(h).replace(/&#39;/g, "'").replace(/&amp;/g, "&");
const MANAGE = String(1n << 28n), ADMINISTRATOR = String(1n << 3n);
const R = { warrior: "700007", bot: "900009", verified: "500001", unverified: "500002", cup: "500003", pit: "500004", boost: "500005", gone: "599999", race: "333333" };
// a fake GLR Discord server: the roles in their order (higher position = higher in the list), and the bot's member
function discord(s, over = {}) {
  const d = { calls: [], botRoles: [R.bot], botPerms: MANAGE, status: {}, slow: false, ...over };
  d.roles = () => [
    { id: "g", name: "@everyone", position: 0, permissions: "0" },
    { id: R.boost, name: "Server Booster", position: 5, permissions: "0", managed: true },
    { id: R.unverified, name: "Unverified", position: 10, permissions: "0" },
    { id: R.pit, name: "Pit Crew", position: 12, permissions: "0" },
    { id: R.cup, name: "Test Cup", position: 15, permissions: "0" },
    { id: R.verified, name: "Verified", position: 20, permissions: "0" },
    { id: R.bot, name: "GLR HUB", position: d.botPos ?? 30, permissions: d.botPerms, managed: true },
    { id: R.warrior, name: "GLR Warrior", position: 40, permissions: "0" },
    { id: R.race, name: "Race Control", position: 45, permissions: "0" },
    { id: ADMIN_ROLE, name: "Admin", position: 50, permissions: ADMINISTRATOR },
  ];
  const real = globalThis.fetch;
  globalThis.fetch = async (u, init = {}) => {
    u = String(u);
    const auth = (init.headers && (init.headers.authorization || init.headers.Authorization)) || "";
    if (!auth.startsWith("Bot ")) return real(u, init);
    const path = u.replace("https://discord.com/api/v10", ""), method = init.method || "GET";
    d.calls.push({ method, path, auth, why: init.headers["x-audit-log-reason"] || "" });
    if (d.slow) return new Promise((_, no) => init.signal.addEventListener("abort", () => no(Object.assign(new Error("timeout"), { name: "TimeoutError" }))));
    if (auth !== "Bot good-token") return new Response("{}", { status: 401 });
    if (path === "/users/@me") return Response.json({ id: "800008", username: "GLR HUB", bot: true });
    if (path === "/guilds/g/members/800008") return d.inServer === false ? new Response("{}", { status: 404 }) : Response.json({ roles: d.botRoles });
    if (path === "/guilds/g/roles") return Response.json(d.roles());
    if (/^\/guilds\/g\/members\/\d+\/roles\/\d+$/.test(path)) return new Response(null, { status: d.status[method] || 204 });
    return new Response("{}", { status: 404 });
  };
  if (s) s.env.DISCORD_BOT_TOKEN = "good-token";
  return d;
}
const ENV = { DISCORD_BOT_TOKEN: "good-token", DISCORD_GUILD_ID: "g" };
const PLAN = { managed: [{ label: "Verified", id: R.verified }, { label: "Unverified", id: R.unverified }, { label: "Test Cup drivers", id: R.cup }],
  protect: [{ label: "Admin", id: ADMIN_ROLE }, { label: "Race Control", id: R.race }, { label: "Pit Crew", id: R.pit }] };
const states = rep => Object.fromEntries(rep.roles.map(r => [r.label, r.state]));

test("checkBot: what the bot can give, by where its role sits and what it's allowed", async () => {
  const d = discord(null);
  assert.equal(botConfigured(ENV), true);
  assert.equal(botConfigured({ DISCORD_GUILD_ID: "g" }), false);
  let rep = await checkBot(ENV, PLAN);
  assert.equal(rep.ok, true);
  assert.deepEqual([rep.bot.name, rep.top.name, rep.canManage, rep.admin, rep.extra], ["GLR HUB", "GLR HUB", true, false, false]);
  assert.deepEqual(states(rep), { Verified: "ok", Unverified: "ok", "Test Cup drivers": "ok" });
  // Pit Crew sits below the bot's role, so Discord would let the bot give it: flagged. Warrior and the staff roles are above.
  assert.deepEqual(rep.exposed, ["Pit Crew"]);
  assert.deepEqual(rep.reach, [{ id: R.pit, name: "Pit Crew" }]);                  // not the booster role (Discord's own), not the ones asked for
  assert.ok(d.calls.every(c => c.method === "GET"), "the check only reads");
  // the bot's role dragged below Verified: it can't give Verified any more
  rep = await checkBot(ENV, PLAN); assert.equal(rep.ok, true);
  discord(null, { botPos: 18 });
  rep = await checkBot(ENV, PLAN);
  assert.deepEqual(states(rep), { Verified: "above", Unverified: "ok", "Test Cup drivers": "ok" });
  // a role that isn't in the server, Discord's own role, and the server's @everyone
  discord(null);
  rep = await checkBot(ENV, { managed: [{ label: "A", id: R.gone }, { label: "B", id: R.boost }, { label: "C", id: "g" }] });
  assert.deepEqual(states(rep), { A: "missing", B: "managed", C: "everyone" });
  // no Manage Roles: nothing can be given, and nothing is called reachable
  discord(null, { botPerms: "0" });
  rep = await checkBot(ENV, PLAN);
  assert.deepEqual([rep.canManage, rep.reach, rep.exposed], [false, [], []]);
  // Administrator, or other permissions on top of Manage Roles: more than it needs
  discord(null, { botPerms: ADMINISTRATOR });
  assert.deepEqual((r => [r.canManage, r.admin])(await checkBot(ENV, PLAN)), [true, true]);
  discord(null, { botPerms: String((1n << 28n) | (1n << 13n)) });
  assert.equal((await checkBot(ENV, PLAN)).extra, true);
});

test("checkBot says plainly when the bot can't be reached", async () => {
  discord(null);
  assert.match((await checkBot({ DISCORD_GUILD_ID: "g" }, PLAN)).error, /password isn't in Cloudflare yet \(the DISCORD_BOT_TOKEN secret\)/);
  assert.match((await checkBot({ ...ENV, DISCORD_BOT_TOKEN: "wrong" }, PLAN)).error, /turned the bot's password down/);
  discord(null, { inServer: false });
  assert.match((await checkBot(ENV, PLAN)).error, /isn't in the GLR Discord server yet\. Invite it with the Manage Roles permission/);
  discord(null, { slow: true }); botTiming.ms = 50;
  try { assert.match((await checkBot(ENV, PLAN)).error, /Discord didn't answer/); } finally { botTiming.ms = 5000; }
});

test("giveRole and takeRole only touch the roles the site was told it may give", async () => {
  const allowed = new Set([R.verified, R.unverified, R.cup]);
  let d = discord(null);
  assert.deepEqual(await giveRole(ENV, allowed, "123456789", R.verified, "Registered on GLR HUB"), { ok: true });
  assert.deepEqual(await takeRole(ENV, allowed, "123456789", R.unverified, "Registered on GLR HUB"), { ok: true });
  assert.deepEqual(d.calls.map(c => `${c.method} ${c.path}`), [`PUT /guilds/g/members/123456789/roles/${R.verified}`, `DELETE /guilds/g/members/123456789/roles/${R.unverified}`]);
  assert.equal(d.calls[0].auth, "Bot good-token");
  assert.equal(decodeURIComponent(d.calls[0].why), "Registered on GLR HUB");
  // GLR Warrior, a staff role, Pit Crew: refused by the site itself, and Discord is never asked
  d = discord(null);
  for (const role of [R.warrior, ADMIN_ROLE, R.race, R.pit]) {
    const r = await giveRole(ENV, allowed, "123456789", role);
    assert.deepEqual([r.ok, r.retry], [false, false]);
    assert.match(r.error, /The site doesn't give that role/);
  }
  assert.equal(d.calls.length, 0);
  assert.equal((await giveRole(ENV, allowed, "not-an-id", R.verified)).ok, false);
  assert.equal((await giveRole({ DISCORD_GUILD_ID: "g" }, allowed, "123456789", R.verified)).error, "The Discord bot isn't set up yet.");
  assert.equal(d.calls.length, 0);
  // what Discord says back: a role above the bot (403) and a member who left (404) are final; busy or silent can be tried again
  discord(null, { status: { PUT: 403 } });
  assert.deepEqual((r => [r.ok, r.retry, /must sit above it/.test(r.error)])(await giveRole(ENV, allowed, "123456789", R.cup)), [false, false, true]);
  discord(null, { status: { PUT: 404 } });
  assert.deepEqual((r => [r.ok, r.retry])(await giveRole(ENV, allowed, "123456789", R.cup)), [false, false]);
  discord(null, { status: { PUT: 429 } });
  assert.deepEqual((r => [r.ok, r.retry])(await giveRole(ENV, allowed, "123456789", R.cup)), [false, true]);
  discord(null, { slow: true }); botTiming.ms = 50;
  try { assert.deepEqual((r => [r.ok, r.retry])(await giveRole(ENV, allowed, "123456789", R.cup)), [false, true]); } finally { botTiming.ms = 5000; }
});

test("Settings: the driver roles are saved, staff roles are refused, and Test the bot reports without changing anything", async () => {
  const s = makeSite();
  await s.addRace({ sub: 1000, date: week(0) });
  await s.signIn();
  await s.post("/settings", { theme: "glr", short: "GLR", steward_role: R.race, producer_role: "", official_role: "" });
  let page = (await s.page("/settings")).html;
  assert.match(plain(page), /Driver roles in Discord .* The site gives a role only when a driver registers, and only once registration is open/);
  assert.match(plain(page), /Not set up yet: the bot's password isn't in Cloudflare/);
  // not a role ID, a staff role, the same role twice: nothing is saved
  const save = f => s.post("/settings", { action: "roles", verified_role: "", unverified_role: "", pitcrew_role: "", ...f });
  assert.match(plain((await save({ verified_role: "abc" })).html), /The Verified role should be a Discord role ID \(numbers only\), or empty\. Nothing was saved\./);
  assert.match(plain((await save({ verified_role: ADMIN_ROLE })).html), /The Verified role can't be the Admin role\. Nothing was saved\./);
  assert.match(plain((await save({ unverified_role: R.race })).html), /The Unverified role can't be the Race Control role\./);
  assert.match(plain((await save({ verified_role: R.verified, pitcrew_role: R.verified })).html), /Verified, Unverified, Pit Crew and GLR Warrior have to be different roles/);
  assert.equal(s.DB.raw.prepare("select count(*) n from site_settings where key in ('verified_role','unverified_role','pitcrew_role') and value <> ''").get().n, 0);
  // saved: the boxes keep them, History says so, and the site's look is untouched
  const r = await save({ verified_role: R.verified, unverified_role: R.unverified, pitcrew_role: R.pit });
  assert.match(plain(r.html), /Saved the driver roles\. Press Test the bot to check them\./);
  assert.match(r.html, new RegExp(`name="verified_role" value="${R.verified}"`));
  assert.match(r.html, new RegExp(`name="pitcrew_role" value="${R.pit}"`));
  assert.match(plain((await s.page("/history")).html), new RegExp(`Verified role \\(Discord\\) set to ${R.verified}`));
  assert.match((await s.page("/settings")).html, /name="steward_role" value="333333"/);
  // Test the bot before the password is in Cloudflare
  assert.match(plain((await s.post("/settings", { action: "bot_test" })).html), /The bot's password isn't in Cloudflare yet \(the DISCORD_BOT_TOKEN secret\)/);
  // a series' drivers' role joins the test
  await s.post("/test-cup/edit", { short_name: "Test Cup", slug: "test-cup", teams_form: "1", driver_role: R.cup, needs_pitcrew: "on" });
  const d = discord(s);
  page = (await s.post("/settings", { action: "bot_test" })).html;
  const t = plain(page);
  assert.match(t, /The bot was reached, but something needs fixing/);
  assert.match(t, /Bot: GLR HUB \. Its highest role in the server: GLR HUB \./);
  assert.match(t, /Verified Verified 500001 OK Can give it/);
  assert.match(t, /Test Cup drivers Test Cup 500003 OK Can give it/);
  assert.match(t, /The bot's role sits above Pit Crew, so Discord would let it give that role\. The site never does/);
  assert.match(t, /Other roles Discord would let the bot give \(they're below its role\): Pit Crew\./);
  assert.ok(d.calls.length > 0 && d.calls.every(c => c.method === "GET"), "the test only reads from Discord");
  // with the bot's role dragged below Pit Crew, everything is right
  discord(s, { botPos: 11 });
  await save({ verified_role: R.verified, unverified_role: R.unverified, pitcrew_role: R.pit });
  const low = plain((await s.post("/settings", { action: "bot_test" })).html);
  assert.match(low, /Verified Verified 500001 Problem Can't: this role is at or above the bot's role. Drag the bot's role above it/);
  assert.match(low, /Unverified Unverified 500002 OK Can give it/);
  assert.doesNotMatch(low, /sits above/);                     // nothing it shouldn't reach: Pit Crew is above the bot now
  discord(s, { botPos: 30 });
  s.DB.raw.prepare("update site_settings set value = '' where key = 'pitcrew_role'").run();
  const ok = plain((await s.post("/settings", { action: "bot_test" })).html);
  assert.match(ok, /Other roles Discord would let the bot give[^.]*: Pit Crew\./);
  assert.doesNotMatch(ok, /sits above/);
});

test("Edit series: Admins set the drivers' Discord role and the Pit Crew box; staff roles are refused; directors don't see them", async () => {
  const s = makeSite();
  await s.addRace({ sub: 1000, date: week(0) });
  await s.signIn();
  await s.post("/settings", { theme: "glr", short: "GLR", steward_role: R.race, producer_role: "", official_role: "444444" });
  await s.post("/settings", { action: "roles", verified_role: R.verified, unverified_role: "", pitcrew_role: R.pit });
  const edit = f => s.post("/test-cup/edit", { short_name: "Test Cup", slug: "test-cup", teams_form: "1", ...f });
  const row = () => s.DB.raw.prepare("select driver_role, needs_pitcrew from series where id = 4242").get();
  assert.match((await s.page("/test-cup/edit")).html, /name="driver_role" value=""/);
  assert.match(plain((await edit({ driver_role: "nope" })).html), /should be a role ID \(numbers only\), or empty\. Nothing was saved\./);
  assert.match(plain((await edit({ driver_role: R.race })).html), /That's the Race Control role\. The site never gives staff or Pit Crew roles\. Nothing was saved\./);
  assert.match(plain((await edit({ driver_role: R.pit })).html), /That's the Pit Crew role\./);
  assert.match(plain((await edit({ driver_role: ADMIN_ROLE })).html), /That's the Admin role\./);
  assert.deepEqual({ ...row() }, { driver_role: "", needs_pitcrew: 0 });
  assert.equal((await edit({ driver_role: R.cup, needs_pitcrew: "on" })).status, 303);
  assert.deepEqual({ ...row() }, { driver_role: R.cup, needs_pitcrew: 1 });
  const page = (await s.page("/test-cup/edit")).html;
  assert.match(page, new RegExp(`name="driver_role" value="${R.cup}"`));
  assert.match(page, /name="needs_pitcrew" checked/);
  const hist = plain((await s.page("/history")).html);
  assert.match(hist, new RegExp(`Drivers' Discord role set to ${R.cup}`));
  assert.match(hist, /Marked as needing Pit Crew membership/);
  // the same role can't then be saved as Verified
  assert.match(plain((await s.post("/settings", { action: "roles", verified_role: R.cup, unverified_role: "", pitcrew_role: R.pit })).html), /already Test Cup's drivers' role\. Nothing was saved\./);
  // a Series Director edits the series but doesn't see or change these
  await s.post("/accounts", { action: "direct", id: "70", series: "4242" }).catch(() => {});
  await s.signIn({ id: "70", roles: ["444444"], nick: "Cup Director" });
  await s.signIn({ id: "1", roles: [ADMIN_ROLE], nick: "Test Admin" });
  await s.post("/accounts", { action: "direct", id: "70", series: "4242" });
  await s.signIn({ id: "70", roles: ["444444"], nick: "Cup Director" });
  const dirPage = await s.page("/test-cup/edit");
  assert.equal(dirPage.status, 200);
  assert.doesNotMatch(dirPage.html, /driver_role|needs_pitcrew/);
  await s.post("/test-cup/edit", { short_name: "Test Cup", slug: "test-cup", teams_form: "1", driver_role: "", needs_pitcrew: "" });
  assert.deepEqual({ ...row() }, { driver_role: R.cup, needs_pitcrew: 1 });
});

test("Edit series: with the bot set up, the drivers' role is picked by name from the roles the bot can give", async () => {
  const s = makeSite();
  await s.addRace({ sub: 1000, date: week(0) });
  await s.addRace({ sub: 2000, date: week(0), league: 5000, leagueName: "Other Cup SERIES", season: 600, seasonName: "Other Cup Season 1" });
  await s.signIn();
  await s.post("/settings", { theme: "glr", short: "GLR", steward_role: R.race, producer_role: "", official_role: "" });
  await s.post("/settings", { action: "roles", verified_role: R.verified, unverified_role: R.unverified, pitcrew_role: R.pit });
  // no bot yet: a box for the role ID
  assert.match((await s.page("/test-cup/edit")).html, /<input type="text" id="dr" name="driver_role" value=""/);
  // the bot is set up: a list by name. Only what the bot can give, and never Verified, Unverified, Pit Crew, a staff
  // role, or a role Discord looks after itself (boosters)
  const d = discord(s);
  let page = (await s.page("/test-cup/edit")).html;
  const options = h => [...h.split('<select id="dr" name="driver_role">')[1].split("</select>")[0].matchAll(/<option value="([^"]*)"( selected)?>([^<]*)<\/option>/g)].map(m => `${m[1]}|${m[3]}${m[2] ? "|selected" : ""}`);
  assert.deepEqual(options(page), ["|None", `${R.cup}|Test Cup`]);
  assert.ok(d.calls.every(c => c.method === "GET"), "listing the roles only reads from Discord");
  const edit = (slug, name, f) => s.post(`/${slug}/edit`, { short_name: name, slug, teams_form: "1", ...f });
  assert.equal((await edit("test-cup", "Test Cup", { driver_role: R.cup })).status, 303);
  assert.deepEqual(options((await s.page("/test-cup/edit")).html), ["|None", `${R.cup}|Test Cup|selected`]);
  // one role, one series; and not the role every registered driver gets
  const other = s.DB.raw.prepare("select slug, short_name from series where id = 5000").get();
  assert.match(plain((await edit(other.slug, other.short_name, { driver_role: R.cup })).html), /That role is already Test Cup's drivers' role\. Nothing was saved\./);
  assert.match(plain((await edit(other.slug, other.short_name, { driver_role: R.verified })).html), /That's the Verified role, which every registered driver gets\. Pick the series' own role\. Nothing was saved\./);
  assert.equal(s.DB.raw.prepare("select driver_role from series where id = 5000").get().driver_role, "");
  // a saved role the bot can no longer give is still shown, and says so
  discord(s, { botPos: 11 });
  assert.deepEqual(options((await s.page("/test-cup/edit")).html), ["|None", `${R.cup}|Role ${R.cup} (the bot can't give this one)|selected`]);
  // Discord not answering: back to the box, with the saved ID, and the page still loads
  discord(s, { slow: true }); botTiming.ms = 50;
  try { assert.match((await s.page("/test-cup/edit")).html, new RegExp(`<input type="text" id="dr" name="driver_role" value="${R.cup}"`)); } finally { botTiming.ms = 5000; }
  // picking None takes it off
  discord(s);
  await edit("test-cup", "Test Cup", { driver_role: "" });
  assert.equal(s.DB.raw.prepare("select driver_role from series where id = 4242").get().driver_role, "");
});
