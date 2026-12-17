"""Driver cams: the drivers' webcams from a VDO.Ninja room, on the overlay (Dec 16, 2026).

The league's drivers all join one VDO.Ninja room with one shared link and type their name (usually their iRacing
name). The overlay page shows the room two ways, each on its own button (Race tab, Driver cams):
  - the whole room as a grid, for the start of the show,
  - one driver in a small framed box with their number, name and position (picture in picture), picked by hand or
    following the car iRacing's camera is on.
There is never any sound: the pictures are loaded muted.
The small box's driver is also on a page of its own, /drivercam (static/drivercam.html): just the camera, for its own
browser input in vMix or OBS, always loaded so a cut to it is instant (Dec 17, 2026).

How it knows whose camera is whose: with a shared link VDO.Ninja gives every guest a new address (stream ID) each time
they join, so nothing can be typed in ahead. The overlay page keeps a names-only connection to the room (no video),
reads the name each guest typed, and reports the list here (set_roster). match() finds each name's car in the session:
by name, then by a car number in the name. The producer can set or change one by hand; that is kept by the typed name
(settings "cams" -> "manual"), so it still holds next week.

Settings (per series, profiles.py): cams = {room, password, manual: {name key: car number, or "-" for nobody}}.
What is on screen: show.cams (the room), show.campip (the box), camPip = {num, follow}.
"""
import re
import threading
import time
from urllib.parse import parse_qs, urlparse

DEFAULTS = {"room": "", "password": "", "manual": {}}
PIP_DEFAULTS = {"num": "", "follow": False}
STALE = 60            # seconds without a report from an overlay page before the room is treated as empty
MAX_GUESTS = 80
_LOCK = threading.Lock()
_ROSTER = {"list": [], "at": 0.0}
# VDO.Ninja only works fully inside a page the browser treats as safe: the overlay page opened on the overlay's own PC
# as http://localhost:8765/overlay. Opened by the PC's network address (vMix on another PC, as Eddie's is) the room
# can't be read or shown (tried Dec 16, 2026), because VDO.Ninja can't do its room encryption there. Two ways round
# it: a room used with encryption off (&password=false on the drivers' link and everyone else's; tried Dec 17, 2026:
# that works by a network address), or a Windows port forward so the page is localhost. A page that can't use the
# room says so, and the control panel tells the producer why nothing is listed.
_ADDRESS = {"at": 0.0}


def key(name):
    """A name as it is compared: letters only, lower case (the way live points compares names: iRacing adds digits)."""
    return re.sub(r"[^a-z]", "", str(name or "").lower())


def clean_room(text):
    """The room's name from what was typed or pasted: a whole VDO.Ninja link works too. Only letters, digits and
    underscores are kept (what VDO.Ninja itself allows), so nothing else can get into the address the page loads."""
    text = str(text or "").strip()
    if "room=" in text:
        try:
            text = (parse_qs(urlparse(text).query).get("room") or [text])[0]
        except ValueError:
            pass
    return re.sub(r"[^A-Za-z0-9_]", "", text)[:64]


def _password(text):
    """A room password as typed. VDO.Ninja's "no encryption" (false, 0, off) is kept as "false"."""
    text = str(text or "").strip()[:64]
    return "false" if text.lower() in ("false", "0", "off") else text


def link_password(text):
    """The password in a pasted VDO.Ninja link (&password=, or its short forms &pw= and &p=), or None when what was
    pasted has none. &password=false is how a room is used with encryption off."""
    text = str(text or "")
    if "?" not in text:
        return None
    try:
        q = parse_qs(urlparse(text.strip()).query, keep_blank_values=True)
    except ValueError:
        return None
    for k in ("password", "pw", "p"):
        if k in q:
            return _password(q[k][0])
    return None


def join_link(cfg):
    """The link the drivers join with, for the control panel to show: the room, with &password=false when the room is
    used with encryption off (a real password is not put in it)."""
    room = clean_room((cfg or {}).get("room"))
    if not room:
        return ""
    return "https://vdo.ninja/?room=%s%s" % (room, "&password=false" if (cfg or {}).get("password") == "false" else "")


def set_roster(items, now=None):
    """The people in the room as an overlay page sees them: [{id, label}]. Anything odd is left out."""
    out, seen = [], set()
    for it in items if isinstance(items, list) else []:
        if not isinstance(it, dict):
            continue
        sid = str(it.get("id") or "")
        if not re.fullmatch(r"[A-Za-z0-9_]{1,64}", sid) or sid in seen:
            continue
        seen.add(sid)
        label = " ".join(re.sub(r"<[^>]*>", "", str(it.get("label") or "")).split())[:60]
        out.append({"id": sid, "label": label})
        if len(out) >= MAX_GUESTS:
            break
    with _LOCK:
        _ROSTER["list"], _ROSTER["at"] = out, (time.time() if now is None else now)


def roster(now=None):
    now = time.time() if now is None else now
    with _LOCK:
        if now - _ROSTER["at"] > STALE:
            return []
        return [dict(g) for g in _ROSTER["list"]]


