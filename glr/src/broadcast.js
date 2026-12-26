/*
 * The broadcast crew (Dec 22, 2026), part 1: who produces and announces each broadcast race. It replaces the Weekly
 * Lineup and the month calendars of the producer's "GLR Broadcast Schedule and Pay" workbook. Pay is part 2 and is not
 * here: nothing in this file knows a rate.
 *
 * Eddie's decisions (Dec 22, 2026):
 * - Two Discord roles: GLR Producer (the site's Producer role) for the producer seat, GLR Announcer for the two
 *   announcer seats. One person can have both.
 * - Before a season, each broadcast series has three empty season seats. A broadcaster takes one and is on every race
 *   of that season. First come, first served; the site owner can change any seat.
 * - Seats can only be taken once the site owner has opened them (one button).
 * - A regular who has to miss one night says so; that night's seat opens and anyone with the right role can cover it.
 *   The site posts it in the crew's Discord channel with a link back to this page.
 * - A show is 1, 1.5, 2 or 2.5 hours, as in the workbook: each series has a usual length, and one show can differ.
 * - Broadcasters never see pay, not even their own.
 *
 * How it's kept:
 *   bc_seats   one row per series, season and seat: who has it for the season.
 *   bc_nights  one row per schedule line and seat, only where a night differs from the season seat: open (nobody),
 *              covered by a sub, or set by the site owner. Also written for past races when a season seat changes
 *              hands, so a race already run keeps the crew that worked it.
 *   bc_shows   one row per schedule line that isn't the usual: its own length, or not broadcast that night.
 */
import { ensureSchema, getSetting, setSetting, listSchedule, seasonsOf } from "./db.js";

export const SEATS = [{ key: "producer", label: "Producer", role: "producer" }, { key: "ann1", label: "Announcer 1", role: "announcer" }, { key: "ann2", label: "Announcer 2", role: "announcer" }];
export const LENGTHS = [1, 1.5, 2, 2.5];
export const USUAL_LENGTH = 1.5;
const seatOf = k => SEATS.find(s => s.key === k);
const nowIso = () => new Date().toISOString();
const say = m => { throw new Error(m); };

// which seats this person's Discord roles let them take
export async function crewRoles(db, user) {
  const pr = await getSetting(db, "producer_role"), an = await getSetting(db, "announcer_role"), roles = (user && user.roles) || [];
  return { producer: !!pr && roles.includes(pr), announcer: !!an && roles.includes(an) };
}
export const seatsOpen = async db => (await getSetting(db, "bc_claim")) === "1";

// The seasons of a series that have season seats: the upcoming one if it's been added, and the one being raced while
// it still has races to come on the schedule. A season that's finished has nothing left to staff, so once the next
// season is added its seats aren't offered (Sports Car, Dec 22, 2026: Season 4 was over and still showed three seats
// next to 2027 Spring's). With no upcoming season, the season being raced always has its seats.
// rows: the series' schedule, if the caller already has it.
export async function seatSeasons(db, seriesId, rows = null, now = Date.now()) {
  const all = await seasonsOf(db, seriesId), up = all.find(se => se.upcoming && !se.races), cur = all.find(se => se !== up) || null;
  if (!up || !cur) return [cur, up].filter(Boolean);
  const toCome = (rows || await listSchedule(db, seriesId)).some(r => r.season_id === cur.id && !r.subsession_id && Date.parse(r.starts_at) > now - 6 * 3600e3);
  return toCome ? [cur, up] : [up];
}

/*
 * Everything the Broadcast page shows. Returns
 *   series: [{ sr, seasons: [{ id, name, upcoming, seats: { producer: { id, name } | null, ann1, ann2 } }] }]
 *   shows:  races still to come, soonest first: { id, sr, starts_at, track, layout, season_id, season_name, length, off,
 *           crew: { producer: { id, name, open, sub, outName } | null, ann1, ann2 } }
 * A seat's crew is null when nobody has it; open: someone gave the night up and it's waiting for a sub.
 */
export async function board(db, { now = Date.now(), days = 70 } = {}) {
  const all = await allShows(db, { now, from: now - 6 * 3600e3, to: now + days * 864e5 });
  return { series: all.series, shows: all.shows.filter(sh => !sh.hasResults) };
}

