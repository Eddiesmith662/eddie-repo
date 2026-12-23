/*
 * Standings from a season's races and that season's rules. Pure: no database, no web, so it can be tested on its own.
 *
 * rules = {
 *   points:  { source: "iracing" | "table" | "field", table: [40, 35, ...], others: 0, zeroLaps: false }
 *            others = points for places past the table; zeroLaps (own table) = a car with 0 laps scores nothing, as iRacing does
 *            "field" (the Warrior series' way): 1st scores one point per car that completed a lap, one less per place,
 *            so the last of them scores 1; a car with 0 laps scores nothing (and doesn't count for its team)
 *   bonus:   { win, pole, led, mostLed, fastLap }        added to every race (pole = best starting spot)
 *   qualifying: [35, 32, 30, ...]                        points for starting 1st, 2nd, 3rd... (in the class, when standings are
 *                                                        per class); added to every race like a bonus. The IMSA way (Dec 2026).
 *                                                        It goes by where the car started, the same as the pole bonus.
 *   drops:   0                                           worst races left out of the regular season total
 *   byClass: true                                        multi-class seasons get standings per class
 *   ties:    "share" | "wins"                            equal points share a place, or more wins (then better finishes) first
 *   skip:    [subsession ids]                            races that don't count
 *   playoffs: { enabled, regularRaces, minStarts, field, seedBonus: [5, 3, 1], winBonus,
 *               rounds: [{ name, races, drivers, reset, bonuses, winAdvances, missMustWin, finale }] }
 * }
 * Playoff rounds: the first round has `field` drivers. Each round's points start at `reset`, plus the driver's bonus
 * points when `bonuses` is on (seed bonus + winBonus for every win so far). When a round ends, the next round's
 * `drivers` go through: race winners first (winAdvances), then the most round points. A driver who missed a race in
 * the round can only go through by winning (missMustWin). In a `finale` round the best finisher is champion.
 *
 * events = [{ subsession_id, start_time, track, results: [race result rows from the database] }] in race order.
 * adjustments = [{ subsession_id, cust_id, points, reason }]  (penalties are negative)
 */

export const DEFAULT_RULES = {
  points: { source: "iracing", table: [], others: 0, zeroLaps: false },
  bonus: { win: 0, pole: 0, led: 0, mostLed: 0, fastLap: 0 }, qualifying: [],
  drops: 0, byClass: true, ties: "share", skip: [],
  playoffs: { enabled: false, regularRaces: 10, minStarts: 0, field: 12, seedBonus: [], winBonus: 0, winIn: true, out: [], rounds: [] },
};

// The GLR points table: 46 for the win, 42, 41, 40 and one less for each place down to 1 for 43rd. The Rules form
// starts "Our own points table" with it for a season that has no table yet (Nov 2026), so nobody types it per series.
// It's only a starting value in the form: nothing is scored with it until someone saves the rules with it.
export const GLR_TABLE = [46, 42, 41, ...Array.from({ length: 40 }, (_, i) => 40 - i)];

// Named points systems for the Rules form (Dec 2026). Picking one only fills in the form's boxes for "Our own points
// table": every box can still be changed and nothing is scored with it until the rules are saved. A season doesn't
// remember the name, only the numbers.
//   US Open Wheel: what iRacing gives under that name (checked against the Indy Car series' files, Dec 2026)
//   IMSA: race points and qualifying points per class; the Endurance Cup isn't scored
//   NASCAR: the GLR table with the bonuses the GLR oval series use
export const POINT_PRESETS = {
  openwheel: { name: "US Open Wheel", table: [50, 40, 35, 32, 30, 28, 26, 24, 22, 20, ...Array.from({ length: 14 }, (_, i) => 19 - i)], others: 5,
    qualifying: [], bonus: { win: 0, pole: 1, led: 1, mostLed: 2, fastLap: 0 } },
  imsa: { name: "IMSA", table: [350, 320, 300, 280, 260, ...Array.from({ length: 25 }, (_, i) => 250 - 10 * i)], others: 10,
    qualifying: [35, 32, 30, 28, 26, ...Array.from({ length: 25 }, (_, i) => 25 - i)], bonus: { win: 0, pole: 0, led: 0, mostLed: 0, fastLap: 0 }, byClass: true },
  nascar: { name: "NASCAR", table: GLR_TABLE, others: 0, qualifying: [], bonus: { win: 0, pole: 1, led: 1, mostLed: 1, fastLap: 0 } },
  // the 2026 Chase format's race points: 45 for the win, 42 for second, one less for each place after (Dec 23, 2026)
  chase: { name: "NASCAR Chase", table: [45, 42, ...Array.from({ length: 41 }, (_, i) => 41 - i)], others: 1, qualifying: [], bonus: { win: 0, pole: 1, led: 1, mostLed: 1, fastLap: 0 } },
};

