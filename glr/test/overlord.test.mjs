// The overlord (Nov 2026): one person above admin, named by Discord user ID in Cloudflare (OVERLORD_ID). Settings,
// Overlay keys, the Help question log, overlay blocks and the whole site's History are theirs alone; to admins those
// aren't there. Until OVERLORD_ID is set, admins keep them (the other tests run that way).
import { test } from "node:test";
import assert from "node:assert/strict";
import { makeSite, week, text, ADMIN_ROLE } from "./helpers.mjs";

const OWNER = { id: "42", roles: [], nick: "The Owner" };                  // no admin role: the ID alone is enough
const ADMIN = { id: "1", roles: [ADMIN_ROLE], nick: "Test Admin" };
async function setup() {
  const s = makeSite();
  s.env.OVERLORD_ID = "42"; s.env.ANTHROPIC_API_KEY = "sk-test";
  await s.addRace({ sub: 1000, date: week(0) });
  await s.signIn({ id: "80", roles: [], nick: "Producer Pat" });           // an account to block
  return s;
}

test("the overlord has everything an admin has, plus the overlord-only pages, without the admin role", async () => {
  const s = await setup();
  await s.signIn(OWNER);
  const home = (await s.page("/")).html;
  for (const l of ["/accounts", "/keys", "/settings", "/series/add", "/history"]) assert.match(home, new RegExp(`href="${l}"`), l);
  for (const p of ["/settings", "/keys", "/help/log", "/accounts", "/history", "/test-cup/edit", "/test-cup/director"]) assert.equal((await s.page(p)).status, 200, p);
  assert.match((await s.page("/accounts")).html, /<th>Overlay<\/th>/);
  assert.match(text((await s.post("/accounts", { action: "block", id: "80" })).html), /Producer Pat is blocked from the overlay/);
  assert.match(text((await s.page("/history")).html), /Admin blocked Producer Pat from the broadcast overlay/);
  assert.equal((await s.json("/api/me")).user.overlord, true);
});

test("to an admin, the overlord-only things aren't there", async () => {
  const s = await setup();
  await s.signIn(OWNER);
  await s.post("/accounts", { action: "block", id: "80" });
  await s.post("/test-cup/edit", { short_name: "Test Cup", slug: "test-cup", teams_form: "1", teams: "on" });     // a series change
  await s.signIn(ADMIN);
  const home = (await s.page("/")).html;
  assert.match(home, /href="\/accounts"/);
  for (const l of ["/keys", "/settings", "/help/log"]) assert.doesNotMatch(home, new RegExp(`href="${l}"`), l);
  for (const p of ["/settings", "/keys", "/help/log"]) {
    const r = await s.page(p);
    assert.equal(r.status, 404, p);
    assert.match(text(r.html), /Not found Check the link\./, p);           // the same as any wrong address: it doesn't say why
    assert.doesNotMatch(r.html, /overlord|owner/i, p);
  }
  assert.equal((await s.post("/settings", { theme: "glr", short: "X" })).status, 404);
  assert.equal((await s.post("/keys", { name: "Sneaky" })).status, 404);
  const acc = await s.page("/accounts");
  assert.doesNotMatch(acc.html, /<th>Overlay<\/th>|Blocked|Unblock/);      // no column, and not who is blocked
  assert.match(text((await s.post("/accounts", { action: "unblock", id: "80" })).html), /You can.{1,6}t change that/);
  assert.equal(s.DB.raw.prepare("SELECT COUNT(*) AS n FROM overlay_blocks").get().n, 1);
  // History: every series' changes, but not accounts, settings or keys
  const hist = text((await s.page("/history")).html);
  assert.match(hist, /Team points turned on/);
  assert.doesNotMatch(hist, /blocked Producer Pat/);
  // admins keep the rest
  for (const p of ["/accounts", "/series/add", "/test-cup/edit", "/test-cup/director", "/test-cup/signups"]) assert.equal((await s.page(p)).status, 200, p);
  assert.equal((await s.json("/api/me")).user.overlord, false);
});

