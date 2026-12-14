"""Live points: the championship as it would stand if the race ended now.

Each driver's points from the Standings tab (Xtreme Scoring pull or CSV, loaded before the race) plus what
they'd score for their current running position, plus bonuses: leading a lap, leading the most laps, and pole.

Playoff cutline, same rules as the standings graphic's playoff view: drivers with a win are locked in at the
top (here that's anyone with a win in the standings' Wins column, plus whoever is leading the race), the
remaining spots up to the cutoff go to the best of the rest on points, and the line sits under the last
driver who's in.

Playoff mode (cfg "playoff", switched on with the bracket on the Standings tab): only the drivers in the current
playoff round (the latest bracket round with drivers in it) are listed, regular-season wins don't count, and a driver
is locked in by a win in this round (ticked in the bracket) or by leading the race. The cutline sets itself: 8 go
through from the Round of 12, 4 from the Round of 8. The Championship 4 has no points: highest finisher of the four
takes it, so it lists them in running order with the leader as CHAMP. Points still come from the standings (Xtreme
Scoring shows the reset playoff points) plus tonight's points and bonuses.

Drivers are matched to the standings by name (ignoring case, spaces, punctuation and the digits iRacing adds
to some names), then by car number. iRacing drivers not in the standings start from 0. Drivers in the
standings who aren't in this race keep their points and stay in the list.
"""
import re

# VSPEED's points table: P1 46, P2 42, P3 41, then one point less per place to P43 = 1, 0 after that
DEFAULT_TABLE = [46] + [44 - p for p in range(2, 44)] + [0] * 17      # 60 places
# from / to = the places shown on the graphic (e.g. 3 and 16 = 3rd to 16th), at most MAX_ROWS of them
# bonusWin, others and zeroLaps (Nov 2026) are GLR HUB's other scoring rules, so live points adds up the way the site
# will: a bonus for the win, the points for places past the end of the table, and "a car with 0 laps scores nothing"
# (Phoenix, Nov 8, 2026: cars that never took the green scored points until the Grand National turned this on).
# round, lock and noLine come from the series' season stage (stage.py): round = the bracket round being run in playoff
# mode (None: the latest one with drivers, as before stages); lock "none" = a win doesn't lock anyone in (a series
# with no playoffs); noLine = no cutoff line at all.
DEFAULTS = {"cutoff": 12, "from": 1, "to": 15, "table": DEFAULT_TABLE, "bonusLed": 1, "bonusMost": 1, "bonusPole": 1, "playoff": False,
            "bonusWin": 0, "others": 0, "zeroLaps": False, "round": None, "lock": "season", "noLine": False}
ROUNDS = ["ROUND OF 12", "ROUND OF 8", "CHAMPIONSHIP 4"]
ADVANCE = [8, 4]             # drivers who go through from the Round of 12 and the Round of 8
MAX_ROWS = 15


def _key(name):
    """Name for matching: letters only, lower case ("Jake Bustos2" and "jake bustos" match)."""
    return re.sub(r"[^a-z]", "", str(name or "").lower())


def _num(v):
    try:
        return float(str(v).replace(",", "").strip())
    except (TypeError, ValueError):
        return 0.0


def _col(header, *names):
    low = [str(h).strip().lower() for h in header]
    for n in names:
        if n in low:
            return low.index(n)
    return -1


def _fmt(x):
    return str(int(x)) if abs(x - round(x)) < 1e-9 else ("%.1f" % x)


def _find(people, name, num):
    k = _key(name)
    p = next((p for p in people if k and _key(p["name"]) == k), None)
    if p is None and num:
        p = next((p for p in people if p["num"] == str(num).strip()), None)
    return p


def race_key(live):
    """Which race this is, so 'Add tonight's race' knows it's already in the standings."""
    return "%s|%s|%s" % (live.get("subId") or "", live.get("track") or "", live.get("sessNum"))