export const GLR_PLAYOFFS = {
  enabled: true, regularRaces: 10, minStarts: 7, field: 12, seedBonus: [5, 3, 1], winBonus: 3, winIn: true,
  rounds: [
    { name: "Round of 12", races: 2, drivers: 12, reset: 1000, bonuses: true, winAdvances: true, missMustWin: true, finale: false },
    { name: "Round of 8", races: 2, drivers: 8, reset: 2000, bonuses: true, winAdvances: true, missMustWin: true, finale: false },
    { name: "Championship", races: 1, drivers: 4, reset: 3000, bonuses: false, winAdvances: true, missMustWin: true, finale: true },
  ],
};

// The Chase (Dec 23, 2026): GLR dropped the three elimination rounds for the 2026 NASCAR format. After 10 races the top
// 12 on points (a win no longer gets a driver in) are reset to 1,000 and race the last 5 for the title. There are no
// eliminations and no final: the most points after the last race is champion. Every win is worth 2 bonus points:
// regular-season wins are added at the reset, and a win in the Chase is added straight away (winPts).
export const CHASE_PLAYOFFS = {
  enabled: true, regularRaces: 10, minStarts: 7, field: 12, seedBonus: [], winBonus: 2, winIn: false,
  rounds: [{ name: "Chase", races: 5, drivers: 12, reset: 1000, bonuses: true, winAdvances: false, missMustWin: false, finale: false, winPts: true }],
};

const nth = n => n + (n % 100 > 10 && n % 100 < 14 ? "th" : ["th", "st", "nd", "rd"][n % 10] || "th");
const int = (v, d = 0) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? n : d; };

// fill in anything missing and clamp numbers, so a half-filled form can't break the standings
export function cleanRules(r) {
  r = r || {};
  const p = r.points || {}, b = r.bonus || {}, po = r.playoffs || {};
  return {
    points: { source: ["table", "field"].includes(p.source) ? p.source : "iracing", table: (Array.isArray(p.table) ? p.table : []).map(x => int(x)).slice(0, 100), others: int(p.others), zeroLaps: !!p.zeroLaps },
    bonus: { win: int(b.win), pole: int(b.pole), led: int(b.led), mostLed: int(b.mostLed), fastLap: int(b.fastLap) },
    qualifying: (Array.isArray(r.qualifying) ? r.qualifying : []).map(x => int(x)).slice(0, 100),
    drops: Math.max(0, int(r.drops)), byClass: r.byClass !== false, ties: r.ties === "wins" ? "wins" : "share",
    skip: (Array.isArray(r.skip) ? r.skip : []).map(x => int(x)).filter(Boolean),
    playoffs: {
      enabled: !!po.enabled, regularRaces: Math.max(1, int(po.regularRaces, 10)), minStarts: Math.max(0, int(po.minStarts)),
      field: Math.max(2, int(po.field, 12)), seedBonus: (Array.isArray(po.seedBonus) ? po.seedBonus : []).map(x => int(x)).slice(0, 50),
      winBonus: int(po.winBonus),
      // a regular-season win puts an eligible driver in the field (filled up with the best of the rest on points)
      winIn: po.winIn !== false,
      // drivers out of the playoffs by the officials' decision (withdrew, ...): skipped when the field is filled
      out: (Array.isArray(po.out) ? po.out : []).map(o => ({ cust: int(o && o.cust), reason: String((o && o.reason) || "").slice(0, 120) })).filter(o => o.cust).slice(0, 50),
      rounds: (Array.isArray(po.rounds) ? po.rounds : []).filter(x => x && int(x.races) > 0).slice(0, 10).map((x, i) => ({
        name: String(x.name || `Round ${i + 1}`).slice(0, 40), races: Math.max(1, int(x.races)), drivers: Math.max(1, int(x.drivers)),
        reset: int(x.reset), bonuses: !!x.bonuses, winAdvances: x.winAdvances !== false, missMustWin: x.missMustWin !== false, finale: !!x.finale,
        winPts: !!x.winPts })),          // a win in this round adds the win bonus to the driver's points straight away
    },
  };
}