/*
 * Every race of every broadcast series between two moments (milliseconds; either can be left out), with its crew.
 * The Broadcast page shows the ones still to come; Pay (pay.js) reads a whole month, past and future.
 * A show also carries hasResults (the race has been run and uploaded).
 */
export async function allShows(db, { now = Date.now(), from = null, to = null } = {}) {
  await ensureSchema(db);
  const list = (await db.prepare(`SELECT * FROM series WHERE broadcast = 1 AND COALESCE(past, 0) = 0 ORDER BY short_name COLLATE NOCASE`).all()).results;
  const seats = (await db.prepare(`SELECT * FROM bc_seats`).all()).results, nights = (await db.prepare(`SELECT * FROM bc_nights`).all()).results, odd = (await db.prepare(`SELECT * FROM bc_shows`).all()).results;
  const seatAt = (sid, season, k) => { const s = seats.find(x => x.series_id === sid && x.season_id === season && x.seat === k); return s ? { id: s.discord_id, name: s.name } : null; };
  const series = [], shows = [];
  for (const sr of list) {
    const rows = await listSchedule(db, sr.id), ss = await seatSeasons(db, sr.id, rows, now);
    series.push({ sr, seasons: ss.map(se => ({ id: se.id, name: se.name, upcoming: !!se.upcoming, seats: Object.fromEntries(SEATS.map(s => [s.key, seatAt(sr.id, se.id, s.key)])) })) });
    for (const r of rows) {
      const t = Date.parse(r.starts_at);
      if ((from !== null && t < from) || (to !== null && t > to)) continue;
      const o = odd.find(x => x.schedule_id === r.id) || {};
      shows.push({ id: r.id, sr, starts_at: r.starts_at, track: r.track, layout: r.layout, season_id: r.season_id, season_name: r.season_name, past: t <= now, hasResults: !!r.subsession_id,
        length: LENGTHS.includes(o.length) ? o.length : LENGTHS.includes(sr.show_len) ? sr.show_len : USUAL_LENGTH, ownLength: LENGTHS.includes(o.length), off: !!o.off,
        crew: Object.fromEntries(SEATS.map(s => { const n = nights.find(x => x.schedule_id === r.id && x.seat === s.key), reg = seatAt(sr.id, r.season_id, s.key);
          return [s.key, n ? (n.discord_id ? { id: n.discord_id, name: n.name, sub: !reg || reg.id !== n.discord_id } : { id: null, name: "", open: true, outName: n.out_name || "", outId: n.out_id || null }) : reg]; })) });
    }
  }
  shows.sort((a, b) => a.starts_at.localeCompare(b.starts_at) || a.sr.short_name.localeCompare(b.sr.short_name));
  return { series, shows };
}

const getSeries = async (db, id) => (await db.prepare(`SELECT * FROM series WHERE id = ? AND broadcast = 1 AND COALESCE(past, 0) = 0`).bind(id).first()) || say("That series isn't broadcast.");
const seatRow = (db, sid, season, seat) => db.prepare(`SELECT * FROM bc_seats WHERE series_id = ? AND season_id = ? AND seat = ?`).bind(sid, season, seat).first();
async function checkSeat(db, seriesId, seasonId, seat) {
  const s = seatOf(seat) || say("No such seat."), sr = await getSeries(db, seriesId);
  const se = (await seatSeasons(db, sr.id)).find(x => x.id === Number(seasonId)) || say("That season isn't open for seats.");
  return { s, sr, se };
}
// a season seat is changing hands: the races of that season already run keep who worked them
async function keepPast(db, sr, seasonId, seat, old, by) {
  if (!old) return;
  const past = (await listSchedule(db, sr.id)).filter(r => r.season_id === seasonId && Date.parse(r.starts_at) <= Date.now());
  if (past.length) await db.batch(past.map(r => db.prepare(`INSERT OR IGNORE INTO bc_nights (schedule_id, seat, discord_id, name, at, by) VALUES (?, ?, ?, ?, ?, ?)`).bind(r.id, seat, old.discord_id, old.name, nowIso(), by)));
}

