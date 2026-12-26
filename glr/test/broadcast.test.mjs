// The broadcast crew (Dec 22, 2026), part 1: season seats, single nights and show lengths. It replaces the Weekly
// Lineup and month calendars of the producer's broadcast workbook. Made-up people only: Pat Producer, Ann Announcer,
// Bo Both, and the site owner. Discord is faked: nothing leaves the PC.
import { test } from "node:test";
import assert from "node:assert/strict";
import { makeSite, text, ADMIN_ROLE } from "./helpers.mjs";

const plain = h => text(h).replace(/&#39;/g, "'").replace(/&amp;/g, "&").replace(/&quot;/g, '"');
const PR = "800001", AN = "800002", HOOK = "https://discord.com/api/webhooks/123456789/abcdefghijklmnopqrstuvwxyz";
const OWNER = { id: "42", roles: [], nick: "The Owner" }, ADMIN = { id: "1", roles: [ADMIN_ROLE], nick: "Test Admin" };
const PAT = { id: "900000001", roles: [PR], nick: "Pat Producer" }, ANN = { id: "900000002", roles: [AN], nick: "Ann Announcer" }, BO = { id: "900000003", roles: [PR, AN], nick: "Bo Both" },
  AL = { id: "900000004", roles: [AN], nick: "Al Announcer" }, DRIVER = { id: "900000009", roles: [], nick: "Racer A" };
const day = n => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10), ago = n => new Date(Date.now() - n * 864e5).toISOString();
const seats = s => s.DB.raw.prepare("SELECT season_id, seat, name FROM bc_seats ORDER BY season_id, seat").all().map(x => `${x.season_id} ${x.seat}: ${x.name}`);
const nights = s => s.DB.raw.prepare("SELECT sc.track, n.seat, n.discord_id, n.name, n.out_name FROM bc_nights n JOIN schedule sc ON sc.id = n.schedule_id ORDER BY sc.starts_at, n.seat").all()
  .map(x => `${x.track} ${x.seat}: ${x.discord_id ? x.name : `open (${x.out_name} out)`}`);
const showId = (s, track) => s.DB.raw.prepare("SELECT id FROM schedule WHERE track = ?").get(track).id;
const SEAT = (seat, season = 500) => ({ series: "4242", season: String(season), seat });

// Test Cup (season 500, one race run) marked as broadcast, with three races to come; the roles and the crew channel saved;
// everyone has signed in once, so the site knows their roles
async function setup({ open = true, hook = true } = {}) {
  const s = makeSite();
  s.env.OVERLORD_ID = "42";
  await s.addRace({ sub: 1000, date: ago(7), track: "Done Oval" });
  for (const who of [PAT, ANN, BO, AL, DRIVER]) await s.signIn(who);
  await s.signIn(OWNER);
  await s.post("/settings", { theme: "glr", short: "GLR", producer_role: PR });
  await s.post("/test-cup/edit", { short_name: "Test Cup", slug: "test-cup", teams_form: "1", broadcast: "on", show_len: "1.5" });
  await s.post("/test-cup/schedule", { bulk: `${day(-7)}, 8:00 PM, Done Oval\n${day(3)}, 8:00 PM, First Oval\n${day(10)}, 8:00 PM, Second Oval\n${day(17)}, 8:00 PM, Third Oval` });
  await s.post("/broadcast", { action: "setup", announcer_role: AN, bc_hook: hook ? HOOK : "" });
  if (open) await s.post("/broadcast", { action: "claim_open" });
  for (const who of [PAT, ANN, BO, AL]) await s.signIn(who);                       // again, now that the roles are saved
  s.sent.length = 0;
  return s;
}
const as = async (s, who) => { await s.signIn(who); return s; };
const act = async (s, who, fields) => { await s.signIn(who); return plain((await s.post("/broadcast", fields)).html); };

