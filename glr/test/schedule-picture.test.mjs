// Reading a season's schedule from its picture (Schedule tab, "Read a schedule picture"): who can, what goes to
// Claude, what comes back for the paste box, the limits. Made-up people and tracks; Claude's API is faked.
import { test } from "node:test";
import assert from "node:assert/strict";
import { makeSite, week, text, ADMIN_ROLE } from "./helpers.mjs";
import { racesToLines, nearestYear, pictureType, PICTURE_PER_DAY } from "../src/schedule-picture.js";

const OFFICIAL = "555555";
const ADMIN = { id: "1", roles: [ADMIN_ROLE], nick: "Test Admin" };
const director = { id: "70", roles: [OFFICIAL], nick: "Director Dee" };
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4, 5, 6, 7, 8]);
const race = (month, day, track, extra = {}) => ({ month, day, year: 0, time: "20:00", track, layout: "", length: "", notes: "", ...extra });

async function setup({ key = true } = {}) {
  const s = makeSite();
  if (key) s.env.ANTHROPIC_API_KEY = "sk-test";
  await s.addRace({ sub: 1000, date: week(0) });
  await s.signIn(ADMIN);
  await s.post("/settings", { theme: "glr", short: "GLR", official_role: OFFICIAL });
  await s.signIn(director); await s.signIn(ADMIN);
  const sid = s.DB.raw.prepare("SELECT id FROM series LIMIT 1").get().id;
  await s.post("/accounts", { action: "direct", id: "70", series: String(sid) });
  // fake Claude: answers with s.races, and keeps the requests
  s.claude = []; s.claudeStatus = 200; s.races = [race(11, 15, "Test Oval"), race(11, 22, "Other Oval")];
  const inner = globalThis.fetch;
  globalThis.fetch = async (u, init) => {
    if (String(u) === "https://api.anthropic.com/v1/messages") {
      s.claude.push({ headers: init.headers, req: JSON.parse(init.body) });
      if (s.claudeStatus !== 200) return new Response(JSON.stringify({ type: "error", error: { message: "nope" } }), { status: s.claudeStatus });
      return new Response(JSON.stringify({ stop_reason: s.stop || "end_turn", content: [{ type: "thinking", thinking: "" }, { type: "text", text: JSON.stringify({ races: s.races }) }] }));
    }
    return inner(u, init);
  };
  return s;
}
const send = async (s, bytes = PNG, path = "/test-cup/schedule/picture") => {
  const fd = new FormData(); fd.append("file", new Blob([bytes]), "schedule.png");
  const r = await s.go(path, { method: "POST", body: fd, headers: { origin: "https://glrhub.app" } });
  return { status: r.status, body: await r.json() };
};

test("a director's schedule picture goes to Claude and comes back as lines for the paste box; nothing is added", async () => {
  const s = await setup();
  await s.signIn(director);
  const page = (await s.page("/test-cup/schedule")).html;
  assert.match(text(page), /Read a schedule picture/);
  assert.match(page, /fetch\('\/test-cup\/schedule\/picture'/);
  assert.match(page, /\+'\\n':''\)\+j\.lines/);                          // the page's script joins lines with a real line break
  const y = nearestYear(11, 15);
  const r = await send(s);
  assert.equal(r.status, 200);
  assert.deepEqual(r.body, { ok: true, races: 2, lines: `${y}-11-15, 8:00 PM, Test Oval\n${y}-11-22, 8:00 PM, Other Oval` });
  // what Claude was sent: the key, the picture as it is, and the shape the answer must have
  assert.equal(s.claude.length, 1);
  const { headers, req } = s.claude[0];
  assert.equal(headers["x-api-key"], "sk-test");
  assert.equal(req.model, "claude-haiku-5-5");
  assert.deepEqual(req.messages[0].content[0], { type: "image", source: { type: "base64", media_type: "image/png", data: Buffer.from(PNG).toString("base64") } });
  assert.equal(req.messages[0].content[1].type, "text");
  assert.equal(req.output_config.format.type, "json_schema");
  assert.equal(req.output_config.format.schema.additionalProperties, false);
  // reading adds nothing: the director presses "Add these races" with the lines
  assert.equal((await s.json("/api/series/test-cup/schedule")).races.length, 0);
  assert.equal((await s.post("/test-cup/schedule", { bulk: r.body.lines })).status, 303);
  assert.deepEqual((await s.json("/api/series/test-cup/schedule")).races.map(x => x.track), ["Test Oval", "Other Oval"]);
});

test("the model can be changed with SCHEDULE_MODEL", async () => {
  const s = await setup();
  s.env.SCHEDULE_MODEL = "claude-sonnet-5-5";
  await send(s);
  assert.equal(s.claude[0].req.model, "claude-sonnet-5-5");
});