def heard(now=None):
    """Has an overlay page reported the room lately (even an empty one)?"""
    now = time.time() if now is None else now
    with _LOCK:
        return now - _ROSTER["at"] <= STALE


def wrong_address(now=None):
    """An overlay page that can't use VDO.Ninja because of the address it was opened by has reported lately, and no
    page that can has."""
    now = time.time() if now is None else now
    with _LOCK:
        return now - _ADDRESS["at"] <= STALE and now - _ROSTER["at"] > STALE


def match(guests, cars, manual=None):
    """Each guest with their car: [{id, label, idx, num, name, how}], in the room's order. how = "hand" (set on the
    control panel), "name", "number" or "" (no car found). A car gets one camera: the first guest it fits."""
    manual = manual or {}
    cars = [c for c in cars or [] if c.get("idx") is not None]
    by_num = {}
    for c in cars:
        by_num.setdefault(str(c.get("num") or "").strip(), c)
    out = [{"id": g["id"], "label": g["label"], "idx": None, "num": "", "name": "", "how": ""} for g in guests]
    taken = set()

    def give(o, c, how):
        o.update(idx=c["idx"], num=str(c.get("num") or ""), name=c.get("name") or "", how=how)
        taken.add(c["idx"])

    for o in out:                                   # set by hand first: nothing else may take that car
        want = manual.get(key(o["label"])) if key(o["label"]) else None
        if want is None:
            continue
        o["how"] = "hand"
        c = by_num.get(str(want).strip())
        if c is not None and c["idx"] not in taken:
            give(o, c, "hand")
    free = lambda: [c for c in cars if c["idx"] not in taken]
    for o in out:                                   # the whole name
        if o["how"]:
            continue
        k = key(o["label"])
        c = next((c for c in free() if k and key(c.get("name")) == k), None)
        if c is not None:
            give(o, c, "name")
    for o in out:                                   # part of the name, when only one car fits
        if o["how"]:
            continue
        k = key(o["label"])
        if len(k) < 4:
            continue
        fits = [c for c in free() if k in key(c.get("name")) or (len(key(c.get("name"))) >= 4 and key(c.get("name")) in k)]
        if len(fits) == 1:
            give(o, fits[0], "name")
    for o in out:                                   # a car number in what they typed
        if o["how"]:
            continue
        nums = [n for n in re.findall(r"\d+", o["label"]) if n in by_num and by_num[n]["idx"] not in taken]
        if len(set(nums)) == 1:
            give(o, by_num[nums[0]], "number")
    return out


def live_block(live, cfg, now=None):
    """What the pages get with each update: the room, who is in it with their car, and car idx -> camera address."""
    cfg = dict(DEFAULTS, **(cfg or {}))
    room = clean_room(cfg.get("room"))
    if not room:
        return {"room": "", "list": [], "byIdx": {}, "heard": False, "address": False, "join": ""}
    guests = match(roster(now), (live or {}).get("cars") or [], cfg.get("manual") or {})
    return {"room": room, "list": guests, "byIdx": {str(g["idx"]): g["id"] for g in guests if g["idx"] is not None},
            "heard": heard(now), "address": wrong_address(now), "join": join_link(cfg)}


def assign(cfg, label, num):
    """The settings change for setting a guest's car by hand: a car number, "-" for nobody, "" for automatic again."""
    k = key(label)
    if not k:
        return {}
    num = str(num or "").strip()[:4]
    return {"manual": {k: (num if num else None)}}


def command(state, d):
    """From the pages (POST /api/cams). roster: an overlay page's list of the room. room: the room name and password
    from the control panel. assign: a guest's car set by hand. Returns (ok, message)."""
    cmd = str(d.get("cmd") or "")
    if cmd == "roster":
        before = roster()
        set_roster(d.get("list"))
        if roster() != before:
            with state.lock:
                state.bump()                        # tell the pages who is in the room now
        return True, ""
    if cmd == "address":                            # an overlay page opened by an address VDO.Ninja can't work from
        with _LOCK:
            was, _ADDRESS["at"] = _ADDRESS["at"], time.time()
        if time.time() - was > STALE:
            with state.lock:
                state.bump()
        return True, ""
    if cmd == "room":
        room = clean_room(d.get("room"))
        pw = link_password(d.get("room"))           # a pasted link's own password wins over the box
        state.update_settings({"cams": {"room": room, "password": _password(d.get("password")) if pw is None else pw}})
        if not room:                                # no room: nothing of it stays on screen
            state.update_settings({"show": {"cams": False, "campip": False}})
        return True, ("Room set: %s" % room) if room else "Driver cams are off: no room"
    if cmd == "assign":
        with state.lock:
            cfg = dict(DEFAULTS, **(state.settings.get("cams") or {}))
        patch = assign(cfg, d.get("label"), d.get("num"))
        if not patch:
            return False, "That name has no letters to remember it by."
        state.update_settings({"cams": patch})
        with state.lock:                            # None = automatic again: drop the entry
            man = (state.settings.get("cams") or {}).get("manual") or {}
            for k in [k for k, v in man.items() if v is None]:
                del man[k]
        state.save()
        return True, ""
    return False, "Unknown command: %s" % cmd