def _score(live, cfg, header, srows, excluded, counted=False, ids=None):
    """Match each car in the race to a standings row and work out tonight's points. Returns (people, racing):
    every standings row in its own order, then the cars that aren't in the standings, each with base (standings
    points), race (points for the running position), bonus, pts (the total), car (the car in this race, or None)
    and excl (left out by hand). counted: tonight's race is already in the standings (added after the checkered
    flag), so it isn't added again: everyone stays on their standings points.
    ids: {name key: iRacing ID} for standings from GLR HUB. A car is matched by its driver's iRacing ID first, so a
    driver whose iRacing name isn't the one on the site still lands on their own row; then by name, then car number."""
    di, ni, pi, wi, posi = (_col(header, "driver"), _col(header, "#", "no", "num", "car"), _col(header, "pts", "points"),
                           _col(header, "wins", "w"), _col(header, "pos"))
    table = [_num(x) for x in (cfg.get("table") or DEFAULT_TABLE)]
    b_led, b_most, b_pole = _num(cfg.get("bonusLed")), _num(cfg.get("bonusMost")), _num(cfg.get("bonusPole"))
    b_win, others, zero_laps = _num(cfg.get("bonusWin")), _num(cfg.get("others")), bool(cfg.get("zeroLaps"))
    racing = (live.get("sessionState") or 0) >= 4
    cars = live.get("cars") or []
    most = max((c.get("lapsLed") or 0) for c in cars) if cars else 0
    # "0 laps scores nothing" only counts once somebody has finished a lap (on lap 1 nobody has)
    lap_done = any((c.get("lapsCompleted") or 0) > 0 for c in cars)

    # the standings, in their own order
    people = []
    for k, r in enumerate(srows):
        g = lambda i: r[i] if 0 <= i < len(r) else ""
        people.append({"name": g(di), "num": str(g(ni)).strip(), "base": _num(g(pi)), "wins": int(_num(g(wi))),
                       "basePos": int(_num(g(posi))) or (k + 1), "car": None, "excl": _key(g(di)) in excluded})
    by_name = {}
    for p in people:
        by_name.setdefault(_key(p["name"]), p)
    by_num = {}
    for p in people:
        if p["num"]:
            by_num.setdefault(p["num"], p)

    by_id = {}
    for p in people:
        cust = (ids or {}).get(_key(p["name"]))
        if cust:
            by_id.setdefault(str(cust), p)

    # match each car in the race to a standings row: every car with an iRacing ID in the standings first, so a car
    # matched by name or number can't take a row that is another driver's by ID
    by_car = {}
    for k, c in enumerate(cars):
        p = by_id.get(str(c.get("custId") or "")) if by_id else None
        if p is not None and p["car"] is None:
            p["car"] = c
            by_car[k] = p
    for k, c in enumerate(cars):
        if k in by_car:
            continue
        p = by_name.get(_key(c.get("name")))
        if p is None or p["car"] is not None:
            p = by_num.get(str(c.get("num") or ""))
            if p is not None and p["car"] is not None:
                p = None
        if p is None:                      # not in the standings: starts from 0
            p = {"name": c.get("name", ""), "num": str(c.get("num") or ""), "base": 0.0, "wins": 0, "basePos": None, "car": None,
                 "excl": _key(c.get("name")) in excluded}
            people.append(p)
        p["car"] = c

    for p in people:
        c = p["car"]
        race = bonus = 0.0
        if c is not None:
            pos = c.get("pos") or 0
            if racing and pos > 0:
                race = table[pos - 1] if pos <= len(table) else others
                if zero_laps and lap_done and not (c.get("lapsCompleted") or 0) > 0:
                    race = 0.0
                if pos == 1:
                    bonus += b_win
            led = c.get("lapsLed") or 0
            if led >= 1:
                bonus += b_led
                if led == most:
                    bonus += b_most
            if c.get("startPos") == 1:
                bonus += b_pole
        if counted:
            race = bonus = 0.0
        p["race"], p["bonus"] = race, bonus
        p["pts"] = p["base"] + race + bonus
        p["leading"] = c is not None and racing and (c.get("pos") or 0) == 1
        # locked in: a win in the standings, or leading tonight. Only a driver in the standings can be locked in by
        # leading: someone who isn't (e.g. not eligible, Nov 2) doesn't take a playoff spot for leading a few laps
        p["lock"] = p["wins"] > 0 or (p["leading"] and bool(p["basePos"]))

    return people, racing