test("who gets the page: the crew, Admins to look, and nobody else; the menu link follows", async () => {
  const s = await setup();
  await as(s, PAT);
  assert.match((await s.page("/")).html, /<a href="\/broadcast">Broadcast<\/a>/);
  const page = plain((await s.page("/broadcast")).html);
  assert.match(page, /Season seats/);
  assert.match(page, /Test Cup/);
  assert.doesNotMatch(page, /Set-up|Open season seats|Close season seats/);       // the site owner's parts
  await as(s, DRIVER);
  assert.doesNotMatch((await s.page("/")).html, /href="\/broadcast"/);
  assert.match(plain((await s.page("/broadcast")).html), /The Broadcast page is for the broadcast crew/);
  await as(s, ADMIN);
  assert.match(plain((await s.page("/broadcast")).html), /You can see the crew, but taking a seat needs the GLR Producer or GLR Announcer role/);
  assert.match(await act(s, ADMIN, { action: "claim_close" }), /Only the site owner can do that\./);
  s.cookie = "";
  assert.equal((await s.page("/broadcast")).status, 302);
});

test("season seats: first come, first served, by role, and they fill every race of the season", async () => {
  const s = await setup();
  assert.match(await act(s, PAT, { action: "take", ...SEAT("producer") }), /Yours: Producer for Test Cup, Test Cup Season 1\. You're on every race of the season\./);
  assert.match(await act(s, BO, { action: "take", ...SEAT("producer") }), /Pat Producer already has that seat\./);
  assert.match(await act(s, PAT, { action: "take", ...SEAT("ann1") }), /The Announcer 1 seat needs the GLR Announcer role in Discord/);
  assert.match(await act(s, ANN, { action: "take", ...SEAT("producer") }), /The Producer seat needs the GLR Producer role in Discord/);
  await act(s, ANN, { action: "take", ...SEAT("ann1") });
  assert.match(await act(s, ANN, { action: "take", ...SEAT("ann2") }), /You already have the other announcer seat for Test Cup/);
  await act(s, BO, { action: "take", ...SEAT("ann2") });                          // someone with both roles can announce a show another person produces
  assert.deepEqual(seats(s), ["500 ann1: Ann Announcer", "500 ann2: Bo Both", "500 producer: Pat Producer"]);
  const page = plain((await s.page("/broadcast")).html);
  for (const t of ["First Oval", "Second Oval", "Third Oval"]) assert.match(page, new RegExp(`Test Cup · ${t} 1\\.5 hr Pat Producer Ann Announcer Bo Both`), t);
  assert.doesNotMatch(page, /Done Oval/);                                         // races already run aren't on the calendar
  // a race added to the season later picks the crew up by itself
  await as(s, OWNER);
  await s.post("/test-cup/schedule", { date: day(24), time: "20:00", track: "Late Oval" });
  assert.match(plain((await s.page("/broadcast")).html), /Late Oval 1\.5 hr Pat Producer Ann Announcer Bo Both/);
  // a driver can't post their way into a seat
  await act(s, DRIVER, { action: "take", ...SEAT("ann2") });
  assert.equal(seats(s).length, 3);
});

test("seats can't be taken until the site owner opens them; the owner can still fill them", async () => {
  const s = await setup({ open: false });
  assert.match(await act(s, PAT, { action: "take", ...SEAT("producer") }), /Season seats aren't open yet\. The site owner opens them\./);
  assert.doesNotMatch((await s.page("/broadcast")).html, /value="take"/);
  assert.match(await act(s, OWNER, { action: "set", ...SEAT("producer"), who: PAT.id }), /Saved: Pat Producer has the Producer seat for Test Cup, Test Cup Season 1\./);
  assert.match(await act(s, OWNER, { action: "claim_open" }), /Opened: broadcasters can take empty season seats now\./);
  await as(s, ANN);
  assert.match((await s.page("/broadcast")).html, /value="take"/);
  assert.match(await act(s, OWNER, { action: "claim_close" }), /Closed: nobody can take a season seat/);
});

test("one night: I can't make it opens the seat and posts in the crew channel; first to cover has it; taking it back", async () => {
  const s = await setup();
  await act(s, PAT, { action: "take", ...SEAT("producer") });
  await act(s, ANN, { action: "take", ...SEAT("ann1") });
  const first = showId(s, "First Oval"), second = showId(s, "Second Oval");
  s.sent.length = 0;
  // Ann misses the first race
  assert.match(await act(s, ANN, { action: "miss", show: String(first), seat: "ann1" }), /Thanks for saying so\. Your Announcer 1 seat for Test Cup, First Oval, .* is open for a sub\. It's posted in the crew channel\./);
  assert.deepEqual(nights(s), ["First Oval ann1: open (Ann Announcer out)"]);
  const posts = s.sent.filter(p => p.url.startsWith(HOOK));
  assert.equal(posts.length, 1);
  const embed = JSON.parse(posts[0].body).embeds[0];
  assert.equal(embed.title, "Open seat: Announcer 1 · Test Cup");
  assert.equal(embed.url, "https://glrhub.app/broadcast");
  assert.match(embed.description, /\*\*Test Cup · First Oval\*\*\n<t:\d+:F> \(<t:\d+:R>\) · 1\.5 hr show\nAnn Announcer can't make it\.\n\n\[Open GLR HUB to take it\]\(https:\/\/glrhub\.app\/broadcast\)/);
  // the page lists it for the others; the other races still have Ann
  let page = plain((await (await as(s, AL)).page("/broadcast")).html);
  assert.match(page, /Needs a sub \(1\)/);
  assert.match(page, /Announcer 1 · Ann Announcer can't make it · 1\.5 hr show I'll cover it/);
  assert.match(page, /Second Oval 1\.5 hr Pat Producer Ann Announcer/);
  // a producer without the announcer role can't cover it; an announcer can, and the next one is too late
  assert.match(await act(s, PAT, { action: "cover", show: String(first), seat: "ann1" }), /needs the GLR Announcer role/);
  assert.match(await act(s, AL, { action: "cover", show: String(first), seat: "ann1" }), /Yours: you're covering Announcer 1 for Test Cup, First Oval/);
  assert.match(await act(s, BO, { action: "cover", show: String(first), seat: "ann1" }), /Al Announcer has that seat that night\./);
  assert.match(plain((await s.page("/broadcast")).html), /First Oval 1\.5 hr Pat Producer Al Announcer sub/);
  assert.match(await act(s, ANN, { action: "back", show: String(first), seat: "ann1" }), /Al Announcer is already covering that night\./);
  // Pat misses the second race, then can make it after all: the night follows the season seat again
  await act(s, PAT, { action: "miss", show: String(second), seat: "producer" });
  assert.match(await act(s, PAT, { action: "back", show: String(second), seat: "producer" }), /You're back on Test Cup, Second Oval, .* as Producer\./);
  assert.deepEqual(nights(s), ["First Oval ann1: Al Announcer"]);
  // what isn't yours can't be given up
  assert.match(await act(s, BO, { action: "miss", show: String(second), seat: "producer" }), /That isn't your seat that night\./);
  assert.match(plain((await (await as(s, OWNER)).page("/history")).html), /Ann Announcer can't make Test Cup, First Oval, .* \(Announcer 1\): the seat is open for a sub/);
});

test("no crew channel saved: the night still opens, and nothing is posted", async () => {
  const s = await setup({ hook: false });
  await act(s, PAT, { action: "take", ...SEAT("producer") });
  const r = await act(s, PAT, { action: "miss", show: String(showId(s, "First Oval")), seat: "producer" });
  assert.match(r, /is open for a sub\.$|is open for a sub\. (?!It's posted)/);
  assert.doesNotMatch(r, /posted in the crew channel/);
  assert.equal(s.sent.filter(p => /discord\.com\/api\/webhooks/.test(p.url)).length, 0);
});

test("the site owner: any seat for the season or one night, a show's length, and a night that isn't broadcast", async () => {
  const s = await setup();
  await act(s, PAT, { action: "take", ...SEAT("producer") });
  const first = showId(s, "First Oval");
  await as(s, OWNER);
  assert.match((await s.page("/broadcast")).html, /<option value="900000001" selected>Pat Producer<\/option>/);
  // one person in both announcer seats: only the owner can
  await act(s, OWNER, { action: "set", ...SEAT("ann1"), who: ANN.id });
  assert.match(await act(s, OWNER, { action: "set", ...SEAT("ann2"), who: ANN.id }), /Saved: Ann Announcer has the Announcer 2 seat/);
  assert.match(await act(s, OWNER, { action: "set", ...SEAT("ann2"), who: "123" }), /Pick someone from the list\./);
  // one show: 2.5 hours, Bo producing that night only, announcer 2 opened for a sub
  s.sent.length = 0;
  const r = await act(s, OWNER, { action: "show_edit", show: String(first), length: "2.5", n_producer: BO.id, n_ann2: "open" });
  assert.match(r, /Saved: 2\.5 hr; Producer given to Bo Both; Announcer 2 opened for a sub\. It's posted in the crew channel\./);
  assert.equal(s.sent.filter(p => p.url.startsWith(HOOK)).length, 1);
  let page = plain((await s.page("/broadcast")).html);
  assert.match(page, /First Oval 2\.5 hr Bo Both sub Ann Announcer Open Ann Announcer is out/);
  assert.match(page, /Second Oval 1\.5 hr Pat Producer Ann Announcer Ann Announcer/);
  // back to the usual, and a length that isn't one of the four is refused
  assert.match(await act(s, OWNER, { action: "show_edit", show: String(first), length: "", n_producer: "reset" }), /Saved: the usual length; Producer follows the season seat again\./);
  assert.match(await act(s, OWNER, { action: "show_edit", show: String(first), length: "3" }), /A show is 1, 1\.5, 2 or 2\.5 hours\./);
  // not broadcast that night: it's off the crew's lists
  await act(s, OWNER, { action: "show_edit", show: String(first), length: "", off: "on" });
  page = plain((await (await as(s, PAT)).page("/broadcast")).html);
  assert.match(page, /First Oval Not broadcast/);
  assert.doesNotMatch(page.split("Season seats")[0], /First Oval/);                // not under Needs a sub or Your shows
  // a broadcaster can't do the owner's things
  assert.match(await act(s, PAT, { action: "set", ...SEAT("ann1"), who: PAT.id }), /Only the site owner can do that\./);
  assert.match(await act(s, PAT, { action: "show_edit", show: String(first), length: "1" }), /Only the site owner can do that\./);
});

test("giving up a season seat frees it from the next race on; races already run keep who worked them", async () => {
  const s = await setup();
  await act(s, PAT, { action: "take", ...SEAT("producer") });
  // the race a week ago is on the schedule in this season: it keeps Pat when the seat changes hands
  assert.match(await act(s, PAT, { action: "giveup", ...SEAT("producer") }), /Done: you've given up the Producer seat for Test Cup, Test Cup Season 1\./);
  assert.deepEqual(seats(s), []);
  assert.deepEqual(nights(s), ["Done Oval producer: Pat Producer"]);
  await act(s, BO, { action: "take", ...SEAT("producer") });
  assert.deepEqual(nights(s), ["Done Oval producer: Pat Producer"]);
  assert.match(plain((await s.page("/broadcast")).html), /First Oval 1\.5 hr Bo Both/);
  assert.match(await act(s, PAT, { action: "giveup", ...SEAT("producer") }), /That isn't your seat\./);
});

test("the upcoming season has its own seats, and they move to the new iRacing season with its first race", async () => {
  const s = await setup();
  await as(s, OWNER);
  await s.post("/test-cup/rules", { action: "season_add", name: "2027 Season 1" });
  await s.post("/test-cup/schedule?season=-4242", { bulk: `${day(40)}, 8:00 PM, Opener Oval\n${day(47)}, 8:00 PM, Next Oval` });
  await act(s, PAT, { action: "take", ...SEAT("producer") });
  await act(s, BO, { action: "take", ...SEAT("producer", -4242) });
  assert.deepEqual(seats(s), ["-4242 producer: Bo Both", "500 producer: Pat Producer"]);
  const page = plain((await s.page("/broadcast")).html);
  assert.match(page, /2027 Season 1 \(upcoming\)/);
  assert.match(page, /Third Oval 1\.5 hr Pat Producer/);
  assert.match(page, /Opener Oval 1\.5 hr Bo Both/);
  // the opener's iRacing file: the season takes iRacing's id and name, and Bo's seat goes with it
  await s.addRace({ sub: 2000, date: new Date(Date.now() + 40 * 864e5).toISOString(), season: 501, seasonName: "Test Cup Season 2", track: "Opener Oval" });
  assert.deepEqual(seats(s), ["500 producer: Pat Producer", "501 producer: Bo Both"]);
});

test("set-up and Edit series: the announcer role, the crew channel, which series are broadcast and how long", async () => {
  const s = await setup();
  await as(s, OWNER);
  const page = (await s.page("/broadcast")).html;
  assert.match(page, /name="announcer_role" value="800002"/);
  assert.doesNotMatch(page, /abcdefghijklmnopqrstuvwxyz/);                         // the webhook is never shown back
  assert.match(plain(page), /A webhook is saved\./);
  assert.match(await act(s, OWNER, { action: "setup", announcer_role: "not a role", bc_hook: "" }), /should be a role ID \(numbers only\)/);
  assert.match(await act(s, OWNER, { action: "setup", announcer_role: AN, bc_hook: "https://example.com/hook" }), /That isn't a Discord webhook link/);
  assert.match(await act(s, OWNER, { action: "setup", announcer_role: AN, bc_hook: "", hook_off: "on" }), /Saved: crew channel webhook removed\./);
  // Edit series: the tick and the usual length
  const edit = (await s.page("/test-cup/edit")).html;
  assert.match(edit, /name="broadcast" checked/);
  assert.match(edit, /<option value="1.5" selected>1.5 hr<\/option>/);
  await s.post("/test-cup/edit", { short_name: "Test Cup", slug: "test-cup", teams_form: "1", broadcast: "on", show_len: "2" });
  assert.match(plain((await s.page("/broadcast")).html), /First Oval 2 hr/);
  await s.post("/test-cup/edit", { short_name: "Test Cup", slug: "test-cup", teams_form: "1", show_len: "2" });
  assert.match(plain((await s.page("/broadcast")).html), /No series is marked as broadcast yet\./);
  assert.match(plain((await s.page("/history")).html), /No longer marked as broadcast/);
});

test("the seat lists come from Discord's member list, so they have people who haven't used the site since the role was saved", async () => {
  // Live, Dec 22, 2026: right after the announcer role was saved the lists had no announcers, because the site only
  // learns a person's roles when they use the site.
  const s = await setup();
  const real = globalThis.fetch;
  let asked = 0, members = [{ user: { id: "900000050", username: "newvoice" }, nick: "New Voice", roles: [AN] }, { user: { id: "900000051", username: "desk" }, nick: "Desk Hand", roles: [PR] },
    { user: { id: "900000052", username: "fan" }, nick: "Just A Fan", roles: [] }, { user: { id: "900000053", username: "bot", bot: true }, roles: [AN] }];
  globalThis.fetch = async (u, init = {}) => {
    if (((init.headers && init.headers.authorization) || "").startsWith("Bot ") && String(u).includes("/guilds/g/members?")) { asked++; return new Response(JSON.stringify(members), { headers: { "content-type": "application/json" } }); }
    return real(u, init);
  };
  s.env.DISCORD_BOT_TOKEN = "good-token";
  await as(s, OWNER);
  const html = (await s.page("/broadcast")).html;
  assert.match(plain(html), /The lists have everyone in the GLR Discord with the GLR Producer or GLR Announcer role \(2\), read from Discord 0 min ago\./);
  assert.match(html, /<option value="900000050">New Voice<\/option>/);            // never signed in, and still listed for the announcer seats
  assert.match(html, /<option value="900000051">Desk Hand<\/option>/);
  assert.doesNotMatch(html, /Just A Fan|900000053/);
  // someone who has never signed in can be given a seat
  assert.match(await act(s, OWNER, { action: "set", ...SEAT("ann1"), who: "900000050" }), /Saved: New Voice has the Announcer 1 seat/);
  assert.match(await act(s, OWNER, { action: "set", ...SEAT("ann2"), who: "900000052" }), /Pick someone from the list\./);       // not crew
  // Discord is asked once, not on every page
  await s.page("/broadcast"); await s.page("/broadcast");
  assert.equal(asked, 1);
  // if Discord can't be asked, the lists fall back to people the site has seen, and the page says so
  s.DB.raw.prepare("DELETE FROM site_settings WHERE key = 'bc_people'").run();
  members = null;
  globalThis.fetch = async (u, init = {}) => ((init.headers && init.headers.authorization) || "").startsWith("Bot ") && String(u).includes("/guilds/g/members?") ? new Response("{}", { status: 403 }) : real(u, init);
  const back = (await s.page("/broadcast")).html;
  assert.match(plain(back), /Switch on Server Members Intent.*The lists only have people the site has seen sign in with a role\./);
  assert.match(back, /<option value="900000001">Pat Producer<\/option>/);
  assert.doesNotMatch(back, /<option value="900000050">/);
});

test("a finished season's seats aren't offered once the next season is added", async () => {
  // Sports Car, Dec 22, 2026: Season 4 was over (no races left on its schedule) and still showed three seats next to
  // the upcoming season's, where a seat taken would have put nobody on a show.
  const s = makeSite();
  s.env.OVERLORD_ID = "42";
  await s.addRace({ sub: 1000, date: ago(7), track: "Finale Oval" });
  for (const who of [PAT, ANN]) await s.signIn(who);
  await s.signIn(OWNER);
  await s.post("/settings", { theme: "glr", short: "GLR", producer_role: PR });
  await s.post("/broadcast", { action: "setup", announcer_role: AN, bc_hook: "" });
  await s.post("/test-cup/edit", { short_name: "Test Cup", slug: "test-cup", teams_form: "1", broadcast: "on", show_len: "1.5" });
  await s.post("/test-cup/schedule", { bulk: `${day(-7)}, 8:00 PM, Finale Oval` });
  await s.post("/broadcast", { action: "claim_open" });
  for (const who of [PAT, ANN]) await s.signIn(who);
  // one season, finished: it still has its seats (there's nowhere else to put a crew)
  await as(s, OWNER);
  assert.match(plain((await s.page("/broadcast")).html), /Test Cup Season 1 Producer Open/);
  // the next season is added: only it has seats now
  await s.post("/test-cup/rules", { action: "season_add", name: "2027 Season 1" });
  let page = plain((await s.page("/broadcast")).html);
  assert.match(page, /2027 Season 1 \(upcoming\) Producer Open/);
  assert.doesNotMatch(page, /Test Cup Season 1 Producer/);
  assert.match(await act(s, PAT, { action: "take", ...SEAT("producer", 500) }), /That season isn't open for seats\./);
  assert.match(await act(s, PAT, { action: "take", ...SEAT("producer", -4242) }), /Yours: Producer for Test Cup, 2027 Season 1\./);
  // a race still to come in the season being raced brings its seats back
  await as(s, OWNER);
  await s.post("/test-cup/schedule?season=500", { date: day(5), time: "20:00", track: "Extra Oval" });
  page = plain((await s.page("/broadcast")).html);
  assert.match(page, /Test Cup Season 1 Producer Open/);
  assert.match(page, /2027 Season 1 \(upcoming\) Producer Pat Producer/);
});

test("Set-up has Send a test post: one marked message to the crew channel, and a plain answer if Discord refuses", async () => {
  const s = await setup();
  await as(s, OWNER);
  assert.match((await s.page("/broadcast")).html, /value="hook_test"/);
  s.sent.length = 0;
  assert.match(await act(s, OWNER, { action: "hook_test" }), /Sent: a test post is in the crew channel\. Check Discord\./);
  const posts = s.sent.filter(p => p.url.startsWith(HOOK));
  assert.equal(posts.length, 1);
  const body = JSON.parse(posts[0].body);
  // it's laid out like a real open-seat post, for the first broadcast series and its next race, with a made-up announcer
  assert.equal(body.embeds[0].title, "TEST · Open seat: Announcer 1 · Test Cup");
  assert.match(body.embeds[0].description, /^\*\*This is a test\. No seat is actually open\.\*\*\n\n\*\*Test Cup · First Oval\*\*\n<t:\d+:F> \(<t:\d+:R>\) · 1\.5 hr show\nSample Announcer can't make it\.\n\n\[Open GLR HUB to take it\]\(https:\/\/glrhub\.app\/broadcast\)$/);
  assert.equal(body.embeds[0].footer.text, "GLR HUB · this is only a test");
  assert.equal(body.embeds[0].url, "https://glrhub.app/broadcast");
  assert.deepEqual(body.allowed_mentions, { parse: [] });                         // it pings nobody
  assert.doesNotMatch(posts[0].body, /\$|rate|pay/i);
  // nothing on the site changed
  assert.deepEqual(seats(s), []); assert.deepEqual(nights(s), []);
  // Discord says the webhook is gone
  const real = globalThis.fetch;
  globalThis.fetch = async (u, init) => String(u).startsWith(HOOK) ? new Response("{}", { status: 404 }) : real(u, init);
  assert.match(await act(s, OWNER, { action: "hook_test" }), /Discord doesn't know that webhook any more \(was it deleted\?\)\. Paste a new link in Set-up\./);
  globalThis.fetch = real;
  // with no race coming up it still posts, with a sample track
  s.DB.raw.prepare("DELETE FROM schedule WHERE starts_at > ?").run(new Date().toISOString());
  s.sent.length = 0;
  await act(s, OWNER, { action: "hook_test" });
  assert.match(JSON.parse(s.sent.filter(p => p.url.startsWith(HOOK))[0].body).embeds[0].description, /\*\*Test Cup · Sample Speedway\*\*\n<t:\d+:F>/);
  // only the site owner, and only with a webhook saved
  assert.match(await act(s, PAT, { action: "hook_test" }), /Only the site owner can do that\./);
  await act(s, OWNER, { action: "setup", announcer_role: AN, bc_hook: "", hook_off: "on" });
  assert.doesNotMatch((await s.page("/broadcast")).html, /value="hook_test"/);
  assert.match(await act(s, OWNER, { action: "hook_test" }), /Save a crew channel webhook first\./);
});

/* ---------- availability (Dec 26, 2026): asked each season, answered before taking a seat, seen by the whole crew ---------- */
const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const answers = (list, note = "") => ({ action: "avail_save", note, ...Object.fromEntries(DAYS.map((d, i) => [`d_${d}`, list[i]])) });
const ALL_YES = ["yes", "yes", "yes", "yes", "yes", "yes", "yes"];

test("availability: until it's asked for, nothing is held back and nobody sees a box", async () => {
  const s = await setup();
  await as(s, PAT);
  const page = plain((await s.page("/broadcast")).html);
  assert.doesNotMatch(page, /Your availability|Set your availability first|Ask for availability/);
  assert.match(await act(s, PAT, { action: "take", ...SEAT("producer") }), /Yours: Producer/);
  assert.match(await act(s, PAT, answers(ALL_YES)), /Availability hasn't been asked for yet\./);
  await as(s, ADMIN);
  assert.match(plain((await s.page("/broadcast")).html), /Ask for availability/);
});

test("availability: an Admin asks, it's posted in the crew channel, and a seat waits until the broadcaster answers", async () => {
  const s = await setup();
  assert.match(await act(s, PAT, { action: "avail_ask", name: "Spring 2027" }), /Only Admins can do that\./);
  assert.match(await act(s, ADMIN, { action: "avail_ask", name: "" }), /Give it a name first/);
  s.sent.length = 0;
  assert.match(await act(s, ADMIN, { action: "avail_ask", name: "Spring 2027" }), /Done: availability for Spring 2027 is open\. Nobody can take a seat until they've answered\. It's posted in the crew channel\./);
  const posts = s.sent.filter(p => p.url.startsWith(HOOK));
  assert.equal(posts.length, 1);
  assert.match(JSON.stringify(posts[0].body), /Availability for Spring 2027 is open/);
  assert.match(JSON.stringify(posts[0].body), /\/broadcast/);

  await as(s, PAT);
  let page = plain((await s.page("/broadcast")).html);
  assert.match(page, /Your availability · Spring 2027 not answered yet/);
  assert.match(page, /Set your availability first/);
  assert.doesNotMatch(page, /Take this seat/);
  assert.match(await act(s, PAT, { action: "take", ...SEAT("producer") }), /Set your availability first: it's at the top of the Broadcast page\./);
  assert.deepEqual(seats(s), []);

  // all seven nights are needed
  assert.match(await act(s, PAT, answers(["yes", "no", "flex", "yes", "", "no", "no"])), /Pick Yes, Flex or No for every night\. Friday is missing\./);
  assert.match(await act(s, PAT, answers(["yes", "no", "flex", "yes", "no", "no", "no"], "A phone call away")), /Saved: your availability for Spring 2027\. You can change it any time\./);
  page = plain((await s.page("/broadcast")).html);
  assert.match(page, /Take this seat/);
  assert.doesNotMatch(page, /Set your availability first/);
  // once answered, anything can be taken, whatever the answer was
  assert.match(await act(s, PAT, { action: "take", ...SEAT("producer") }), /Yours: Producer/);
  // a driver without a crew role can't answer
  assert.match(await act(s, ADMIN, answers(ALL_YES)), /Availability is for people with the GLR Producer or GLR Announcer role/);
});

test("availability: covering a night waits for an answer too", async () => {
  const s = await setup();
  await act(s, ANN, { action: "take", ...SEAT("ann1") });
  await act(s, ANN, { action: "miss", show: String(showId(s, "First Oval")), seat: "ann1" });
  await act(s, ADMIN, { action: "avail_ask", name: "Spring 2027" });
  assert.match(plain((await (await as(s, AL)).page("/broadcast")).html), /Set your availability first/);
  assert.match(await act(s, AL, { action: "cover", show: String(showId(s, "First Oval")), seat: "ann1" }), /Set your availability first/);
  await act(s, AL, answers(ALL_YES));
  assert.match(await act(s, AL, { action: "cover", show: String(showId(s, "First Oval")), seat: "ann1" }), /Yours: you're covering Announcer 1/);
});

test("availability: the whole crew sees the grid, with Booked nights, notes and who hasn't answered; Admins change anyone's", async () => {
  const s = await setup();
  await s.signIn(OWNER);
  await s.post("/test-cup/edit", { short_name: "Test Cup", slug: "test-cup", teams_form: "1", broadcast: "on", show_len: "1.5", race_day: "Tuesday" });
  await act(s, ADMIN, { action: "avail_ask", name: "Spring 2027" });
  await act(s, PAT, answers(["yes", "no", "flex", "yes", "no", "no", "no"], "A phone call away"));
  await act(s, PAT, { action: "take", ...SEAT("producer") });
  await as(s, ANN);
  const html = (await s.page("/broadcast")).html, page = plain(html);
  assert.match(page, /Availability · Spring 2027/);
  assert.match(page, /Pat Producer Producer Yes Booked Flex Yes No No No A phone call away/);   // Tuesday: Test Cup races that night
  assert.match(html, /title="Test Cup · answered No"/);
  assert.match(page, /Bo Both Announcer \+ Producer/);
  assert.match(page, /Not answered yet \(3\): Al Announcer, Ann Announcer, Bo Both/);
  assert.doesNotMatch(page, /Ask for availability/);
  assert.doesNotMatch(html, /avail_set/);
  // an Admin fills in Bo's
  assert.match(await act(s, ANN, { ...answers(ALL_YES), action: "avail_set", who: BO.id }), /Only Admins can do that\./);
  assert.match(await act(s, ADMIN, { ...answers(["flex", "flex", "flex", "flex", "flex", "flex", "flex"], "By phone"), action: "avail_set", who: BO.id }), /Saved: Bo Both's availability for Spring 2027\./);
  assert.match(plain((await (await as(s, BO)).page("/broadcast")).html), /Bo Both Announcer \+ Producer Flex Flex Flex Flex Flex Flex Flex By phone/);
  assert.match(await act(s, BO, { action: "take", ...SEAT("ann1") }), /Yours: Announcer 1/);
});

test("availability: asking again for a new season clears the answers; seats already taken stay", async () => {
  const s = await setup({ hook: false });
  await act(s, ADMIN, { action: "avail_ask", name: "Spring 2027" });
  await act(s, PAT, answers(ALL_YES));
  await act(s, PAT, { action: "take", ...SEAT("producer") });
  const again = await act(s, ADMIN, { action: "avail_ask", name: "Fall 2027" });
  assert.match(again, /Done: availability for Fall 2027 is open\. Nobody can take a seat until they've answered\./);
  assert.doesNotMatch(again, /answered\. It's posted/);                                // no webhook saved
  assert.equal(s.sent.filter(p => /discord\.com\/api\/webhooks/.test(p.url)).length, 0);
  assert.equal(s.DB.raw.prepare("SELECT COUNT(*) n FROM bc_avail").get().n, 0);
  assert.deepEqual(seats(s), ["500 producer: Pat Producer"]);
  const page = plain((await (await as(s, PAT)).page("/broadcast")).html);
  assert.match(page, /Your availability · Fall 2027 not answered yet/);
  assert.match(page, /Give it up/);                                                   // still Pat's seat
  await as(s, OWNER);
  assert.match(plain((await s.page("/history")).html), /Broadcast availability asked for Fall 2027: earlier answers cleared/);
});
