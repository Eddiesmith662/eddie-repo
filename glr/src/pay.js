/*
 * Broadcast crew pay (Dec 22, 2026), part 2 of the broadcast work. The site owner's eyes only: no page, menu link or
 * History line about pay reaches anyone else, and broadcasters never see their own. It does what the month tabs and
 * the Pay Rates, Adjustments, Payments and Year to Date sheets of the "GLR Broadcast Schedule and Pay" workbook did,
 * reading who worked each show from the Broadcast page (broadcast.js).
 *
 * The workbook's rule, kept exactly: each seat pays the person in it their rate for that role on the show's date x the
 * show's length. Producing and announcing the same show pays both; one person in both announcer seats is paid twice.
 * An empty or open seat pays nobody, and a night marked "Not broadcast" pays nobody.
 *
 * Eddie's decisions (Dec 22, 2026):
 * - A month's pay is worked out for the whole month from the schedule straight away, not as each date passes. It only
 *   changes when someone subs or a night is marked not broadcast.
 * - Pay on the site starts with January 2027.
 * - No PayPal emails are stored. A payment has a free-text note.
 * - The monthly budget starts at $1,800 target and $2,000 max, and can be changed.
 *
 * Months are Eastern time: a show belongs to the month of its start date in New York.
 * A rate line starts on a date; a show uses the latest line on or before its date. A raise is a new line.
 * Closing a month freezes its show pay: later lineup, length or rate changes don't move it. Adjustments and payments
 * can still be added to a closed month (payments usually are).
 */
import { ensureSchema, getSetting, setSetting } from "./db.js";
import { allShows, SEATS } from "./broadcast.js";

export const PAY_START = "2027-01";
export const BUDGET = { target: 1800, max: 2000 };
const nowIso = () => new Date().toISOString();
const say = m => { throw new Error(m); };
const cents = n => Math.round(Number(n) * 100) / 100;

const ET = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" });
export const etDate = iso => ET.format(new Date(iso));                       // "2027-01-05" in New York
export const monthOf = iso => etDate(iso).slice(0, 7);
export const isMonth = m => /^\d{4}-(0[1-9]|1[0-2])$/.test(String(m || ""));
export const monthName = m => new Date(`${m}-15T12:00:00Z`).toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
export const nextMonth = (m, by = 1) => { const d = new Date(Date.UTC(+m.slice(0, 4), +m.slice(5, 7) - 1 + by, 1)); return d.toISOString().slice(0, 7); };
// the month Pay opens on: this month, or the first month of pay if that's still ahead
export const currentMonth = (now = Date.now()) => { const m = monthOf(new Date(now).toISOString()); return m < PAY_START ? PAY_START : m; };

export async function budget(db) {
  const t = Number(await getSetting(db, "pay_target")), x = Number(await getSetting(db, "pay_max"));
  return { target: t > 0 ? t : BUDGET.target, max: x > 0 ? x : BUDGET.max };
}
export async function setBudget(db, { target, max }) {
  const t = cents(target), x = cents(max);
  if (!(t > 0) || !(x > 0)) say("Enter both amounts, in dollars.");
  if (x < t) say("The max can't be less than the target.");
  await setSetting(db, "pay_target", String(t)); await setSetting(db, "pay_max", String(x));
  return { target: t, max: x };
}

/* ---------- rates ---------- */
export async function listRates(db) {
  await ensureSchema(db);
  return (await db.prepare(`SELECT * FROM pay_rates ORDER BY name COLLATE NOCASE, start_date DESC, id DESC`).all()).results;
}
export async function addRate(db, { id, name, start, producer, announcer, note }) {
  await ensureSchema(db);
  if (!id) say("Pick a person.");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(start || "")) || isNaN(Date.parse(start))) say("Enter the date the rate starts.");
  const p = Number(producer), a = Number(announcer);
  if (!(p >= 0) || !(a >= 0) || String(producer).trim() === "" || String(announcer).trim() === "") say("Enter both hourly rates in dollars. Use 0 for a role they aren't paid for.");
  if (p > 1000 || a > 1000) say("That hourly rate looks too high. Check it.");
  await db.prepare(`INSERT INTO pay_rates (discord_id, name, start_date, producer, announcer, note, at) VALUES (?, ?, ?, ?, ?, ?, ?)`)
    .bind(String(id), String(name || id).slice(0, 80), start, cents(p), cents(a), String(note || "").trim().slice(0, 120), nowIso()).run();
  return { name, start, producer: cents(p), announcer: cents(a) };
}
export async function removeRate(db, rateId) {
  const r = await db.prepare(`SELECT * FROM pay_rates WHERE id = ?`).bind(Number(rateId)).first();
  if (!r) say("That rate line is already gone.");
  await db.prepare(`DELETE FROM pay_rates WHERE id = ?`).bind(r.id).run();
  return r;
}
// the rate a person has for a role on a date: the latest line that starts on or before it
const rateOn = (rates, id, role, date) => { const r = rates.filter(x => x.discord_id === id && x.start_date <= date).sort((a, b) => b.start_date.localeCompare(a.start_date) || b.id - a.id)[0];
  return r ? { rate: Number(r[role]) || 0, known: true } : { rate: 0, known: false }; };