def champ4_cars(live, cfg, standings_data, bracket=None, excluded=None):
    """The cars of the Championship 4, for the ticker's gold rows (Dec 14, 2026, the ARCA finale): the idx of each car
    in this session whose driver is in the bracket's final round. Empty unless the series is in the Championship 4
    (playoff mode, round 2, as compute() works it out). Any session, so the four are marked in practice and
    qualifying too. Drivers are matched to cars the way live points does it (iRacing ID, name, then car number)."""
    cfg = dict(DEFAULTS, **(cfg or {}))
    if not cfg.get("playoff") or not live.get("connected"):
        return []
    rounds = (bracket or [[], [], [], []]) + [[]] * 4
    r = cfg.get("round") if cfg.get("round") in (0, 1, 2) else max((k for k in range(3) if rounds[k]), default=None)
    if r != 2 or not rounds[2]:
        return []
    excluded = set(excluded or ())
    header, srows = standings_data.get("header") or [], standings_data.get("rows") or []
    if _col(header, "driver") < 0:
        header, srows = ["Driver"], []              # no standings loaded: the bracket's names against the cars
    people, _ = _score(live, cfg, header, srows, excluded, ids=standings_data.get("ids"))
    people = [p for p in people if not p.get("excl")]
    out = []
    for e in rounds[2]:
        p = _find(people, e.get("name"), e.get("num"))
        idx = ((p or {}).get("car") or {}).get("idx")
        if idx is not None and idx not in out:
            out.append(idx)
    return out