test("the Help chat tells an admin those things belong to the site owner, and the owner gets the question log link", async () => {
  const s = await setup();
  const inner = globalThis.fetch; let sys = "";
  globalThis.fetch = async (u, init) => String(u).includes("anthropic") ? (sys = JSON.parse(init.body).system, new Response(JSON.stringify({ content: [{ type: "text", text: "ok" }] }))) : inner(u, init);
  const ask = () => s.go("/api/help", { method: "POST", headers: { origin: "https://glrhub.app", "content-type": "application/json" }, body: JSON.stringify({ messages: [{ role: "user", content: "How do I change the role IDs?" }] }) });
  await s.signIn(ADMIN);
  assert.equal((await ask()).status, 200);
  assert.match(sys, /belong to the site owner only/);
  assert.doesNotMatch((await s.page("/")).html, /What people asked/);
  await s.signIn(OWNER);
  await ask();
  assert.doesNotMatch(sys, /belong to the site owner only/);
  assert.match((await s.page("/")).html, /href="\/help\/log">What people asked/);
  globalThis.fetch = inner;
});

test("only the overlord can delete a series: everything in it goes, other series and History stay", async () => {
  const s = await setup();
  // a second series (league 5000) that shares one driver with Test Cup and has drivers of its own
  await s.addRace({ sub: 2000, date: week(1), league: 5000, leagueName: "Other Cup SERIES", season: 600, seasonName: "Other Cup Season 1", order: [0, 20, 21] });
  await s.signIn(OWNER);
  const slug = s.DB.raw.prepare("select slug from series where id = 5000").get().slug;
  await s.post(`/${slug}/schedule`, { bulk: "2027-01-10, 8:00 PM, Test Oval" });
  await s.post(`/${slug}/rules`, { source: "table", table: "40, 35", count: "2000" });
  await s.post("/results/2000/stewards", { action: "decide", cust: "120", kind: "points", amount: "5", reason: "Rough driving" });
  const count = q => s.DB.raw.prepare(q).get().n;
  assert.equal(count("select count(*) n from results where subsession_id = 2000") > 0, true);

  // an admin doesn't see the box and can't post it
  await s.signIn(ADMIN);
  let edit = (await s.page(`/${slug}/edit`)).html;
  assert.doesNotMatch(edit, /Delete this series|delete_series/);
  assert.equal((await s.post(`/${slug}/edit`, { action: "delete_series", confirm: "Other Cup" })).status, 404);
  assert.equal(count("select count(*) n from series where id = 5000"), 1);

  // the overlord sees it, with what the series has
  await s.signIn(OWNER);
  edit = (await s.page(`/${slug}/edit`)).html;
  const short = s.DB.raw.prepare("select short_name n from series where id = 5000").get().n;
  assert.ok(text(edit).includes(`Right now ${short} has 1 season, 1 race, 3 race results, 1 schedule line, 1 points penalty, 1 stewards' decision.`));
  // the wrong name deletes nothing
  let r = await s.post(`/${slug}/edit`, { action: "delete_series", confirm: "something else" });
  assert.match(text(r.html), /Nothing was deleted/);
  assert.equal(count("select count(*) n from events where series_id = 5000"), 1);
  // the right name deletes the series and everything in it
  r = await s.post(`/${slug}/edit`, { action: "delete_series", confirm: short.toLowerCase() });
  assert.equal(r.status, 303);
  assert.match(text((await s.page(new URL(r.location).pathname + new URL(r.location).search)).html), new RegExp(`Deleted ${short}[.]`));
  for (const [t, where] of [["series", "id = 5000"], ["seasons", "series_id = 5000"], ["events", "series_id = 5000"], ["results", "subsession_id = 2000"], ["schedule", "series_id = 5000"],
    ["season_rules", "season_id = 600"], ["decisions", "subsession_id = 2000"], ["adjustments", "subsession_id = 2000"]])
    assert.equal(count(`select count(*) n from ${t} where ${where}`), 0, t);
  assert.equal((await s.page(`/${slug}`)).status, 404);
  assert.equal((await s.page("/results/2000")).status, 404);
  // drivers only in the deleted series are gone; the one who also raced in Test Cup stays
  assert.equal(count("select count(*) n from drivers where cust_id in (120, 121)"), 0);
  assert.equal(count("select count(*) n from drivers where cust_id = 100"), 1);
  // the other series is untouched, and History says who deleted what
  assert.equal(count("select count(*) n from results where subsession_id = 1000 and session = 'race'"), 10);
  assert.equal((await s.page("/test-cup/standings")).status, 200);
  assert.ok(text((await s.page("/history")).html).includes(`Series deleted: ${short} (/${slug}, iRacing league 5000), with 1 season, 1 race, 0 protests and 1 decision`));
  // someone else can't put a "Deleted" line on the home page with a link
  s.cookie = "";
  assert.doesNotMatch(text((await s.page("/?done=Deleted%20Everything")).html), /Deleted Everything/);
});