// a broadcaster takes an empty season seat
export async function takeSeat(db, user, { seriesId, seasonId, seat }) {
  const { s, sr, se } = await checkSeat(db, seriesId, seasonId, seat), can = await crewRoles(db, user);
  if (!await seatsOpen(db)) say("Season seats aren't open yet. The site owner opens them.");
  await needAnswer(db, user);
  if (!can[s.role]) say(`The ${s.label} seat needs the ${s.role === "producer" ? "GLR Producer" : "GLR Announcer"} role in Discord. If you just got it, sign out and in again.`);
  const has = await seatRow(db, sr.id, se.id, s.key);
  if (has) say(has.discord_id === String(user.id) ? "That's already your seat." : `${has.name} already has that seat.`);
  if (s.role === "announcer") { const other = await seatRow(db, sr.id, se.id, s.key === "ann1" ? "ann2" : "ann1");
    if (other && other.discord_id === String(user.id)) say(`You already have the other announcer seat for ${sr.short_name}. Ask the site owner if you're announcing alone.`); }
  try { await db.prepare(`INSERT INTO bc_seats (series_id, season_id, seat, discord_id, name, at, by) VALUES (?, ?, ?, ?, ?, ?, ?)`).bind(sr.id, se.id, s.key, String(user.id), user.name, nowIso(), `discord:${user.id}:${user.name}`).run(); }
  catch (e) { say(/UNIQUE/i.test(String(e && e.message)) ? "Someone just took that seat." : e.message); }
  return { sr, season: se.name, seat: s.label };
}
// ...or gives theirs up, from the next race on
export async function giveUpSeat(db, user, { seriesId, seasonId, seat }) {
  const { s, sr, se } = await checkSeat(db, seriesId, seasonId, seat), has = await seatRow(db, sr.id, se.id, s.key);
  if (!has || has.discord_id !== String(user.id)) say("That isn't your seat.");
  await keepPast(db, sr, se.id, s.key, has, `discord:${user.id}:${user.name}`);
  await db.prepare(`DELETE FROM bc_seats WHERE series_id = ? AND season_id = ? AND seat = ?`).bind(sr.id, se.id, s.key).run();
  return { sr, season: se.name, seat: s.label };
}
// the site owner puts someone in a season seat, or empties it. who: { id, name } or null
export async function setSeat(db, by, { seriesId, seasonId, seat, who }) {
  const { s, sr, se } = await checkSeat(db, seriesId, seasonId, seat), has = await seatRow(db, sr.id, se.id, s.key);
  if ((has ? has.discord_id : "") === (who ? String(who.id) : "")) return { sr, season: se.name, seat: s.label, was: has ? has.name : "", same: true };
  await keepPast(db, sr, se.id, s.key, has, by);
  if (who) await db.prepare(`INSERT INTO bc_seats (series_id, season_id, seat, discord_id, name, at, by) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
      ON CONFLICT(series_id, season_id, seat) DO UPDATE SET discord_id = ?4, name = ?5, at = ?6, by = ?7`).bind(sr.id, se.id, s.key, String(who.id), who.name, nowIso(), by).run();
  else await db.prepare(`DELETE FROM bc_seats WHERE series_id = ? AND season_id = ? AND seat = ?`).bind(sr.id, se.id, s.key).run();
  return { sr, season: se.name, seat: s.label, was: has ? has.name : "" };
}

// one show as the board has it
async function showOf(db, id, { future = true } = {}) {
  const sh = (await allShows(db)).shows.find(x => x.id === Number(id)) || say("That race isn't on the broadcast calendar.");
  if (future && sh.past) say("That race has already started.");
  return sh;
}
const openNight = (db, sh, seat, out, by) => db.prepare(`INSERT INTO bc_nights (schedule_id, seat, discord_id, name, out_id, out_name, at, by) VALUES (?1, ?2, NULL, '', ?3, ?4, ?5, ?6)
    ON CONFLICT(schedule_id, seat) DO UPDATE SET discord_id = NULL, name = '', out_id = ?3, out_name = ?4, at = ?5, by = ?6`).bind(sh.id, seat, out ? out.id : null, out ? out.name : "", nowIso(), by).run();
const fillNight = (db, sh, seat, who, by) => db.prepare(`INSERT INTO bc_nights (schedule_id, seat, discord_id, name, at, by) VALUES (?1, ?2, ?3, ?4, ?5, ?6)
    ON CONFLICT(schedule_id, seat) DO UPDATE SET discord_id = ?3, name = ?4, at = ?5, by = ?6`).bind(sh.id, seat, String(who.id), who.name, nowIso(), by).run();