// one class's (or the whole field's) points for each race
function scoreRaces(rules, events, adj, inClass, cls) {
  const races = [];
  for (const ev of events) {
    const rows = ev.results.filter(r => !inClass || r.car_class === cls).sort((a, b) => (a.finish_pos || 999) - (b.finish_pos || 999));
    if (!rows.length) { races.push({ ev, by: new Map(), ran: false }); continue; }
    const pole = Math.min(...rows.map(r => r.start_pos || 999));
    const most = Math.max(...rows.map(r => r.laps_led || 0));
    const fast = Math.min(...rows.map(r => r.best_lap_ms || Infinity));
    const by = new Map();
    // qualifying points: the starting order of these cars (the class's own order in a multi-class race)
    const grid = rules.qualifying.length ? rows.filter(r => r.start_pos).sort((a, b) => a.start_pos - b.start_pos) : [];
    const ran = rows.filter(r => (r.laps || 0) > 0);       // "field" points: the cars that completed at least a lap
    rows.forEach((r, i) => {
      const pos = inClass ? i + 1 : r.finish_pos || i + 1;
      const B = rules.bonus;
      // disqualified by the stewards: no points and no bonuses
      const base = r.dq ? 0 : rules.points.source === "iracing" ? int(r.league_points)
        : rules.points.source === "field" ? ((r.laps || 0) > 0 ? ran.length - ran.indexOf(r) : 0)
        : rules.points.zeroLaps && !((r.laps || 0) > 0) ? 0 : (rules.points.table[pos - 1] ?? rules.points.others);
      const why = r.dq ? [] : [[pos === 1, B.win, "Win"], [r.start_pos && r.start_pos === pole, B.pole, "Pole"],
        [grid.includes(r), rules.qualifying[grid.indexOf(r)] || 0, `Qualifying (started ${nth(grid.indexOf(r) + 1)})`], [(r.laps_led || 0) > 0, B.led, "Led a lap"],
        [most > 0 && r.laps_led === most, B.mostLed, "Most laps led"], [r.best_lap_ms && r.best_lap_ms === fast, B.fastLap, "Fastest lap"]].filter(([on, v]) => on && v);
      const bonus = why.reduce((s, [, v]) => s + v, 0);
      const pen = adj.filter(a => a.subsession_id === ev.subsession_id && a.cust_id === r.cust_id);
      const adjPts = pen.reduce((s, a) => s + int(a.points), 0);
      by.set(r.cust_id, { pos, pts: base + bonus + adjPts, base, bonus, bonusReasons: why.map(([, v, t]) => `${v > 0 ? "+" : ""}${v} ${t}`), adj: adjPts,
        adjReasons: [...(r.stewards || []), ...pen.map(a => `${int(a.points) > 0 ? "+" : ""}${int(a.points)} ${a.reason || "adjustment"}`)],
        lapsLed: r.laps_led || 0, row: r });
    });
    races.push({ ev, by, ran: true });
  }
  return races;
}