def compute(live, cfg, standings_data, bracket=None, excluded=None):
    """Returns what the live points graphic and the control panel show (see the module notes).
    excluded: name keys (letters only, lower case) of drivers left out by hand on the Standings tab, e.g. not eligible
    for the playoffs. They're matched to their car as usual (so they don't come back as 'not in the standings'), then
    left out: they're not listed and never take a spot above the line."""
    excluded = set(excluded or ())
    cfg = dict(DEFAULTS, **(cfg or {}))
    playoff = bool(cfg.get("playoff"))
    out = {"ok": False, "why": "", "rows": [], "cutoff": int(cfg.get("cutoff") or 12), "lap": live.get("lap"),
           "mode": "playoff" if playoff else "season", "title": "LIVE POINTS"}
    if not live.get("connected"):
        out["why"] = "Waiting for iRacing"
        return out
    if not live.get("isRace"):
        out["why"] = "Live points work in race sessions"
        return out
    header, srows = standings_data.get("header") or [], standings_data.get("rows") or []
    di, ni, pi, wi, posi = (_col(header, "driver"), _col(header, "#", "no", "num", "car"), _col(header, "pts", "points"),
                           _col(header, "wins", "w"), _col(header, "pos"))
    if not srows or di < 0:
        out["why"] = "No standings loaded: pull or load them on the Standings tab before the race"
        return out

    cars = live.get("cars") or []
    counted = bool(standings_data.get("race_added")) and standings_data.get("race_added") == race_key(live)
    people, racing = _score(live, cfg, header, srows, excluded, counted, ids=standings_data.get("ids"))
    out["counted"] = counted

    # excluded drivers: matched above, now left out (drivers in this race who aren't in the standings and were left out
    # by hand are listed, so the control panel can offer to put them back)
    out["excludedNew"] = [{"num": p["num"], "name": p["name"]} for p in people if p.get("excl") and p["car"] is not None and not p["basePos"]]
    people = [p for p in people if not p.get("excl")]
    # positions in the standings without them (drivers level on points share one), for the moved-up / down arrows
    if excluded:
        ranked = sorted((p for p in people if p["basePos"]), key=lambda p: p["basePos"])
        for k, p in enumerate(ranked):
            p["basePos"] = ranked[k - 1]["basePos"] if k and p["base"] == ranked[k - 1]["base"] else k + 1

    # cars in this race that aren't in the standings (a first race in the series, or a name and number that don't match)
    out["unmatched"] = ["#%s %s" % (p["num"], p["name"]) for p in people if p["car"] is not None and not p["basePos"]]
    out["unmatchedList"] = [{"num": p["num"], "name": p["name"]} for p in people if p["car"] is not None and not p["basePos"]]
    cut = max(1, int(cfg.get("cutoff") or 12))
    if playoff:
        rounds = (bracket or [[], [], [], []]) + [[]] * 4
        r = cfg.get("round") if cfg.get("round") in (0, 1, 2) else max((k for k in range(3) if rounds[k]), default=None)
        if r is None or (r == 0 and not rounds[0]):
            out["why"] = "Playoff mode: the bracket is empty (Standings tab: Load top 12)"
            return out
        if not rounds[r]:
            out["why"] = "Playoffs: nobody is in the bracket's %s yet (Standings tab: advance the drivers who went through)" % ROUNDS[r].title()
            return out
        field = []
        for e in rounds[r]:            # the drivers in this round, with their standings points
            p = _find(people, e.get("name"), e.get("num"))
            if p is None:
                p = {"name": e.get("name", ""), "num": str(e.get("num") or ""), "base": 0.0, "wins": 0, "basePos": None,
                     "car": None, "race": 0.0, "bonus": 0.0, "pts": 0.0, "leading": False}
            if p in field:
                continue
            p["wins"] = 0                                          # regular-season wins don't count any more
            p["lock"] = bool(e.get("won")) or p["leading"]         # won a race in this round, or leading this one
            # missed a race in this round (marked in the bracket, or not in tonight's race): only a win in the round
            # moves them on, so without one they're out whatever their points
            p["missed"] = bool(e.get("missed")) or (racing and p["car"] is None)
            p["forceOut"] = p["missed"] and not p["lock"]
            field.append(p)
        people = field
        out["title"] = ROUNDS[r]
        out["round"] = r
        if r == 2:
            # Championship 4: no points, the highest finisher of the four takes it
            people.sort(key=lambda p: ((p["car"] or {}).get("pos") or 999, p["basePos"] or 999))
            rows = []
            for k, p in enumerate(people):
                c = p["car"]
                rows.append({"pos": k + 1, "num": p["num"] or (c or {}).get("num", ""), "name": p["name"],
                             "pts": ("P%d" % c["pos"]) if c is not None and c.get("pos") else "",
                             "race": "", "cut": "CHAMP" if k == 0 and c is not None and racing else "",
                             "status": "champ" if k == 0 and c is not None and racing else "out",
                             "racing": c is not None, "runPos": (c or {}).get("pos"), "move": None})
            out.update(ok=True, rows=rows, lineAfter=0 if rows else -1, cutoff=1, locked=0,
                       matched=sum(1 for p in people if p["car"] is not None), cars=len(people), champ4=True)
            return out
        cut = ADVANCE[r]

    # points order (ties: more wins, then the better place in the standings before the race, then running order)
    people.sort(key=lambda p: (-p["pts"], -p["wins"], p["basePos"] or 999, (p["car"] or {}).get("pos") or 999))
    for k, p in enumerate(people):
        p["ptsPos"] = k + 1
    # playoff order: everyone locked in first (keeping points order), then the rest; a playoff driver who missed a
    # race in the round without a win goes to the bottom and takes no spot
    if not playoff and cfg.get("lock") == "none":           # a series with no playoffs: a win locks nobody in
        for p in people:
            p["lock"] = False
    locked = [p for p in people if p["lock"]]
    rest = [p for p in people if not p["lock"] and not p.get("forceOut")] + [p for p in people if p.get("forceOut")]
    spots = max(0, cut - len(locked))
    if not playoff and cfg.get("noLine"):                   # ... and no cutoff line: the points order, nothing else
        spots = 0
    for k, p in enumerate(rest):
        p["status"] = "in" if k < spots and not p.get("forceOut") else "out"
    for p in locked:
        p["status"] = "lock"
    order = locked + rest
    ok = [p for p in rest if not p.get("forceOut")]          # the ones still racing for a spot on points
    last_in = next((p for p in reversed(ok[:spots])), None)
    first_out = ok[spots] if spots < len(ok) else None
    filled = min(spots, len(ok))
    line_after = len(locked) + filled - 1 if (locked or filled) else -1
    rows = []
    for k, p in enumerate(order):
        if p["status"] == "lock":
            to_cut = "IN"
        elif p.get("forceOut"):
            to_cut = "MISSED"
        else:
            ref = first_out if p["status"] == "in" else last_in
            d = p["pts"] - ref["pts"] if ref else None
            to_cut = "" if d is None else ("+" + _fmt(d) if d > 0 else _fmt(d))
        c = p["car"]
        rows.append({"pos": k + 1, "num": p["num"] or (c or {}).get("num", ""), "name": p["name"],
                     "pts": _fmt(p["pts"]), "race": _fmt(p["race"] + p["bonus"]), "cut": to_cut, "status": p["status"],
                     "racing": c is not None, "runPos": (c or {}).get("pos"),
                     "move": (p["basePos"] - (k + 1)) if p["basePos"] else None})
    out.update(ok=True, rows=rows, lineAfter=line_after, cutoff=cut, locked=len(locked),
               matched=sum(1 for p in people if p["car"] is not None and p["basePos"]),
               cars=sum(1 for p in people if p["car"] is not None) if playoff else len(cars))
    return out