// "I can't make it": the person in a seat gives up one night. Returns the show, for the Discord post.
export async function missNight(db, user, { showId, seat }) {
  const s = seatOf(seat) || say("No such seat."), sh = await showOf(db, showId), c = sh.crew[s.key];
  if (!c || c.id !== String(user.id)) say("That isn't your seat that night.");
  await openNight(db, sh, s.key, { id: String(user.id), name: user.name }, `discord:${user.id}:${user.name}`);
  return { show: sh, seat: s.label, outName: user.name };
}
// "I can make it after all": only while nobody has covered it
export async function backNight(db, user, { showId, seat }) {
  const s = seatOf(seat) || say("No such seat."), sh = await showOf(db, showId), c = sh.crew[s.key];
  if (!c || !c.open || c.outId !== String(user.id)) say(c && !c.open && c.id ? `${c.name} is already covering that night.` : "That night isn't yours to take back.");
  const reg = await seatRow(db, sh.sr.id, sh.season_id, s.key);
  if (reg && reg.discord_id === String(user.id)) await db.prepare(`DELETE FROM bc_nights WHERE schedule_id = ? AND seat = ?`).bind(sh.id, s.key).run();
  else await fillNight(db, sh, s.key, { id: user.id, name: user.name }, `discord:${user.id}:${user.name}`);
  return { show: sh, seat: s.label };
}
// "I'll cover it": first come, first served
export async function coverNight(db, user, { showId, seat }) {
  const s = seatOf(seat) || say("No such seat."), sh = await showOf(db, showId), c = sh.crew[s.key], can = await crewRoles(db, user);
  if (!c || !c.open) say(c && c.id ? `${c.name} has that seat that night.` : "That seat isn't open for one night. Take the season seat instead.");
  if (!can[s.role]) say(`The ${s.label} seat needs the ${s.role === "producer" ? "GLR Producer" : "GLR Announcer"} role in Discord. If you just got it, sign out and in again.`);
  await needAnswer(db, user);
  if (s.role === "announcer") { const o = sh.crew[s.key === "ann1" ? "ann2" : "ann1"]; if (o && o.id === String(user.id)) say("You're already announcing that show."); }
  const r = await db.prepare(`UPDATE bc_nights SET discord_id = ?, name = ?, at = ?, by = ? WHERE schedule_id = ? AND seat = ? AND discord_id IS NULL`)
    .bind(String(user.id), user.name, nowIso(), `discord:${user.id}:${user.name}`, sh.id, s.key).run();
  if (r && r.meta && r.meta.changes === 0) say("Someone just took that seat.");
  return { show: sh, seat: s.label, outName: c.outName };
}
// the site owner sets one night. to: "reset" (follow the season seat), "open" (nobody: needs a sub), or { id, name }
export async function setNight(db, by, { showId, seat, to }) {
  const s = seatOf(seat) || say("No such seat."), sh = await showOf(db, showId, { future: false }), c = sh.crew[s.key];
  if (to === "reset") { await db.prepare(`DELETE FROM bc_nights WHERE schedule_id = ? AND seat = ?`).bind(sh.id, s.key).run(); return { show: sh, seat: s.label, did: "follows the season seat again" }; }
  if (to === "open") { if (c && c.open) return { show: sh, seat: s.label, same: true };
    await openNight(db, sh, s.key, c && c.id ? { id: c.id, name: c.name } : null, by); return { show: sh, seat: s.label, did: "opened for a sub", opened: true, outName: c && c.id ? c.name : "" }; }
  if (c && c.id === String(to.id)) return { show: sh, seat: s.label, same: true };
  await fillNight(db, sh, s.key, to, by);
  return { show: sh, seat: s.label, did: `given to ${to.name}` };
}
// the site owner sets one show's length ("" = the series' usual) and whether it's broadcast at all
export async function setShow(db, { showId, length, off }) {
  const sh = await showOf(db, showId, { future: false }), len = length === "" || length == null ? null : Number(length);
  if (len !== null && !LENGTHS.includes(len)) say("A show is 1, 1.5, 2 or 2.5 hours.");
  if (len === null && !off) await db.prepare(`DELETE FROM bc_shows WHERE schedule_id = ?`).bind(sh.id).run();
  else await db.prepare(`INSERT INTO bc_shows (schedule_id, length, off) VALUES (?1, ?2, ?3) ON CONFLICT(schedule_id) DO UPDATE SET length = ?2, off = ?3`).bind(sh.id, len, off ? 1 : 0).run();
  const changed = [];
  if ((len === null ? false : len !== sh.length) || (len === null && sh.ownLength)) changed.push(len === null ? "the usual length" : `${len} hr`);
  if (!!off !== sh.off) changed.push(off ? "not broadcast that night" : "broadcast again");
  return { show: sh, changed };
}

