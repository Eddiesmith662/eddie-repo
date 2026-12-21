// Open signups for every series at once (Admins; Dec 20, 2026). Until then each series was opened on its own Director
// tab. One set of dates, each series its own season name; a series with signups already open is never touched.
import { test } from "node:test";
import assert from "node:assert/strict";
import { makeSite, week, text, ADMIN_ROLE } from "./helpers.mjs";

const plain = h => text(h).replace(/&#39;/g, "'").replace(/&amp;/g, "&").replace(/&quot;/g, '"');
const d = n => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
const DATES = (keep, open) => ({ keep_date: d(keep), keep_time: "12:00", open_date: d(open), open_time: "12:00" });
const rounds = s => s.DB.raw.prepare("SELECT sr.short_name AS series, r.name, r.closed_at FROM signup_rounds r JOIN series sr ON sr.id = r.series_id ORDER BY r.id").all().map(r => `${r.series}: ${r.name}${r.closed_at ? " (closed)" : ""}`);

// three series with races: Test Cup (4242), Second Cup (5000), Third Cup (6000)
async function setup() {
  const s = makeSite();
  await s.addRace({ sub: 1000, date: week(0) });
  await s.addRace({ sub: 2000, date: week(0), league: 5000, leagueName: "GLR Second Cup SERIES", season: 600, seasonName: "Second Cup Season 3" });
  await s.addRace({ sub: 3000, date: week(0), league: 6000, leagueName: "GLR Third Cup SERIES", season: 700, seasonName: "Third Cup Season 8" });
  await s.signIn();
  const ids = Object.fromEntries(s.DB.raw.prepare("SELECT id, short_name, slug FROM series").all().map(r => [r.id, r]));
  return { s, ids };
}

test("only Admins get the page; it's linked from Accounts and from a series' own signups page", async () => {
  const { s } = await setup();
  assert.match((await s.page("/accounts")).html, /<a href="\/signup\/all">Open signups for every series<\/a>/);
  assert.match((await s.page("/test-cup/signups")).html, /Admins: <a href="\/signup\/all">open signups for every series at once<\/a>/);
  const page = plain((await s.page("/signup/all")).html);
  assert.match(page, /Open signups for every series/);
  assert.match(page, /Keep-your-number week starts \(Eastern\)/);
  for (const n of ["Test Cup", "Second Cup", "Third Cup"]) assert.ok(page.includes(n), n);
  // signed out: sent to sign in; signed in without the Admin role: refused, and a post does nothing
  s.cookie = "";
  assert.equal((await s.page("/signup/all")).status, 302);
  await s.signIn({ id: "700000001", roles: [], nick: "Racer A" });
  assert.match(plain((await s.page("/signup/all")).html), /Only Admins can open signups for every series at once/);
  await s.post("/signup/all", { ...DATES(-1, 6), s_4242: "on", n_4242: "2027 Season 1" });
  assert.deepEqual(rounds(s), []);
});

test("one press opens every ticked series with the same dates and its own season name", async () => {
  const { s, ids } = await setup();
  const name = id => ids[id].short_name;
  const r = await s.post("/signup/all", { ...DATES(-1, 6), s_4242: "on", n_4242: "2027 Season 1", s_5000: "on", n_5000: "Season 4", n_6000: "Season 9" });
  const said = plain(r.html);
  assert.match(said, new RegExp(`Opened signups for 2 series: .*\\. Keep-your-number week is on; they open to everyone `));
  assert.deepEqual(rounds(s).sort(), [`${name(4242)}: 2027 Season 1`, `${name(5000)}: Season 4`].sort());       // 6000 wasn't ticked
  const two = s.DB.raw.prepare("SELECT DISTINCT keep_at, open_at FROM signup_rounds").all();
  assert.equal(two.length, 1);                                                    // the same dates for both
  // each got its upcoming season, named the same, and "last season" is its own latest season
  assert.deepEqual(s.DB.raw.prepare("SELECT series_id, name FROM seasons WHERE id < 0 ORDER BY series_id").all().map(x => `${x.series_id}: ${x.name}`), ["4242: 2027 Season 1", "5000: Season 4"]);
  assert.deepEqual(s.DB.raw.prepare("SELECT series_id, from_season FROM signup_rounds ORDER BY series_id").all().map(x => `${x.series_id}: ${x.from_season}`), ["4242: 500", "5000: 600"]);
  // drivers see both on the Sign up page, and History has a line for each
  assert.match(plain((await s.page("/signup")).html), new RegExp(`${name(5000)}[^]*${name(4242)}|${name(4242)}[^]*${name(5000)}`));
  assert.equal((plain((await s.page("/history")).html).match(/\(opened for several series at once\)/g) || []).length, 2);
  // the page now lists those two as already open, and offers only the third
  const page = (await s.page("/signup/all")).html;
  assert.match(plain(page), /Already open Not changed from this page\./);
  assert.doesNotMatch(page, /name="s_4242"|name="s_5000"/);
  assert.match(page, /name="s_6000"/);
});

test("a series that's already open is never touched, even if a post names it", async () => {
  const { s } = await setup();
  await s.post("/test-cup/signups", { action: "round", name: "Its Own Name", ...DATES(2, 9) });
  const before = s.DB.raw.prepare("SELECT keep_at, open_at, name FROM signup_rounds WHERE series_id = 4242").get();
  await s.post("/signup/all", { ...DATES(-1, 6), s_4242: "on", n_4242: "Overwritten", s_5000: "on", n_5000: "Season 4" });
  assert.deepEqual(s.DB.raw.prepare("SELECT keep_at, open_at, name FROM signup_rounds WHERE series_id = 4242").get(), before);
  assert.equal(rounds(s).length, 2);
  // a closed round is fine: the series can be opened for a new season
  await s.post("/test-cup/signups", { action: "close" });
  await s.post("/signup/all", { ...DATES(-1, 6), s_4242: "on", n_4242: "2028 Season 1" });
  assert.ok(rounds(s).some(x => /2028 Season 1$/.test(x)));
});

test("what it refuses: nothing ticked, a ticked series with no name, dates in the wrong order; and it keeps what was typed", async () => {
  const { s } = await setup();
  assert.match(plain((await s.post("/signup/all", { ...DATES(-1, 6), n_4242: "2027 Season 1" })).html), /Tick at least one series\./);
  const r = await s.post("/signup/all", { ...DATES(-1, 6), s_4242: "on", n_4242: "2027 Season 1", s_5000: "on", n_5000: "" });
  assert.match(plain(r.html), /Name the season for .+, like 2027 Season 1\. Nothing was opened\./);
  assert.match(r.html, /name="n_4242"[^>]*value="2027 Season 1"/);              // what was typed is still there
  assert.match(r.html, /name="s_4242" checked/);
  assert.doesNotMatch(r.html, /name="s_6000" checked/);
  assert.deepEqual(rounds(s), []);
  assert.match(plain((await s.post("/signup/all", { ...DATES(6, 2), s_4242: "on", n_4242: "2027 Season 1" })).html), /Open signups to everyone after the keep-your-number window starts\./);
  assert.deepEqual(rounds(s), []);
  // an open time already past says so
  assert.match(plain((await s.post("/signup/all", { ...DATES(-3, -1), s_4242: "on", n_4242: "2027 Season 1" })).html), /Opened signups for 1 series: .*They are open to everyone now: the open-to-everyone time has already passed/);
});

test("past series aren't offered; a hidden series is listed unticked; an upcoming season's name is filled in", async () => {
  const { s } = await setup();
  await s.post("/test-cup/rules", { action: "season_add", name: "2027 Season 1" });
  s.DB.raw.prepare("UPDATE series SET hidden = 1 WHERE id = 5000").run();
  s.DB.raw.prepare("UPDATE series SET past = 1 WHERE id = 6000").run();
  const html = (await s.page("/signup/all")).html;
  assert.match(html, /name="n_4242"[^>]*value="2027 Season 1"/);
  assert.match(html, /name="s_4242" checked/);
  assert.match(html, /name="s_5000">/);                                          // listed, not ticked
  assert.doesNotMatch(html, /name="s_6000"/);
});
