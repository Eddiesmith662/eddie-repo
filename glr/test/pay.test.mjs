// Broadcast crew pay (Dec 22, 2026), part 2: the site owner's page that replaces the month tabs, Pay Rates,
// Adjustments, Payments and Year to Date sheets of the producer's broadcast workbook. Made-up people; the rates and
// show lengths are ones the workbook uses, so the sums can be checked against it (a $30 producer on a 1.5 hour show
// is $45; a $15 announcer on two 1.5 hour shows and one 2.5 hour show is $82.50).
import { test } from "node:test";
import assert from "node:assert/strict";
import { makeSite, text, ADMIN_ROLE } from "./helpers.mjs";
import { monthPay, yearPay, currentMonth, monthOf, PAY_START } from "../src/pay.js";

const plain = h => text(h).replace(/&#39;/g, "'").replace(/&amp;/g, "&").replace(/&quot;/g, '"');
const PR = "800001", AN = "800002";
const OWNER = { id: "42", roles: [], nick: "The Owner" }, ADMIN = { id: "1", roles: [ADMIN_ROLE], nick: "Test Admin" };
const PAT = { id: "900000001", roles: [PR], nick: "Pat Producer" }, ANN = { id: "900000002", roles: [AN], nick: "Ann Announcer" }, BO = { id: "900000003", roles: [PR, AN], nick: "Bo Both" },
  AL = { id: "900000004", roles: [AN], nick: "Al Announcer" };
const M = "2027-01", P = `/pay?m=${M}`;
const SEAT = seat => ({ series: "4242", season: "500", seat });
const showId = (s, track) => s.DB.raw.prepare("SELECT id FROM schedule WHERE track = ?").get(track).id;
const row = (m, name) => m.rows.find(r => r.name === name);

// Test Cup, broadcast, 1.5 hour shows. January 2027: four shows (Jan 5, 12, 19, 26). February: one. Pat produces, Ann and
// Al announce. Rates from Jan 1: Pat $30 producer; Ann $15 and Al $10 announcer; Bo $30 producer / $20 announcer.
async function setup({ rates = true } = {}) {
  const s = makeSite();
  s.env.OVERLORD_ID = "42";
  await s.addRace({ sub: 1000, date: "2026-12-16T01:00:00Z", track: "Done Oval" });
  for (const who of [PAT, ANN, BO, AL, ADMIN]) await s.signIn(who);
  await s.signIn(OWNER);
  await s.post("/settings", { theme: "glr", short: "GLR", producer_role: PR });
  await s.post("/broadcast", { action: "setup", announcer_role: AN, bc_hook: "" });
  for (const who of [PAT, ANN, BO, AL]) await s.signIn(who);
  await s.signIn(OWNER);
  await s.post("/test-cup/edit", { short_name: "Test Cup", slug: "test-cup", teams_form: "1", broadcast: "on", show_len: "1.5" });
  await s.post("/test-cup/schedule", { bulk: "2027-01-05, 8:00 PM, One Oval\n2027-01-12, 8:00 PM, Two Oval\n2027-01-19, 8:00 PM, Three Oval\n2027-01-26, 8:00 PM, Four Oval\n2027-02-02, 8:00 PM, Feb Oval" });
  for (const [seat, who] of [["producer", PAT], ["ann1", ANN], ["ann2", AL]]) await s.post("/broadcast", { action: "set", ...SEAT(seat), who: who.id });
  if (rates) for (const [who, p, a] of [[PAT, 30, 0], [ANN, 0, 15], [AL, 0, 10], [BO, 30, 20]]) await s.post(P, { action: "rate_add", who: who.id, start: "2027-01-01", producer: String(p), announcer: String(a), note: "Starting rate" });
  return s;
}
const post = async (s, fields, path = P) => plain((await s.post(path, fields)).html);

test("only the site owner has Pay: no page, menu link, download or History line for anyone else", async () => {
  const s = await setup();
  assert.match((await s.page("/")).html, /<a href="\/pay">Pay<\/a>/);
  assert.match(plain((await s.page(P)).html), /Pay Broadcast crew pay\. Only you see this page/);
  await s.post(P, { action: "paid_add", who: PAT.id, amount: "45", paid_on: "2027-02-01", note: "test" });
  for (const who of [ADMIN, PAT, BO]) {
    await s.signIn(who);
    assert.doesNotMatch((await s.page("/")).html, /href="\/pay"/, who.nick);
    for (const path of [P, "/pay", "/pay.csv?year=2027"]) { const r = await s.page(path); assert.match(plain(r.html), /Check the link/, `${who.nick} ${path}`); assert.doesNotMatch(r.html, /\$\d/, `${who.nick} ${path}`); }
    await s.post(P, { action: "rate_add", who: PAT.id, start: "2027-01-01", producer: "99", announcer: "99" });
  }
  assert.equal(s.DB.raw.prepare("SELECT COUNT(*) AS n FROM pay_rates WHERE producer = 99").get().n, 0);
  // an Admin's History has the crew changes but nothing about pay; the owner's has both
  await s.signIn(ADMIN);
  assert.doesNotMatch(plain((await s.page("/history")).html), /Pay rate|Payment recorded|\$30\.00/);
  await s.signIn(OWNER);
  assert.match(plain((await s.page("/history")).html), /Pay rate for Pat Producer from 2027-01-01: producer \$30\.00\/hr, announcer \$0\.00\/hr/);
  // signed out: sent to sign in
  s.cookie = "";
  assert.equal((await s.page("/pay")).status, 302);
});

test("a month is worked out from the schedule straight away: each seat pays its rate x the show's length", async () => {
  const s = await setup();
  const m = await monthPay(s.DB, M);
  assert.equal(m.shows.length, 4);
  // four 1.5 hour shows: Pat 4 x $45, Ann 4 x $22.50, Al 4 x $15
  assert.deepEqual([row(m, "Pat Producer").pShifts, row(m, "Pat Producer").pHours, row(m, "Pat Producer").showPay], [4, 6, 180]);
  assert.deepEqual([row(m, "Ann Announcer").aShifts, row(m, "Ann Announcer").aHours, row(m, "Ann Announcer").showPay], [4, 6, 90]);
  assert.equal(row(m, "Al Announcer").showPay, 60);
  assert.equal(m.total, 330);
  assert.equal(m.balance, 330);
  const page = plain((await s.page(P)).html);
  assert.match(page, /January 2027/);
  assert.match(page, /\$330\.00 Month total · Under target by \$1,470\.00/);
  assert.match(page, /Pat Producer 4 6 \$180\.00 \$180\.00 \$180\.00/);
  assert.match(page, /2027-01-05 · Test Cup · One Oval · Producer · 1\.5 hr × \$30\.00 = \$45\.00/);
  // the workbook's own sum: a $15 announcer on two 1.5 hour shows and one 2.5 hour show is $82.50
  await s.post(P, { action: "show_edit", show: String(showId(s, "Four Oval")), length: "2.5" });
  await s.post(P, { action: "show_edit", show: String(showId(s, "Three Oval")), length: "", off: "on" });
  const n = await monthPay(s.DB, M);
  assert.deepEqual([row(n, "Ann Announcer").aShifts, row(n, "Ann Announcer").aHours, row(n, "Ann Announcer").showPay], [3, 5.5, 82.5]);
  assert.equal(row(n, "Pat Producer").showPay, 45 + 45 + 75);                    // the night not broadcast pays nobody
  // February is its own month
  assert.equal((await monthPay(s.DB, "2027-02")).total, 45 + 22.5 + 15);
});

test("subs, open seats, one person in two seats", async () => {
  const s = await setup();
  const one = String(showId(s, "One Oval")), two = String(showId(s, "Two Oval")), three = String(showId(s, "Three Oval"));
  await s.post(P, { action: "show_edit", show: one, length: "", n_producer: BO.id });        // Bo subs for Pat: Bo is paid, Pat isn't
  await s.post(P, { action: "show_edit", show: two, length: "", n_ann2: "open" });            // nobody in Announcer 2: nobody is paid for it
  await s.post(P, { action: "show_edit", show: three, length: "", n_producer: BO.id, n_ann1: BO.id, n_ann2: BO.id });   // Bo alone: paid for all three seats
  const m = await monthPay(s.DB, M);
  assert.equal(row(m, "Pat Producer").showPay, 2 * 45);
  assert.equal(row(m, "Al Announcer").showPay, 2 * 15);
  assert.equal(row(m, "Ann Announcer").showPay, 3 * 22.5);
  assert.deepEqual([row(m, "Bo Both").pShifts, row(m, "Bo Both").aShifts, row(m, "Bo Both").showPay], [2, 2, 45 + 45 + 30 + 30]);
  assert.match(plain((await s.page(P)).html), /2027-01-05 · Test Cup · One Oval · Producer \(sub\) · 1\.5 hr × \$30\.00 = \$45\.00/);
});

test("a raise is a new line with its start date; someone with no rate is flagged and pays $0", async () => {
  const s = await setup();
  await post(s, { action: "rate_add", who: PAT.id, start: "2027-01-15", producer: "40", announcer: "0", note: "Raise" });
  let m = await monthPay(s.DB, M);
  assert.equal(row(m, "Pat Producer").showPay, 2 * 45 + 2 * 60);                 // Jan 5 and 12 at $30, Jan 19 and 26 at $40
  // Bo covers a night as announcer at $20; a rate that starts later doesn't reach back
  const t = await setup({ rates: false });
  assert.match(await post(t, { action: "rate_add", who: PAT.id, start: "2027-01-10", producer: "30", announcer: "0" }), /Added: Pat Producer, from 2027-01-10/);
  m = await monthPay(t.DB, M);
  assert.equal(row(m, "Pat Producer").showPay, 3 * 45);                          // Jan 5 is before the rate starts
  assert.equal(row(m, "Pat Producer").noRate, true);
  assert.equal(row(m, "Ann Announcer").noRate, true);
  assert.match(plain((await t.page(P)).html), /Ann Announcer no rate 4 6 \$0\.00/);
  // what the form refuses
  assert.match(await post(t, { action: "rate_add", who: "", start: "2027-01-01", producer: "1", announcer: "1" }), /Pick a person\./);
  assert.match(await post(t, { action: "rate_add", who: PAT.id, start: "", producer: "1", announcer: "1" }), /Enter the date the rate starts\./);
  assert.match(await post(t, { action: "rate_add", who: PAT.id, start: "2027-01-01", producer: "", announcer: "1" }), /Enter both hourly rates/);
  assert.match(await post(t, { action: "rate_add", who: "12345", start: "2027-01-01", producer: "1", announcer: "1" }), /Pick someone from the list\./);
  // removing a line puts shows back on the line before it
  const id = s.DB.raw.prepare("SELECT id FROM pay_rates WHERE note = 'Raise'").get().id;
  assert.match(await post(s, { action: "rate_remove", id: String(id) }), /Removed Pat Producer's rate line from 2027-01-15\./);
  assert.equal(row(await monthPay(s.DB, M), "Pat Producer").showPay, 180);
});

test("adjustments, payments and the balance due", async () => {
  const s = await setup();
  assert.match(await post(s, { action: "adjust_add", who: PAT.id, amount: "25", reason: "Covered set-up" }), /Added: \$25\.00 for Pat Producer in January 2027\./);
  await post(s, { action: "adjust_add", who: ANN.id, amount: "-10", reason: "Late" });
  assert.match(await post(s, { action: "paid_add", who: PAT.id, amount: "205", paid_on: "2027-02-01", note: "PayPal" }), /Recorded: \$205\.00 paid to Pat Producer for January 2027\./);
  await post(s, { action: "paid_add", who: ANN.id, amount: "50", paid_on: "2027-02-01", note: "" });
  const m = await monthPay(s.DB, M);
  assert.deepEqual([row(m, "Pat Producer").adjust, row(m, "Pat Producer").total, row(m, "Pat Producer").paid, row(m, "Pat Producer").balance], [25, 205, 205, 0]);
  assert.deepEqual([row(m, "Ann Announcer").adjust, row(m, "Ann Announcer").total, row(m, "Ann Announcer").paid, row(m, "Ann Announcer").balance], [-10, 80, 50, 30]);
  assert.deepEqual([m.total, m.paid, m.balance], [345, 255, 90]);
  const page = plain((await s.page(P)).html);
  assert.match(page, /Pat Producer \$25\.00 Covered set-up Remove/);
  assert.match(page, /Ann Announcer -\$10\.00 Late Remove/);
  // someone with only a bonus that month still has a row
  await post(s, { action: "adjust_add", who: BO.id, amount: "40", reason: "Graphics work" });
  assert.equal(row(await monthPay(s.DB, M), "Bo Both").total, 40);
  // what the forms refuse, and removing a line
  assert.match(await post(s, { action: "adjust_add", who: PAT.id, amount: "0", reason: "x" }), /Enter the amount/);
  assert.match(await post(s, { action: "adjust_add", who: PAT.id, amount: "5", reason: "" }), /Say what it's for\./);
  assert.match(await post(s, { action: "paid_add", who: PAT.id, amount: "-5", paid_on: "2027-02-01" }), /Enter the amount you sent\./);
  const pid = s.DB.raw.prepare("SELECT id FROM pay_paid WHERE amount = 50").get().id;
  assert.match(await post(s, { action: "entry_remove", kind: "paid", id: String(pid) }), /Removed the \$50\.00 line for Ann Announcer\./);
  assert.equal(row(await monthPay(s.DB, M), "Ann Announcer").balance, 80);
});

test("closing a month freezes its show pay; adjustments and payments still go on it; reopening follows the lineup again", async () => {
  const s = await setup();
  assert.match(await post(s, { action: "close" }), /Closed January 2027 at \$330\.00\. Its show pay won't move now\./);
  // a raise back-dated into the month, and a sub: the closed month doesn't move
  await post(s, { action: "rate_add", who: PAT.id, start: "2027-01-01", producer: "50", announcer: "0", note: "Oops" });
  assert.match(await post(s, { action: "show_edit", show: String(showId(s, "One Oval")), length: "2.5" }), /January 2027 is closed\. Reopen it to change its shows\./);
  await s.post("/broadcast", { action: "set", ...SEAT("ann2"), who: "" });
  let m = await monthPay(s.DB, M);
  assert.equal(m.total, 330);
  assert.ok(m.closed && m.drift);
  const page = plain((await s.page(P)).html);
  assert.match(page, /This month is closed: its show pay is as it was on .*The lineup, lengths or rates have changed since/);
  assert.doesNotMatch((await s.page(P)).html, /value="show_edit"/);
  // payments and adjustments still land on it
  await post(s, { action: "paid_add", who: PAT.id, amount: "180", paid_on: "2027-02-01", note: "" });
  assert.equal(row(await monthPay(s.DB, M), "Pat Producer").balance, 0);
  assert.match(await post(s, { action: "close" }), /January 2027 is already closed\./);
  // reopened: it follows the rates and lineup as they are now (Pat at $50, Al's seat empty)
  assert.match(await post(s, { action: "reopen" }), /Reopened January 2027/);
  m = await monthPay(s.DB, M);
  assert.equal(row(m, "Pat Producer").showPay, 4 * 75);
  assert.equal(row(m, "Al Announcer"), undefined);
});

test("the year so far and its download; the budget; where Pay starts", async () => {
  const s = await setup();
  await post(s, { action: "paid_add", who: PAT.id, amount: "100", paid_on: "2027-02-01", note: "" });
  const y = await yearPay(s.DB, "2027", Date.parse("2027-02-10T12:00:00Z"));
  assert.deepEqual(y.months, ["2027-01", "2027-02"]);
  const pat = y.rows.find(r => r.name === "Pat Producer");
  assert.deepEqual([pat.byMonth["2027-01"], pat.byMonth["2027-02"], pat.earned, pat.paid, pat.unpaid], [180, 45, 225, 100, 125]);
  assert.match(plain((await s.page(P)).html), /2027 so far Name Jan/);
  const csv = await s.go("/pay.csv?year=2027");
  assert.match(csv.headers.get("content-disposition"), /glr-broadcast-pay-2027\.csv/);
  const body = await csv.text();
  assert.match(body, /^Name,January 2027,/);
  assert.match(body, /Pat Producer,180\.00,/);
  // the budget: defaults, then changed
  assert.match(plain((await s.page(P)).html), /\$1,800\.00 \/ \$2,000\.00 Budget: target \/ max/);
  assert.match(await post(s, { action: "budget", target: "300", max: "320" }), /Saved: target \$300\.00, max \$320\.00 a month\./);
  assert.match(plain((await s.page(P)).html), /\$330\.00 Month total · Over the max by \$10\.00/);
  assert.match(await post(s, { action: "budget", target: "300", max: "200" }), /The max can't be less than the target\./);
  // Pay starts with January 2027: an earlier month opens the first one
  assert.equal(PAY_START, "2027-01");
  assert.equal(currentMonth(Date.parse("2026-12-22T12:00:00Z")), "2027-01");
  assert.equal(currentMonth(Date.parse("2027-03-05T12:00:00Z")), "2027-03");
  assert.match(plain((await s.page("/pay?m=2026-11")).html), /(January|February|March|April|May|June|July|August|September|October|November|December) 20(2[7-9]|[3-9]\d)/);
  await assert.rejects(monthPay(s.DB, "2026-12"), /Pay on the site starts with January 2027\./);
  // months are Eastern: 11 PM on Jan 31 in New York is January, though it's February 1 in UTC
  assert.equal(monthOf("2027-02-01T04:00:00Z"), "2027-01");
  assert.equal(monthOf("2027-02-01T05:00:00Z"), "2027-02");
});