/* ---------- adjustments and payments ---------- */
export async function addAdjustment(db, { month, id, name, amount, reason }) {
  await ensureSchema(db);
  if (!isMonth(month)) say("Pick the month."); if (!id) say("Pick a person.");
  const a = cents(amount);
  if (!a || !isFinite(a)) say("Enter the amount: a bonus as a plain number, a deduction with a minus sign.");
  if (!String(reason || "").trim()) say("Say what it's for.");
  await db.prepare(`INSERT INTO pay_adjust (month, discord_id, name, amount, reason, at) VALUES (?, ?, ?, ?, ?, ?)`).bind(month, String(id), String(name || id).slice(0, 80), a, String(reason).trim().slice(0, 160), nowIso()).run();
  return { name, amount: a };
}
export async function addPayment(db, { month, id, name, amount, paidOn, note }) {
  await ensureSchema(db);
  if (!isMonth(month)) say("Pick the month."); if (!id) say("Pick a person.");
  const a = cents(amount);
  if (!(a > 0)) say("Enter the amount you sent.");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(paidOn || "")) || isNaN(Date.parse(paidOn))) say("Enter the date you paid.");
  await db.prepare(`INSERT INTO pay_paid (month, discord_id, name, amount, paid_on, note, at) VALUES (?, ?, ?, ?, ?, ?, ?)`).bind(month, String(id), String(name || id).slice(0, 80), a, paidOn, String(note || "").trim().slice(0, 160), nowIso()).run();
  return { name, amount: a };
}
export async function removeEntry(db, kind, id) {
  const table = kind === "adjust" ? "pay_adjust" : kind === "paid" ? "pay_paid" : say("Nothing to remove.");
  const r = await db.prepare(`SELECT * FROM ${table} WHERE id = ?`).bind(Number(id)).first();
  if (!r) say("That line is already gone.");
  await db.prepare(`DELETE FROM ${table} WHERE id = ?`).bind(r.id).run();
  return r;
}

/* ---------- a month ---------- */
/*
 * Show pay for a month, worked out now from the schedule, the crew and the rates:
 *   shows: [{ id, date, series, track, length, off, seats: [{ seat, label, id, name, open, sub, rate, pay, noRate }] }]
 *   people: Map(id -> { id, name, pShifts, pHours, aShifts, aHours, showPay, noRate, lines: [{ date, series, track, seat, hours, rate, pay }] })
 */
// read once what several months need: every broadcast show from the first month to the last, and the rates
export async function payData(db, firstMonth, lastMonth = firstMonth) {
  const from = Date.parse(`${firstMonth}-01T00:00:00Z`) - 864e5, to = Date.parse(`${nextMonth(lastMonth)}-01T00:00:00Z`) + 864e5;
  return { shows: (await allShows(db, { from, to })).shows, rates: await listRates(db) };
}
async function workOut(db, month, pre = null) {
  const { shows: every, rates } = pre || await payData(db, month), shows = [], people = new Map();
  for (const sh of every) {
    if (monthOf(sh.starts_at) !== month) continue;
    const date = etDate(sh.starts_at), row = { id: sh.id, date, starts_at: sh.starts_at, series: sh.sr.short_name, seriesId: sh.sr.id, track: sh.track, length: sh.length, ownLength: sh.ownLength, off: sh.off, usual: Number(sh.sr.show_len) || 1.5, seats: [] };
    for (const s of SEATS) {
      const c = sh.crew[s.key], seat = { seat: s.key, label: s.label, id: c && c.id ? c.id : null, name: c && c.id ? c.name : "", open: !!(c && c.open), outName: c && c.open ? c.outName : "", sub: !!(c && c.sub), rate: 0, pay: 0, noRate: false };
      if (seat.id && !sh.off) {
        const r = rateOn(rates, seat.id, s.role, date);
        seat.rate = r.rate; seat.pay = cents(r.rate * sh.length); seat.noRate = !r.known;
        const p = people.get(seat.id) || { id: seat.id, name: seat.name, pShifts: 0, pHours: 0, aShifts: 0, aHours: 0, showPay: 0, noRate: false, lines: [] };
        if (s.role === "producer") { p.pShifts++; p.pHours += sh.length; } else { p.aShifts++; p.aHours += sh.length; }
        p.showPay = cents(p.showPay + seat.pay); p.noRate = p.noRate || !r.known; p.name = seat.name || p.name;
        p.lines.push({ date, series: sh.sr.short_name, track: sh.track, seat: s.label, hours: sh.length, rate: r.rate, pay: seat.pay, sub: seat.sub });
        people.set(seat.id, p);
      }
      row.seats.push(seat);
    }
    shows.push(row);
  }
  return { shows, people };
}

