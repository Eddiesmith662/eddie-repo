/*
 * Points health for a season (Nov 2026), shown on the Director tab.
 *
 * Why: under "iRacing's league points" a race only has points once its iRacing results file is uploaded. A race sent
 * by the overlay or race control scores 0 for everyone (Grand National, Phoenix, Nov 8; Next Gen, Charlotte, Nov 11,
 * the first Round of 12 race), and so does a file iRacing wrote with no points in it (Foundation, Richmond, Nov 7).
 * With "Our own points table" every race is scored as soon as results arrive. The other half is drift: if the table
 * and iRacing's league setup stop agreeing (someone changes a bonus in iRacing), nobody notices for weeks. So when a
 * file with iRacing's points is on the site, the two are compared.
 *
 * pointsHealth(rules, events, standings, extras) ->
 *   { iracing: the season takes its points from iRacing,
 *     unscored: [event]       races scoring 0 for everyone right now (iRacing points only),
 *     drift: [{ event, n, of, examples: [text] }] }     races where the table and iRacing disagree (own table only)
 *
 *   events    seasonEvents(): each with source, status and results (league_points is iRacing's race points)
 *   standings computeStandings() for the same rules and events
 *   extras    { qual: Map(subsession -> Map(cust -> points)), judged: Set(subsession), ok: Map(subsession -> n) }
 *             qual: iRacing gives its pole point in the qualifying session, not the race
 *             judged: races where the stewards moved someone (a time or position penalty, a disqualification): the
 *                     finishing order on the site is no longer iRacing's, so there's nothing fair to compare
 *             ok: differences a Series Director has looked at and left ("Leave as it is"): quiet until the count changes
 */
const hasPoints = e => e.results.some(r => Number(r.league_points) > 0);
const fromFile = e => String(e.source || "").startsWith("iracing");

export function pointsHealth(rules, events, standings, { qual = new Map(), judged = new Set(), ok = new Map() } = {}) {
  const iracing = rules.points.source === "iracing", skip = new Set(rules.skip);
  const counted = events.filter(e => !skip.has(e.subsession_id) && e.results.length);
  const out = { iracing, unscored: [], drift: [] };
  if (iracing) { out.unscored = counted.filter(e => !hasPoints(e)); return out; }
  const site = new Map();
  for (const g of standings.groups || []) for (const r of g.races || []) for (const [cust, p] of Object.entries(r.points || {})) site.set(`${r.subsession_id}:${cust}`, p);
  for (const e of counted) {
    if (!fromFile(e) || !hasPoints(e) || judged.has(e.subsession_id)) continue;
    const q = qual.get(e.subsession_id) || new Map(), diffs = [];
    for (const r of e.results) {
      const p = site.get(`${e.subsession_id}:${r.cust_id}`);
      if (!p) continue;
      const ours = p.base + p.bonus, theirs = (Number(r.league_points) || 0) + (q.get(r.cust_id) || 0);
      if (ours !== theirs) diffs.push({ pos: p.pos, name: r.name, ours, theirs, why: (p.bonusReasons || []).join(", "), laps: r.laps, out: r.reason_out });
    }
    if (!diffs.length || ok.get(e.subsession_id) === diffs.length) continue;
    diffs.sort((a, b) => a.pos - b.pos);
    out.drift.push({ event: e, n: diffs.length, of: e.results.length, examples: diffs.slice(0, 3).map(d =>
      `P${d.pos} ${d.name}: ${d.ours} here${d.why ? ` (${d.why.replace(/\+/g, "+")})` : ""}, ${d.theirs} in iRacing${Number(d.laps) ? "" : " (0 laps)"}${/disq/i.test(d.out || "") ? " (disqualified by iRacing)" : ""}`) });
  }
  return out;
}