function driverStats(races, from, to, drops) {
  const d = new Map();
  for (let i = from; i < to && i < races.length; i++) {
    for (const [id, x] of races[i].by) {
      if (!d.has(id)) d.set(id, { custId: id, name: x.row.name, number: x.row.car_number, starts: 0, wins: 0, top5: 0, top10: 0, lapsLed: 0, pts: [], finishes: [] });
      const s = d.get(id);
      s.name = x.row.name; s.number = x.row.car_number;
      s.starts++; if (x.pos === 1) s.wins++; if (x.pos <= 5) s.top5++; if (x.pos <= 10) s.top10++; s.lapsLed += x.lapsLed;
      s.finishes.push(x.pos);
    }
  }
  const ran = races.slice(from, to).filter(r => r.ran);
  for (const s of d.values()) {
    const per = ran.map(r => (r.by.get(s.custId) || { pts: 0 }).pts);
    const k = per.length > drops ? drops : 0;
    const keep = [...per].sort((a, b) => a - b).slice(k);
    s.points = keep.reduce((a, b) => a + b, 0);
    s.dropped = per.reduce((a, b) => a + b, 0) - s.points;
  }
  return d;
}

// best finishes first: compare counts of 1sts, then 2nds, ...
const betterFinishes = (a, b) => { for (let p = 1; p <= 60; p++) { const x = a.finishes.filter(f => f === p).length, y = b.finishes.filter(f => f === p).length; if (x !== y) return y - x; } return 0; };

function rank(list, ties, key = "points") {
  list.sort((a, b) => b[key] - a[key] || (ties === "wins" ? b.wins - a.wins || betterFinishes(a, b) : 0) || a.name.localeCompare(b.name));
  list.forEach((s, i) => {
    const prev = list[i - 1];
    const same = prev && prev[key] === s[key] && (ties === "share" || (prev.wins === s.wins && betterFinishes(prev, s) === 0));
    s.pos = same ? prev.pos : i + 1;
  });
  const top = list.length ? list[0][key] : 0;
  for (const s of list) s.behind = top - s[key];
  return list;
}