test("only the series' directors and admins can read a picture, and only with the key set", async () => {
  const s = await setup();
  await s.signIn({ id: "72", roles: [], nick: "Racer Ray" });
  assert.doesNotMatch((await s.page("/test-cup/schedule")).html, /Read a schedule picture|schedule\/picture/);
  assert.equal((await send(s)).status, 403);
  await s.signIn({ id: "73", roles: [OFFICIAL], nick: "Other Director" });        // a director, but not of this series
  assert.equal((await send(s)).status, 403);
  s.cookie = "";
  assert.equal((await send(s)).status, 401);
  await s.signIn(ADMIN);
  assert.equal((await send(s, PNG, "/no-such-series/schedule/picture")).status, 404);
  assert.equal((await s.go("/test-cup/schedule/picture")).status, 405);
  const fd = new FormData(); fd.append("file", new Blob([PNG]), "schedule.png");
  assert.equal((await s.go("/test-cup/schedule/picture", { method: "POST", body: fd, headers: { origin: "https://elsewhere.example" } })).status, 403);
  assert.equal(s.claude.length, 0);
  // no key: no button, and a plain message
  const n = await setup({ key: false });
  assert.doesNotMatch((await n.page("/test-cup/schedule")).html, /Read a schedule picture/);
  const r = await send(n);
  assert.equal(r.status, 503);
  assert.match(r.body.error, /Type the races in/);
  assert.equal(n.claude.length, 0);
});

test("a file that isn't a picture, or is too big, never reaches Claude", async () => {
  const s = await setup();
  const notPic = await send(s, new TextEncoder().encode("date,track\n11/15,Test Oval\nmore text here"));
  assert.equal(notPic.status, 400);
  assert.match(notPic.body.error, /PNG or JPG/);
  const big = new Uint8Array(5e6 + 1); big.set(PNG);
  const tooBig = await send(s, big);
  assert.equal(tooBig.status, 400);
  assert.match(tooBig.body.error, /too big/);
  assert.equal(s.claude.length, 0);
  assert.equal(pictureType(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0])), "image/jpeg");
  assert.equal(pictureType(new TextEncoder().encode("RIFF1234WEBPVP8 ")), "image/webp");
  assert.equal(pictureType(new Uint8Array(0)), "");
});

test("when the picture can't be read, the director gets a plain message", async () => {
  const s = await setup();
  s.races = [];
  let r = await send(s);
  assert.equal(r.status, 502);
  assert.match(r.body.error, /No races could be read/);
  s.races = [race(11, 15, "Test Oval")]; s.stop = "refusal";
  assert.match((await send(s)).body.error, /No races could be read/);
  s.stop = ""; s.claudeStatus = 529;
  r = await send(s);
  assert.equal(r.status, 502);
  assert.match(r.body.error, /busy right now/);
  s.claudeStatus = 401;                                                   // the key ran out or was replaced
  assert.match((await send(s)).body.error, /isn't working right now.*tell an Admin/);
});

test(`${PICTURE_PER_DAY} pictures per person per day, failed ones included`, async () => {
  const s = await setup();
  s.claudeStatus = 500;
  assert.equal((await send(s)).status, 502);
  s.claudeStatus = 200;
  for (let i = 1; i < PICTURE_PER_DAY; i++) assert.equal((await send(s)).status, 200, `picture ${i + 1}`);
  const over = await send(s);
  assert.equal(over.status, 429);
  assert.match(over.body.error, new RegExp(`today's ${PICTURE_PER_DAY} pictures`));
  assert.equal(s.claude.length, PICTURE_PER_DAY);
  await s.signIn(director);                                               // someone else still has theirs
  assert.equal((await send(s)).status, 200);
});

test("what Claude read becomes paste-box lines: nearest year, Eastern time, layout, length and notes", () => {
  const now = Date.UTC(2026, 11, 6);                                      // Dec 6, 2026
  assert.equal(nearestYear(8, 30, now), 2026);                            // last August, not next
  assert.equal(nearestYear(1, 10, now), 2027);                            // next January, not last
  assert.deepEqual(racesToLines([
    race(1, 10, "Winter Oval", { time: "" }),                             // no time on the picture: 8:00 PM
    race(8, 30, "SUMMER, Speedway", { time: "19:30", layout: "Road Course", length: "100 laps", notes: "Playoffs: Round of 12" }),
    race(12, 20, "Title Oval", { year: 2026, time: "00:15", notes: "Championship 4" }),
    race(13, 1, "Bad Month"), race(5, 5, "  "), null, "junk",              // not races: left out
  ], now), [
    "2026-08-30, 7:30 PM, SUMMER; Speedway - Road Course, 100 laps, Playoffs: Round of 12",
    "2026-12-20, 12:15 AM, Title Oval, Championship 4",
    "2027-01-10, 8:00 PM, Winter Oval",
  ]);
  assert.deepEqual(racesToLines(null, now), []);
  assert.equal(racesToLines([...Array(80)].map(() => race(3, 3, "Many Oval")), now).length, 60);
});

test("the Help chat knows the button", async () => {
  const { systemPrompt } = await import("../src/help.js");
  assert.match(systemPrompt({ admin: true, name: "Test Admin" }, []), /Read a schedule picture/);
});