def race_result(live, cfg, standings_data):
    """The standings with tonight's race added, for 'Add tonight's race to the standings' (Standings tab), once the
    checkered flag is out. Each driver's Pts become their live points total (standings points + points for where they
    finished + bonuses, the same as live points), the winner gets a win, drivers new to the series are added, and the
    table is re-sorted the way live points orders it (Pos, To Ldr, To Nxt and Chg are worked out by the caller's
    recalc; Chg here = places gained tonight). Excluded drivers keep their row and get their points too (they stay
    hidden as before). Raises ValueError with the reason when it can't.
    Returns (rows, summary): summary = {"winner": "#N Name", "new": [names], "moves": [(name, old, new)], "drivers": n}."""
    cfg = dict(DEFAULTS, **(cfg or {}))
    if not live.get("connected"):
        raise ValueError("iRacing isn't connected.")
    if not live.get("isRace"):
        raise ValueError("This works in a race session, once the checkered flag is out.")
    if (live.get("sessionState") or 0) < 5:
        raise ValueError("The race isn't over yet: add it once the checkered flag is out.")
    header, srows = list(standings_data.get("header") or []), [list(r) for r in standings_data.get("rows") or []]
    di, ni, pi, wi, posi, ci = (_col(header, "driver"), _col(header, "#", "no", "num", "car"), _col(header, "pts", "points"),
                               _col(header, "wins", "w"), _col(header, "pos"), _col(header, "chg", "change"))
    if not srows or di < 0 or pi < 0:
        raise ValueError("Pull or load the standings first (they need Driver and Pts columns).")
    people, _ = _score(live, cfg, header, srows, set(), ids=standings_data.get("ids"))
    width = len(header)
    out, summary = [], {"winner": "", "new": [], "moves": [], "drivers": 0}
    for k, p in enumerate(people):
        new = k >= len(srows)
        r = (["" for _ in range(width)] if new else (srows[k] + [""] * width)[:width])
        c = p["car"]
        won = c is not None and (c.get("pos") or 0) == 1
        if new:
            r[di] = p["name"]
            if ni >= 0:
                r[ni] = p["num"]
            summary["new"].append("#%s %s" % (p["num"], p["name"]))
        r[pi] = _fmt(p["pts"])
        if wi >= 0:
            r[wi] = str(p["wins"] + (1 if won else 0))
        if won:
            summary["winner"] = "#%s %s" % (p["num"] or c.get("num", ""), p["name"])
        if c is not None:
            summary["drivers"] += 1
        out.append((p, r, p["wins"] + (1 if won else 0)))
    # the order live points uses: points, then wins, then the place before the race, then where they finished
    out.sort(key=lambda x: (-x[0]["pts"], -x[2], x[0]["basePos"] or 999, (x[0]["car"] or {}).get("pos") or 999))
    rows = []
    for k, (p, r, _) in enumerate(out):
        if ci >= 0:
            r[ci] = str(p["basePos"] - (k + 1)) if p["basePos"] else ""
        if p["basePos"] and p["basePos"] != k + 1:
            summary["moves"].append((p["name"], p["basePos"], k + 1))
        rows.append(r)
    return rows, summary