/*
 * Everything the month page shows. A closed month's show pay comes from what was saved when it was closed.
 *   { month, closed: at | null, shows, rows: [{ id, name, pShifts, pHours, aShifts, aHours, showPay, adjust, total, paid, balance, noRate, lines }],
 *     total, paid, balance, adjustments: [...], payments: [...], budget, drift: closed and the live numbers differ }
 */
export async function monthPay(db, month, pre = null) {
  await ensureSchema(db);
  if (!isMonth(month) || month < PAY_START) say(`Pay on the site starts with ${monthName(PAY_START)}.`);
  const live = await workOut(db, month, pre), saved = await db.prepare(`SELECT * FROM pay_closed WHERE month = ?`).bind(month).first();
  let shows = live.shows, people = live.people, drift = false;
  if (saved) { const d = JSON.parse(saved.data); shows = d.shows; people = new Map(d.people.map(p => [p.id, p]));
    const sum = m => cents([...m.values()].reduce((a, p) => a + p.showPay, 0)); drift = sum(people) !== sum(live.people); }
  const adjustments = (await db.prepare(`SELECT * FROM pay_adjust WHERE month = ? ORDER BY id`).bind(month).all()).results, payments = (await db.prepare(`SELECT * FROM pay_paid WHERE month = ? ORDER BY paid_on, id`).bind(month).all()).results;
  for (const x of [...adjustments, ...payments]) if (!people.has(x.discord_id)) people.set(x.discord_id, { id: x.discord_id, name: x.name, pShifts: 0, pHours: 0, aShifts: 0, aHours: 0, showPay: 0, noRate: false, lines: [] });
  const rows = [...people.values()].map(p => { const adjust = cents(adjustments.filter(a => a.discord_id === p.id).reduce((s, a) => s + a.amount, 0)), paid = cents(payments.filter(a => a.discord_id === p.id).reduce((s, a) => s + a.amount, 0)), total = cents(p.showPay + adjust);
    return { ...p, adjust, total, paid, balance: cents(total - paid) }; }).sort((a, b) => a.name.localeCompare(b.name));
  const sum = k => cents(rows.reduce((s, r) => s + r[k], 0));
  return { month, closed: saved ? saved.at : null, drift, shows, rows, total: sum("total"), showPay: sum("showPay"), paid: sum("paid"), balance: sum("balance"), adjustments, payments, budget: await budget(db) };
}
export async function closeMonth(db, month) {
  const m = await monthPay(db, month);
  if (m.closed) say(`${monthName(month)} is already closed.`);
  const w = await workOut(db, month);
  await db.prepare(`INSERT INTO pay_closed (month, at, data) VALUES (?, ?, ?)`).bind(month, nowIso(), JSON.stringify({ shows: w.shows, people: [...w.people.values()] })).run();
  return m;
}
export async function reopenMonth(db, month) {
  const r = await db.prepare(`DELETE FROM pay_closed WHERE month = ?`).bind(month).run();
  return r;
}

/* ---------- a year ---------- */
// each person by month: { year, months: ["2027-01", ...up to this month], rows: [{ id, name, byMonth: { m: earned }, earned, paid, unpaid }], totals }
export async function yearPay(db, year, now = Date.now(), pre = null) {
  const y = String(year), last = monthOf(new Date(now).toISOString()), months = [];
  for (let i = 1; i <= 12; i++) { const m = `${y}-${String(i).padStart(2, "0")}`; if (m >= PAY_START && (m <= last || m <= currentMonth(now))) months.push(m); }
  const people = new Map();
  if (months.length && !pre) pre = await payData(db, months[0], months[months.length - 1]);
  for (const m of months) for (const r of (await monthPay(db, m, pre)).rows) {
    const p = people.get(r.id) || { id: r.id, name: r.name, byMonth: {}, earned: 0, paid: 0 };
    p.byMonth[m] = r.total; p.earned = cents(p.earned + r.total); p.paid = cents(p.paid + r.paid); p.name = r.name || p.name; people.set(r.id, p);
  }
  const rows = [...people.values()].map(p => ({ ...p, unpaid: cents(p.earned - p.paid) })).sort((a, b) => a.name.localeCompare(b.name));
  const sum = k => cents(rows.reduce((s, r) => s + r[k], 0));
  return { year: y, months, rows, earned: sum("earned"), paid: sum("paid"), unpaid: sum("unpaid") };
}
export function yearCsv(y) {
  const q = v => /[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v);
  return [["Name", ...y.months.map(monthName), "Earned", "Paid", "Unpaid"], ...y.rows.map(r => [r.name, ...y.months.map(m => (r.byMonth[m] || 0).toFixed(2)), r.earned.toFixed(2), r.paid.toFixed(2), r.unpaid.toFixed(2)])]
    .map(l => l.map(q).join(",")).join("\r\n") + "\r\n";
}