function standingsFor(rules, races) {
  const po = rules.playoffs;
  const R = po.enabled ? po.regularRaces : races.length;
  const regRan = races.slice(0, R).filter(r => r.ran).length;
  const regular = rank([...driverStats(races, 0, R, rules.drops).values()], rules.ties);
  const all = driverStats(races, 0, races.length, rules.drops);
  const outBy = new Map(po.out.map(o => [o.cust, o.reason || "Not in the playoffs"]));
  for (const s of regular) {
    s.withdrawn = outBy.get(s.custId) || "";
    s.eligible = s.starts >= po.minStarts && !s.withdrawn;
    s.needStarts = s.withdrawn ? 0 : Math.max(0, po.minStarts - s.starts);
  }
  const out = { regular, regularRaces: R, regularRan: regRan, playoffs: null };
  if (!po.enabled || !po.rounds.length) { out.regularComplete = regRan >= R; return out; }

  // the playoff field (projected until the regular season is over)
  const regularDone = regRan >= R;
  // the field, in regular-season order (that's the seeding): winners first if a win gets you in, then the rest on points.
  // cutAfter: the last driver in on points, where the cut line goes; winners further down are in on their win.
  const elig = regular.filter(s => s.eligible);
  let field, onPoints;
  if (po.winIn) {
    const winners = elig.filter(s => s.wins > 0).slice(0, po.field);
    onPoints = elig.filter(s => !s.wins).slice(0, po.field - winners.length);
    field = elig.filter(s => winners.includes(s) || onPoints.includes(s));
  } else field = onPoints = elig.slice(0, po.field);
  const fieldIds = new Set(field.map(s => s.custId));
  const last = (onPoints.length ? onPoints : field)[(onPoints.length ? onPoints : field).length - 1];
  out.cutAfter = last ? last.custId : null;
  const cutIdx = last ? regular.indexOf(last) : -1;
  regular.forEach((s, i) => { s.inField = fieldIds.has(s.custId); s.inByWin = s.inField && i > cutIdx; });
  if (!regularDone) { out.regularComplete = false; out.playoffs = { started: false, projected: true }; return out; }

  const bonus = new Map(field.map((s, i) => [s.custId, (po.seedBonus[i] || 0) + po.winBonus * s.wins]));
  let inRound = field.map(s => s.custId), idx = R;
  const rounds = [], eliminated = [];
  for (let k = 0; k < po.rounds.length; k++) {
    const rd = po.rounds[k], next = po.rounds[k + 1];
    const evs = races.slice(idx, idx + rd.races), ran = evs.filter(r => r.ran);
    const rows = inRound.map(id => {
      const reg = all.get(id) || regular.find(s => s.custId === id);
      const pts = ran.map(r => (r.by.get(id) || { pts: 0 }).pts).reduce((a, b) => a + b, 0);
      const started = ran.filter(r => r.by.has(id)).length;
      const won = ran.some(r => (r.by.get(id) || {}).pos === 1);
      // bonus points won in this round (a race win): they join the driver's bonus when the next round starts, so the
      // standings say so here (Nov 2026: a round winner's Bonus column looked like it had missed the win)
      const roundWins = ran.filter(r => (r.by.get(id) || {}).pos === 1).length;
      const fin = ran.map(r => (r.by.get(id) || {}).pos).filter(Boolean);
      return { custId: id, name: reg.name, number: reg.number, wins: (all.get(id) || reg).wins, starts: (all.get(id) || reg).starts,
        top5: (all.get(id) || reg).top5, top10: (all.get(id) || reg).top10, lapsLed: (all.get(id) || reg).lapsLed, finishes: (all.get(id) || reg).finishes,
        bonus: (rd.bonuses ? bonus.get(id) || 0 : 0) + (rd.winPts ? po.winBonus * roundWins : 0), roundPts: pts,
        points: rd.reset + (rd.bonuses ? bonus.get(id) || 0 : 0) + (rd.winPts ? po.winBonus * roundWins : 0) + pts,
        bonusNext: next && next.bonuses ? po.winBonus * roundWins : 0, won, missed: started < ran.length, best: fin.length ? Math.min(...fin) : 999 };
    });
    const complete = ran.length >= rd.races;
    // wins in this round count toward later rounds' bonus
    for (const r of ran) for (const [id, x] of r.by) if (x.pos === 1 && bonus.has(id)) bonus.set(id, bonus.get(id) + po.winBonus);
    if (rd.finale) {
      rows.sort((a, b) => complete ? a.best - b.best || b.points - a.points : b.points - a.points || a.name.localeCompare(b.name));
      rows.forEach((r, i) => { r.pos = i + 1; r.status = complete ? (i === 0 ? "Champion" : "") : ""; });
      const top = rows.length ? rows[0].points : 0; rows.forEach(r => { r.behind = top - r.points; });
      rounds.push({ ...rd, index: k, last: true, rows, ran: ran.length, complete, events: evs.map(r => r.ev.subsession_id) });
      break;
    }
    rank(rows, rules.ties);
    const spots = next ? next.drivers : rows.length;
    const locked = rows.filter(r => rd.winAdvances && r.won);
    const open = rows.filter(r => !locked.includes(r) && !(rd.missMustWin && r.missed));
    const through = new Set([...locked, ...open.slice(0, Math.max(0, spots - locked.length))].map(r => r.custId));
    const cutRow = open[Math.max(0, spots - locked.length) - 1];
    for (const r of rows) {
      r.through = through.has(r.custId);
      r.status = r.won && rd.winAdvances ? "Advanced (win)" : rd.missMustWin && r.missed ? (complete ? "Out (missed a race)" : "Must win") : "";
      r.toCut = next && cutRow ? r.points - cutRow.points : null;
      // level on points across the cut line: shown as a tie for officials to settle, not decided by name
      if (ran.length && cutRow && !r.status && open.includes(r) && r.points === cutRow.points && open.some(o => o !== r && o.points === r.points && through.has(o.custId) !== through.has(r.custId)))
        r.status = "Tied at the cut";
    }
    rd.tieAtCut = rows.some(r => r.status === "Tied at the cut");
    // The last round, when it isn't a final (the Chase): nobody is cut, and the most points after its last race is
    // champion. Drivers level on points at the top are shown as tied, for the officials to settle.
    if (!next) {
      const top = rows.length ? rows[0].points : 0, lead = rows.filter(r => r.pos === 1);
      for (const r of rows) { r.behind = top - r.points; if (r.status === "Tied at the cut") r.status = ""; }
      rd.tieAtCut = false;
      if (complete) for (const r of lead) r.status = lead.length === 1 ? "Champion" : "Tied for the title";
    }
    rounds.push({ ...rd, index: k, last: !next, rows, ran: ran.length, complete, spots, events: evs.map(r => r.ev.subsession_id) });
    if (!complete) break;
    eliminated.unshift(...rows.filter(r => !r.through).map(r => ({ ...r, outIn: rd.name })));
    inRound = rows.filter(r => r.through).map(r => r.custId);
    idx += rd.races;
  }
  const others = [...all.values()].filter(s => !fieldIds.has(s.custId));
  out.regularComplete = true;
  out.playoffs = { started: true, rounds, current: rounds[rounds.length - 1], eliminated, others: rank(others, rules.ties) };
  return out;
}