// a series' broadcast settings (Edit series, Admins): is it broadcast, and its usual show length
export async function setSeriesBroadcast(db, id, { broadcast, length }) {
  await ensureSchema(db);
  const len = LENGTHS.includes(Number(length)) ? Number(length) : USUAL_LENGTH;
  await db.prepare(`UPDATE series SET broadcast = ?, show_len = ? WHERE id = ?`).bind(broadcast ? 1 : 0, len, id).run();
  return { broadcast: !!broadcast, length: len };
}

/*
 * Availability (Dec 26, 2026). It replaces the Availability tab of the producer's broadcast workbook: before a season,
 * each broadcaster says for every night of the week whether they can work it: Yes, Flex (can't commit, but could jump
 * in with notice) or No, with a note.
 *
 * Eddie's decisions (Dec 26, 2026):
 * - It's asked again each season: "Ask for availability" names the season and clears everyone's answers.
 * - Until a broadcaster has answered the current ask they can't take a season seat or cover a night. Once they have,
 *   they can take anything, whatever they answered: the answers are for people to read, the site doesn't enforce them.
 * - Every broadcaster sees everyone's answers. Admins can ask, and can fill in or change anyone's.
 * - Before the first ask nothing is held back.
 *
 * How it's kept: the setting bc_ask ({ name, at }) is the current ask; bc_avail has one row per person who has
 * answered it.
 */
export const AVAIL_DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
export const AVAIL_ANSWERS = [{ key: "yes", label: "Yes" }, { key: "flex", label: "Flex" }, { key: "no", label: "No" }];

// -> { ask: { name, at } | null, rows: [{ id, name, days: { Monday: "yes" | "flex" | "no", … }, note, at }] }
export async function availability(db) {
  await ensureSchema(db);
  let ask = null; try { ask = JSON.parse(await getSetting(db, "bc_ask") || "null"); } catch {}
  if (!ask || !ask.name) return { ask: null, rows: [] };
  const rows = (await db.prepare(`SELECT * FROM bc_avail ORDER BY name COLLATE NOCASE`).all()).results.map(r => {
    let days = {}; try { days = JSON.parse(r.days) || {}; } catch {}
    return { id: r.discord_id, name: r.name, days, note: r.note || "", at: r.at };
  });
  return { ask, rows };
}
// true when this person still has to answer before taking a seat
export async function mustAnswer(db, userId) {
  const a = await availability(db);
  return !!a.ask && !a.rows.some(r => r.id === String(userId));
}
const needAnswer = async (db, user) => { if (await mustAnswer(db, user.id)) say("Set your availability first: it's at the top of the Broadcast page."); };

// an Admin asks everyone again for a new season: the old answers go
export async function askAvailability(db, name) {
  const n = String(name || "").trim().replace(/\s+/g, " ").slice(0, 40) || say("Give it a name first, such as Spring 2027.");
  await ensureSchema(db);
  await db.prepare(`DELETE FROM bc_avail`).run();
  await setSetting(db, "bc_ask", JSON.stringify({ name: n, at: nowIso() }));
  return { name: n };
}
// someone's answers, by themselves or by an Admin. days: { Monday: "yes" | "flex" | "no", … }, all seven
export async function saveAvailability(db, who, days, note, by) {
  const a = await availability(db);
  if (!a.ask) say("Availability hasn't been asked for yet.");
  const clean = {};
  for (const d of AVAIL_DAYS) { const v = String((days || {})[d] || ""); if (!AVAIL_ANSWERS.some(x => x.key === v)) say(`Pick Yes, Flex or No for every night. ${d} is missing.`); clean[d] = v; }
  const n = String(note || "").trim().replace(/\s+/g, " ").slice(0, 200);
  await db.prepare(`INSERT INTO bc_avail (discord_id, name, days, note, at, by) VALUES (?1, ?2, ?3, ?4, ?5, ?6)
      ON CONFLICT(discord_id) DO UPDATE SET name = ?2, days = ?3, note = ?4, at = ?5, by = ?6`).bind(String(who.id), who.name, JSON.stringify(clean), n, nowIso(), by).run();
  return { ask: a.ask, days: clean, note: n };
}
