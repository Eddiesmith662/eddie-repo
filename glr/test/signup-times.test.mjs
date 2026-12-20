// The two times on the director's signups form are Eastern. TEST - ignore dry run, Dec 20, 2026: times typed in Central
// were taken as Eastern, so signups were open to everyone from the moment they were opened. The form now says what each
// time is in the viewer's own zone, asks before saving an open time that has passed, and the answer after saving says
// where signups stand.
import { test } from "node:test";
import assert from "node:assert/strict";
import { makeSite, week, text } from "./helpers.mjs";

const plain = h => text(h).replace(/&#39;/g, "'").replace(/&amp;/g, "&").replace(/&quot;/g, '"');
const d = n => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
async function setup() {
  const s = makeSite();
  await s.addRace({ sub: 1000, date: week(0) });
  await s.signIn();
  return s;
}
const open = (s, keep, opens) => s.post("/test-cup/signups", { action: "round", name: "2027 Season 1", keep_date: d(keep), keep_time: "12:00", open_date: d(opens), open_time: "12:00" });

test("the form says the times are Eastern on each box and carries the your-time line and the past-time question", async () => {
  const s = await setup();
  const html = (await s.page("/test-cup/signups")).html, page = plain(html);
  assert.match(page, /Keep-your-number week starts \(Eastern\)/);
  assert.match(page, /Opens to everyone \(Eastern\)/);
  assert.match(page, /Times are Eastern, whatever time zone you're in: the line under each box says what it is in your own time and how far away it is\./);
  assert.match(html, /id="tz-keep"/);
  assert.match(html, /id="tz-open"/);
  assert.match(html, /In your time: /);
  assert.match(html, /is already in the past/);
  assert.match(html, /there will be no keep-your-number week/);
  // the page's script is sound JavaScript, with its patterns intact
  const js = html.match(/<script>\(\(\)=>\{const f=document\.querySelector\('input\[name=keep_date\]'\)[\s\S]*?<\/script>/)[0].slice(8, -9);
  assert.doesNotThrow(() => new Function(js));
  assert.ok(js.includes("/^(\\d{4})-(\\d{2})-(\\d{2})$/"), "the date pattern lost its backslashes");
});

test("after saving, the answer says where signups stand", async () => {
  let s = await setup();
  assert.match(decodeURIComponent((await open(s, 2, 9)).location || "") + plain((await s.page("/test-cup/signups")).html), /2027 Season 1/);
  const said = async (keep, opens) => { const t = await setup(); const r = await open(t, keep, opens); return plain(r.html || "") + decodeURIComponent(r.location || ""); };
  assert.match(await said(2, 9), /Opened signups for 2027 Season 1\. Nobody can sign up until /);
  assert.match(await said(-1, 6), /Opened signups for 2027 Season 1\. Keep-your-number week is on; they open to everyone /);
  assert.match(await said(-3, -1), /Opened signups for 2027 Season 1\. They are open to everyone now: the open-to-everyone time has already passed \(times are Eastern\)\./);
  // the order is still checked
  assert.match(await said(5, 2), /Open signups to everyone after the keep-your-number window starts\./);
});