// the whole season: standings per class (or one set), plus each race's points
// places moved since the race before the latest: chg > 0 is up. In the playoffs, only within the same round.
function addChanges(groups, prevGroups) {
  for (const g of groups) {
    const pg = prevGroups.find(x => x.carClass === g.carClass);
    if (!pg) continue;
    const prevReg = new Map(pg.regular.map(s => [s.custId, s.pos]));
    for (const s of g.regular) if (prevReg.has(s.custId)) s.chg = prevReg.get(s.custId) - s.pos;
    const cur = g.playoffs && g.playoffs.current, pcur = pg.playoffs && pg.playoffs.current;
    if (cur && pcur && cur.name === pcur.name) {
      const prev = new Map(pcur.rows.map(r => [r.custId, r.pos]));
      for (const r of cur.rows) if (prev.has(r.custId)) r.chg = prev.get(r.custId) - r.pos;
    }
    if (g.playoffs && g.playoffs.others && pg.playoffs && pg.playoffs.others) {
      const prev = new Map(pg.playoffs.others.map(r => [r.custId, r.pos]));
      for (const r of g.playoffs.others) if (prev.has(r.custId)) r.chg = prev.get(r.custId) - r.pos;
    }
  }
}

export function computeStandings(rawRules, events, adjustments = [], opts = {}) {
  const rules = cleanRules(rawRules);
  const skip = new Set(rules.skip);
  const counted = events.filter(e => !skip.has(e.subsession_id)).sort((a, b) => String(a.start_time).localeCompare(String(b.start_time)));
  const classes = [...new Set(counted.flatMap(e => e.results.map(r => r.car_class || "")))];
  // standings split by class only when classes race together. A series that changes cars during the season (one class
  // per race, like the Foundation series) is one set of standings.
  const together = counted.some(e => new Set(e.results.map(r => r.car_class || "")).size > 1);
  const perClass = rules.byClass && together && classes.length > 1;
  const groups = (perClass ? classes : [""]).map(cls => {
    const races = scoreRaces(rules, counted, adjustments, perClass, cls);
    return { carClass: cls, ...standingsFor(rules, races), races: races.map(r => ({ subsession_id: r.ev.subsession_id, start_time: r.ev.start_time, track: r.ev.track,
      points: Object.fromEntries([...r.by].map(([id, x]) => [id, { pos: x.pos, pts: x.pts, base: x.base, bonus: x.bonus, bonusReasons: x.bonusReasons, adj: x.adj,
        reasons: x.adjReasons, out: x.row.reason_out || "", laps: x.row.laps || 0 }])) })) };
  });
  if (!opts.noPrev && counted.length > 1) addChanges(groups, computeStandings(rules, counted.slice(0, -1), adjustments, { noPrev: true }).groups);
  return { rules, counted: counted.length, skipped: events.length - counted.length, groups };
}
