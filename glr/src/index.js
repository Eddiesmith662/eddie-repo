/*
 * VSPEED GLR league site (glrhub.app (and vspeedlivetiming.app/glr, which forwards)).
 *
 * Pages:  /glr                    every series with its latest race, then the latest races
 *         /<series>           one series (its short address, e.g. /arca): seasons and races
 *         /<series>/standings  standings for a season (?season=<id>, newest by default), by class when multi-class
 *         /<series>/schedule  the series' races: the season in order, first race to last, completed ones linked to their results
 *         /schedule           the league calendar: every series' upcoming races
 *         /<series>/stats     driver stats for a season or all seasons (?season=<id>|all)
 *         /<series>/drivers   everyone who has raced in the series, plus drivers its officials have added
 *         /drivers            the league driver list: every driver in every series
 *         /<series>/rules     the season's points and playoff rules; that series' officials can change them
 *         /<series>/penalties points penalties and adjustments, with reasons
 *         /<series>/edit      officials: the series' short name and address; admins: its Discord role
 *         /results/<session>  one race (iRacing subsession id), split by class in a multi-class race
 *         /results/<session>/stewards  the stewards' report: protests and decisions; drivers file protests here,
 *                                 stewards decide them
 *         /protests           signed in: stewards see open protests, drivers see their own
 *         /drivers/<cust id>  one driver: every name they've raced under, stats and races by series
 * Data:   /api/series, /api/series/<series>, /api/events, /api/results/<session>,
 *         /api/drivers/<cust id>, /api/standings/<series>?season=<id>   (the same, as JSON)
 *         /health
 *         /upload             officials upload iRacing result files (JSON or CSV)
 *         /keys               admins: overlay keys, for producers' overlays to send their race results
 *         /<series>/widget/standings|teams|schedule|results   small pages (teams: a series with team points) to embed on a website or use in OBS/vMix
 *                                 (?rows=10&bg=transparent|page&theme=glr|vspeed&class=GT3&refresh=60)
 *         /<series>/embed     the widgets with options, a preview and the code to paste
 *         /settings           admins: the site's theme, the league's short name and the Race Control role
 *         /theme/<file>       the themes' images (the GLR logo)
 *         /history            officials: who changed what (admins: every series; series officials: their own)
 *         /api/overlay/results  POST from an overlay (Authorization: Bearer <key>): provisional results
 *         /api/overlay/check    GET with the same header: is this key good?
 *         /api/overlay/calls/<session>  GET with the same header: race control's calls on a race (penalty box)
 *         /api/overlay/link, link/poll, signout  the overlay signs in with a producer's Discord account instead of a
 *                                   key (Authorization: Bearer vsov_...): glr/OVERLAY-SIGNIN.md
 *         /overlay/link?code=...    where a producer presses Allow for their overlay
 *         /api/rc/...           race control (Authorization: Bearer vsrc_...): link + link/poll to sign in, check,
 *                                   signout, races/<session> (PUT the race's calls, GET every call on it). See the plan
 *                                   doc, "Sending calls to the site (phase 5c)".
 *         /rc/link?code=...     where a steward presses Allow for race control on their PC
 *         /api/import         POST official iRacing results (the results JSON) with an import key, from the iRacing
 *                                 members site (CORS): for one-time backfills of past races
 *         /login, /auth/callback, /logout    Discord sign-in (auth.js)
 */
import { latestRelease } from "./release.js";
import { systemPrompt, cleanTurns, askClaude, HELP_PER_DAY } from "./help.js";
import { readSchedulePicture, pictureType, PICTURE_PER_DAY, PICTURE_MAX_BYTES } from "./schedule-picture.js";
import { roundState, currentRound, liveRounds, saveRound, closeRound, holds, releaseHold, restoreHold, listSignups, activeOf, mineIn, signUp, withdraw, decide, release,
  changeNumber, raceFlags, entryCsv, newDriver, COMMIT, COMMIT_HINT, seriesQuestion, cleanQuestion, wantRole, applySeriesRole, retrySeriesRoles, giveWaitingRoles, closeFinishedRounds, notBack, clearRole } from "./signups.js";
import { teamStandings, parseTeams, teamsCsv } from "./teams.js";
import { listEvents, listSeries, getSeries, updateSeries, getEvent, getDriver, importEvent, seriesById, seasonsOf, upcomingSeason, setUpcomingSeason, removeUpcomingSeason, startUpcomingWith, setLeadUp, HOOK_RE, fullName, setSeriesFullName, RACE_DAYS, setSeriesRaceDay, retireSeries, deleteSeries, seriesSize, setSeriesDiscord, setSeriesQuestion, placeEvent, moveSeason, pointsExtras,
  getRules, saveRules, seasonEvents, listAdjustments, addAdjustment, deleteAdjustment,
  importOverlay, listKeys, createKey, revokeKey, checkKey, deleteEvent, listFixes, fixResult, FIX_FIELDS, markOfficial, setHook, HOOKS,
  logChange, listChanges, whoName, mergeDrivers, separateDriver, aliasesOf, findDrivers,
  seriesEvents, allSeriesEvents, listRoster, addRoster, removeRoster, listSchedule, SEASON_GAP, upcoming, addSchedule, addScheduleLines, deleteSchedule,
  scheduleEntry, linkScheduleTo, getSetting, setSetting, editSchedule, logPicture, picturesToday,
  linkDriver, unlinkDriver, setLink, linkedAccount, listAccounts, listClaims, decideClaim, getTeams, saveTeams, setSeriesTeams, listBlocks, setBlock, missedResults, announcerShow, addSeries, setSeriesHidden, setLogo, getLogo, logHelp, helpToday, listHelp, setEventSeason, saveProfile, PROFILE_FIELDS, driversForMatching, directorOf, listDirectors, setDirector, accountRoles, searchDrivers, normName, decisionsFor, fileProtest, listProtests, getProtest, setProtestStatus, listDecisions, addDecision, editDecision, deleteDecision,
  saveRaceCalls, raceCalls } from "./db.js";
import { KINDS, AMOUNT, CHANGES_ORDER, decisionText } from "./stewards.js";
import { PAY_START, etDate, isMonth, monthName, nextMonth, currentMonth, monthPay, yearPay, yearCsv, listRates, addRate, removeRate, addAdjustment as addPayAdjustment, addPayment, removeEntry, closeMonth, reopenMonth, setBudget } from "./pay.js";
import { SEATS, LENGTHS, board, crewRoles, seatsOpen, takeSeat, giveUpSeat, setSeat, missNight, backNight, coverNight, setNight, setShow, setSeriesBroadcast, AVAIL_DAYS, AVAIL_ANSWERS, availability, askAvailability, saveAvailability } from "./broadcast.js";
import { openSeatPost, availPost, resultsPost, standingsPost, teamStandingsPost, penaltyPost, fixPost, decisionPost, penaltyReportPost, enqueue, processQueue, queueFor, retryQueued, discardQueued, isRecent } from "./discord.js";
import { computeStandings, cleanRules, DEFAULT_RULES, GLR_PLAYOFFS, CHASE_PLAYOFFS, GLR_TABLE, POINT_PRESETS } from "./standings.js";
import { pointsHealth } from "./pointscheck.js";
import { computeStats, leaders, COLUMNS } from "./stats.js";
import { THEMES, themeOf } from "./themes.js";
import { ASSETS } from "./assets.js";
import { botConfigured, checkBot, isRoleId, givableRoles, listMembers } from "./bot.js";
import { BRANCHES, removeRegistration, getRegistration, cleanRegistration, saveRegistration, listRegistrations, countRegistrations, grantVerified, retryPendingRoles } from "./register.js";
import { parseExport, parseOverlay } from "./parse.js";
import { configured, login, callback, currentUser, logout, canEdit, canSteward, cookies,
  raceControlUser, overlayUser, recheckRoles, BLOCK_MSG, PROGRAMS, linkStart, linkPoll, linkFind, linkAllow, programSignOut, listProgramSessions, revokeProgramSession } from "./auth.js";

// the site sits at the front of its own domain (glrhub.app, Nov 7 2026); it was vspeedlivetiming.app/glr before
const BASE = "";
export const SITE = "https://glrhub.app";
const OLD_HOST = "vspeedlivetiming.app", OLD_BASE = "/glr";
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const json = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });

const lap = ms => { if (!ms) return ""; const s = ms / 1000, m = Math.floor(s / 60); return m ? `${m}:${(s - m * 60).toFixed(3).padStart(6, "0")}` : s.toFixed(3); };
// gap to the leader; in a multi-class race, to the class leader
const gap = (r, inClass) => {
  const pos = inClass ? r.class_pos ?? r.finish_pos : r.finish_pos;
  const down = inClass ? r.class_laps_down ?? r.laps_down : r.laps_down, iv = inClass ? r.class_interval_ms : r.interval_ms;
  return down ? `-${down} L` : pos === 1 ? "" : iv != null ? `-${(iv / 1000).toFixed(3)}` : "";
};
const day = t => { const d = new Date(t); return isNaN(d) ? esc(t) : d.toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric", timeZone: "America/New_York" }); };

// what the header shows besides the usual links: set for each request before its page is made
const NAV = { signup: false, register: false, regOpen: false };
const page = (title, body, { status = 200, user = null } = {}) => new Response(`<!doctype html><html lang="en"__THEME_MODE__><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${esc(title)}</title>__THEME_FONTS__<style>
:root{__THEME_VARS__}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--text);font:15px/1.5 system-ui,Segoe UI,Arial,sans-serif}
header{border-bottom:1px solid var(--line);padding:12px 16px}header a{color:var(--text);text-decoration:none;font-weight:700;letter-spacing:.04em}
header a span{color:var(--accent)}main{max-width:1000px;margin:0 auto;padding:20px 16px 48px}
h1{font-size:22px;margin:0 0 4px;border-left:4px solid var(--accent);padding-left:10px}h2{font-size:16px;margin:28px 0 8px}
.sub{color:var(--dim);margin:0 0 18px;padding-left:14px}a{color:var(--link)}.hint{color:var(--dim)}
.wrap{overflow-x:auto;border:1px solid var(--line);border-radius:8px;background:var(--card)}
table{border-collapse:collapse;width:100%;font-variant-numeric:tabular-nums}th,td{padding:7px 10px;text-align:left;white-space:nowrap}
th{font-size:12px;color:var(--dim);font-weight:600;text-transform:uppercase;letter-spacing:.04em;border-bottom:1px solid var(--line)}
tr+tr td{border-top:1px solid var(--line)}
table.pin{border-collapse:separate;border-spacing:0}table.pin th:first-child,table.pin td:first-child{position:sticky;left:0;z-index:1;background:var(--card);box-shadow:1px 0 0 var(--line)}
table.pin td:first-child{max-width:46vw;overflow:hidden;text-overflow:ellipsis}
.wrap.pinwrap{max-height:85vh;overflow:auto}table.pin th{position:sticky;top:0;z-index:2;background:var(--card)}table.pin th:first-child{z-index:3}
header{display:flex;align-items:center;gap:14px}header .me{margin-left:auto;display:flex;gap:12px;align-items:center;font-size:14px}
header .me a{font-weight:400;letter-spacing:0;color:var(--link)}header form{margin:0}button.link{background:none;border:0;color:var(--link);font:inherit;cursor:pointer;padding:0}
.drop{border:2px dashed var(--line);border-radius:10px;padding:28px;text-align:center;background:var(--card)}.drop.on{border-color:var(--accent)}
.btn{background:var(--accent);color:#fff;border:0;border-radius:6px;padding:9px 16px;font:inherit;font-weight:600;cursor:pointer}
.msg{margin:6px 0;padding:8px 12px;border-radius:6px;background:var(--card);border:1px solid var(--line)}.msg.bad{border-color:#a33}.msg.ok{border-color:#2a7}td.n,th.n{text-align:right}.stats{display:flex;flex-wrap:wrap;gap:10px;margin:0 0 8px}
.stat{background:var(--card);border:1px solid var(--line);border-radius:8px;padding:8px 14px;min-width:90px}
.stat b{display:block;font-size:20px}.stat small{color:var(--dim)}.tag{color:var(--dim);font-size:13px}
.crumb{font-size:13px;margin:0 0 6px;padding-left:14px}.crumb a{color:var(--dim)}
.cards{display:grid;grid-template-columns:repeat(auto-fill,minmax(280px,1fr));gap:12px}
.card{display:block;background:var(--card);border:1px solid var(--line);border-radius:10px;padding:14px 16px;color:var(--text);text-decoration:none}
.card:hover{border-color:#44444c}.card b{display:block;font-size:18px;border-left:3px solid var(--accent);padding-left:8px;margin-bottom:2px}
.card .full{color:var(--dim);font-size:12px;padding-left:11px;margin-bottom:10px}.card .cday{font-weight:600;font-size:12px;padding-left:11px;margin:-7px 0 10px}
.shead{display:flex;align-items:center;gap:18px;margin-bottom:8px}.shead>div{min-width:0}.shlogo{height:96px;width:auto;flex:none}
@media (max-width:640px){.shead{gap:12px}.shlogo{height:64px}}
.card .slogo{height:120px;display:flex;align-items:center;justify-content:center;margin:2px 0 12px}.card .slogo img{max-height:120px;max-width:100%;object-fit:contain}.card .row{font-size:14px}.card .row span{color:var(--dim)}
.row2{display:flex;gap:8px;flex-wrap:wrap}.row2 input{flex:1 1 260px;max-width:none}form.hook{margin:0 0 6px}
.prov{display:inline-block;font-size:11px;font-weight:700;padding:1px 6px;border-radius:4px;background:#4a3a12;color:#ffcf66;margin-left:6px;vertical-align:1px}
code.key{display:block;padding:10px 12px;background:#000;border:1px solid var(--line);border-radius:6px;word-break:break-all;font-size:14px;margin:8px 0}
.cls{display:inline-block;font-size:11px;font-weight:700;padding:1px 6px;border-radius:4px;background:#2c2c32;color:#ddd;margin-right:4px}
label{display:block;margin:12px 0 4px;color:var(--dim);font-size:13px}
.tabs{display:flex;gap:4px;margin:0 0 18px;border-bottom:1px solid var(--line);flex-wrap:wrap}.tabs a{padding:8px 14px;color:var(--dim);text-decoration:none;border-bottom:2px solid transparent;margin-bottom:-1px}
.tabs a.on{color:var(--text);border-bottom-color:var(--accent)}.tabs .season{margin-left:auto;align-self:center}
select,input[type=number],input[type=date],input[type=time]{color-scheme:dark;padding:7px 9px;border-radius:6px;border:1px solid var(--line);background:var(--card);color:var(--text);font:inherit}
input[type=number]{width:90px}tr.cut td{border-top:2px solid var(--accent)!important}.st{font-size:12px;font-weight:600;color:#ffb84d}.st.good{color:#4fd18b}.st.bad{color:#ff6b6b}
fieldset{min-width:0;border:1px solid var(--line);border-radius:8px;margin:16px 0;padding:6px 16px 14px}legend{padding:0 6px;font-weight:600}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:4px 16px}.chk{display:flex;gap:8px;align-items:center;margin:8px 0;color:var(--text);font-size:14px}
.rules p{margin:6px 0}.pg{display:grid;grid-template-columns:repeat(10,1fr);gap:4px;margin:6px 0 12px;max-width:760px}.pg span{border:1px solid var(--line);border-radius:6px;background:var(--card);text-align:center;padding:4px 2px;line-height:1.25}.pg i{display:block;font-style:normal;font-size:11px;color:var(--dim)}.pg b{font-size:15px}
@media (max-width:640px){.pg{grid-template-columns:repeat(5,1fr)}}
.racts{margin:-8px 0 16px;padding-left:14px;display:flex;gap:8px;flex-wrap:wrap}.racts a.btn{text-decoration:none;display:inline-block;padding:7px 14px}details{margin:14px 0}summary{cursor:pointer;color:var(--dim)}.btn.ghost{background:#2c2c32}input[type=text]{width:100%;max-width:360px;padding:8px 10px;border-radius:6px;border:1px solid var(--line);background:var(--card);color:var(--text);font:inherit}
header{flex-wrap:wrap;row-gap:6px}header .me{flex-wrap:wrap;justify-content:flex-end;column-gap:12px;row-gap:4px}
.lead{display:grid;grid-template-columns:repeat(auto-fill,minmax(160px,1fr));gap:10px;margin:0 0 18px}.lead div{background:var(--card);border:1px solid var(--line);border-radius:8px;padding:10px 12px}
.lead small{display:block;color:var(--dim);font-size:12px}.lead b{font-size:18px}.lead span{display:block;font-size:14px}
th.sort{cursor:pointer;user-select:none}th.sort:hover{color:var(--text)}th.sort.on{color:var(--text)}th.sort.on::after{content:" ▾"}th.sort.on.asc::after{content:" ▴"}
label.up{margin:0 0 0 10px;display:inline;color:var(--link);font-size:13px;cursor:pointer;text-decoration:underline}.ups{font-size:13px;color:var(--dim)}.ups.bad{color:#ff8a8a}
.edrow td{background:var(--card)}.edf{display:grid;grid-template-columns:repeat(auto-fill,minmax(170px,1fr));gap:8px 12px;padding:6px 0;white-space:normal}
.edf label{margin:0;display:flex;flex-direction:column;gap:3px}.edf input{width:100%}.edf .btn{align-self:end}
.grid-r td,.grid-r th{padding:5px 6px;text-align:center}.grid-r td.d{text-align:left;position:sticky;left:0;background:var(--card);z-index:1}
.grid-r .c{border-radius:4px;display:inline-block;min-width:26px;padding:1px 3px}.grid-r .w{background:#6b5313;color:#ffe08a;font-weight:700}
.grid-r .t5{background:#1f4630}.grid-r .t10{background:#1f3550}.grid-r .dnf{color:#ff8a8a}.grid-r .p{display:none}.grid-r.pts .p{display:inline}.grid-r.pts .f{display:none}
.seg2{display:inline-flex;border:1px solid var(--line);border-radius:6px;overflow:hidden;margin:0 0 10px}.seg2 button{background:none;border:0;color:var(--dim);padding:6px 12px;font:inherit;cursor:pointer}
.seg2 button.on{background:#2c2c32;color:var(--text)}time{white-space:nowrap}
.chg{font-size:12px;font-weight:600;width:42px}.chg .up{color:#1e9d46}.chg .dn{color:#d33}.bon{font-size:12px;color:var(--dim);white-space:normal;min-width:120px}
.protest{border:1px solid var(--line);border-radius:8px;padding:2px 14px 10px;margin:10px 0;background:var(--card)}.protest blockquote{margin:6px 0;padding:8px 12px;border-left:3px solid var(--line);color:var(--text);white-space:normal}
.protest details{margin-top:6px}.protest summary{cursor:pointer;color:var(--link);font-size:14px}.dec .grid select,.dec .grid input,.dec input[type=text]{width:100%}
.stw{margin:18px 0 4px;font-size:14px}tr.wd td b,tr.wd td:first-child{text-decoration:line-through;opacity:.6}textarea{width:100%;padding:8px 10px;border-radius:6px;border:1px solid var(--line);background:var(--card);color:var(--text);font:inherit}
input.search{width:100%;max-width:360px;margin:0 0 12px;padding:8px 10px;border-radius:6px;border:1px solid var(--line);background:var(--card);color:var(--text);font:inherit}
__THEME_CSS__</style></head><body><header><a class="brand" href="${BASE}/">__THEME_BRAND__</a>__THEME_SWITCH__<div class="me"><a href="${BASE}/">Series List</a><a href="${BASE}/schedule">Schedule</a><a href="${BASE}/drivers">Drivers</a>${NAV.register ? `<a href="${BASE}/register">Register</a>` : ""}${NAV.signup ? `<a href="${BASE}/signup">Sign up</a>` : ""}${user
  ? `${user.cust ? `<a href="${BASE}/me">My races</a>` : ""}<a href="${BASE}/protests">Protests</a>${user.crew || user.admin ? `<a href="${BASE}/broadcast">Broadcast</a>` : ""}${user.producer || usesRaceControl(user) ? `<a href="${BASE}/downloads">Downloads</a>` : ""}${user.official ? `<a href="${BASE}/history">History</a>${user.admin ? `<a href="${BASE}/accounts">Accounts</a>` : ""}${user.overlord ? `<a href="${BASE}/pay">Pay</a><a href="${BASE}/keys">Overlay keys</a><a href="${BASE}/settings">Settings</a>` : ""}<a href="${BASE}/upload">Upload results</a>` : ""}<span class="tag">${esc(user.name)}</span><form method="post" action="${BASE}/logout"><button class="link">Sign out</button></form>`
  : `<a href="${BASE}/login">${NAV.regOpen ? "Sign in / Register" : "Sign in"}</a>`}</div></header><main>${body}</main>${user && user.help && title !== "Help" ? helpWidget(user) : ""}</body></html>`,
  { status, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });

// a hidden series is off the public lists (home, all-series Schedule and Drivers, Sign up) but works by its own link;
// admins and its directors still see it in the lists
const shown = (sr, user) => !sr.hidden || !!(user && (user.admin || (user.directs || []).includes(sr.id)));
// a series' logo: the uploaded one, else the one built into the site, else none
// a GLR series' built-in logo goes with the series, not the league ID: a past series keeps it, and a series that took
// over a reused league ID doesn't get it
const builtIn = sr => { const k = `series-${sr.was_league || sr.id}.png`; return !sr.reused && ASSETS[k] ? k : ""; };
const logoUrl = sr => sr.logo_at ? `${BASE}/logo/${sr.id}?v=${encodeURIComponent(sr.logo_at)}` : builtIn(sr) ? `${BASE}/theme/${builtIn(sr)}` : "";
const notFound = (what, user) => page("Not found", `<h1>Not found</h1><p class="sub">${esc(what)}</p>`, { status: 404, user });
const driverLink = (id, name) => `<a href="${BASE}/drivers/${id}">${esc(name)}</a>`;
const seriesLink = e => e.slug ? `<a href="${BASE}/${esc(e.slug)}">${esc(e.short_name)}</a>` : esc(e.series_name || "");
const crumb = e => e.slug ? `<p class="crumb"><a href="${BASE}/">GLR</a> › <a href="${BASE}/${esc(e.slug)}">${esc(e.short_name)}</a></p>` : "";
const cls = c => c ? `<span class="cls">${esc(c)}</span>` : "";
const prov = e => e.status === "provisional" ? `<span class="prov" title="Sent by a Producer's overlay. Replaced by the iRacing results file when it's uploaded.">Provisional</span>` : "";
// "Name" for one winner; "[LMP2] Name · [GT3] Name" for a multi-class race
const winnersHtml = ws => ws.map(w => (ws.length > 1 ? cls(w.carClass) : "") + driverLink(w.custId, w.name)).join(" · ");

function raceTable(events, { series = false } = {}) {
  return `<div class="wrap"><table><tr><th>Date</th>${series ? "<th>Series</th>" : ""}<th>Track</th><th>Winner</th><th class="n">Starters</th><th class="n">Laps</th></tr>` +
    events.map(e => `<tr><td><a href="${BASE}/results/${e.subsession_id}">${day(e.start_time)}</a>${prov(e)}</td>${series ? `<td>${seriesLink(e)}</td>` : ""}
      <td>${esc(e.track)}</td><td>${winnersHtml(e.winners)}</td><td class="n">${e.starters}</td><td class="n">${e.laps ?? ""}</td></tr>`).join("") + `</table></div>`;
}

// a time in the viewer's own time zone (Eastern until the page's script runs)
const when = (iso, withDay = true) => { const d = new Date(iso); if (isNaN(d)) return "";
  const et = d.toLocaleString("en-US", { ...(withDay ? { weekday: "short", month: "short", day: "numeric" } : {}), hour: "numeric", minute: "2-digit", timeZone: "America/New_York" }) + " ET";
  return `<time datetime="${d.toISOString()}" data-day="${withDay ? 1 : 0}">${et}</time>`; };
const LOCAL_JS = `<script>document.querySelectorAll('time[datetime]').forEach(t=>{try{const d=new Date(t.getAttribute('datetime'));
t.textContent=d.toLocaleString(undefined,Object.assign(t.dataset.day==='1'?{weekday:'short',month:'short',day:'numeric'}:{},{hour:'numeric',minute:'2-digit',timeZoneName:'short'}));}catch(e){}});</script>`;

function homePage(series, recent, user, next = new Map(), msg = "") {
  msg = msg ? `<div class="msg ok">${esc(msg)}</div>` : "";
  const add = user && user.admin ? `<p><a class="btn" href="${BASE}/series/add" style="text-decoration:none;display:inline-block">Add series</a></p>` : "";
  if (!series.length) return page("VSPEED GLR", `<h1>Results</h1>${msg}<p class="sub">No races uploaded yet.</p>${add}`, { user });
  // The series being raced are in the order of the week (Dec 22, 2026): Monday nights first, through Sunday, by the
  // race night picked on Edit series; series on the same night, and those with no night picked (last), go by name.
  const night = s => { const i = RACE_DAYS.indexOf(s.race_day); return i < 0 ? 7 : i; };
  const now = series.filter(s => !s.past).sort((x, y) => night(x) - night(y) || String(x.short_name).localeCompare(String(y.short_name))), past = series.filter(s => s.past);
  const cards = list => `<div class="cards">` + list.map(s => { const e = s.latestEvent, logo = logoUrl(s); return `<a class="card${logo ? " has-logo" : ""}" href="${BASE}/${esc(s.slug)}">${logo ? `<div class="slogo"><img src="${logo}" alt="${esc(s.short_name)} logo" loading="lazy"></div>` : ""}<b>${esc(s.short_name)}</b>${s.hidden ? ` <span class="cls">Hidden</span>` : ""}<div class="full">${esc(fullName(s))}</div>${RACE_DAYS.includes(s.race_day) && !s.past ? `<div class="cday">${s.race_day} nights</div>` : ""}
      ${e ? `<div class="row"><span>Latest:</span> ${esc(e.track)}, ${day(e.start_time)}</div>
        <div class="row"><span>Won by</span> ${e.winners.map(w => (e.winners.length > 1 ? cls(w.carClass) : "") + esc(w.name)).join(" · ")}</div>` : ""}
      ${next.get(s.id) ? `<div class="row"><span>Next:</span> ${esc(next.get(s.id).track)}, ${when(next.get(s.id).starts_at)}</div>` : ""}
      <div class="row"><span>${s.races} race${s.races === 1 ? "" : "s"} uploaded</span></div></a>`; }).join("") + `</div>`;
  let body = `<h1>Series</h1>${msg}<p class="sub">${now.length} series</p>` + cards(now) + add + (past.length ? `<h2>Past series</h2><p class="tag">Series that have finished. Their results, standings and stats stay here.</p>` + cards(past) : "");
  body += `<h2>Latest races</h2>` + raceTable(recent, { series: true });
  return page("VSPEED GLR results", body + LOCAL_JS, { user });
}

// The Results tab shows one season at a time, the newest first, with the same season box as Standings (Dec 2026;
// before, every season was listed down the page). Races run outside every season stay at the bottom whichever season
// is picked, so they aren't lost.
function seriesPage(sr, user, url, seasons = null) {
  // the box lists every season of the series, the upcoming one too; a season with no races yet says so
  const list = seasons || sr.seasons.filter(se => se.id), picked = url ? pickSeason(list, url) : list[0] || null;
  const season = picked ? sr.seasons.find(se => se.id === picked.id) || null : null;
  let body = seriesTabs(sr, "results", list, picked && picked.id, user);
  if (!sr.seasons.length) body += `<p class="hint">No races uploaded yet.</p>`;
  else if (picked && !season) body += `<h2>${esc(picked.name)}</h2><p class="hint">No races yet in ${esc(picked.name)}.${picked.upcoming ? " It's the upcoming season: its results start with its first race." : ""}</p>`;
  for (const se of sr.seasons.filter(se => se === season || (!se.id && !(picked && picked.upcoming)))) body += `<h2>${esc(se.name)}</h2>` + (!se.id && canEdit(user, sr) ? `<p class="tag">Run outside a season in iRacing, so they don't count in the standings. Open a race and use <b>Add to a season</b> (Manage this race, at the bottom) to count it.</p>` : "") + raceTable(se.events);
  return page(`${sr.short_name} results`, body, { user });
}

const HOOK_LABEL = { results: "Results (when a race is official: podium, class winners, top 10)", standings: "Standings (after each official race)", teams: "Team standings (after each official race)", penalties: "Penalties and result fixes (when a Series Director or Admin adds one)" };
// posts that can be sent again by hand for the latest official race (Send latest): a missed post, or one on demand
const LATEST = ["results", "standings", "teams"];
async function postLatest(db, sr, kind, origin) {
  const last = (await listEvents(db, { series: sr.id })).find(e => e.status === "official");
  if (!last) throw new Error("This series has no official race yet.");
  const ev = await getEvent(db, last.subsession_id);
  const season = { id: ev.season_id, name: ev.season_name || "" };
  if (kind === "results") await enqueue(db, sr.id, "results", "results", ev.subsession_id, resultsPost(ev, origin, await listFixes(db, ev.subsession_id)));
  else if (kind === "standings") await enqueue(db, sr.id, "standings", "standings", ev.subsession_id, standingsPost(sr, season, await seasonStandings(db, sr, season), ev, origin));
  else if (kind === "teams") {
    const teams = await getTeams(db, sr.id, ev.season_id);
    if (!teams.length) throw new Error("This season has no teams yet.");
    await enqueue(db, sr.id, "teams", "teams", ev.subsession_id, teamStandingsPost(sr, season, teamStandings(teams, await seasonStandings(db, sr, season)), ev, origin));
  } else throw new Error("That post can't be sent by hand.");
  return ev;
}

function hooksHtml(sr, queue, note) {
  const masked = u => { const m = /\/webhooks\/(\d+)\/([\w-]+)$/.exec(u || ""); return m ? `Saved (…${esc(m[2].slice(-4))})` : ""; };
  return `<h2 id="discord">Discord posts</h2>${note ? `<div class="msg ${/^(Saved|Removed|Test sent|Sent:)/.test(note) ? "ok" : "bad"}">${esc(note)}</div>` : ""}
  <p class="tag">Paste a webhook link for each channel to post to (in Discord: the channel's settings › Integrations › Webhooks › New Webhook › Copy Webhook URL). The same link can go in more than one box. Anyone with the link can post in that channel, so it's kept like a password and never shown again. Only races from the last 7 days post, so uploading an old season stays quiet.</p>
  ${HOOKS.filter(k => k !== "teams" || sr.teams).map(k => `<form method="post" action="#discord" class="hook"><input type="hidden" name="action" value="hook"><input type="hidden" name="kind" value="${k}">
    <label for="h_${k}">${HOOK_LABEL[k]}${sr[`hook_${k}`] ? ` · <b>${masked(sr[`hook_${k}`])}</b>` : ""}</label>
    <div class="row2"><input type="text" id="h_${k}" name="url" placeholder="${sr[`hook_${k}`] ? "Paste a new link to replace it" : "https://discord.com/api/webhooks/…"}" autocomplete="off" spellcheck="false">
    <button class="btn">Save</button>${sr[`hook_${k}`] ? `<button class="btn ghost" name="test" value="1">Send test</button>${LATEST.includes(k) ? `<button class="btn ghost" name="latest" value="1" onclick="return confirm('Post the ${k === "teams" ? "team standings" : k} for the latest official race to this channel now?')">Send latest</button>` : ""}<button class="btn ghost" name="clear" value="1" onclick="return confirm('Stop posting these?')">Remove</button>` : ""}</div></form>`).join("")}
  ${queue.length ? `<h2>Waiting to post</h2><div class="wrap"><table><tr><th>Post</th><th>Race</th><th>Problem</th><th></th></tr>` + queue.map(q => `<tr><td>${esc(q.kind)}</td>
    <td>${q.subsession_id ? `<a href="${BASE}/results/${q.subsession_id}">${q.subsession_id}</a>` : ""}</td><td style="white-space:normal">${esc(q.last_error || (q.attempts ? "" : "Sending…"))}${q.next_try > 8e15 ? " <b>(stopped)</b>" : ""}</td>
    <td><form method="post" action="#discord" style="display:inline"><input type="hidden" name="action" value="retry"><input type="hidden" name="id" value="${q.id}"><button class="link">Try again</button></form> ·
    <form method="post" action="#discord" style="display:inline"><input type="hidden" name="action" value="discard"><input type="hidden" name="id" value="${q.id}"><button class="link">Discard</button></form></td></tr>`).join("") + `</table></div>` : ""}`;
}

// the series edit page's directors list (admins), once the Series Director role is set
// roles that can't be a series' drivers' role: the staff roles, Pit Crew, Verified and Unverified
const notDriverRoles = async (db, env) => [...await staffRoles(db, env), ...[["Verified", await getSetting(db, "verified_role")], ["Unverified", await getSetting(db, "unverified_role")]].filter(x => x[1]).map(([label, id]) => ({ label, id }))];
const dirOpts = async (db, seriesId, env = null, user = null) => ({ officialRole: await getSetting(db, "official_role"),
  roleChoices: env && user && user.admin ? await givableRoles(env, (await notDriverRoles(db, env)).map(x => x.id)) : null, directors: (await listDirectors(db)).filter(d => d.series_id === seriesId),
  size: await seriesSize(db, seriesId), seasons: await seasonsOf(db, seriesId), others: (await listSeries(db)).filter(x => x.id !== seriesId).map(x => ({ id: x.id, short_name: x.short_name, past: x.past })) });

// what kind of image these bytes are, by their first bytes (not the file's name): PNG, JPG or WebP, else ""
function logoType(b) {
  if (b.length > 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return "image/png";
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b.length > 12 && String.fromCharCode(...b.subarray(0, 4)) === "RIFF" && String.fromCharCode(...b.subarray(8, 12)) === "WEBP") return "image/webp";
  return "";
}

function addSeriesPage(user, err = "", v = {}) {
  const val = k => esc(String(v[k] || ""));
  return page("Add series", `<p class="crumb"><a href="${BASE}/">GLR</a></p><h1>Add series</h1>
    <p class="sub">Add a series before its first race, so its Series Directors, schedule, rules, signups and Discord posts can be set up. A series that has already raced can be added the same way: then upload its old results files.</p>
    ${err ? `<div class="msg bad">${esc(err)}</div>` : ""}
    <form method="post"><label for="lid">iRacing league ID</label><input type="number" id="lid" name="id" min="1" value="${v.past ? "" : val("id")}" style="max-width:200px">
    <p class="tag">The number in the league's address on the iRacing members site. Each series is one iRacing league: results from the overlay, race control and uploaded files find the series by this number, so it has to be right. It can't be changed later.</p>
    <label class="chk"><input type="checkbox" name="past"${v.past ? " checked" : ""}> A past series, with no league ID: for a series that ran in a league now used by another series. Leave the league ID empty, then move its old seasons into it from the other series' Edit page (Move a season).</label>
    <label for="sn">Short name (shown on the site)</label><input type="text" id="sn" name="short_name" maxlength="40" required placeholder="Trucks" value="${val("shortName")}">
    <label for="sl">Address: glrhub.app/…</label><input type="text" id="sl" name="slug" maxlength="40" placeholder="trucks" value="${val("slug")}">
    <p class="tag">Leave the address empty to make it from the short name.</p>
    <label for="fn">Full league name (optional)</label><input type="text" id="fn" name="name" maxlength="120" value="${val("name")}">
    <p class="tag">The first results file fills this in from iRacing.</p>
    <p><button class="btn">Add series</button></p></form>
    <p class="tag">Next, on the series' Edit page: its logo, Discord posts, and Hide from the Series List until it's ready. Assign its Series Directors on Accounts.</p>`, { user });
}

// Admins, on Edit series: set the series aside so its league ID can be used by another series, and move a season
// that landed here to the series it belongs to.
function leagueTools(sr, { seasons = [], others = [] } = {}) {
  const S = `${BASE}/${esc(sr.slug)}/edit`, real = seasons.filter(se => !se.upcoming && se.id);
  let h = `<h2 id="league">League ID</h2>`;
  if (sr.past) h += `<p class="tag">A past series${sr.was_league ? `: it ran in iRacing league ${sr.was_league} until ${day(sr.retired_at)}` : ", with no league ID"}. It takes no new races or signups. A results file from one of its seasons still lands here.</p>`;
  else h += `<p class="tag">iRacing league ${sr.id}. <b>Reuse this league ID:</b> if this iRacing league is being given to another series, set ${esc(sr.short_name)} aside first. It becomes a past series: it keeps its name, address, results, standings and stats, and takes no new races. Its open signups close, and its Series Directors stay with it. Then add the new series with league ID ${sr.id} (Add series). This can't be undone from the site.</p>
    <form method="post" action="${S}#league" onsubmit="return confirm('Set ${esc(sr.short_name).replace(/'/g, "\\'")} aside as a past series and free league ID ${sr.id}? This can\\'t be undone from the site.')"><input type="hidden" name="action" value="retire">
    <label for="rt">Type the series' short name to confirm</label><input type="text" id="rt" name="confirm" maxlength="40" required style="max-width:260px"> <button class="btn">Set aside as a past series</button></form>`;
  if (real.length && others.length) h += `<p class="tag" style="margin-top:14px"><b>Move a season:</b> for a season that belongs to another series (this league ran that series before). Its races, results, penalties, protests and teams go with it.</p>
    <form method="post" action="${S}#league" onsubmit="return confirm('Move this season and all its races to the other series?')"><input type="hidden" name="action" value="move_season">
    <select name="season" required>${real.map(se => `<option value="${se.id}">${esc(se.name)} (${se.races} race${se.races === 1 ? "" : "s"})</option>`).join("")}</select> to
    <select name="to" required><option value="">Pick a series…</option>${others.map(o => `<option value="${o.id}">${esc(o.short_name)}${o.past ? " (past series)" : ""}</option>`).join("")}</select> <button class="btn">Move season</button></form>`;
  return h;
}

// The site owner, at the bottom of Edit series: delete the series and everything in it (Dec 2026). The typed short
// name is the safety step, as for setting a series aside.
function deleteTools(sr, size) {
  const S = `${BASE}/${esc(sr.slug)}/edit`, n = (v, one, many = one + "s") => `${v} ${v === 1 ? one : many}`;
  const has = size ? [[size.seasons, "season"], [size.races, "race"], [size.results, "race result"], [size.scheduled, "schedule line"], [size.penalties, "points penalty", "points penalties"], [size.protests, "protest"], [size.decisions, "stewards' decision"]]
    .filter(x => x[0]).map(x => n(...x)) : [];
  return `<h2 id="delete">Delete this series</h2><p class="tag" style="white-space:normal"><b>Overlord only.</b> Deletes ${esc(sr.short_name)} and everything in it: its seasons, races and results, schedule, rules, teams, penalties, protests, stewards' decisions, signups, Series Directors and logo. Drivers who have no races in any other series go too. <b>This can't be undone from the site.</b> To take a series off the public pages and keep it, use "Hide from the Series List" above.</p>
    <p class="tag" style="white-space:normal">${has.length ? `Right now ${esc(sr.short_name)} has ${has.join(", ")}.` : `Right now ${esc(sr.short_name)} has no races, schedule or penalties.`}</p>
    <form method="post" action="${S}#delete" onsubmit="return confirm('Delete ${esc(sr.short_name).replace(/'/g, "\\'")} and everything in it? This can\\'t be undone.')"><input type="hidden" name="action" value="delete_series">
    <label for="dl">Type the series' short name to confirm</label><input type="text" id="dl" name="confirm" maxlength="40" required autocomplete="off" style="max-width:260px"> <button class="btn" style="background:#b3261e">Delete this series</button></form>`;
}

// The drivers' Discord role on Edit series: a list of the server's roles by name when the bot can be asked (only the
// ones it can give, never a staff role), else a box for the role ID.
function driverRoleField(sr, choices) {
  const cur = sr.driver_role || "";
  if (!choices) return `<label for="dr">Drivers' Discord role (role ID)</label><input type="text" id="dr" name="driver_role" value="${esc(cur)}" maxlength="25" inputmode="numeric" style="max-width:260px">
    <p class="tag">The role this series' drivers have in the GLR Discord (Server Settings › Roles › right-click the role › Copy Role ID). Once the site's Discord bot is set up, this becomes a list to pick from. <b>Nothing uses it yet:</b> it's for driver onboarding, where an approved signup will get this role.</p>`;
  const known = choices.some(c => c.id === cur);
  return `<label for="dr">Drivers' Discord role</label><select id="dr" name="driver_role"><option value="">None</option>${cur && !known ? `<option value="${esc(cur)}" selected>Role ${esc(cur)} (the bot can't give this one)</option>` : ""}${choices.map(c => `<option value="${esc(c.id)}"${c.id === cur ? " selected" : ""}>${esc(c.name)}</option>`).join("")}</select>
    <p class="tag">The role this series' drivers have in the GLR Discord. The list is every role the site's bot can give: staff roles, Pit Crew, Verified and Unverified are left out. <b>Nothing uses it yet:</b> it's for driver onboarding, where an approved signup will get this role.</p>`;
}

function seriesEditPage(sr, user, err = "", queue = [], note = "", { officialRole = "", directors = [], seasons = [], others = [], size = null, roleChoices = null } = {}) {
  return page(`Edit ${sr.short_name}`, `<p class="crumb"><a href="${BASE}/">GLR</a> › <a href="${BASE}/${esc(sr.slug)}">${esc(sr.short_name)}</a></p>
    <h1>Edit series</h1><p class="sub">${esc(fullName(sr))} · ${sr.past ? "past series" : `iRacing league ${sr.id}`}</p>${err ? `<div class="msg bad">${esc(err)}</div>` : ""}
    <form method="post"><label for="sn">Short name (shown on the site)</label><input type="text" id="sn" name="short_name" value="${esc(sr.short_name)}" maxlength="40" required>
    <label for="fn">Full name (the line under the short name)</label><input type="text" id="fn" name="full_name" value="${esc(sr.full_name || "")}" maxlength="120" placeholder="${esc(sr.name || "")}">
    <p class="tag">${sr.past ? "Leave it empty to show the name the series had." : `Leave it empty to show the league's name from iRacing${sr.name ? ` (${esc(sr.name)})` : ""}. One typed here is shown instead, and results files don't change it.`}</p>
    <label for="sl">Address: glrhub.app/…</label><input type="text" id="sl" name="slug" value="${esc(sr.slug)}" maxlength="40">
    <p class="tag">Changing the address breaks old links to this series. Race and driver links aren't affected.</p>
    <label for="rd">Race night</label><select id="rd" name="race_day"><option value="">Not set</option>${RACE_DAYS.map(d => `<option value="${d}"${sr.race_day === d ? " selected" : ""}>${d} nights</option>`).join("")}</select>
    <p class="tag">The night this series races. It shows under the series' name on its pages, as "Monday nights".</p>
    ${user && user.admin ? `<input type="hidden" name="teams_form" value="1"><label class="chk"><input type="checkbox" name="teams"${sr.teams ? " checked" : ""}> Team points (the Warrior points system): a Teams tab with team standings</label>
    <label class="chk"><input type="checkbox" name="hidden"${sr.hidden ? " checked" : ""}> Hide from the Series List: off the home page, the all-series Schedule and Drivers pages and Sign up. It still works by its own link, results still arrive, and Admins and its Series Directors still see it.</label>
    ${driverRoleField(sr, roleChoices)}
    <label class="chk"><input type="checkbox" name="needs_pitcrew"${sr.needs_pitcrew ? " checked" : ""}> Needs Pit Crew membership: signing up for this series will need the Pit Crew role in Discord. Nothing checks it yet.</label>
    <label class="chk"><input type="checkbox" name="broadcast"${sr.broadcast ? " checked" : ""}> This series is broadcast: its races are on the Broadcast page, with a Producer and two Announcer seats.</label>
    <label for="sl2">Usual show length</label><select id="sl2" name="show_len">${LENGTHS.map(l => `<option value="${l}"${(Number(sr.show_len) || 1.5) === l ? " selected" : ""}>${l} hr</option>`).join("")}</select>
    <p class="tag">How long a broadcast of this series usually runs. One show can be given its own length on the Broadcast page.</p>` : ""}
    ${user && user.admin ? `<p class="stw"><b>Series directors:</b> ${directors.length ? directors.map(d => esc(d.name || d.discord_id)).join(", ") : "none yet"}. <a href="${BASE}/accounts">Assign on the Accounts page</a>.</p>
    <p class="tag">Series Directors need the Series Director role in Discord too. They change only their series: its rules, penalties, results uploads and this page.</p>` : ""}
    <p><button class="btn">Save</button></p></form>
    <h2 id="logo">Logo</h2>${logoUrl(sr) ? `<p><img src="${logoUrl(sr)}" alt="${esc(sr.short_name)} logo" style="max-height:110px;max-width:320px"></p>` : `<p class="tag">No logo yet.</p>`}
    <form method="post" action="#logo" enctype="multipart/form-data"><input type="hidden" name="action" value="logo"><input type="file" name="file" accept="image/png,image/jpeg,image/webp" required> <button class="btn">Upload logo</button></form>
    <p class="tag">PNG, JPG or WebP, up to 500 KB. A wide logo with a clear background looks best. It shows on the Series List and at the top of the series' pages.</p>
    ${sr.logo_at ? `<form method="post" action="#logo"><input type="hidden" name="action" value="logo"><input type="hidden" name="remove" value="1"><button class="link">Remove this logo${builtIn(sr) ? " (back to the built-in one)" : ""}</button></form>` : ""}
    ${hooksHtml(sr, queue, note)}${user && user.admin ? leagueTools(sr, { seasons, others }) : ""}${user && user.overlord ? deleteTools(sr, size) : ""}`, { user });
}

function sessionTable(rows, race, inClass, score = null) {
  const sc = race && score;
  return `<div class="wrap"><table><tr><th class="n">Pos</th>${inClass ? `<th class="n">Overall</th>` : ""}<th>#</th><th>Driver</th>${race ? `<th class="n">Start</th><th class="n">Gap</th><th class="n">Laps</th><th class="n">Led</th>` : ""}
    <th class="n">Best lap</th>${race ? `<th class="n">Avg lap</th>` : ""}<th class="n">Inc</th>${race ? `<th>Status</th><th class="n">Pts</th>` : ""}${sc ? "<th>Bonus / penalty</th>" : ""}</tr>` +
    rows.map(r => `<tr><td class="n">${(inClass ? r.class_pos : r.finish_pos) ?? ""}</td>${inClass ? `<td class="n tag">${r.finish_pos ?? ""}</td>` : ""}
      <td>${esc(r.car_number)}</td><td>${driverLink(r.cust_id, r.name)}</td>
      ${race ? `<td class="n">${r.start_pos ?? ""}</td><td class="n">${gap(r, inClass)}</td><td class="n">${r.laps ?? ""}</td><td class="n">${r.laps_led || ""}</td>` : ""}
      <td class="n">${lap(r.best_lap_ms)}</td>${race ? `<td class="n">${lap(r.avg_lap_ms)}</td>` : ""}<td class="n">${r.incidents ?? ""}</td>
      ${race ? `<td>${esc(r.reason_out)}</td><td class="n">${sc ? `<b>${(score[r.cust_id] || {}).pts ?? ""}</b>` : r.league_points ?? ""}</td>` : ""}
      ${sc ? `<td class="bon">${[...((score[r.cust_id] || {}).bonusReasons || []), ...((score[r.cust_id] || {}).reasons || [])].map(esc).join("<br>")}</td>` : ""}</tr>`).join("") + `</table></div>`;
}

// a session's rows, one table per class when there's more than one (classes in the order their best car finished)
function sessionTables(rows, race, label, score = null) {
  const classes = [...new Set(rows.map(r => r.car_class))];
  if (classes.length < 2) return `<h2>${esc(label)}</h2>` + sessionTable(rows, race, false, score);
  return classes.map(c => `<h2>${esc(label)} ${cls(c)}</h2>` + sessionTable(rows.filter(r => r.car_class === c), race, race, score)).join("");
}

function fixesHtml(fixes) {
  if (!fixes.length) return "";
  return `<h2>Corrections</h2><div class="wrap"><table><tr><th>Driver</th><th>Changed</th><th>Reason</th><th>When</th></tr>` +
    fixes.map(f => `<tr><td>${driverLink(f.cust_id, f.name || f.cust_id)}</td><td style="white-space:normal">${Object.entries(f.changes).map(([k, [a, b]]) => `${esc(FIX_FIELDS[k] || k)} ${esc(a ?? "–")} → <b>${esc(b)}</b>`).join(", ")}</td>
      <td style="white-space:normal">${esc(f.reason)}</td><td>${day(f.created_at)}</td></tr>`).join("") + `</table></div>`;
}

const seasonNote = (r, ev) => r.tookOver ? `. It's the first race of a new iRacing season, which took over ${r.tookOver}${ev.season && ev.season.name ? ` as ${ev.season.name}` : ""}` : r.missedUpcoming ? `. It's from a new iRacing season that isn't on ${r.missedUpcoming}'s schedule, so it's a season of its own${ev.season && ev.season.name ? ` (${ev.season.name})` : ""}` : "";
function officialsPanel(ev, msg, seasons = []) {
  const race = (ev.sessions.race || []).slice().sort((a, b) => a.finish_pos - b.finish_pos);
  if (!race.length) return "";
  const D = race.map(r => ({ id: r.cust_id, t: `P${r.finish_pos} #${r.car_number} ${r.name}`, pos: r.finish_pos, laps: r.laps, led: r.laps_led, inc: r.incidents, st: r.reason_out, pts: r.league_points }));
  const n = (name, label, extra = "") => `<label>${label}<br><input type="number" name="${name}" id="fx_${name}" ${extra}></label>`;
  // a season that arrived while an upcoming season was waiting, and wasn't on its schedule: say so, with the by-hand takeover
  const upS = seasons.find(x => x.upcoming), mine = seasons.find(x => x.id === ev.season_id);
  const starts = upS && mine && mine.missed_up ? `<fieldset><legend>Is this the start of ${esc(upS.name)}?</legend><form method="post" action="#fix" onsubmit="return confirm('Make ${esc(String(mine.name).replace(/['"\\]/g, ""))} the season that was prepared as ${esc(String(upS.name).replace(/['"\\]/g, ""))}? Its rules, teams and schedule move to it. This cannot be undone from the site.')"><input type="hidden" name="action" value="starts">
    <p class="tag" style="white-space:normal">${esc(mine.name)} is a new iRacing season that arrived while <b>${esc(upS.name)}</b> was waiting, and this race wasn't on ${esc(upS.name)}'s schedule (within a day and a half of one of its races), so the site kept them apart. If it was an exhibition or a test, leave it. If it really is the first race of ${esc(upS.name)}, press the button: ${esc(mine.name)} gets the rules, teams and schedule prepared for it.</p>
    <p><button class="btn ghost">This race starts ${esc(upS.name)}</button></p></form></fieldset>` : "";
  return `<h2 id="fix">Manage this race</h2>${msg ? `<div class="msg ${/^(Fixed|Marked|Added|Done)/.test(msg) ? "ok" : "bad"}">${esc(msg)}</div>` : ""}${starts}
  ${ev.series_id && !ev.season_id && seasons.length ? `<fieldset><legend>Add to a season</legend><form method="post" action="#fix"><input type="hidden" name="action" value="season">
    <p class="tag">This race was run outside the series' season in iRacing, so it's listed under Other races and doesn't count in the standings. Add it to a season to count it like any other race. Uploading the results file again won't take it back out.</p>
    <label for="se_id">Season</label><select id="se_id" name="season">${seasons.map(x => `<option value="${x.id}">${esc(x.name)}</option>`).join("")}</select>
    <p><button class="btn">Add to season</button></p></form></fieldset>` : ""}
  ${ev.status === "provisional" ? `<fieldset><legend>Official results</legend><form method="post" action="#fix"><input type="hidden" name="action" value="official">
    <p class="tag">These results came from the broadcast overlay. Check them (fix anything below first), then mark them official. That posts them to the series' Discord channels if they're set up. Uploading the iRacing results file also makes them official.</p>
    <p><button class="btn">Mark results official</button></p></form></fieldset>` : ""}
  <fieldset><legend>Fix a result</legend>
  <form method="post" action="#fix"><input type="hidden" name="action" value="fix">
    <label for="fx_d">Driver</label><select id="fx_d" name="cust">${D.map(d => `<option value="${d.id}">${esc(d.t)}</option>`).join("")}</select>
    <div class="grid">${n("finish_pos", "Finish", `min="1" max="${race.length}"`)}${n("laps", "Laps")}${n("laps_led", "Laps led")}${n("incidents", "Incidents")}${n("league_points", "League points")}</div>
    <label for="fx_reason_out">Status</label><input type="text" id="fx_reason_out" name="reason_out" list="fx_sts" maxlength="40">
    <datalist id="fx_sts"><option value="Running"><option value="Disqualified"><option value="Disconnected"><option value="Retired"></datalist>
    <label for="fx_why">Reason (shown on this page)</label><input type="text" id="fx_why" name="reason" maxlength="200" required>
    <p class="tag">Change only what's wrong. A new finish moves the other drivers up or down to make room. To disqualify, set the status to Disqualified and the finish to ${race.length} (last). Re-uploading the iRacing file replaces the results and these fixes.</p>
    <p><button class="btn">Save fix</button></p></form></fieldset>
  <fieldset><legend>Remove this race</legend>
  <form method="post" onsubmit="return confirm('Remove this race from the site? Its results, penalties and fixes are deleted and the standings recalculate. You can upload it again later.')">
    <input type="hidden" name="action" value="delete"><p class="tag">For a race uploaded by mistake or to the wrong series. Its results, penalties and fixes are deleted; you can upload it again later.</p>
    <p><button class="btn ghost">Remove this race</button></p></form></fieldset>
<script>const D=${JSON.stringify(D).replace(/</g, "\\u003c")},S=document.getElementById('fx_d');
const fill=()=>{const d=D.find(x=>String(x.id)===S.value)||D[0];for(const [k,v] of [['finish_pos',d.pos],['laps',d.laps],['laps_led',d.led],['incidents',d.inc],['league_points',d.pts],['reason_out',d.st]]){const e=document.getElementById('fx_'+k);e.value=v??'';}};
S.onchange=fill;fill();</script>`;
}

function resultPage(ev, user, { fixes = [], edit = false, msg = "", score = null, seasons = [] } = {}) {
  const facts = [ev.laps != null && `${ev.laps} laps`, ev.cautions != null && `${ev.cautions} caution${ev.cautions === 1 ? "" : "s"}${ev.caution_laps ? ` (${ev.caution_laps} laps)` : ""}`,
    ev.lead_changes != null && `${ev.lead_changes} lead changes`, ev.sof && `SOF ${ev.sof}`].filter(Boolean).join(" · ");
  let body = crumb(ev) + `<h1>${esc(ev.track)}${prov(ev)}</h1>${ev.status === "provisional" ? `<p class="hint" style="padding-left:14px">Provisional: sent by the broadcast overlay at the end of the race. It's replaced by the official iRacing results file when that's uploaded, which also adds league points, qualifying and practice.</p>` : ""}<p class="sub">${day(ev.start_time)}${ev.season_name ? " · " + esc(ev.season_name) : ""}${facts ? " · " + facts : ""}</p>`;
  const nd = (ev.decisions || []).length, SW = `${BASE}/results/${ev.subsession_id}/stewards`;
  body += `<p class="racts"><a class="btn ghost" href="${SW}">Stewards' report${nd ? ` · ${nd} decision${nd === 1 ? "" : "s"}` : ""}</a><a class="btn ghost" href="${SW}#file">File a protest</a></p>`;
  const names = { race: "Race", qualify: "Qualifying", practice: "Practice", warmup: "Warmup" };
  for (const s of ["race", "qualify", "warmup", "practice", ...Object.keys(ev.sessions).filter(k => !names[k])])
    if (ev.sessions[s]) body += sessionTables(ev.sessions[s], s === "race", names[s] || s, s === "race" ? score && score.points : null)
      + (s === "race" && score && score.note ? `<p class="tag">${score.note}</p>` : "") + (s === "race" ? fixesHtml(fixes) : "");
  body += `<p class="stw"><a href="${SW}">Stewards' report</a>${nd ? ` · ${nd} decision${nd === 1 ? "" : "s"}` : ""} · drivers in this race can file a protest there</p>`;
  body += `<p class="tag">iRacing session ${ev.subsession_id}</p>`;
  if (edit) body += officialsPanel(ev, msg, seasons);
  return page(`${ev.track} results`, body, { user });
}

/* ---------- stewards: protests and decisions ---------- */

// penalties given during the race: was it served? (from race control)
const servedText = d => {
  if (!["drivethrough", "stopgo", "eol"].includes(d.kind)) return "";
  const sim = (d.info || {}).sim;
  if (!sim) return "";
  return sim.state === "served" ? ` <span class="st good">served${sim.servedLap != null ? " lap " + esc(sim.servedLap) : ""}</span>`
    : ["notTaken", "failed", "cleared"].includes(sim.state) ? ` <span class="st bad">not served</span>` : "";
};
const carName = (num, name) => `${num ? `#${esc(num)} ` : ""}${esc(name || "")}`;
const STATUS = { open: ["Open", ""], decided: ["Decided", "good"], withdrawn: ["Withdrawn", "bad"] };
const statusTag = p => `<span class="st ${STATUS[p.status]?.[1] || ""}">${STATUS[p.status]?.[0] || esc(p.status)}</span>`;
const who = p => `${carName(p.filer_number, p.filer_name)}${p.against_cust ? ` <span class="tag">protests</span> ${carName(p.against_number, p.against_name)}` : ""}`;

// a steward never decides about their own car or a protest they're in: the one who filed it, or the one it's against
// (as far as the site knows who they are: the driver they linked to their Discord account). Nov 7, 2026.
const involvedIn = (user, p) => !!(user && user.cust && p && (p.filer_cust === user.cust || p.against_cust === user.cust));
const OWN_PROTEST = "You're involved in this protest, so another steward decides it.";
const OWN_CAR = "That's your own car: another steward makes decisions about you.";

// change a decision after further review: penalty, amount and reason (the driver stays the same)
const editForm = d => `<form method="post" action="#top" class="dec"><input type="hidden" name="action" value="edit"><input type="hidden" name="id" value="${d.id}">
  <p><b>Change this decision</b> <span class="tag">(after further review)</span></p>
  <div class="grid"><label>Decision<br><select name="kind">${Object.entries(KINDS).map(([k, t]) => `<option value="${k}"${k === d.kind ? " selected" : ""}>${t}</option>`).join("")}</select></label>
  <label>Points / places / seconds<br><input type="number" name="amount" min="0" max="999" value="${AMOUNT[d.kind] ? Math.abs(d.amount) : ""}"></label></div>
  <label>Reason (public, on the report)</label><input type="text" name="reason" maxlength="300" required value="${esc(d.reason || "")}">
  <p><button class="btn">Save change</button> <button type="button" class="link" onclick="this.closest('tr').hidden=true">Cancel</button> <span class="tag">Results and standings update straight away. The report shows what it was.</span></p></form>`;

function decisionForm(ev, race, { protest = null, self = null } = {}) {
  const pre = protest && protest.against_cust;
  race = race.filter(r => r.cust_id !== self);           // never offered a decision about themselves
  return `<form method="post" action="#p${protest ? protest.id : "new"}" class="dec"><input type="hidden" name="action" value="decide">${protest ? `<input type="hidden" name="protest" value="${protest.id}">` : ""}
    <div class="grid"><label>Driver<br><select name="cust">${race.map(r => `<option value="${r.cust_id}"${r.cust_id === pre ? " selected" : ""}>P${r.finish_pos} ${carName(r.car_number, r.name)}</option>`).join("")}</select></label>
    <label>Decision<br><select name="kind">${Object.entries(KINDS).map(([k, t]) => `<option value="${k}">${t}</option>`).join("")}</select></label>
    <label>Points / places / seconds<br><input type="number" name="amount" min="0" max="999" placeholder="for points, places or seconds"></label></div>
    <label>Reason (public, on the report)</label><input type="text" name="reason" maxlength="300" required>
    <p><button class="btn">Save decision</button></p></form>`;
}

// The Decisions table on a stewards' report: where each row came from, the lap it was made on, and tick boxes and
// sortable headings so a long race-night list can be narrowed down (Nov 2026, from a Series Director's feedback).
//   iRacing: a steward's call in race control on something iRacing flagged itself (its own black flag, warning or DQ)
//   Race Control: any other call made live in race control
//   Stewards: decided on the site afterwards (a protest, or a review)
const IRACING_FLAGS = new Set(["penalty", "warning", "dq"]);
const decFrom = d => d.source !== "race control" ? "Stewards" : IRACING_FLAGS.has(((d.info || {}).incident || {}).type) ? "iRacing" : "Race Control";
const decLap = d => { const l = (d.info || {}).lap, n = Number(l); return l != null && l !== "" && Number.isFinite(n) ? n : ""; };
function decFilters(decs) {
  const types = [...new Set(decs.map(d => KINDS[d.kind] || d.kind))], from = ["iRacing", "Race Control", "Stewards"].filter(f => decs.some(d => decFrom(d) === f));
  if (decs.length < 2 || (types.length < 2 && from.length < 2)) return "";
  const box = (k, v) => `<label><input type="checkbox" name="${k}" value="${esc(v)}" checked> ${esc(v)}</label>`;
  return `<style>#decf{display:flex;flex-wrap:wrap;gap:4px 14px;align-items:center;margin:0 0 8px;font-size:14px}#decf b{font-weight:600}#decf label{display:inline-flex;gap:5px;align-items:center}#decf .sep{width:1px;height:16px;background:var(--line,#8884)}</style>
    <div id="decf"><b>Show:</b>${types.length > 1 ? types.map(t => box("type", t)).join("") : ""}${types.length > 1 && from.length > 1 ? `<span class="sep"></span>` : ""}${from.length > 1 ? `<b>From:</b>` + from.map(f => box("from", f)).join("") : ""}<span class="tag" id="decn"></span></div>
    <p class="tag" style="margin:0 0 8px">Untick a box to hide those rows; click a heading to sort by lap, driver, decision or where it came from. ${from.includes("iRacing") ? "From iRacing: a steward's call on something iRacing flagged itself. " : ""}</p>`;
}
const DEC_JS = `<script>(()=>{const t=document.getElementById('decs');if(!t)return;const hs=[...t.querySelectorAll('th.sort')],bodies=()=>[...t.querySelectorAll('tbody.dec')];
hs.forEach(h=>h.onclick=()=>{const k=h.dataset.k,asc=h.classList.contains('on')?!h.classList.contains('asc'):true;hs.forEach(x=>x.classList.remove('on','asc'));h.classList.add('on');if(asc)h.classList.add('asc');
const v=b=>{const d=b.dataset[k];return d===undefined||d===''?null:isNaN(+d)?d.toLowerCase():+d;};
bodies().map((b,i)=>[b,i]).sort((a,b)=>{const x=v(a[0]),y=v(b[0]);if(x===null||y===null)return x===y?a[1]-b[1]:x===null?1:-1;return (x<y?-1:x>y?1:0)*(asc?1:-1)||a[1]-b[1];}).forEach(([b])=>t.appendChild(b));});
const f=[...document.querySelectorAll('#decf input')],n=document.getElementById('decn');
const go=()=>{const on=k=>{const c=f.filter(x=>x.name===k);return c.length?new Set(c.filter(x=>x.checked).map(x=>x.value)):null;},ty=on('type'),fr=on('from');let s=0;const all=bodies();
all.forEach(b=>{b.hidden=!((!ty||ty.has(b.dataset.type))&&(!fr||fr.has(b.dataset.from)));if(!b.hidden)s++;});if(n)n.textContent=s===all.length?'':'Showing '+s+' of '+all.length;};
f.forEach(c=>c.onchange=go);})();</script>`;

function stewardsPage(ev, user, { protests = [], steward = false, msg = "", report = null } = {}) {
  const race = (ev.sessions.race || []).slice().sort((a, b) => a.finish_pos - b.finish_pos);
  const decs = ev.decisions || [];
  // A protest is shown only to the stewards (Race Control, the series' directors, Admins, the site owner) and to the
  // two drivers in it: the one who filed it and the one it's against (Dec 2026). Until then the report showed everyone
  // who protested whom. The decisions stay public; only the "(protest 12)" note on one is kept to the same people.
  const sees = p => !!p && (steward || involvedIn(user, p));
  const shown = protests.filter(sees);
  const ok = /^(Protest filed|Decision saved|Linked|Removed|Withdrawn|Reopened|Closed|Sent)/.test(msg);
  let body = crumb(ev) + `<h1>Stewards: ${esc(ev.track)}</h1><p class="sub">${day(ev.start_time)}${ev.season_name ? " · " + esc(ev.season_name) : ""} · <a href="${BASE}/results/${ev.subsession_id}">Results</a></p>`
    + (msg ? `<div class="msg ${ok ? "ok" : "bad"}">${esc(msg)}</div>` : "");
  // the decisions: the report everyone sees
  if (steward) body += `<style>tr.editrow td{background:var(--card);white-space:normal}tr.editrow .grid{display:flex;gap:12px;flex-wrap:wrap}tr.editrow input[type=text]{max-width:640px}</style>`;
  body += `<h2>Decisions</h2>`;
  // the series' directors and admins: send this race's penalties to the penalties channel by hand
  if (report) body += report.hook
    ? `<form method="post" action="#top" style="margin:0 0 10px" onsubmit="return confirm('Send this race\\'s penalty report to the penalties Discord channel?')"><input type="hidden" name="action" value="report"><button class="btn">Send penalty report to Discord</button>
      <span class="tag">One post with every penalty on this race (warnings, race control's calls, points penalties). Withdrawn calls and no action are left out.</span></form>`
    : `<p class="tag">To send this race's penalty report to Discord, add a Penalties webhook on <a href="${BASE}/${report.slug}/edit">Edit series</a>.</p>`;
  body += (decs.length ? decFilters(decs) + `<div class="wrap"><table id="decs"><tr><th class="n sort on asc" data-k="lap">Lap</th><th class="sort" data-k="driver">Driver</th><th class="sort" data-k="type">Decision</th><th class="sort" data-k="from">From</th><th>Reason</th><th>When</th>${steward ? "<th></th>" : ""}</tr>` +
    decs.map(d => { const off = d.status === "withdrawn", rc = d.source === "race control", info = d.info || {}, lap = decLap(d);
      return `<tbody class="dec" data-lap="${lap}" data-driver="${esc(d.name || d.cust_id)}" data-type="${esc(KINDS[d.kind] || d.kind)}" data-from="${decFrom(d)}"><tr${off ? ' class="wd"' : ""}><td class="n">${lap}</td><td>${driverLink(d.cust_id, `${d.car_number ? "#" + d.car_number + " " : ""}${d.name || d.cust_id}`)}</td>
      <td><b>${esc(decisionText(d))}</b>${servedText(d)}</td><td>${decFrom(d)}</td>
      <td style="white-space:normal">${esc(d.reason)}${d.protest_id && sees(protests.find(p => p.id === d.protest_id)) ? ` <span class="tag">(protest ${d.protest_id})</span>` : ""}${d.edited_at ? `<br><span class="tag">Changed ${day(d.edited_at)} by ${esc(whoName(d.edited_by))}, was ${esc(d.edited_from || "")}</span>` : ""}${off ? `<br><span class="tag">Withdrawn${d.withdrawn_reason ? ": " + esc(d.withdrawn_reason) : ""}</span>` : ""}</td><td>${day(d.made_at)}</td>
      ${steward ? `<td>${off || d.cust_id === (user && user.cust) || involvedIn(user, protests.find(p => p.id === d.protest_id)) ? "" : `<button type="button" class="link" onclick="const r=this.closest('tr').nextElementSibling;r.hidden=!r.hidden">Edit</button> `}${off || d.cust_id === (user && user.cust) || involvedIn(user, protests.find(p => p.id === d.protest_id)) ? "" : rc ? `<form method="post" action="#top" onsubmit="return confirm('Withdraw this race control call? It stays on the report, crossed out, and anything it changed goes back. Race control can\\'t bring it back.')"><input type="hidden" name="action" value="undo"><input type="hidden" name="id" value="${d.id}"><button class="link">Withdraw</button></form>`
        : `<form method="post" action="#top" onsubmit="return confirm('Take this decision back? Any points or places it changed go back too.')"><input type="hidden" name="action" value="undo"><input type="hidden" name="id" value="${d.id}"><button class="link">Take back</button></form>`}</td>` : ""}</tr>${steward && !(off || d.cust_id === (user && user.cust) || involvedIn(user, protests.find(p => p.id === d.protest_id))) ? `<tr class="editrow" hidden><td colspan="7">${editForm(d)}</td></tr>` : ""}</tbody>`; }).join("") + `</table></div>` + DEC_JS
    : `<p class="hint">No decisions for this race.</p>`);
  // the protests: who protested whom, and where it stands. What was written is for the stewards and the driver who filed it.
  body += `<h2>Protests</h2>`;
  if (!steward) body += `<p class="tag">Protests are shown only to the stewards and to the drivers in them.${shown.length ? "" : user ? " There are none here that involve you." : " Sign in to see one that involves you."}</p>`;
  else if (!protests.length) body += `<p class="hint">No protests filed.</p>`;
  for (const p of shown) {
    const mine = user && user.cust && p.filer_cust === user.cust;
    const pd = decs.filter(d => d.protest_id === p.id);
    body += `<div class="protest" id="p${p.id}"><p><b>Protest ${p.id}</b> · ${who(p)}${p.lap ? ` · ${esc(p.lap)}` : ""} · ${statusTag(p)}${pd.length ? ` · ${pd.map(d => esc(`${d.name || ""}: ${decisionText(d)}`)).join("; ")}` : ""}</p>`;
    if (steward || mine) body += `<blockquote>${esc(p.what).replace(/\n/g, "<br>")}${p.video ? `<br><a href="${esc(p.video)}" target="_blank" rel="noopener noreferrer">Video</a>` : ""}</blockquote><p class="tag">Filed ${day(p.created_at)}${steward ? ` by ${esc(whoName(p.filed_by))}` : ""}</p>`;
    if (mine && p.status === "open") body += `<form method="post" action="#p${p.id}" onsubmit="return confirm('Withdraw your protest?')"><input type="hidden" name="action" value="withdraw"><input type="hidden" name="id" value="${p.id}"><button class="link">Withdraw</button></form>`;
    if (steward && involvedIn(user, p)) body += `<p class="tag">${OWN_PROTEST}</p>`;
    else if (steward && p.status === "open") body += `<details><summary>Decide this protest</summary>${decisionForm(ev, race, { protest: p, self: user.cust })}
      <form method="post" action="#p${p.id}"><input type="hidden" name="action" value="close"><input type="hidden" name="id" value="${p.id}"><p class="tag">Or close it without a decision (filed by mistake, a duplicate): <button class="link">Close</button></p></form></details>`;
    if (steward && p.status !== "open" && !involvedIn(user, p)) body += `<form method="post" action="#p${p.id}"><input type="hidden" name="action" value="reopen"><input type="hidden" name="id" value="${p.id}"><button class="link">Reopen</button></form>`;
    body += `</div>`;
  }
  // filing a protest
  body += `<h2 id="file">File a protest</h2>`;
  const inRace = user && user.cust && race.some(r => r.cust_id === user.cust);
  if (!user) body += `<p class="hint">Drivers in this race can file a protest. <a href="${BASE}/login?back=${encodeURIComponent(`${BASE}/results/${ev.subsession_id}/stewards#file`)}">Sign in with Discord</a> first.</p>`;
  else if (!user.cust) body += `<form method="post" action="#file"><input type="hidden" name="action" value="link">
    <p class="hint">First, which driver are you? You only do this once. It's how the stewards know who filed.</p>
    <label for="me">You are</label><select id="me" name="cust">${race.map(r => `<option value="${r.cust_id}">${carName(r.car_number, r.name)}</option>`).join("")}</select>
    <p><button class="btn ghost">That's me</button></p></form>`;
  else if (!inRace) body += `<p class="hint">You're signed in as ${esc(user.driverName || "a driver")}, who wasn't in this race. Only drivers in the race can protest it. <a href="${BASE}/protests">Not you?</a></p>`;
  else body += `<form method="post" action="#file"><input type="hidden" name="action" value="protest">
    <label for="vs">Driver you're protesting</label><select id="vs" name="against"><option value="">Nobody in particular (a general incident)</option>${race.filter(r => r.cust_id !== user.cust).map(r => `<option value="${r.cust_id}">${carName(r.car_number, r.name)}</option>`).join("")}</select>
    <label for="lap">Where (lap, turn)</label><input type="text" id="lap" name="lap" maxlength="40" placeholder="e.g. lap 42, turn 3">
    <label for="what">What happened</label><textarea id="what" name="what" rows="5" maxlength="2000" required></textarea>
    <label for="vid">Video link (optional: YouTube, Twitch clip, Streamable...)</label><input type="text" id="vid" name="video" maxlength="500" placeholder="https://">
    <p class="tag">The stewards see what you write. Only the stewards, you and the driver you protest can see that the protest was made; the stewards' decision is shown to everyone.</p>
    <p><button class="btn">File protest</button></p></form>`;
  if (steward) body += `<h2 id="pnew">Stewards' decision</h2><p class="tag">A decision without a protest (something the stewards saw themselves). It shows on the report, changes the results for places and disqualifications, and goes on the series' penalties for points.</p>` + decisionForm(ev, race, { self: user.cust });
  return page(`Stewards: ${ev.track}`, body, { user });
}

const protestRow = p => `<tr><td><a href="${BASE}/results/${p.subsession_id}/stewards#p${p.id}">${p.id}</a></td><td>${esc(p.series || "")}</td><td><a href="${BASE}/results/${p.subsession_id}/stewards">${esc(p.track)}</a><br><span class="tag">${day(p.start_time)}</span></td>
    <td style="white-space:normal">${who(p)}${p.lap ? ` <span class="tag">· ${esc(p.lap)}</span>` : ""}</td><td>${statusTag(p)}</td><td>${day(p.created_at)}</td></tr>`;
const protestTable = list => `<div class="wrap"><table><tr><th>#</th><th>Series</th><th>Race</th><th>Protest</th><th>Status</th><th>Filed</th></tr>${list.map(protestRow).join("")}</table></div>`;

function protestsPage(user, { open = [], recent = [], mine = [], steward = false, msg = "" } = {}) {
  let body = `<h1>Protests</h1>${msg ? `<div class="msg bad">${esc(msg)}</div>` : ""}`;
  if (steward) body += `<h2>Open</h2>` + (open.length ? protestTable(open) : `<p class="hint">No open protests.</p>`) + (recent.length ? `<h2>Recently closed</h2>` + protestTable(recent) : "");
  body += `<h2>Yours</h2>`;
  if (user.cust) body += `<p class="sub">Signed in as driver ${driverLink(user.cust, user.driverName || user.cust)}. <a href="${BASE}/me/driver?back=${BASE}/protests">Not you?</a></p>`
    + (mine.length ? protestTable(mine) : `<p class="hint">You haven't filed any protests. To file one, open the race's results and go to its stewards' report.</p>`);
  else body += `<p class="hint">Only drivers can file protests. <a href="${BASE}/me/driver?back=${BASE}/protests">Which driver are you?</a></p>`;
  return page("Protests", body, { user });
}

// who can sign race control in: the Race Control role, a series director (role + an assigned series), an admin
const usesRaceControl = user => !!user && (user.steward || (user.directs || []).length > 0);

// the programs, for the accounts that use them: producers the broadcast overlay, stewards race control
function downloadsPage(user, rel) {
  const link = what => `<p><a class="btn" href="${esc(rel.url)}" rel="noopener">${what}</a> ${rel.tag ? `<span class="tag">${esc(rel.tag)} · from GitHub</span>` : `<span class="tag">the latest version, on GitHub</span>`}</p>`;
  const steps = (start, after, signin) => `<ol class="steps">
    <li>Download the zip. Right-click it &gt; <b>Properties</b> &gt; tick <b>Unblock</b> &gt; <b>OK</b> (otherwise Windows warns about every start file).</li>
    <li>Extract it to a folder that isn't synced by OneDrive, for example <code>C:\\VSPEED</code>.</li>
    <li>Double-click <b>${start}</b>. The first start sets itself up in about a minute; leave the window open.${after}</li>
    <li>${signin}</li></ol>`;
  let body = `<h1>Downloads</h1><p class="sub">One program with two start files: the broadcast overlay for Producers, race control for stewards. Once it's installed, it keeps itself up to date.</p>`;
  if (user.producer) body += `<h2>Broadcast overlay</h2>` + link("Download the VSPEED broadcast overlay")
    + steps("start.bat", "", "In the control panel: <b>Setup &gt; League site upload &gt; Sign in with Discord</b>, then press Allow on this site.");
  if (usesRaceControl(user)) body += `<h2>Race control</h2>` + link("Download VSPEED race control")
    + steps("start-race-control.bat", " It also puts a <b>VSPEED Race Control</b> shortcut on your desktop: use that from then on.", "Press <b>Sign in</b> on race control's league site bar, then press Allow on this site.");
  body += `<p class="tag">The zip is the whole VSPEED project, so it also holds the code for this site and the announcer relay: you can ignore those folders.</p>`;
  return page("Downloads", body, { user });
}

// asked once after signing in: which driver are you? (or "I don't race")
function whichDriverPage(user, { q = "", found = [], back = "/", first = false, claims = [], msg = "" } = {}) {
  const b = `<input type="hidden" name="back" value="${esc(back)}">`;
  let body = `<h1>Which driver are you?</h1>`;
  if (msg) body += `<div class="msg bad">${esc(msg)}</div>`;
  body += `<p class="sub">${first ? "One quick question, only this once. " : ""}Linking your Discord account to your iRacing driver lets you file protests and see your races, protests and the stewards' decisions about you in one place.</p>`;
  if (user.cust) body += `<p class="hint">You're linked to ${driverLink(user.cust, user.driverName || user.cust)}. Pick another driver below only if that's wrong.</p>`;
  else if (user.noDriver) body += `<p class="hint">You said you don't race. If you do now, find yourself below.</p>`;
  for (const c of claims) body += `<div class="msg">Waiting for an admin: you said you're ${esc(c.driver || c.cust_id)}, who is linked to another Discord account. An Admin will sort it out; nothing changes until then.</div>`;
  body += `<form method="get" class="dec"><input type="hidden" name="back" value="${esc(back)}"><label for="q">Your name in iRacing</label>
    <input type="text" id="q" name="q" value="${esc(q)}" maxlength="60" autocomplete="off" class="search"> <button class="btn ghost">Search</button></form>`;
  if (q && !found.length) body += `<p class="hint">No driver by that name has raced here. Try your last name, or your iRacing ID.</p>`;
  if (found.length) body += `<div class="wrap"><table><tr><th>Driver</th><th class="n">iRacing ID</th><th></th></tr>` + found.map(d => `<tr><td>${driverLink(d.cust_id, d.name)}${d.also ? ` <span class="tag">raced as ${esc(d.also)}</span>` : ""}</td>
      <td class="n">${d.cust_id}</td><td><form method="post">${b}<input type="hidden" name="cust" value="${d.cust_id}"><button class="btn ghost">${d.cust_id === user.cust ? "That's me (now)" : "That's me"}</button></form>${d.taken && d.cust_id !== user.cust ? ` <span class="tag">already linked: goes to an Admin</span>` : ""}</td></tr>`).join("") + `</table></div>`;
  body += `<form method="post" style="margin-top:18px">${b}<input type="hidden" name="cust" value="0"><button class="btn ghost">I don't race</button>
    <a class="tag" style="margin-left:12px" href="${esc(back)}">Ask me later</a></form>`;
  return page("Which driver are you?", body, { user });
}

// a linked driver's own page: their races, protests by or about them, and the stewards' decisions about them
function myRacesPage(user, d, { protests = [], decisions = [] } = {}) {
  let body = `<h1>My races</h1><p class="sub">${driverLink(d.cust_id, d.name)} · iRacing ID ${d.cust_id} · <a href="${BASE}/drivers/${d.cust_id}/info">Edit my info</a> · <a href="${BASE}/me/driver?back=${BASE}/me">Not you?</a></p>`;
  const races = [...d.races].sort((a, b) => String(b.start_time).localeCompare(String(a.start_time)));
  body += `<h2>Races</h2>` + (races.length ? statCards(races) + `<div class="wrap"><table><tr><th>Date</th><th>Series</th><th>Track</th><th class="n">Start</th><th class="n">Finish</th><th class="n">Inc</th><th class="n">Pts</th><th></th></tr>` +
    races.slice(0, 40).map(x => `<tr><td><a href="${BASE}/results/${x.subsession_id}">${day(x.start_time)}</a></td><td>${x.slug ? `<a href="${BASE}/${esc(x.slug)}">${esc(x.short_name)}</a>` : esc(x.series_name || "")}</td><td>${esc(x.track)}</td>
      <td class="n">${x.start_pos ?? ""}</td><td class="n">${x.class_count > 1 ? cls(x.car_class) : ""}${place(x) ?? ""}<span class="tag"> / ${x.class_count > 1 ? x.class_starters : x.starters}</span></td><td class="n">${x.incidents ?? ""}</td>
      <td class="n">${x.pts ?? ""}</td><td><a class="tag" href="${BASE}/results/${x.subsession_id}/stewards">Stewards</a></td></tr>`).join("") + `</table></div>` +
    (races.length > 40 ? `<p class="hint">The 40 most recent. Every race is on your <a href="${BASE}/drivers/${d.cust_id}">driver page</a>.</p>` : "")
    : `<p class="hint">No races here yet.</p>`);
  body += `<h2>Protests</h2><p class="tag">Filed by you or against you.</p>` + (protests.length ? protestTable(protests) : `<p class="hint">None.</p>`);
  body += `<h2>Stewards' decisions</h2>` + (decisions.length ? `<div class="wrap"><table><tr><th>Race</th><th>Series</th><th>Decision</th><th>Reason</th><th>From</th></tr>` +
    decisions.map(x => `<tr class="${x.status === "withdrawn" ? "wd" : ""}"><td><a href="${BASE}/results/${x.subsession_id}/stewards">${esc(x.track)}</a><br><span class="tag">${day(x.start_time)}</span></td><td>${esc(x.series || "")}</td>
      <td><b>${esc(decisionText(x))}</b>${x.status === "withdrawn" ? ` <span class="tag">withdrawn</span>` : ""}</td><td style="white-space:normal">${esc(x.reason)}</td><td>${x.source === "race control" ? "Race control" : x.protest_id ? `Protest ${x.protest_id}` : "Stewards"}</td></tr>`).join("") + `</table></div>`
    : `<p class="hint">None.</p>`);
  return page("My races", body, { user });
}

// admins: every Discord account that has signed in, its driver, and claims on a driver someone else has

/* ---------- driver registration (register.js): the Register page and the Admins' list ---------- */
// the Discord role line on a registration: given, or why not yet
const regRole = r => r.roles_at ? `<span class="st good">Given</span> ${day(r.roles_at)}` : `<span class="st bad">Not yet</span> ${esc(r.roles_error || "Waiting.")}`;
function registerPage(user, { open = false, reg = null, v = {}, msg = "", signups = false, verifiedSet = false, q = "", found = [], claims = [], back = "", first = false, change = false } = {}) {
  let body = `<h1>Register</h1><p class="sub">Tell GLR HUB who you are, once. It gives you the Verified role in the GLR Discord.</p>`;
  if (msg) body += `<div class="msg ${/^(You're registered|Saved|The Verified role)/.test(msg) ? "ok" : "bad"}">${esc(msg)}</div>`;
  if (!open && !(user && user.overlord)) return page("Register", body + `<p class="hint">Registration on GLR HUB isn't open yet. Until it is, register the way the GLR Discord's onboarding channel says.</p>`, { user });
  if (!open) body += `<p class="tag" style="white-space:normal"><b>Not open to everyone yet.</b> Only you (the Overlord) can use this page, to try it. Open it on <a href="${BASE}/settings#registration">Settings</a>.</p>`;
  if (!user) return page("Register", body + `<p>Sign in with the Discord account you use in the GLR server. That's how the site knows who to give the role to.</p>
    <p><a class="btn" style="text-decoration:none;display:inline-block" href="${BASE}/login?back=${encodeURIComponent(BASE + "/register")}">Sign in with Discord</a></p>`, { user });
  const linked = !!(user.cust || user.noDriver), choosing = change || !linked, onward = back && back !== `${BASE}/register` && back !== "/";
  const me = user.cust ? `${driverLink(user.cust, user.driverName || user.cust)}, iRacing ID ${user.cust}` : "someone who doesn't race";
  if (reg) body += `<div class="rules"><p><b>You're registered</b> as ${esc(reg.name)} (${me}), since ${day(reg.created_at)}.</p>
    <p><b>Verified role in Discord:</b> ${regRole(reg)}</p>
    ${reg.roles_at ? "" : `<form method="post"><input type="hidden" name="action" value="roles"><input type="hidden" name="back" value="${esc(back)}"><p><button class="btn">Try again</button> <span class="tag">If you've only just joined the GLR Discord server, press this once you're in.</span></p></form>`}
    ${user.cust ? `<p><b>Next:</b> ${signups ? `<a href="${BASE}/signup">sign up for your series</a> and pick your car number.` : "series signups aren't open right now. When a Series Director opens them, Sign up appears in the menu at the top."}</p>` : ""}
    ${onward ? `<p><a class="btn ghost" style="text-decoration:none;display:inline-block" href="${esc(back)}">Continue</a></p>` : ""}</div>`;
  for (const c of claims) body += `<div class="msg">Waiting for an Admin: you said you're ${esc(c.driver || c.cust_id)}, who is linked to another Discord account. An Admin will sort it out; you're not registered as that driver until then.</div>`;
  const mil = v.military != null ? v.military : reg ? (reg.military ? "yes" : "no") : "", branch = v.branch != null ? v.branch : reg ? reg.branch : "";
  const who = v.who || (choosing ? (found.length === 1 && !found[0].taken ? `cust:${found[0].cust_id}` : user.noDriver ? "none" : "") : "keep");
  const hid = `<input type="hidden" name="back" value="${esc(back)}">${change ? '<input type="hidden" name="change" value="1">' : ""}`;
  body += `<h2>${reg ? "Change your registration" : first ? "One page, only this once" : "Register"}</h2>`;
  // who they are: the three choices, or the answer the site already has
  if (choosing) body += `<form method="get" class="dec">${hid}${first ? '<input type="hidden" name="first" value="1">' : ""}<label for="q">Raced in GLR before? Search for your name in iRacing</label>
    <input type="text" id="q" name="q" value="${esc(q)}" maxlength="60" autocomplete="off" class="search"> <button class="btn ghost">Search</button></form>`;
  body += `<form method="post"><input type="hidden" name="action" value="register">${hid}<input type="hidden" name="q" value="${esc(q)}">`;
  if (choosing) body += `<fieldset><legend>Who are you?</legend>
      ${found.map(d => `<label class="chk"><input type="radio" name="who" value="cust:${d.cust_id}"${who === `cust:${d.cust_id}` ? " checked" : ""} required> <span><b>${esc(d.name)}</b> <span class="tag">iRacing ID ${d.cust_id}${d.also ? ` · raced as ${esc(d.also)}` : ""}${d.cust_id === user.cust ? " · you, now" : d.taken ? " · already linked to another account: goes to an Admin" : ""}</span></span></label>`).join("")}
      ${q && !found.length ? `<p class="hint">No driver by that name has raced here. Try your last name or your iRacing ID above, or pick "I'm new to GLR".</p>` : ""}
      <label class="chk"><input type="radio" name="who" value="new"${who === "new" ? " checked" : ""} required> <span><b>I'm new to GLR</b> <span class="tag">I haven't raced here yet</span></span></label>
      <label for="rc" style="margin-left:26px">My iRacing Customer ID number</label><input type="text" id="rc" name="new_cust" value="${esc(v.new_cust || "")}" maxlength="8" inputmode="numeric" style="max-width:200px;margin-left:26px">
      <p class="tag" style="margin-left:26px">The number on your iRacing profile (My Account). It's how the series find you for league invites.</p>
      <label class="chk"><input type="radio" name="who" value="none"${who === "none" ? " checked" : ""} required> <span><b>I don't race</b> <span class="tag">steward, broadcaster, staff, or here to watch</span></span></label></fieldset>`;
  else body += `<p class="stw"><b>You are:</b> ${me}. <a href="${BASE}/register?change=1${back ? `&amp;back=${encodeURIComponent(back)}` : ""}">Not you?</a></p>`;
  body += `<label for="rn">Your name</label><input type="text" id="rn" name="name" value="${esc(v.name != null ? v.name : reg ? reg.name : user.driverName || user.name || "")}" maxlength="60" required>
    <fieldset><legend>Are you an active or retired member of the military, or a first responder?</legend>
      <label class="chk"><input type="radio" name="military" value="yes"${mil === "yes" ? " checked" : ""} required> Yes</label>
      <label class="chk"><input type="radio" name="military" value="no"${mil === "no" ? " checked" : ""}> No</label>
      <label for="rb">If yes: which branch did you serve in, or are you serving in?</label>
      <select id="rb" name="branch"><option value="">Choose</option>${BRANCHES.map(b => `<option${b === branch ? " selected" : ""}>${esc(b)}</option>`).join("")}</select>
      <p class="tag" style="white-space:normal">Only you and the league's Admins can see this answer. It doesn't give any role by itself: the GLR Warrior role is given by hand.</p></fieldset>
    <p><button class="btn">${reg ? "Save changes" : "Register"}</button>${first && !reg ? ` <a class="tag" style="margin-left:12px" href="${esc(back || BASE + "/")}">Ask me later</a>` : ""}</p>${verifiedSet || reg ? "" : `<p class="tag">The Verified role isn't set on the site yet, so registering won't give a role until it is.</p>`}</form>`;
  return page("Register", body, { user });
}
// whether a registered person has the GLR Warrior role in Discord, as the site last saw it: "has", "none", "unknown"
// (they haven't used the site lately) or "" (the role isn't set on Settings)
const warriorState = (r, roles, warrior) => !warrior ? "" : !roles.has(r.discord_id) ? "unknown" : roles.get(r.discord_id).includes(warrior) ? "has" : "none";
function registrationsPage(user, list, msg = "", { unregistered = [], roles = new Map(), warrior = "", discord = null, verified = "", unverifiedRole = "" } = {}) {
  const yes = list.filter(r => r.military).length, waiting = list.filter(r => !r.roles_at).length;
  const todo = list.filter(r => r.military && warriorState(r, roles, warrior) === "none"), unsure = list.filter(r => r.military && warriorState(r, roles, warrior) === "unknown");
  let body = `<h1>Registrations</h1><p class="sub">Everyone who has registered on GLR HUB, drivers and people who don't race. Only Admins see this page; the military or first responder answer is private.</p>`;
  if (msg) body += `<div class="msg ${/^(Given|The Verified role|Removed)/.test(msg) ? "ok" : "bad"}">${esc(msg)}</div>`;
  body += `<p class="tag" style="white-space:normal">${list.length} registered · ${yes} said yes to military or first responder (the GLR Warrior role is given by hand in Discord) · ${waiting} still waiting for the Verified role.</p>`;
  // the GLR Warrior role is given by hand: who said yes and doesn't have it yet
  body += `<h2 id="warrior">GLR Warrior role to give by hand${warrior ? ` (${todo.length})` : ""}</h2>`;
  if (!warrior) body += `<p class="hint">Save the GLR Warrior role on <a href="${BASE}/settings#roles">Settings</a> and this lists everyone who said yes to military or first responder and doesn't have the role yet. Until then, the Yes answers are in the table below.</p>`;
  else body += (todo.length ? `<p class="tag" style="white-space:normal">They said yes to military or first responder and don't have the GLR Warrior role in Discord. Check each one, then give the role in Discord yourself. The site never gives it.</p>
    <div class="wrap"><table><tr><th>Name</th><th>Discord</th><th>Branch</th><th>Registered</th></tr>${todo.map(r => `<tr><td>${esc(r.name)}</td><td>${esc(r.discord_name || "")}<br><span class="tag">${esc(r.discord_id)}</span></td><td>${esc(r.branch || "")}</td><td>${day(r.created_at)}</td></tr>`).join("")}</table></div>`
    : `<p class="hint">Nobody is waiting: everyone who said yes and has used the site lately has the role.</p>`)
    + (unsure.length ? `<p class="tag" style="white-space:normal"><b>Not known for ${unsure.length}:</b> ${unsure.map(r => esc(r.name)).join(", ")}. The site only sees a person's Discord roles while they're signed in, and they haven't been lately. Check them in Discord.</p>` : "");
  // signed in to the site, never registered
  body += `<h2 id="unregistered">Signed in, not registered (${unregistered.length})</h2>`
    + (unregistered.length ? `<p class="tag" style="white-space:normal">They've signed in to GLR HUB but haven't registered, so the site hasn't given them Verified. Register is in their menu. People who have never signed in to GLR HUB aren't here: the site can't see them. In Discord, the Unverified role's member list shows those.</p>
    <div class="wrap"><table><tr><th>Discord</th><th>Driver</th><th>Last signed in</th></tr>${unregistered.map(a => `<tr><td>${esc(a.name || "")}<br><span class="tag">${esc(a.discord_id)}</span></td>
      <td>${a.cust_id ? driverLink(a.cust_id, a.driver || a.cust_id) : a.cust_id === 0 ? `<span class="tag">Doesn't race</span>` : `<span class="tag">Hasn't said</span>`}</td><td>${day(a.last_seen)}</td></tr>`).join("")}</table></div>`
    : `<p class="hint">Everyone who has signed in has registered.</p>`);
  // in the Discord server, never signed in to GLR HUB: asked of Discord only when an Admin presses the button
  const known = new Set([...list.map(r => r.discord_id), ...unregistered.map(a => a.discord_id)]);
  const strangers = discord && discord.ok ? discord.members.filter(m => !known.has(m.id)).sort((a, b) => a.name.localeCompare(b.name, "en", { sensitivity: "base" })) : [];
  body += `<h2 id="discord">In the GLR Discord, never signed in to GLR HUB${discord && discord.ok ? ` (${strangers.length})` : ""}</h2>
    <p class="tag" style="white-space:normal">Everyone in the Discord server the site has never seen. The site asks Discord for the member list only when you press the button, and keeps none of it.</p>
    <form method="post" action="#discord"><input type="hidden" name="action" value="members"><p><button class="btn ghost">${discord ? "Check Discord again" : "Check Discord now"}</button></p></form>`;
  if (discord && !discord.ok) body += `<div class="msg bad">${esc(discord.error)}</div>`;
  if (discord && discord.ok) body += `<p class="tag" style="white-space:normal">${discord.members.length} people in the server (bots left out) · ${discord.members.length - strangers.length} have signed in to GLR HUB · <b>${strangers.length} haven't</b>. Checked just now.</p>`
    + (strangers.length ? `<div class="wrap"><table><tr><th>Discord</th><th>Joined the server</th><th>In Discord they are</th></tr>${strangers.map(m => `<tr><td>${esc(m.name)}<br><span class="tag">${esc(m.id)}</span></td><td>${m.joined ? day(m.joined) : ""}</td>
      <td>${verified && m.roles.includes(verified) ? "Verified" : unverifiedRole && m.roles.includes(unverifiedRole) ? `<span class="st bad">Unverified</span>` : `<span class="tag">neither Verified nor Unverified</span>`}</td></tr>`).join("")}</table></div>`
      : `<p class="hint">Everyone in the server has signed in to GLR HUB.</p>`);
  body += `<h2 id="all">Registered (${list.length})</h2>`;
  body += list.length ? `<div class="wrap"><table><tr><th>Registered</th><th>Discord</th><th>Name</th><th>Driver</th><th>Military or first responder</th><th>Verified role in Discord</th>${user.overlord ? "<th></th>" : ""}</tr>` + list.map(r => `<tr>
      <td>${day(r.created_at)}</td><td>${esc(r.discord_name || "")}<br><span class="tag">${esc(r.discord_id)}</span></td><td>${esc(r.name)}</td>
      <td>${r.cust_id ? `${driverLink(r.cust_id, r.driver_name || r.cust_id)}<br><span class="tag">iRacing ID ${r.cust_id}</span>` : `<span class="tag">Doesn't race</span>`}</td>
      <td style="white-space:normal">${r.military ? `<b>Yes</b>${r.branch ? ` · ${esc(r.branch)}` : ""}${({ has: ` <span class="st good">has GLR Warrior</span>`, none: ` <span class="st bad">no GLR Warrior role</span>`, unknown: ` <span class="tag">role not known</span>` })[warriorState(r, roles, warrior)] || ""}` : "No"}</td>
      <td style="white-space:normal">${regRole(r)}${r.roles_at ? "" : `<form method="post" style="display:inline"><input type="hidden" name="action" value="roles"><input type="hidden" name="id" value="${esc(r.discord_id)}"> <button class="link">Try again</button></form>`}</td>${user.overlord ? `<td>${r.discord_id === String(user.id) ? "" : `<form method="post" action="#all" onsubmit="return confirm('Remove this registration? They are signed out, lose Verified in Discord, and must register again. Their driver, results and signups stay.')"><input type="hidden" name="action" value="remove"><input type="hidden" name="id" value="${esc(r.discord_id)}"><button class="link">Remove</button></form>`}</td>` : ""}</tr>`).join("") + `</table></div>`
    : `<p class="hint">Nobody has registered yet.</p>`;
  return page("Registrations", body, { user });
}

function accountsPage(user, { accounts = [], claims = [], all = [], msg = "", series = [], directors = [], roles = new Map(), officialRole = "", blocks = new Map() } = {}) {
  let body = `<h1>Accounts</h1><p class="sub">Everyone who has signed in to GLR HUB with Discord. Only Series Directors and Admins can see which driver each person is.</p>`;
  if (user.admin) body += `<p class="stw"><a href="${BASE}/signup/all">Open signups for every series</a> <span class="tag">one set of dates, at the start of a season</span></p>`;
  if (user.admin) body += `<p class="stw"><a href="${BASE}/registrations">Registrations</a> <span class="tag">every driver who has registered on GLR HUB, and whether they have the Verified role</span></p>`;
  if (msg) body += `<div class="msg ${/^(Linked|Unlinked|Approved|Rejected|Set)/.test(msg) ? "ok" : "bad"}">${esc(msg)}</div>`;
  body += `<h2>Disputes</h2>` + (claims.length ? `<div class="wrap"><table><tr><th>Who</th><th>Says they're</th><th>Linked now to</th><th>Asked</th><th></th></tr>` + claims.map(c => `<tr>
      <td>${esc(c.discord_name || c.discord_id)}</td><td>${driverLink(c.cust_id, c.driver || c.cust_id)}</td><td>${esc(c.holder || "nobody now")}</td><td>${day(c.created_at)}</td>
      <td><form method="post" style="display:inline" onsubmit="return confirm('Give ${esc(String(c.driver || "").replace(/['"\\]/g, ""))} to ${esc(String(c.discord_name || "").replace(/['"\\]/g, ""))}?${c.holder ? " The account linked now is unlinked and asked again." : ""}')"><input type="hidden" name="claim" value="${c.id}"><input type="hidden" name="action" value="approve"><button class="link">Approve</button></form>
      <form method="post" style="display:inline;margin-left:10px"><input type="hidden" name="claim" value="${c.id}"><input type="hidden" name="action" value="reject"><button class="link">Reject</button></form></td></tr>`).join("") + `</table></div>`
    : `<p class="hint">None. If someone picks a driver who is already linked to another account, their request waits here for an Admin to approve or reject.</p>`);
  const short = id => (series.find(x => x.id === id) || {}).short_name || id;
  // the series each account runs: assigned here, and active with the Series Director role
  const directs = a => {
    if (!officialRole) return dirForm(a, directors.filter(d => d.discord_id === a.discord_id));
    const has = roles.has(a.discord_id) ? roles.get(a.discord_id).includes(officialRole) : null;
    const mine = directors.filter(d => d.discord_id === a.discord_id);
    return dirForm(a, mine) + (mine.length && has === false ? `<br><span class="tag" style="color:#d33">No Series Director role when the site last checked${roles.seen && roles.seen.get(a.discord_id) ? ` (${when(new Date(roles.seen.get(a.discord_id)).toISOString())})` : ""}: not active.</span>
      <form method="post" style="display:inline"><input type="hidden" name="action" value="recheck"><input type="hidden" name="id" value="${esc(a.discord_id)}"><button class="link">Check now</button></form>
      <span class="tag">The site reads their roles again whenever they use it. Check now asks Discord straight away.</span>` : "");
  };
  const dirForm = (a, mine) => mine.map(d => `<form method="post" style="display:inline;margin-right:8px"><input type="hidden" name="action" value="undirect"><input type="hidden" name="id" value="${esc(a.discord_id)}"><input type="hidden" name="series" value="${d.series_id}">${esc(short(d.series_id))} <button class="link" title="Remove">×</button></form>`).join("")
    + (series.length > mine.length ? `<form method="post" style="display:inline"><input type="hidden" name="action" value="direct"><input type="hidden" name="id" value="${esc(a.discord_id)}"><select name="series" onchange="this.form.submit()"><option value="">Add series…</option>${series.filter(x => !mine.some(d => d.series_id === x.id)).map(x => `<option value="${x.id}">${esc(x.short_name)}</option>`).join("")}</select></form>` : "");
  // the overlay block switch: wins over the person's Discord roles until it's lifted
  const overlayCell = a => {
    const b = blocks.get(a.discord_id);
    if (b) return `<b style="color:#d33">Blocked</b><br><span class="tag">${day(b.blocked_at)} by ${esc(whoName(b.blocked_by))}</span><br><form method="post" style="display:inline"><input type="hidden" name="action" value="unblock"><input type="hidden" name="id" value="${esc(a.discord_id)}"><button class="link">Unblock</button></form>`;
    if (a.discord_id === user.id) return `<span class="tag">Allowed</span>`;
    return `<span class="tag">Allowed</span> <form method="post" style="display:inline" onsubmit="return confirm('Block ${esc(String(a.name || "").replace(/['"\\]/g, ""))} from the overlay? It works even if they have the Producer role, until you unblock them.')"><input type="hidden" name="action" value="block"><input type="hidden" name="id" value="${esc(a.discord_id)}"><button class="link">Block</button></form>`;
  };
  const linked = a => a.cust_id ? driverLink(a.cust_id, a.driver || a.cust_id) : a.cust_id === 0 ? `<span class="tag">I don't race</span>` : `<span class="tag">Not answered</span>`;
  body += `<h2>Accounts</h2><input class="search" placeholder="Find a name" data-rows="#acc tr.r">
    <div class="wrap"><table id="acc"><tr><th>Discord</th><th>Driver</th><th>Directs</th>${user.overlord ? "<th>Overlay</th>" : ""}<th>Last signed in</th><th>Change driver</th></tr>` + accounts.map(a => `<tr class="r">
      <td>${esc(a.name || "")}<br><span class="tag">${esc(a.discord_id)}</span></td><td>${linked(a)}</td><td style="white-space:normal">${directs(a)}</td>${user.overlord ? `<td style="white-space:normal">${overlayCell(a)}</td>` : ""}<td>${day(a.last_seen)}</td>
      <td style="white-space:normal"><form method="post" style="display:inline"><input type="hidden" name="action" value="set"><input type="hidden" name="id" value="${esc(a.discord_id)}">
        <input type="text" name="driver" list="drl" placeholder="Driver name or iRacing ID" autocomplete="off" style="width:200px"> <button class="link">Set</button></form>
        ${a.cust_id != null ? `<form method="post" style="display:inline;margin-left:10px" onsubmit="return confirm('Unlink? They are asked which driver they are at their next sign-in.')"><input type="hidden" name="action" value="unlink"><input type="hidden" name="id" value="${esc(a.discord_id)}"><button class="link">Unlink</button></form>` : ""}</td></tr>`).join("") +
    `</table></div><datalist id="drl"><option value="I don't race">${all.map(x => `<option value="${esc(x.name)} (${x.cust_id})">`).join("")}</datalist>
    <ul class="tag">
      <li><b>Driver:</b> the iRacing driver this person is. To change it, type a driver's name or iRacing ID under <b>Change driver</b> and press <b>Set</b>. If someone else was linked to that driver, they're unlinked, and GLR HUB asks them "Which driver are you?" the next time they sign in.</li>
      <li><b>Directs:</b> the series this person is a Series Director of. <b>Add series…</b> adds one; <b>×</b> removes it. ${officialRole ? "It only works if they also have the Series Director role in Discord." : "<b>Not active yet:</b> the Series Director role hasn't been saved on Site settings, so nobody is a Series Director."}</li>
      ${user.overlord ? `      <li><b>Overlay:</b> anyone with the Producer role can use the broadcast overlay. <b>Block</b> turns it off for one person even if they have the role, until you unblock them: their overlay stops at its next start-up and they can't sign another PC in.</li>` : ""}
      <li>Every change on this page is recorded in History.</li></ul>` + SORT_JS;
  return page("Accounts", body, { user });
}

// in a multi-class race a driver's finish is their place in class
const place = x => x.class_count > 1 ? x.class_pos ?? x.finish_pos : x.finish_pos;
function statCards(r) {
  const fin = r.filter(x => place(x));
  const avg = f => { const v = r.map(f).filter(Boolean); return v.length ? (v.reduce((s, x) => s + x, 0) / v.length).toFixed(1) : "–"; };
  return `<div class="stats">${[["Starts", r.length], ["Wins", fin.filter(x => place(x) === 1).length], ["Top 5", fin.filter(x => place(x) <= 5).length],
    ["Top 10", fin.filter(x => place(x) <= 10).length], ["Avg finish", avg(place)], ["Avg start", avg(x => x.start_pos)],
    ["Laps led", r.reduce((s, x) => s + (x.laps_led || 0), 0)]].map(([k, v]) => `<div class="stat"><b>${v}</b><small>${k}</small></div>`).join("")}</div>`;
}

function mergePanel(d, aliases, all, msg) {
  let h = `<h2 id="merge">Merge drivers</h2>${msg ? `<div class="msg ${/^(Merged|Separated)/.test(msg) ? "ok" : "bad"}">${esc(msg)}</div>` : ""}`;
  if (aliases.length) h += `<div class="wrap"><table><tr><th>Merged into this driver</th><th>When</th><th></th></tr>` + aliases.map(a => `<tr><td>${esc(a.name || "")} <span class="tag">iRacing ID ${a.from_cust}</span></td>
    <td>${day(a.merged_at)}</td><td><form method="post" action="#merge" onsubmit="return confirm('Separate them again? That driver gets their own races back.')"><input type="hidden" name="action" value="separate">
    <input type="hidden" name="from" value="${a.from_cust}"><button class="link">Separate again</button></form></td></tr>`).join("") + `</table></div>`;
  h += `<form method="post" action="#merge" onsubmit="return confirm('Merge that driver into ${esc(String(d.name).replace(/['"\\]/g, ""))}? Their races, penalties and names move here, and later uploads under their iRacing ID land here too. You can separate them again.')">
    <input type="hidden" name="action" value="merge"><label for="mg">Another record of this same person (name or iRacing ID)</label>
    <input type="text" id="mg" name="other" list="mgl" autocomplete="off"><datalist id="mgl">${all.filter(x => x.cust_id !== d.cust_id).map(x => `<option value="${esc(x.name)} (${x.cust_id})">`).join("")}</datalist>
    <p class="tag">Only for one person with two records, for example after a new iRacing account. The site already joins different names under the same iRacing ID by itself.</p>
    <p><button class="btn ghost">Merge into this driver</button></p></form>`;
  return h;
}

// who can change a driver's info: the driver (linked to them), an admin, or a director of a series they've raced in
const canEditDriver = (user, d) => !!user && (user.cust === d.cust_id || user.admin || d.races.some(x => (user.directs || []).includes(x.series_id)));

// what a driver says about themselves, at the top of their driver page
function profileHtml(d, user) {
  const p = d.profile, edit = canEditDriver(user, d) ? ` <a class="tag" href="${BASE}/drivers/${d.cust_id}/info">${user.cust === d.cust_id ? "Edit my info" : "Edit info"}</a>` : "";
  if (!p) return user && user.cust === d.cust_id ? `<p class="hint">Add a bio, your team, sponsor and hometown: <a href="${BASE}/drivers/${d.cust_id}/info">Edit my info</a>.</p>` : edit ? `<p>${edit}</p>` : "";
  const facts = [["Team", p.team], ["Sponsor", p.sponsor], ["Hometown", p.hometown]].filter(x => x[1]).map(([k, v]) => `<span><span class="tag">${k}</span> <b>${esc(v)}</b></span>`).join(" · ");
  return `<div class="profile">${facts ? `<p>${facts}</p>` : ""}${p.bio ? `<p style="white-space:pre-line">${esc(p.bio)}</p>` : ""}${edit ? `<p>${edit}</p>` : ""}</div>`;
}

// a driver's info, for the driver (or an admin / that series' director) to fill in
function profilePage(d, user, msg = "") {
  const p = d.profile || {}, mine = user.cust === d.cust_id, M = PROFILE_FIELDS;
  const field = (k, label, hint) => `<label for="${k}">${label}</label><input type="text" id="${k}" name="${k}" value="${esc(p[k] || "")}" maxlength="${M[k]}" autocomplete="off">${hint ? `<p class="tag">${hint}</p>` : ""}`;
  const body = `<h1>${mine ? "My info" : `${esc(d.name)}: driver info`}</h1>
    <p class="sub">${mine ? "What you write here" : "This"} shows on ${mine ? "your" : "their"} <a href="${BASE}/drivers/${d.cust_id}">driver page</a> for everyone, and broadcasts may use it. Leave anything blank to leave it out.</p>
    ${msg ? `<div class="msg ${/^Saved/.test(msg) ? "ok" : "bad"}">${esc(msg)}</div>` : ""}
    <form method="post" class="dec">
    ${field("team", "Team", mine ? "The team you race for, if any." : "The team they race for, if any.")}
    ${field("sponsor", "Sponsor", "")}
    ${field("hometown", "Hometown", "For example: Springfield, IL")}
    <label for="bio">Bio</label><textarea id="bio" name="bio" rows="6" maxlength="${M.bio}">${esc(p.bio || "")}</textarea>
    <p class="tag">Up to ${M.bio} characters. Plain text.</p>
    <p><button class="btn">Save</button> <a class="tag" style="margin-left:12px" href="${BASE}/drivers/${d.cust_id}">Back to the driver page</a></p></form>`;
  return page(mine ? "My info" : `${d.name}: driver info`, body, { user });
}

function driverPage(d, user, { aliases = [], all = [], msg = "", discord = null } = {}) {
  const other = d.names.filter(x => x.name !== d.name).map(x => esc(x.name));
  const bySeries = new Map();
  for (const x of d.races) { const k = x.series_id || 0; if (!bySeries.has(k)) bySeries.set(k, []); bySeries.get(k).push(x); }
  let body = `<h1>${esc(d.name)}</h1><p class="sub">iRacing ID ${d.cust_id}${other.length ? " · also raced as " + other.join(", ") : ""}</p>`;
  body += profileHtml(d, user);
  if (user && user.official) body += `<p class="tag">Discord: ${discord ? esc(discord.name || discord.discord_id) : "not linked"}${user.admin ? ` · <a href="${BASE}/accounts">Accounts</a>` : ""} <span class="tag">(only Series Directors and Admins see this)</span></p>`;
  if (!d.races.length) body += `<p class="hint">Hasn't raced yet. Added to a series' driver list by its Series Director or an Admin.</p>`;
  if (bySeries.size > 1) body += `<h2>Career</h2>` + statCards(d.races);
  for (const races of bySeries.values()) {
    const x0 = races[0];
    body += `<h2>${x0.slug ? `<a href="${BASE}/${esc(x0.slug)}">${esc(x0.short_name)}</a>` : esc(x0.series_name || "Other races")}</h2>` + statCards(races) +
      `<div class="wrap"><table><tr><th>Date</th><th>Track</th><th class="n">Start</th><th class="n">Finish</th><th class="n">Laps</th>
      <th class="n">Led</th><th class="n">Inc</th><th>Status</th><th class="n">Pts</th></tr>` +
      races.map(x => { const multi = x.class_count > 1; return `<tr><td><a href="${BASE}/results/${x.subsession_id}">${day(x.start_time)}</a></td><td>${esc(x.track)}</td>
        <td class="n">${x.start_pos ?? ""}</td><td class="n">${multi ? cls(x.car_class) : ""}${place(x) ?? ""}<span class="tag"> / ${multi ? x.class_starters : x.starters}</span></td>
        <td class="n">${x.laps ?? ""}</td><td class="n">${x.laps_led || ""}</td><td class="n">${x.incidents ?? ""}</td><td>${esc(x.reason_out)}</td>
        <td class="n">${x.pts ?? ""}</td></tr>`; }).join("") + `</table></div>`;
  }
  if (user && user.admin) body += mergePanel(d, aliases, all, msg);
  return page(d.name, body, { user });
}

// a series' directors' home: what needs doing, and where everything they can change is
function directorPage(sr, seasons, user, { provisional = [], protests = [], queue = [], changes = [], missed = [], signup = null, points = null, msg = "", seasonId = null } = {}) {
  const S = `${BASE}/${esc(sr.slug)}`;
  let body = seriesTabs(sr, "director", seasons, seasonId, user);
  body += `<p class="tag">Only this series' Series Directors and Admins see this tab.</p>${msg ? `<p class="ok">${esc(msg)}</p>` : ""}<h2>Needs attention</h2>`;
  const todo = [], waitingUp = seasons.find(se => se.upcoming);
  for (const se of waitingUp ? seasons.filter(x => x.missed_up) : []) todo.push(`<li><b>${esc(se.name)} is a new iRacing season that wasn't on ${esc(waitingUp.name)}'s schedule</b>, so the site kept it as a season of its own and ${esc(waitingUp.name)} is still waiting. If it was an exhibition or a test, nothing to do. If it's really the start of ${esc(waitingUp.name)}, open <a href="${S}?season=${se.id}">its race</a> and press <b>This race starts ${esc(waitingUp.name)}</b> (Manage this race, at the bottom).</li>`);
  if (missed.length) todo.push(`<li><b>${missed.length} scheduled race${missed.length === 1 ? " has" : "s have"} no results</b> on the site yet. Upload the iRacing results file (or, if the race didn't run, remove it from the <a href="${S}/schedule">schedule</a>):<ul>${missed.map(r =>
    `<li>${day(r.starts_at)} · ${esc(r.track)}</li>`).join("")}</ul></li>`);
  // the points check (pointscheck.js): races scoring nothing, a season that will hit that, and a table that has
  // drifted from iRacing's own points
  if (points && points.unscored.length) todo.push(`<li><b>${points.unscored.length} race${points.unscored.length === 1 ? " is" : "s are"} scoring 0 points for everyone.</b> ${esc(points.season.name)} takes its points from iRacing's results files, and ${points.unscored.length === 1 ? "this race has" : "these races have"} none in ${points.unscored.length === 1 ? "it" : "them"}. Upload the iRacing results file, or <a href="${S}/rules?season=${points.season.id}">switch to our own points table</a> (it scores every race, past ones too):<ul>${points.unscored.map(e =>
    `<li><a href="${BASE}/results/${e.subsession_id}">${day(e.start_time)} · ${esc(e.track)}</a> <span class="tag">${String(e.source || "").startsWith("iracing") ? "iRacing's file has no points in it" : `from ${e.source === "overlay" ? "the overlay" : esc(e.source || "the overlay")}: no iRacing file yet`}</span></li>`).join("")}</ul></li>`);
  if (points && points.drift.length) todo.push(`<li><b>This series' points table and iRacing's points don't agree</b> in ${points.drift.length} race${points.drift.length === 1 ? "" : "s"}. The standings use the table. If iRacing is right, change the <a href="${S}/rules?season=${points.season.id}">rules</a>; if the table is right, leave it:<ul>${points.drift.map(d =>
    `<li><a href="${BASE}/results/${d.event.subsession_id}">${day(d.event.start_time)} · ${esc(d.event.track)}</a>: ${d.n} of ${d.of} results differ. <span class="tag" style="white-space:normal">${d.examples.map(esc).join("; ")}${d.n > d.examples.length ? "; …" : ""}</span>
      <form method="post" action="${S}/director" style="display:inline"><input type="hidden" name="action" value="drift_ok"><input type="hidden" name="sub" value="${d.event.subsession_id}"><input type="hidden" name="n" value="${d.n}"><button class="link">Leave as it is</button></form></li>`).join("")}</ul>${points.drift.length > 1 ? `<form method="post" action="${S}/director"><input type="hidden" name="action" value="drift_ok_all"><button class="link">Leave all ${points.drift.length} as they are</button></form>` : ""}</li>`);
  if (signup && signup.waiting) todo.push(`<li><b>${signup.waiting} signup${signup.waiting === 1 ? " is" : "s are"} waiting</b> for ${esc(signup.round.name)}. <a href="${S}/signups">Approve or decline</a>.</li>`);
  if (signup && signup.flags) todo.push(`<li><b>Car numbers in the last race</b> (${day(signup.flags.event.start_time)} · ${esc(signup.flags.event.track)}) don't match the signups. <a href="${S}/signups#flags">See who</a>.</li>`);
  if (provisional.length) todo.push(`<li><b>${provisional.length} race${provisional.length === 1 ? "" : "s"} still provisional</b> (from a broadcast overlay). Upload the iRacing results file, or open the race, check it and press Mark results official:<ul>${provisional.map(e =>
    `<li><a href="${BASE}/results/${e.subsession_id}">${day(e.start_time)} · ${esc(e.track)}</a></li>`).join("")}</ul></li>`);
  if (protests.length) todo.push(`<li><b>${protests.length} open protest${protests.length === 1 ? "" : "s"}</b>:<ul>${protests.map(p =>
    `<li><a href="${BASE}/results/${p.subsession_id}/stewards#p${p.id}">#${p.id} · ${esc(p.track)}, ${day(p.start_time)}</a></li>`).join("")}</ul></li>`);
  const stuck = queue.filter(q => q.attempts > 0 || q.next_try > 8e15);
  if (stuck.length) todo.push(`<li><b>${stuck.length} Discord post${stuck.length === 1 ? "" : "s"} didn't go out.</b> <a href="${S}/edit#discord">See Waiting to post</a> to try again or discard.</li>`);
  body += todo.length ? `<ul class="todo">${todo.join("")}</ul>` : `<p class="hint">Nothing waiting: every scheduled race has results, every race is official, no open protests, and every Discord post went out.</p>`;
  // a standing note, not a job: a season on iRacing's points works, but only once each race's file is uploaded
  if (points && points.iracing && !points.unscored.length) body += `<p class="tag" style="white-space:normal"><b>${esc(points.season.name)} takes its points from iRacing's results files.</b> A race sent by the overlay or race control scores 0 for everyone until its iRacing file is uploaded. With <a href="${S}/rules?season=${points.season.id}">our own points table</a>, every race is scored as soon as its results arrive.</p>`;
  const L = [
    [`${BASE}/upload`, "Upload results", "the iRacing results file after each race (it makes the race official)"],
    [`${S}/schedule`, "Schedule", "add, change or remove races"],
    [`${S}/rules`, "Rules", "points, bonus points, drop weeks, playoffs (Change the rules)"],
    [`${S}/rules#season`, "Add the next season", "before its first race, to set its rules and signups ahead of time"],
    [`${S}/penalties`, "Penalties", "points penalties and adjustments"],
    [`${BASE}/protests`, "Protests", "open and recent protests; decide them on each race's stewards' report"],
    [`${S}/drivers`, "Drivers", "add a driver who hasn't raced yet"],
    [`${S}/signups`, "Signups and car numbers", "open season signups, approve drivers, change or release numbers, the entry list"],
    ...(sr.teams ? [[`${S}/teams`, "Teams", "upload the team list (CSV)"]] : []),
    [`${S}/edit`, "Edit series", "the series' name and web address"],
    [`${S}/edit#discord`, "Discord posts", "webhooks for results, standings and penalties; Send test, Send latest"],
    [`${S}/embed`, "Embed on a website", "standings, schedule and results widgets for a website, OBS or vMix"],
    [`${BASE}/history?series=${esc(sr.slug)}`, "History", "every change to this series, and who made it"],
  ];
  body += `<h2>Manage the series</h2><table class="manage">${L.map(([h, n, w]) => `<tr><td><a href="${h}"><b>${n}</b></a></td><td class="tag" style="white-space:normal">${w}</td></tr>`).join("")}</table>
    <p class="tag">Fixing one driver's result, and removing a race uploaded by mistake, are at the bottom of that race's page (Manage this race).</p>`;
  if (changes.length) body += `<h2>Recent changes</h2><div class="wrap"><table><tr><th>When</th><th>Who</th><th>What</th></tr>${changes.map(c =>
    `<tr><td>${day(c.at)}</td><td>${esc(whoName(c.by))}</td><td style="white-space:normal">${esc(c.summary)}</td></tr>`).join("")}</table></div><p><a class="tag" href="${BASE}/history?series=${esc(sr.slug)}">All of this series' History</a></p>`;
  return page(`${sr.short_name} director`, body, { user });
}

// One season box on every tab of a series (Dec 2026): picking a season switches the whole series to it, and the tab
// links carry the choice. Until then Schedule, Drivers and Director had no box and Results didn't list the upcoming
// season, so adding a season showed up on the Rules tab only (ARCA, Dec 19, 2026). Stats and Drivers also offer
// "All seasons".
function seriesTabs(sr, on, seasons, seasonId, user) {
  const q = seasonId && seasonId !== "all" && seasons.length > 1 ? `?season=${seasonId}` : "";
  const t = (k, label, href) => `<a class="${on === k ? "on" : ""}" href="${BASE}/${esc(sr.slug)}${href}${q}">${label}</a>`;
  const opts = ["stats", "drivers"].includes(on) && seasons.length > 1 ? [...seasons, { id: "all", name: "All seasons" }] : seasons;
  const pick = opts.length > 1 ? `<form class="season" method="get"><select name="season" onchange="this.form.submit()">${opts.map(se =>
    `<option value="${se.id}"${se.id === seasonId ? " selected" : ""}>${esc(se.name)}${se.upcoming && seasons.length > 1 ? " (upcoming)" : ""}</option>`).join("")}</select></form>` : "";
  const logo = logoUrl(sr) ? `<img class="shlogo" src="${logoUrl(sr)}" alt="${esc(sr.short_name)} logo">` : "";
  return `<p class="crumb"><a href="${BASE}/">GLR</a></p><div class="shead">${logo}<div><h1>${esc(sr.short_name)}${sr.past ? ` <span class="cls">Past series</span>` : ""}${sr.hidden ? ` <span class="cls">Hidden</span>` : ""}</h1><p class="sub">${esc(fullName(sr))}${canEdit(user, sr) ? ` · <a href="${BASE}/${esc(sr.slug)}/edit">Edit series</a> · <a href="${BASE}/${esc(sr.slug)}/embed">Embed on a website</a>` : ""}${RACE_DAYS.includes(sr.race_day) && !sr.past ? `<br><b class="rday">${sr.race_day} nights</b>` : ""}${(sr.directors || []).length ? `<br>Series Director${sr.directors.length > 1 ? "s" : ""}: ${sr.directors.map(esc).join(", ")}` : ""}</p></div></div>
    <nav class="tabs">${t("results", "Results", "")}${t("schedule", "Schedule", "/schedule")}${t("standings", "Standings", "/standings")}${t("stats", "Stats", "/stats")}${t("drivers", "Drivers", "/drivers")}${sr.teams ? t("teams", "Teams", "/teams") : ""}${t("rules", "Rules", "/rules")}${t("penalties", "Penalties", "/penalties")}${canEdit(user, sr) ? t("director", "Director", "/director") : ""}${pick}</nav>`;
}

// a table whose columns sort when their heading is clicked (numbers from data-v)
const SORT_JS = `<script>document.querySelectorAll('table.sortable').forEach(t=>{const hs=[...t.querySelectorAll('th.sort')];
hs.forEach(h=>h.onclick=()=>{const i=[...h.parentNode.children].indexOf(h),asc=h.classList.contains('on')?!h.classList.contains('asc'):h.dataset.dir==='asc';
hs.forEach(x=>x.classList.remove('on','asc'));h.classList.add('on');if(asc)h.classList.add('asc');
const rows=[...t.querySelectorAll('tr')].slice(1),v=r=>{const c=r.children[i],d=c&&c.dataset.v;return d===undefined||d===''?null:isNaN(+d)?d.toLowerCase():+d;};
rows.sort((a,b)=>{const x=v(a),y=v(b);if(x===null)return 1;if(y===null)return -1;return (x<y?-1:x>y?1:0)*(asc?1:-1);});rows.forEach(r=>t.appendChild(r));});});
document.querySelectorAll('input.search').forEach(s=>s.oninput=()=>{const q=s.value.trim().toLowerCase();document.querySelectorAll(s.dataset.rows).forEach(r=>r.hidden=q&&!r.textContent.toLowerCase().includes(q));});</script>`;

function schedulePage(sr, rows, winners, user, msg = "", upName = "", reader = false, seasons = [], season = null) {
  let body = seriesTabs(sr, "schedule", seasons, season && season.id, user);
  const edit = canEdit(user, sr), now = Date.now() - 4 * 3600e3;
  if (msg) body += `<div class="msg ${/^(Added|Removed|Saved)/.test(msg) ? "ok" : "bad"}">${esc(msg)}</div>`;
  const up = rows.filter(r => !r.subsession_id && Date.parse(r.starts_at) >= now);
  const et = iso => { const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" })
    .formatToParts(new Date(iso)).map(x => [x.type, x.value])); return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` }; };
  const del = r => edit ? `<td><button class="link" type="button" onclick="const t=this.closest('tr').nextElementSibling;t.hidden=!t.hidden">Edit</button>
      <form method="post" style="display:inline;margin-left:10px" onsubmit="return confirm('Remove ${esc(String(r.track).replace(/['"\\]/g, ""))} from the schedule?')"><input type="hidden" name="remove" value="${r.id}"><button class="link">Remove</button></form></td>` : "";
  const edRow = (r, cols) => edit ? `<tr class="edrow" hidden><td colspan="${cols}"><form method="post" class="edf"><input type="hidden" name="edit" value="${r.id}">
      <label>Date<input type="date" name="date" value="${et(r.starts_at).date}" required></label><label>Start (Eastern)<input type="time" name="time" value="${et(r.starts_at).time}" required></label>
      <label>Track<input type="text" name="track" value="${esc(r.track)}" maxlength="100" required></label><label>Layout<input type="text" name="layout" value="${esc(r.layout)}" maxlength="60" placeholder="Oval, Road Course…"></label>
      <label>Length<input type="text" name="length" value="${esc(r.length)}" maxlength="40" placeholder="100 laps or 115 min"></label><label>Notes<input type="text" name="notes" value="${esc(r.notes)}" maxlength="120"></label>
      ${seasons.length > 1 && !r.subsession_id ? `<label>Season<select name="season">${seasons.some(se => se.id === r.season_id) ? "" : `<option value="">Not in a season yet</option>`}${seasons.map(se => `<option value="${se.id}"${se.id === r.season_id ? " selected" : ""}>${esc(se.name)}${se.upcoming ? " (upcoming)" : ""}</option>`).join("")}</select></label>` : ""}
      <button class="btn">Save</button></form></td></tr>` : "";
  const len = r => esc(r.length || (r.result_laps ? `${r.result_laps} laps` : ""));
  // The whole season in one table, first race to last (Nov 2026; before, upcoming races had their own section on top
  // and completed ones were listed newest first). A race with results belongs to its season. Races still to come join
  // the season being raced, unless they start more than SEASON_GAP days after its last race: then they're the next
  // season's. Seasons that are over are folded away underneath, newest first.
  // (Dec 2026: each line now keeps its season, see scheduleSeasons in db.js. A series with the season box lists the
  // picked season's lines; these date groups are what a series with one season still shows.)
  const blocks = [];
  for (const r of rows) {
    const cur = blocks[blocks.length - 1], prev = cur && cur.rows[cur.rows.length - 1];
    const fresh = !cur || (r.season_id ? cur.season && cur.season !== r.season_id
      : !r.subsession_id && up.includes(r) && cur.season && Date.parse(r.starts_at) - Date.parse(prev.starts_at) > SEASON_GAP);
    if (fresh) blocks.push({ season: r.season_id || 0, name: r.season_name || "", rows: [r] });
    else { cur.rows.push(r); if (r.season_id && !cur.season) { cur.season = r.season_id; cur.name = r.season_name || ""; } }
  }
  const next = up[0], firstLive = Math.max(0, blocks.findIndex(b => b.rows.some(r => up.includes(r))) >= 0 ? blocks.findIndex(b => b.rows.some(r => up.includes(r))) : blocks.length - 1);
  // The Upload results link on a line. It shows as soon as the line's start time has passed, so the file can go up
  // right after the race. The line itself stays "Next race" for 4 hours, and until Dec 2026 the link waited that long
  // too (Next Gen AM, Kansas, Dec 15: listed for 8 PM Eastern, finished by 9:40, no link until midnight).
  const upLink = r => `
        <label class="up" title="The iRacing results file (JSON, or CSV with its original name)">Upload results<input type="file" accept=".json,.csv" data-sched="${r.id}" hidden></label><span class="ups"></span>`;
  const table = list => `<div class="wrap"><table><tr><th class="n">Race</th><th>When</th><th>Track</th><th>Layout</th><th>Length</th><th>Winner</th><th>Notes</th>${edit ? "<th></th>" : ""}</tr>` + list.map((r, i) => `<tr>
      <td class="n">${i + 1}</td><td>${r.subsession_id ? `<a href="${BASE}/results/${r.subsession_id}">${when(r.starts_at)}</a>` : when(r.starts_at)}</td><td>${esc(r.track)}${r === next ? ` <span class="cls">Next race</span>` : ""}</td><td>${esc(r.layout)}</td><td>${len(r)}</td>
      <td>${r.subsession_id ? winnersHtml(winners.get(r.subsession_id) || []) + prov(r) : up.includes(r) ? (edit && Date.parse(r.starts_at) <= Date.now() ? upLink(r) : "") : `<span class="tag">Results not in yet</span>${edit ? upLink(r) : ""}`}</td>
      <td style="white-space:normal">${esc(r.notes)}</td>${del(r)}</tr>${edRow(r, 8)}`).join("") + `</table></div>`;
  const title = (b, i) => b.name || (!b.season && upName) || (i > 0 && !b.season ? "Next season" : "");
  const count = b => `${b.rows.length} race${b.rows.length === 1 ? "" : "s"}`;
  if (!rows.length) body += `<p class="hint">No races on the schedule yet.${edit ? " Add them below." : ""}</p>`;
  if (seasons.length > 1 && season) {
    // With the season box: the picked season's lines, in date order. A line that has no season yet (races far ahead, with
    // no upcoming season added for them) shows with the season being raced, so no line is ever hidden.
    const mine = rows.filter(r => r.season_id === season.id), loose = season === seasons[0] ? rows.filter(r => !seasons.some(se => se.id === r.season_id)) : [];
    if (rows.length && !mine.length && !loose.length) body += `<p class="hint">No races on the schedule for ${esc(season.name)} yet.${edit ? " Add them below." : ""}</p>`;
    if (mine.length) body += `<h2>${esc(season.name)} <span class="tag">${count({ rows: mine })}</span></h2>` + table(mine);
    if (loose.length) body += `<h2>Not in a season yet <span class="tag">${count({ rows: loose })}</span></h2>${edit ? `<p class="tag">These are too far after ${esc(season.name)} to be part of it. Add the next season on the Rules tab and they join it, or pick a season on each line's Edit.</p>` : ""}` + table(loose);
    // the next race is in another season: say where, so nobody thinks there's nothing coming
    const ns = next && !mine.includes(next) && !loose.includes(next) ? seasons.find(se => se.id === next.season_id) || seasons[0] : null;
    if (ns) body += `<p class="tag">Next race: ${esc(next.track)}, ${when(next.starts_at)}, in <a href="${BASE}/${esc(sr.slug)}/schedule?season=${ns.id}">${esc(ns.name)}</a>.</p>`;
    else if (rows.length && !up.length) body += `<p class="hint">No upcoming races on the schedule.${edit ? " Add them below." : ""}</p>`;
  } else {
    blocks.slice(firstLive).forEach((b, i) => { body += `<h2>${esc(title(b, firstLive + i) || "Schedule")} <span class="tag">${count(b)}</span></h2>` + table(b.rows); });
    if (rows.length && !up.length) body += `<p class="hint">No upcoming races on the schedule.${edit ? " Add them below." : ""}</p>`;
    const over = blocks.slice(0, firstLive).reverse();
    if (over.length) body += `<details><summary>Earlier seasons (${count({ rows: over.flatMap(b => b.rows) })})</summary>${over.map(b => `<h2>${esc(b.name || "Earlier races")} <span class="tag">${count(b)}</span></h2>` + table(b.rows)).join("")}</details>`;
  }
  if (edit) body += `<h2>Add races${seasons.length > 1 && season ? ` to ${esc(season.name)}` : ""}</h2>${seasons.length > 1 && season ? `<p class="tag">Races added here go into ${esc(season.name)}, the season picked in the box above. Pick another season there first to add to it.</p>` : ""}<form method="post"><div class="grid"><label>Date<br><input type="date" name="date" required></label>
      <label>Start (Eastern)<br><input type="time" name="time" value="20:00" required></label></div>
      <label for="st">Track</label><input type="text" id="st" name="track" maxlength="100" required>
      <div class="grid"><label>Layout (optional)<br><input type="text" name="layout" maxlength="60" placeholder="Oval, Road Course…"></label>
      <label>Length (optional)<br><input type="text" name="length" maxlength="40" placeholder="100 laps or 115 min"></label></div>
      <label for="sn2">Notes (optional, e.g. Playoffs: Round of 12)</label><input type="text" id="sn2" name="notes" maxlength="120">
      <p><button class="btn">Add race</button></p></form>
    <form method="post"><label for="bulk">Or paste a whole season, one race per line: date, start time (Eastern), track, then any of length and notes</label>
      <textarea id="bulk" name="bulk" rows="6" style="width:100%;padding:8px 10px;border-radius:6px;border:1px solid var(--line);background:var(--card);color:var(--text);font:inherit"
        placeholder="2026-11-10, 8:00 PM, Kansas Speedway - Oval, 100 laps or 115 min&#10;11/17/2026, 8:00 PM, Martinsville Speedway, 200 laps, Short track night&#10;2026-11-24, Phoenix Raceway, Playoffs: Round of 12"></textarea>
      <p class="tag">The time can be left out (8:00 PM Eastern). Write a layout after the track with a dash (Daytona - Road Course); lengths like "100 laps" or "115 min" are picked out by themselves. When a race's results are uploaded they join up with its date here.</p>
      <p><button class="btn">Add these races</button>${reader ? `<label class="up" title="The season's schedule graphic (PNG or JPG). The races it shows are put in the box above for you to check.">Read a schedule picture<input type="file" accept="image/png,image/jpeg,image/webp" id="pic" hidden></label><span class="ups" id="pics"></span>` : ""}</p></form>`;
  // the schedule graphic, read into the box above (Dec 2026). Nothing is added until "Add these races" is pressed.
  if (edit && reader) body += `<script>(()=>{const i=document.getElementById('pic'),s=document.getElementById('pics'),b=document.getElementById('bulk');
  i.onchange=async()=>{const f=i.files[0];if(!f)return;const fd=new FormData();fd.append('file',f);s.className='ups';s.textContent=' Reading the picture… this takes a few seconds';
  try{const j=await(await fetch('${BASE}/${esc(sr.slug)}/schedule/picture',{method:'POST',body:fd})).json();
    if(!j.ok){s.textContent=' '+j.error;s.className='ups bad';}
    else{b.value=(b.value.trim()?b.value.trim()+'\\n':'')+j.lines;b.rows=Math.max(6,b.value.split('\\n').length+1);b.focus();
      s.textContent=' Read '+j.races+' race'+(j.races===1?'':'s')+'. Check every date, time and track above, then press Add these races.';}
  }catch(e){s.textContent=' The picture could not be sent. Check your connection.';s.className='ups bad';}i.value='';};})();</script>`;
  if (edit) body += `<script>document.querySelectorAll('input[data-sched]').forEach(i=>i.onchange=async()=>{const f=i.files[0];if(!f)return;
  const s=i.closest('td').querySelector('.ups'),fd=new FormData();fd.append('file',f);fd.append('schedule',i.dataset.sched);s.textContent=' Uploading…';
  try{const j=await(await fetch('${BASE}/api/upload',{method:'POST',body:fd})).json();
    if(!j.ok){s.textContent=' '+j.error;s.className='ups bad';i.value='';return;}
    if(j.linked&&!j.linked.ok){s.textContent=' Uploaded, but '+j.linked.error;s.className='ups bad';return;}
    s.textContent=' Uploaded ('+j.results+' drivers)';location.reload();}catch(e){s.textContent=' Upload failed, check your connection';s.className='ups bad';}});</script>`;
  return page(`${sr.short_name} schedule`, body + LOCAL_JS, { user });
}

function leagueSchedulePage(rows, user) {
  let body = `<h1>Schedule</h1><p class="sub">Upcoming races in every GLR series, in your time zone.</p>`;
  if (!rows.length) return page("GLR schedule", body + `<p class="hint">No upcoming races on the schedule yet.</p>`, { user });
  body += `<div class="wrap"><table><tr><th>When</th><th>Series</th><th>Track</th><th>Notes</th></tr>` + rows.map(r => `<tr><td>${when(r.starts_at)}</td>
    <td><a href="${BASE}/${esc(r.slug)}/schedule">${esc(r.short_name)}</a></td><td>${esc(r.track)}</td><td style="white-space:normal">${esc(r.notes)}</td></tr>`).join("") + `</table></div>`;
  return page("GLR schedule", body + LOCAL_JS, { user });
}

// each driver's finish and points in every race of the season, in the order the standings show them
function raceGrid(g, order) {
  if (!g.races.length) return "";
  const rows = order.filter(o => g.races.some(r => r.points[o.custId]));
  const short = t => String(t || "").replace(/\s*-\s*.*$/, "").replace(/\b(Speedway|Raceway|International|Motor|Superspeedway|Circuit)\b/gi, "").replace(/\s+/g, " ").trim().slice(0, 10);
  const cell = x => { if (!x) return `<td class="tag">–</td>`;
    const c = x.pos === 1 ? "w" : x.pos <= 5 ? "t5" : x.pos <= 10 ? "t10" : "", dnf = x.out && !/^running$/i.test(x.out);
    const tip = `P${x.pos} · ${x.pts} pts${x.bonus ? ` (incl. ${x.bonus} bonus)` : ""}${x.adj ? ` · ${x.adj > 0 ? "+" : ""}${x.adj} ${x.reasons.join("; ")}` : ""}${dnf ? ` · ${x.out}` : ""}`;
    return `<td title="${esc(tip)}"><span class="c ${c}${dnf ? " dnf" : ""}"><span class="f">${x.pos}</span><span class="p">${x.pts}</span></span>${x.adj ? "*" : ""}</td>`; };
  return `<h2>Race by race</h2><div class="seg2" onclick="const b=event.target.closest('button');if(!b)return;this.querySelectorAll('button').forEach(x=>x.classList.toggle('on',x===b));this.nextElementSibling.querySelector('table').classList.toggle('pts',b.dataset.v==='p')">
    <button class="on" data-v="f">Finish</button><button data-v="p">Points</button></div>
    <div class="wrap"><table class="grid-r"><tr><th class="d" style="text-align:left">Driver</th>${g.races.map((r, i) => `<th title="${esc(r.track)}, ${day(r.start_time)}"><a href="${BASE}/results/${r.subsession_id}">${i + 1}</a><br><span class="tag">${esc(short(r.track))}</span></th>`).join("")}
    <th>Race pts</th></tr>` + rows.map(o => `<tr><td class="d">${driverLink(o.custId, o.name)}</td>${g.races.map(r => cell(r.points[o.custId])).join("")}
    <td><b>${g.races.reduce((s, r) => s + ((r.points[o.custId] || {}).pts || 0), 0)}</b></td></tr>`).join("") + `</table></div>
    <p class="tag">Gold: win · green: top 5 · blue: top 10 · red number: didn't finish · *: penalty or adjustment. Hover a result for its points. Race pts adds up every race (before drop weeks and playoff resets).</p>`;
}

const fmt = (v, dp) => v == null ? "–" : dp ? v.toFixed(dp) : String(v);

function statsPage(sr, seasons, seasonId, rows, races, user) {
  let body = seriesTabs(sr, "stats", seasons, seasonId, user);
  const label = seasonId === "all" ? "All seasons" : (seasons.find(s => s.id === seasonId) || {}).name || "";
  body += `<p class="tag">${esc(label)} · ${races} race${races === 1 ? "" : "s"}</p>`;
  if (!rows.length) return page(`${sr.short_name} stats`, body + `<p class="hint">No races uploaded yet.</p>`, { user });
  const multi = new Set(rows.map(r => r.cls)).size > 1;
  body += `<div class="lead">${leaders(rows, races).map(([t, r]) => `<div><small>${esc(t)}</small><b>${fmt(r.value, t.includes("avg") ? 1 : 0)}</b>
    <span>${driverLink(r.custId, r.name)}</span></div>`).join("")}</div>`;
  if (multi) body += `<p class="tag">Multi-class: finishes, poles and wins count within each driver's class.</p>`;
  const sorted = [...rows].sort((a, b) => b.wins - a.wins || b.top5 - a.top5 || (a.avgFinish ?? 99) - (b.avgFinish ?? 99));
  body += `<div class="wrap pinwrap"><table class="sortable pin"><tr><th class="sort" data-dir="asc">Driver</th><th>#</th>${COLUMNS.map(([k, l, dir]) => `<th class="n sort${k === "wins" ? " on" : ""}" data-dir="${dir}">${l}</th>`).join("")}</tr>` +
    sorted.map(r => `<tr><td data-v="${esc(r.name)}">${multi ? cls(r.cls) : ""}${driverLink(r.custId, r.name)}</td><td>${esc(r.number)}</td>${COLUMNS.map(([k, , , dp]) =>
      `<td class="n" data-v="${r[k] ?? ""}">${fmt(r[k], dp)}</td>`).join("")}</tr>`).join("") + `</table></div>
    <p class="tag">Click a heading to sort. Pos. gained adds up start minus finish. Lead-lap: finished on the leader's lap. DNF: didn't finish running.</p>` + SORT_JS;
  return page(`${sr.short_name} stats`, body, { user });
}

function seriesDriversPage(sr, rows, roster, user, msg = "", entry = null, seasons = [], seasonId = null, label = "", entryHint = "") {
  let body = seriesTabs(sr, "drivers", seasons, seasonId, user);
  if (entry) body += entryList(sr, entry, user);
  else body += entryHint;
  const edit = canEdit(user, sr), raced = new Set(rows.map(r => r.custId)), mine = new Set(roster.map(r => r.cust_id));
  const list = [...rows.map(r => ({ ...r, added: mine.has(r.custId) })),
    ...roster.filter(r => !raced.has(r.cust_id)).map(r => ({ custId: r.cust_id, name: r.name, number: r.car_number, starts: 0, wins: 0, first: "", last: "", added: true }))]
    .sort((a, b) => b.starts - a.starts || a.name.localeCompare(b.name));
  body += `<p class="tag">${list.length} driver${list.length === 1 ? "" : "s"}: everyone who ${label ? `raced in ${esc(label)}` : `has raced in ${esc(sr.short_name)}`}${roster.length ? ", plus drivers its Series Director or an Admin has added" : ""}.${label ? ` Pick "All seasons" above for everyone who has raced in ${esc(sr.short_name)}.` : ""}</p>`;
  if (msg) body += `<div class="msg ${/^(Added|Removed)/.test(msg) ? "ok" : "bad"}">${esc(msg)}</div>`;
  body += `<input type="search" class="search" placeholder="Find a driver" data-rows="#dl tr.d">`;
  body += `<div class="wrap"><table class="sortable" id="dl"><tr><th class="n sort" data-dir="asc">#</th><th class="sort" data-dir="asc">Driver</th><th class="n">iRacing ID</th>
    <th class="n sort on" data-dir="desc">Starts</th><th class="n sort" data-dir="desc">Wins</th><th class="sort" data-dir="asc">First race</th><th class="sort" data-dir="desc">Last race</th>${edit ? "<th></th>" : ""}</tr>` +
    list.map(r => `<tr class="d"><td class="n" data-v="${esc(r.number) === "" ? "" : Number(r.number)}">${esc(r.number)}</td><td data-v="${esc(r.name)}">${r.starts ? driverLink(r.custId, r.name) : esc(r.name)}</td>
      <td class="n tag">${r.custId}</td><td class="n" data-v="${r.starts}">${r.starts || `<span class="tag">Hasn't raced yet</span>`}</td><td class="n" data-v="${r.wins}">${r.wins || ""}</td>
      <td data-v="${esc(r.first)}">${r.first ? day(r.first) : ""}</td><td data-v="${esc(r.last)}">${r.last ? day(r.last) : ""}</td>
      ${edit ? `<td>${r.added ? `<form method="post"><input type="hidden" name="remove" value="${r.custId}"><button class="link" title="Added by a Series Director or Admin">Remove</button></form>` : ""}</td>` : ""}</tr>`).join("") + `</table></div>`;
  if (edit) body += `<h2>Add a driver</h2><form method="post"><div class="grid"><label>iRacing ID<br><input type="number" name="cust" required></label>
    <label>Car number<br><input type="text" name="number" maxlength="4" style="width:90px"></label></div>
    <label for="dn">Name</label><input type="text" id="dn" name="name" maxlength="80">
    <p class="tag">For drivers who haven't raced yet, like new sign-ups. Once they race, their results join up by iRacing ID. Leave the name empty for a driver the site already knows.</p>
    <p><button class="btn">Add driver</button></p></form>`;
  return page(`${sr.short_name} drivers`, body + SORT_JS, { user });
}

function leagueDriversPage(list, user) {
  let body = `<h1>Drivers</h1><p class="sub">${list.length} drivers across every GLR series. Click a heading to sort.</p>
    <input type="search" class="search" placeholder="Find a driver or iRacing ID" data-rows="#ld tr.d">`;
  body += `<div class="wrap"><table class="sortable" id="ld"><tr><th class="sort" data-dir="asc">Driver</th><th class="n">iRacing ID</th><th>Series</th>
    <th class="n sort on" data-dir="desc">Starts</th><th class="n sort" data-dir="desc">Wins</th><th class="sort" data-dir="desc">Last race</th></tr>` +
    list.map(d => `<tr class="d"><td data-v="${esc(d.name)}">${d.starts ? driverLink(d.custId, d.name) : esc(d.name)}</td><td class="n tag">${d.custId}</td>
      <td>${d.series.map(s => `<a href="${BASE}/${esc(s.slug)}/drivers"><span class="cls">${esc(s.short)}</span></a>`).join("")}</td>
      <td class="n" data-v="${d.starts}">${d.starts || `<span class="tag">Hasn't raced yet</span>`}</td><td class="n" data-v="${d.wins}">${d.wins || ""}</td>
      <td data-v="${esc(d.last)}">${d.last ? day(d.last) : ""}</td></tr>`).join("") + `</table></div>`;
  return page("GLR drivers", body + SORT_JS, { user });
}

// the league list: every driver, the series they've run (or been added to), starts and wins across all of them
async function leagueDrivers(db, user = null) {
  const [series, bySeries, roster] = await Promise.all([listSeries(db), allSeriesEvents(db), listRoster(db)]);
  const sr = new Map(series.filter(s => shown(s, user)).map(s => [s.id, s])), out = new Map();
  const get = (id, name) => { if (!out.has(id)) out.set(id, { custId: id, name, series: [], starts: 0, wins: 0, last: "" }); return out.get(id); };
  for (const [sid, evs] of bySeries) {
    if (!sr.has(sid)) continue;                    // a hidden series: its races don't count here
    for (const r of computeStats(evs)) {
      const d = get(r.custId, r.name);
      d.starts += r.starts; d.wins += r.wins;
      if (r.last > d.last) { d.last = r.last; d.name = r.name; }
      if (sr.has(sid)) d.series.push({ slug: sr.get(sid).slug, short: sr.get(sid).short_name });
    }
  }
  for (const r of roster) { if (!sr.has(r.series_id)) continue; const d = get(r.cust_id, r.name); if (sr.has(r.series_id) && !d.series.some(s => s.slug === sr.get(r.series_id).slug)) d.series.push({ slug: sr.get(r.series_id).slug, short: sr.get(r.series_id).short_name }); }
  return [...out.values()].sort((a, b) => b.starts - a.starts || a.name.localeCompare(b.name));
}

const pickSeason = (seasons, url) => { const want = Number(url.searchParams.get("season")); return seasons.find(se => se.id === want) || seasons[0] || null; };

async function seasonStandings(db, sr, season) {
  const r = await getRules(db, season.id, sr.id);
  const rules = cleanRules(r.rules || DEFAULT_RULES);
  const [events, adj] = await Promise.all([seasonEvents(db, season.id), listAdjustments(db, season.id)]);
  return { info: r, rules, adj, events, ...computeStandings(rules, events, adj) };
}

// a race just became official: its results and the standings go to the series' Discord channels (recent races only)
async function postOfficial(db, sub, origin) {
  const ev = await getEvent(db, sub);
  if (!ev || ev.status !== "official" || !isRecent(ev)) return 0;
  const sr = await seriesById(db, ev.series_id);
  let n = 0;
  if (sr.hook_results) { await enqueue(db, sr.id, "results", "results", sub, resultsPost(ev, origin, await listFixes(db, sub)), JSON.parse(ev.discord || "{}").results || null); n++; }
  if (sr.hook_standings && ev.season_id) {
    const season = { id: ev.season_id, name: ev.season_name || "" };
    await enqueue(db, sr.id, "standings", "standings", sub, standingsPost(sr, season, await seasonStandings(db, sr, season), ev, origin)); n++;
  }
  if (sr.teams && sr.hook_teams && ev.season_id) {        // team points (the Warrior series)
    const teams = await getTeams(db, sr.id, ev.season_id);
    if (teams.length) {
      const season = { id: ev.season_id, name: ev.season_name || "" };
      await enqueue(db, sr.id, "teams", "teams", sub, teamStandingsPost(sr, season, teamStandings(teams, await seasonStandings(db, sr, season)), ev, origin)); n++;
    }
  }
  return n;
}

// every penalty on a race, for its penalty report: active decisions (not "no action") and points penalties from the
// Penalties tab that no decision made
async function penaltyItems(db, ev) {
  const decs = (ev.decisions || []).filter(d => d.status !== "withdrawn" && d.kind !== "none");
  const car = cust => ((ev.sessions.race || []).find(r => r.cust_id === cust) || {}).car_number || "";
  const items = decs.map(d => ({ car: d.car_number || car(d.cust_id), name: d.name || String(d.cust_id), text: decisionText(d), reason: d.reason || "" }));
  const fromDecisions = new Set(decs.map(d => d.adj_id).filter(Boolean));
  const adj = (await db.prepare(`SELECT a.*, (SELECT name FROM results r WHERE r.subsession_id = a.subsession_id AND r.cust_id = a.cust_id AND r.session = 'race') AS name
    FROM adjustments a WHERE a.subsession_id = ? ORDER BY a.id`).bind(ev.subsession_id).all()).results;
  for (const a of adj) if (!fromDecisions.has(a.id) && !(ev.decisions || []).some(d => d.adj_id === a.id))
    items.push({ car: car(a.cust_id), name: a.name || String(a.cust_id), text: `${a.points > 0 ? "+" : "−"}${Math.abs(a.points)} point${Math.abs(a.points) === 1 ? "" : "s"}`, reason: a.reason || "" });
  return items;
}

// a correction to an official race: the posted results are edited (when they were posted)
async function updatePosted(db, sub, origin) {
  const ev = await getEvent(db, sub);
  if (!ev || ev.status !== "official") return;
  const sr = await seriesById(db, ev.series_id), msg = JSON.parse(ev.discord || "{}").results;
  if (sr.hook_results && msg) await enqueue(db, sr.id, "results", "results", sub, resultsPost(ev, origin, await listFixes(db, sub)), msg);
}

// one race's points under its season's rules: { custId: { pts, bonusReasons, reasons } } and a note on how it's scored
async function raceScore(db, ev) {
  if (!ev.season_id || !ev.sessions.race) return null;
  const info = await getRules(db, ev.season_id, ev.series_id);
  const rules = cleanRules(info.rules || DEFAULT_RULES);
  if (rules.skip.includes(ev.subsession_id)) return { points: null, note: "This race doesn't count for points (see the series' Rules)." };
  const adj = (await listAdjustments(db, ev.season_id)).filter(a => a.subsession_id === ev.subsession_id);
  const st = computeStandings(rules, [{ subsession_id: ev.subsession_id, start_time: ev.start_time, track: ev.track, results: ev.sessions.race }], adj, { noPrev: true });
  const points = {};
  for (const g of st.groups) for (const r of g.races) Object.assign(points, r.points);
  // the line under the race table: only the parts this season's rules have (bonuses, qualifying points) are named
  return { points, note: `Pts: the driver's race points${Object.values(rules.bonus).some(Boolean) ? " + bonus points" : ""}${rules.qualifying.length ? " + qualifying points" : ""}${adj.length ? ", after penalties" : ""}` };
}

// A driver's points in each of their races, as the race's own page and the standings show them: under each season's
// rules, with bonuses, qualifying points and penalties. Until Dec 2026 the driver page and My races showed iRacing's
// league points: empty for a race sent by the overlay, and without the series' bonuses (Grand National, Nov 8-22).
// A race that doesn't count for points shows none; a race in no season keeps iRacing's number, as on its own page.
async function addSeriesPoints(db, d) {
  const seasons = new Map();
  for (const x of d.races) { x.pts = x.season_id ? null : x.league_points; if (x.season_id && x.series_id) seasons.set(x.season_id, x.series_id); }
  const pts = new Map();
  await Promise.all([...seasons].map(async ([seasonId, seriesId]) => {
    const st = await seasonStandings(db, { id: seriesId }, { id: seasonId });
    for (const g of st.groups) for (const r of g.races) { const p = r.points[d.cust_id]; if (p) pts.set(r.subsession_id, p.pts); }
  }));
  for (const x of d.races) if (pts.has(x.subsession_id)) x.pts = pts.get(x.subsession_id);
  return d;
}

const num = v => (v > 0 ? `+${v}` : `${v}`);
// the regular season's cut line: the row after the last driver in on points (0 = none)
const cutRow = g => { const i = g.cutAfter == null ? -1 : g.regular.findIndex(s => s.custId === g.cutAfter); return i >= 0 && i < g.regular.length - 1 ? i + 1 : 0; };
const playoffTag = s => s.withdrawn ? `<span class="st bad" title="${esc(s.withdrawn)}">Out: ${esc(s.withdrawn)}</span>` : s.inByWin ? '<span class="st good">In (win)</span>'
  : s.inField ? '<span class="st good">In</span>' : s.needStarts ? `<span class="st">Needs ${s.needStarts} more start${s.needStarts === 1 ? "" : "s"}</span>` : "";
// places moved since the race before: ▲2 up, ▼1 down, nothing for no change or a driver's first race
const chgCell = c => `<td class="n chg">${c > 0 ? `<span class="up">▲${c}</span>` : c < 0 ? `<span class="dn">▼${-c}</span>` : ""}</td>`;

function regularTable(list, rules, { cutAfter = 0, playoffNote = false } = {}) {
  const drops = rules.drops > 0;
  return `<div class="wrap"><table><tr><th class="n">Pos</th><th class="n" title="Places moved since the previous race">+/–</th><th>#</th><th>Driver</th><th class="n">Pts</th><th class="n">Behind</th>${drops ? `<th class="n">Dropped</th>` : ""}
    <th class="n">Starts</th><th class="n">Wins</th><th class="n">Top 5</th><th class="n">Top 10</th><th class="n">Led</th>${playoffNote ? "<th>Playoffs</th>" : ""}</tr>` +
    list.map((s, i) => `<tr${cutAfter && i === cutAfter ? ' class="cut"' : ""}><td class="n">${s.pos}</td>${chgCell(s.chg)}<td>${esc(s.number)}</td><td>${driverLink(s.custId, s.name)}</td>
      <td class="n"><b>${s.points}</b></td><td class="n">${s.behind ? -s.behind : ""}</td>${drops ? `<td class="n tag">${s.dropped || ""}</td>` : ""}
      <td class="n">${s.starts}</td><td class="n">${s.wins || ""}</td><td class="n">${s.top5 || ""}</td><td class="n">${s.top10 || ""}</td><td class="n">${s.lapsLed || ""}</td>
      ${playoffNote ? `<td>${playoffTag(s)}</td>` : ""}</tr>`).join("") + `</table></div>`;
}

function roundTable(rd) {
  const statusCls = t => /Advanced|Champion/.test(t) ? "good" : /Out/.test(t) ? "bad" : "";
  let cutIdx = 0;
  if (!rd.finale && rd.spots < rd.rows.length) cutIdx = rd.rows.findIndex(r => !r.through);
  return `<div class="wrap"><table><tr><th class="n">Pos</th><th class="n" title="Places moved since the previous race in this round">+/–</th><th>#</th><th>Driver</th><th class="n">Pts</th><th class="n">${rd.finale || rd.last ? "Behind" : "To cut"}</th><th class="n">Bonus</th>
    <th class="n">Wins</th><th class="n">Starts</th><th>Status</th></tr>` +
    rd.rows.map((r, i) => `<tr${cutIdx > 0 && i === cutIdx ? ' class="cut"' : ""}><td class="n">${r.pos}</td>${chgCell(r.chg)}<td>${esc(r.number)}</td><td>${driverLink(r.custId, r.name)}</td>
      <td class="n"><b>${r.points}</b></td><td class="n">${rd.finale || rd.last ? (r.behind ? -r.behind : "") : r.toCut != null && !/win/.test(r.status) ? num(r.toCut) : ""}</td>
      <td class="n tag">${r.bonus || ""}${r.bonusNext > 0 && !/Out/.test(r.status || "") ? ` <span title="Bonus points for winning in this round: added when the next round starts">(+${r.bonusNext} next round)</span>` : ""}</td><td class="n">${r.wins || ""}</td><td class="n">${r.starts}</td>
      <td>${r.status ? `<span class="st ${statusCls(r.status)}">${esc(r.status)}</span>` : ""}</td></tr>`).join("") + `</table></div>`;
}

function standingsBody(st) {
  const { rules } = st, po = rules.playoffs;
  let body = "";
  if (!st.info.rules) body += `<p class="hint">Using iRacing's league points. This series' Series Director can set its own rules on the Rules tab.</p>`;
  else if (!st.info.own) body += `<p class="hint">Using the rules from ${esc(st.info.from)}.</p>`;
  if (!st.events.length) return body + `<p class="hint">No races uploaded for this season yet.</p>`;
  if (st.skipped) body += `<p class="tag">${st.skipped} race${st.skipped === 1 ? "" : "s"} not counted (see Rules).</p>`;
  for (const g of st.groups) {
    if (st.groups.length > 1) body += `<h2 style="margin-top:30px">${cls(g.carClass)} class</h2>`;
    const p = g.playoffs;
    if (po.enabled && p && p.started) {
      const cur = p.current;
      const champ = (cur.finale || cur.last) && cur.complete;
      body += `<h2>${esc(cur.name)}${champ ? " (final)" : ` - after race ${cur.ran} of ${cur.races}`}</h2>`;
      if (cur.last && !cur.finale) body += `<p class="tag">No eliminations: the most points after the last race is champion.${cur.winPts && po.winBonus ? ` A win is worth ${po.winBonus} bonus points.` : ""}${cur.complete && cur.rows.some(r => r.status === "Tied for the title") ? " <b>Drivers are tied on points for the title</b>: the Series Director settles it." : ""}</p>`;
      else if (!cur.finale) body += `<p class="tag">${cur.spots} go through to the next round${cur.winAdvances ? "; a win in this round guarantees a spot" : ""}${cur.missMustWin ? "; a driver who misses a race must win to go through" : ""}.${cur.tieAtCut ? " <b>Drivers are tied on points at the cut</b> — the Series Director settles it." : ""}</p>`;
      body += roundTable(cur);
      for (const rd of [...p.rounds].reverse().slice(1)) {
        const out = p.eliminated.filter(x => x.outIn === rd.name);
        if (out.length) body += `<h2>Out in the ${esc(rd.name)}</h2>` + roundTable({ ...rd, rows: out, spots: 99 });
      }
      if (p.others.length) body += `<h2>Rest of the field</h2>` + regularTable(p.others, rules);
      body += `<details><summary>Regular season</summary>${regularTable(g.regular, rules, { playoffNote: true })}</details>`;
      body += raceGrid(g, [...cur.rows, ...p.eliminated, ...p.others]);
    } else {
      const cutAfter = po.enabled ? cutRow(g) : 0;
      body += `<h2>${po.enabled ? "Regular season" : "Standings"} · ${g.regularRan} of ${po.enabled ? g.regularRaces : g.races.length} race${g.regularRan === 1 ? "" : "s"}</h2>`;
      if (po.enabled) body += `<p class="tag">${po.field} make the playoffs${po.minStarts ? ` (at least ${po.minStarts} starts)` : ""}: ${po.winIn ? "every regular-season winner, then the best of the rest on points" : "the top on points"}${g.regularComplete ? "" : ", as things stand"}.</p>`;
      body += regularTable(g.regular, rules, { cutAfter: cutAfter > 0 ? cutAfter : 0, playoffNote: po.enabled });
      body += raceGrid(g, g.regular);
    }
  }
  if (st.adj.length) body += `<p class="tag">Includes ${st.adj.length} penalt${st.adj.length === 1 ? "y or adjustment" : "ies or adjustments"} — see Penalties.</p>`;
  return body;
}

/*
 * Standings pictures for Discord (Nov 2026). A card is a small page with the top CARD_ROWS of the standings, laid out
 * like the standings page. When a standings post goes out, Cloudflare's Browser Run takes a picture of the card
 * (the #card box) and the picture is attached to the post (discord.js). The card pages are public, like the
 * standings themselves, and are handy to look at when changing how the picture looks.
 */
const CARD_ROWS = 20;
function cardPage(sr, season, heading, inner, more, link) {
  const logo = logoUrl(sr);
  return page(`${sr.short_name} ${heading.toLowerCase()}`, `<style>#card{width:900px;padding:22px 24px 16px;background:var(--bg);color:var(--text)}
    #card .top{display:flex;align-items:center;gap:16px;margin-bottom:14px}#card .top img{height:64px;max-width:220px;object-fit:contain}
    #card .top h1{margin:0;font-size:26px}#card .top p{margin:2px 0 0 14px;color:var(--dim)}#card h2{margin:16px 0 8px}#card a{color:inherit;text-decoration:none}
    #card .foot{display:flex;justify-content:space-between;margin-top:10px;color:var(--dim);font-size:13px}#card details,#card .tag.note{display:none}</style>
    <div id="card"><div class="top">${logo ? `<img src="${logo}" alt="">` : ""}<div><h1>${esc(sr.short_name)} · ${esc(heading)}</h1><p>${esc(season.name)}</p></div></div>
    ${inner}<div class="foot"><span>${esc(more)}</span><span>${esc(link)}</span></div></div>`);
}
function standingsCard(sr, season, st, origin) {
  const po = st.rules.playoffs, host = origin.replace(/^https?:\/\//, "");
  let inner = "", cut = 0;
  for (const g of st.groups) {
    const p = g.playoffs, klass = st.groups.length > 1 ? `${esc(g.carClass || "")} · ` : "";
    if (po.enabled && p && p.started) {
      const cur = p.current;
      inner += `<h2>${klass}${esc(cur.name)}${(cur.finale || cur.last) && cur.complete ? " (final)" : ` - after race ${cur.ran} of ${cur.races}`}</h2>` + roundTable({ ...cur, rows: cur.rows.slice(0, CARD_ROWS) });
      cut += Math.max(0, cur.rows.length - CARD_ROWS);
    } else {
      const cutAfter = po.enabled ? cutRow(g) : 0;
      inner += `<h2>${klass}${po.enabled ? "Regular season" : "Standings"} · ${g.regularRan} race${g.regularRan === 1 ? "" : "s"}</h2>` +
        regularTable(g.regular.slice(0, CARD_ROWS), st.rules, { cutAfter: cutAfter > 0 && cutAfter < CARD_ROWS ? cutAfter : 0, playoffNote: po.enabled });
      cut += Math.max(0, g.regular.length - CARD_ROWS);
    }
  }
  if (!st.groups.length) inner = `<p class="hint">No races counted in this season yet.</p>`;
  return cardPage(sr, season, "Standings", inner, cut ? `Top ${CARD_ROWS} shown · ${cut} more on the site` : "", `${host}${BASE}/${sr.slug}/standings`);
}
function teamsCard(sr, season, ts, origin) {
  const top = ts.teams[0] ? ts.teams[0].total : 0, rows = ts.teams.slice(0, CARD_ROWS);
  const inner = rows.length ? `<h2>Team standings · ${ts.races.length} race${ts.races.length === 1 ? "" : "s"}</h2><div class="wrap"><table><tr><th class="n">Pos</th><th>Team</th><th class="n">Points</th><th class="n">Behind</th><th class="n">Drivers</th></tr>` +
    rows.map(t => `<tr><td class="n">${t.pos}</td><td>${esc(t.name)}</td><td class="n"><b>${teamNum(t.total)}</b></td><td class="n">${t.total < top ? "-" + teamNum(Math.round((top - t.total) * 1000) / 1000) : ""}</td><td class="n">${t.drivers.size}</td></tr>`).join("") + `</table></div>`
    : `<p class="hint">No teams for this season yet.</p>`;
  return cardPage(sr, season, "Team standings", inner, ts.teams.length > CARD_ROWS ? `Top ${CARD_ROWS} shown · ${ts.teams.length - CARD_ROWS} more on the site` : "", `${origin.replace(/^https?:\/\//, "")}${BASE}/${sr.slug}/teams`);
}

// team points (the Warrior points system): team standings for a season, each team's drivers, and the editor
const teamNum = n => Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/0$/, "");
function teamsPage(sr, seasons, season, user, { teams = [], ts = null, problems = [], msg = "" } = {}) {
  let body = seriesTabs(sr, "teams", seasons, season && season.id, user);
  if (!season) return page(`${sr.short_name} teams`, body + `<p class="hint">No races uploaded yet.</p>`, { user });
  body += `<p class="tag">${esc(season.name)} · Team points: in each race, a team scores its drivers' finishing points added together, divided by how many of its drivers raced. The season total is every race added up.</p>`;
  if (msg) body += `<div class="msg ${/^Saved/.test(msg) ? "ok" : "bad"}">${esc(msg)}</div>`;
  if (ts && ts.teams.length) {
    body += `<div class="wrap"><table class="std"><tr><th class="n">Pos</th><th>Team</th><th class="n">Points</th>${ts.races.map(r => `<th class="n" title="${esc(r.track)}"><a href="${BASE}/results/${r.subsession_id}">${day(r.start_time)}</a></th>`).join("")}</tr>` +
      ts.teams.map(t => `<tr><td class="n">${t.pos}</td><td><a href="#team${t.id}">${esc(t.name)}</a></td><td class="n"><b>${teamNum(t.total)}</b></td>${t.races.map(x =>
        `<td class="n" title="${x.raced ? `${teamNum(x.sum)} points from ${x.raced} of ${x.of} drivers` : "No drivers raced"}">${x.raced ? teamNum(x.score) + `<br><span class="tag">${x.raced} of ${x.of}</span>` : `<span class="tag">–</span>`}</td>`).join("")}</tr>`).join("") + `</table></div>`;
    if (!ts.races.length) body += `<p class="hint">No races counted in this season yet.</p>`;
    body += `<h2>Teams</h2><div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:8px 24px">` + ts.teams.map(t => `<div id="team${t.id}"><h3>${esc(t.name)}</h3><table style="width:100%">${[...t.drivers.values()].map(d =>
      `<tr><td>${driverLink(d.cust_id, d.name)}</td><td class="n">${teamNum(d.points)} <span class="tag">pts · ${d.races} race${d.races === 1 ? "" : "s"}</span></td></tr>`).join("") || `<tr><td class="tag">No drivers</td></tr>`}</table></div>`).join("") + `</div>`;
  } else body += `<p class="hint">No teams for this season yet.</p>`;
  if (canEdit(user, sr)) {
    body += `<h2 id="edit">Set the teams</h2>`;
    if (problems.length) body += `<div class="msg bad">Nothing was saved. Fix these in the file, then upload it again:<ul>${problems.map(p => `<li><b>${esc(p.team)}:</b> "${esc(p.text)}": ${esc(p.why)}</li>`).join("")}</ul></div>`;
    body += `<p class="tag">Upload a CSV file with one row per driver and the columns <b>Team</b>, <b>Driver</b> and <b>iRacing ID</b>. The iRacing ID is only needed when the name doesn't match the results (iRacing sometimes adds a number to a name). A team grid saved as CSV (team names across the top, drivers below) works too. Uploading replaces this season's teams.</p>
    <p><a class="tag" href="${BASE}/${esc(sr.slug)}/teams?csv=1${seasons.length > 1 ? `&season=${season.id}` : ""}">Download ${teams.length ? "the teams" : "a blank file"} as CSV</a> to edit in Excel or Google Sheets.</p>
    <form method="post" action="#edit" enctype="multipart/form-data"><input type="file" name="file" accept=".csv,text/csv" required> <button class="btn">Upload teams</button></form>
    ${teams.length ? `<form method="post" action="#edit" style="margin-top:12px" onsubmit="return confirm('Remove all of this season\\'s teams?')"><input type="hidden" name="action" value="clear"><button class="link">Remove all teams</button></form>` : ""}`;
  }
  return page(`${sr.short_name} teams`, body, { user });
}

function standingsPage(sr, seasons, season, st, user) {
  let body = seriesTabs(sr, "standings", seasons, season && season.id, user);
  body += !season ? `<p class="hint">No races uploaded yet.</p>` : season.races === 0 ? `<p class="tag">${esc(season.name)}</p><p class="hint">No races yet in ${esc(season.name)}. Its standings start with its first race.</p>`
    : `<p class="tag">${esc(season.name)}</p>` + standingsBody(st);
  return page(`${sr.short_name} standings`, body, { user });
}

// points for 1st, 2nd, 3rd... as a grid of small boxes, ten to a row (five on a phone)
const nthPlace = n => n + (n % 100 > 10 && n % 100 < 14 ? "th" : ["th", "st", "nd", "rd"][n % 10] || "th");
const pointsGrid = table => `<div class="pg">${table.map((v, i) => `<span><i>${nthPlace(i + 1)}</i><b>${v}</b></span>`).join("")}</div>`;

function rulesSummary(rules, events) {
  const p = rules.points, b = rules.bonus, po = rules.playoffs;
  const bon = [["win", b.win], ["pole", b.pole], ["leading a lap", b.led], ["most laps led", b.mostLed], ["fastest lap", b.fastLap]].filter(x => x[1]).map(([k, v]) => `${num(v)} for ${k}`);
  let h = `<div class="rules"><p><b>Points:</b> ${p.source === "iracing" ? "iRacing's league points for each race." : p.source === "field" ? "One point per car that completed a lap for 1st, one less for each place after, down to 1 for the last of them; a car with 0 laps scores nothing (the more cars, the more 1st is worth)." : `by finishing position.${p.others ? ` Every other finisher scores ${p.others}.` : p.table.length ? ` Places after ${nthPlace(p.table.length)} score nothing.` : ""}${p.zeroLaps ? " A car with 0 laps scores nothing." : ""}`}</p>${p.source === "table" ? pointsGrid(p.table) : ""}`;
  if (rules.qualifying.length) h += `<p><b>Qualifying points:</b> by starting spot${rules.byClass ? " (in the class, in multi-class races)" : ""}. Places after ${nthPlace(rules.qualifying.length)} get none.</p>${pointsGrid(rules.qualifying)}`;
  // a win's bonus that only counts in the playoffs is said here too, with the other bonuses (Dec 23, 2026: with the
  // Chase saved, this line listed pole, lap led and most laps led, and the 2 per win looked missing)
  const winLater = rules.playoffs.enabled && rules.playoffs.winBonus ? `+${rules.playoffs.winBonus} for a win, counted in the playoffs: ${rules.playoffs.rounds.some(r => r.winPts) ? "regular-season wins are added when the points are reset, and a win in the playoffs straight away" : "wins are added when the points are reset"}` : "";
  if (bon.length || winLater) h += `<p><b>Bonus points:</b> ${[...bon, winLater].filter(Boolean).join(", ")}.</p>`;
  h += `<p><b>Positions:</b> ${rules.byClass ? "by class in multi-class races" : "overall"}. <b>Ties:</b> ${rules.ties === "wins" ? "more wins, then better finishes" : "drivers level on points share the position"}.</p>`;
  if (rules.drops) h += `<p><b>Drop weeks:</b> each driver's ${rules.drops} worst race${rules.drops === 1 ? "" : "s"} ${po.enabled ? "of the regular season " : ""}don't count.</p>`;
  const skipped = events.filter(e => rules.skip.includes(e.subsession_id));
  if (skipped.length) h += `<p><b>Not counted:</b> ${skipped.map(e => `${esc(e.track)} (${day(e.start_time)})`).join(", ")}.</p>`;
  if (po.enabled) {
    h += `<p><b>Playoffs:</b> after ${po.regularRaces} regular-season races, ${po.field} drivers${po.minStarts ? ` with at least ${po.minStarts} starts` : ""} go into the playoffs: ${po.winIn ? "every regular-season winner, then the best of the rest on points" : "the top on points"}.`;
    if (po.seedBonus.length || po.winBonus) h += ` Bonus points: ${[po.seedBonus.length && `${po.seedBonus.join("/")} for finishing ${po.seedBonus.map((_, i) => i + 1).join("/")} in the regular season`, po.winBonus && `${po.winBonus} per win (regular-season wins are added when the points are reset${po.rounds.some(r => r.winPts) ? "; a win in the playoffs is added straight away" : ""})`].filter(Boolean).join(", ")}.`;
    h += `</p><div class="wrap"><table><tr><th>Round</th><th class="n">Races</th><th class="n">Drivers</th><th class="n">Points reset to</th><th>Bonuses</th><th>Notes</th></tr>` +
      po.rounds.map((r, i) => `<tr><td>${esc(r.name)}</td><td class="n">${r.races}</td><td class="n">${r.drivers}</td><td class="n">${r.reset}</td><td>${r.bonuses ? "Added" : "None"}</td>
        <td>${[r.finale && "Best finisher is champion", !r.finale && i === po.rounds.length - 1 && "Most points is champion", !r.finale && i < po.rounds.length - 1 && r.winAdvances && "A win goes through", i < po.rounds.length - 1 && r.missMustWin && "Miss a race: must win", r.winPts && po.winBonus && `A win adds ${po.winBonus} straight away`].filter(Boolean).join(" · ")}</td></tr>`).join("") + `</table></div>`;
  }
  return h + `</div>`;
}

function rulesForm(rules, events) {
  const p = rules.points, b = rules.bonus, po = rules.playoffs;
  const n = (name, v, label) => `<label>${label}<br><input type="number" name="${name}" value="${esc(v)}"></label>`;
  const rounds = [...po.rounds]; while (rounds.length < 5) rounds.push({ name: "", races: "", drivers: "", reset: "", bonuses: false, winAdvances: true, missMustWin: true, finale: false, winPts: false });
  return `<form method="post" id="rf">
  <fieldset><legend>Points</legend>
    ${p.source === "iracing" ? `<label class="chk"><input type="radio" name="source" value="iracing" checked> iRacing's league points (as set in the iRacing league). Points only arrive with the uploaded iRacing results file: a race sent by the overlay or race control scores 0 for everyone until then.</label>
    <p class="tag">This choice is only here because this season uses it now. It's no longer offered (Dec 2026): once the season is saved with one of the other two, it can't be picked again.</p>` : ""}
    <label class="chk"><input type="radio" name="source" value="table"${p.source === "table" ? " checked" : ""}> Our own points table</label>
    <p style="margin:2px 0 8px 26px">Fill it in with: ${Object.entries(POINT_PRESETS).map(([k, v]) => `<button type="button" class="btn ghost" data-preset="${k}">${esc(v.name)}</button>`).join(" ")} <span class="tag" id="pmsg" style="white-space:normal">Fills in the points table, every other finisher, qualifying points and bonus points below. You can change any of them, and nothing is saved until you press Save.</span></p>
    <script>{const PS=${JSON.stringify(POINT_PRESETS)};document.querySelectorAll('[data-preset]').forEach(b=>b.onclick=()=>{const p=PS[b.dataset.preset],f=document.getElementById('rf'),set=(n,v)=>{f.elements[n].value=v};
      f.querySelector('input[name=source][value=table]').checked=true;set('table',p.table.join(', '));set('others',p.others);set('qualifying',p.qualifying.join(', '));
      for(const k of ['win','pole','led','mostLed','fastLap'])set('b_'+k,p.bonus[k]||0);if(p.byClass)f.elements.byClass.checked=true;
      document.getElementById('pmsg').textContent='Filled in with '+p.name+': points table, every other finisher, qualifying points and bonus points'+(b.dataset.preset==='chase'&&window.fillChase?', and the Chase in the playoff section further down (2 bonus points per win is its Bonus per win box)':'')+(p.byClass?', and standings per class ticked':'')+'. Not saved yet: check them, then press Save.';
      if(b.dataset.preset==='chase'&&window.fillChase)window.fillChase();})}</script>
    <label class="chk"><input type="radio" name="source" value="field"${p.source === "field" ? " checked" : ""}> Warrior Series Points - By the size of the field: one point per car that completed a lap for 1st, one less for each place after, down to 1 for the last of them; a car with 0 laps scores nothing</label>
    <label for="tbl">Points for 1st, 2nd, 3rd… (commas)</label><input type="text" id="tbl" name="table" value="${esc((p.table.length ? p.table : GLR_TABLE).join(", "))}" style="max-width:100%">${p.table.length ? "" : `
    <p class="tag">Filled in with the GLR table (46 for the win, then 42, 41, 40 and one less per place). Change it if this series scores differently. It's used once you pick "Our own points table" and save.</p>`}
    <div class="grid">${n("others", p.others, "Every other finisher")}</div>
    <label class="chk"><input type="checkbox" name="zero_laps"${p.zeroLaps ? " checked" : ""}> A car with 0 laps scores nothing (as iRacing does: a car that never started)</label>
    <p class="tag">With our own table, every race is scored as soon as its results arrive, from the overlay, race control or an uploaded file. The overlay reads this table for its live points.</p>
    <label for="qtbl">Qualifying points for starting 1st, 2nd, 3rd… (commas; leave empty for none)</label><input type="text" id="qtbl" name="qualifying" value="${esc(rules.qualifying.join(", "))}" style="max-width:100%">
    <p class="tag">Added to each race by where the car started (in its class, in a multi-class race), with any of the three choices above, and on top of the Pole bonus if both are set. IMSA's scale: 35, 32, 30, 28, 26, 25, then one less per place.</p>
  </fieldset>
  <fieldset><legend>Bonus points (each race)</legend><div class="grid">${n("b_win", b.win, "Win")}${n("b_pole", b.pole, "Pole (best start)")}${n("b_led", b.led, "Led a lap")}${n("b_mostLed", b.mostLed, "Most laps led")}${n("b_fastLap", b.fastLap, "Fastest lap")}</div>
    <p class="tag">If iRacing's league points already include bonuses, leave these at 0.</p></fieldset>
  <fieldset><legend>Season</legend><div class="grid">${n("drops", rules.drops, "Drop worst races")}</div>
    <label class="chk"><input type="checkbox" name="byClass"${rules.byClass ? " checked" : ""}> Multi-class races: standings per class</label>
    <label for="ties">Ties</label><select id="ties" name="ties"><option value="share"${rules.ties === "share" ? " selected" : ""}>Share the position</option><option value="wins"${rules.ties === "wins" ? " selected" : ""}>More wins, then better finishes</option></select>
    ${events.length ? `<label>Races that count</label>${events.map(e => `<label class="chk"><input type="checkbox" name="count" value="${e.subsession_id}"${rules.skip.includes(e.subsession_id) ? "" : " checked"}> ${day(e.start_time)} · ${esc(e.track)}</label>`).join("")}` : ""}
  </fieldset>
  <fieldset><legend>Playoffs</legend>
    <label class="chk"><input type="checkbox" name="po" id="po"${po.enabled ? " checked" : ""}> This season has playoffs</label>
    <p><button type="button" class="btn ghost" id="chase">Fill in the NASCAR Chase format</button> <button type="button" class="btn ghost" id="glr">Fill in the GLR playoff format</button></p>
    <p class="tag" style="white-space:normal">The Chase: after 10 races the top 12 on points are reset to 1,000 and race the last 5 for the title, with no eliminations; every win is worth 2 bonus points. Its button also fills in the Chase's race points (45, 42, 41…) and bonuses above. Nothing is saved until you press Save rules.</p>
    <p class="tag" style="white-space:normal"><b>Where the 2 points per win is:</b> the <b>Bonus per win</b> box just below, not the Win box under "Bonus points (each race)", which stays 0. Regular-season wins are added to the 1,000 at the reset, and with "Win bonus now" ticked a win in the Chase adds 2 straight away. A 2 in the Win box would add 2 to every race win's points instead, in the regular season too. <span id="chmsg"></span></p>
    <div class="grid">${n("regularRaces", po.regularRaces, "Regular season races")}${n("minStarts", po.minStarts, "Minimum starts")}${n("field", po.field, "Drivers in")}${n("winBonus", po.winBonus, "Bonus per win (playoff points)")}</div>
    <label class="chk"><input type="checkbox" name="winIn"${po.winIn ? " checked" : ""}> A regular-season win gets a driver in (if they have the minimum starts)</label>
    <label for="seed">Bonus for regular-season 1st, 2nd, 3rd… (commas)</label><input type="text" id="seed" name="seedBonus" value="${esc(po.seedBonus.join(", "))}">
    <div class="wrap" style="margin-top:12px"><table><tr><th>Round name</th><th>Races</th><th>Drivers</th><th>Reset to</th><th>Add bonuses</th><th>Win goes through</th><th>Miss = must win</th><th>Final</th><th title="A win in this round adds the Bonus per win to the driver's points straight away">Win bonus now</th></tr>
    ${rounds.map((r, i) => `<tr><td><input type="text" name="r${i}_name" value="${esc(r.name)}" style="width:150px"></td><td><input type="number" name="r${i}_races" value="${esc(r.races)}" style="width:64px"></td>
      <td><input type="number" name="r${i}_drivers" value="${esc(r.drivers)}" style="width:64px"></td><td><input type="number" name="r${i}_reset" value="${esc(r.reset)}"></td>
      <td><input type="checkbox" name="r${i}_bonuses"${r.bonuses ? " checked" : ""}></td><td><input type="checkbox" name="r${i}_win"${r.winAdvances ? " checked" : ""}></td>
      <td><input type="checkbox" name="r${i}_miss"${r.missMustWin ? " checked" : ""}></td><td><input type="checkbox" name="r${i}_final"${r.finale ? " checked" : ""}></td><td><input type="checkbox" name="r${i}_winpts"${r.winPts ? " checked" : ""}></td></tr>`).join("")}
    </table></div><p class="tag" style="white-space:normal">Leave a round's name and races empty to not use it. "Drivers" is how many start the round. "Final": the best finisher in the round's last race is champion. A last round that isn't a final is decided on points: nobody is cut, and the most points after its last race is champion. "Win bonus now": a win in the round adds the Bonus per win straight away.</p>
  </fieldset>
  <p><button class="btn">Save rules</button></p></form>
<script>
const F=document.getElementById('rf');
const fillPlayoffs=G=>{const s=(k,v)=>{const e=F.elements[k];if(e.type==='checkbox')e.checked=!!v;else e.value=v;};
  s('po',1);s('regularRaces',G.regularRaces);s('minStarts',G.minStarts);s('field',G.field);s('winBonus',G.winBonus);s('seedBonus',G.seedBonus.join(', '));s('winIn',G.winIn);
  for(let i=0;i<5;i++){const r=G.rounds[i]||{name:'',races:'',drivers:'',reset:'',bonuses:0,winAdvances:1,missMustWin:1,finale:0};
    s('r'+i+'_name',r.name);s('r'+i+'_races',r.races);s('r'+i+'_drivers',r.drivers);s('r'+i+'_reset',r.reset);s('r'+i+'_bonuses',r.bonuses);s('r'+i+'_win',r.winAdvances);s('r'+i+'_miss',r.missMustWin);s('r'+i+'_final',r.finale);s('r'+i+'_winpts',r.winPts);}};
document.getElementById('glr').onclick=()=>fillPlayoffs(${JSON.stringify(GLR_PLAYOFFS)});
window.fillChase=()=>{fillPlayoffs(${JSON.stringify(CHASE_PLAYOFFS)});const m=document.getElementById('chmsg');if(m)m.textContent='Filled in: 10 regular-season races, the top 12 on points, 2 bonus points per win, and one Chase round of 5 races reset to 1,000. Not saved yet: check them, then press Save rules.';};
document.getElementById('chase').onclick=()=>{const p=document.querySelector('[data-preset=chase]');if(p)p.click();else window.fillChase();};
</script>`;
}

function rulesFromForm(f, events) {
  const list = v => String(v || "").split(/[,\s]+/).filter(Boolean).map(Number).filter(Number.isFinite);
  const counted = new Set(f.getAll("count").map(Number));
  const rounds = [];
  for (let i = 0; i < 5; i++) if (String(f.get(`r${i}_name`) || "").trim() || Number(f.get(`r${i}_races`)) > 0)
    rounds.push({ name: f.get(`r${i}_name`), races: f.get(`r${i}_races`), drivers: f.get(`r${i}_drivers`), reset: f.get(`r${i}_reset`),
      bonuses: !!f.get(`r${i}_bonuses`), winAdvances: !!f.get(`r${i}_win`), missMustWin: !!f.get(`r${i}_miss`), finale: !!f.get(`r${i}_final`), winPts: !!f.get(`r${i}_winpts`) });
  return cleanRules({
    points: { source: f.get("source"), table: list(f.get("table")), others: f.get("others"), zeroLaps: !!f.get("zero_laps") },
    bonus: { win: f.get("b_win"), pole: f.get("b_pole"), led: f.get("b_led"), mostLed: f.get("b_mostLed"), fastLap: f.get("b_fastLap") },
    qualifying: list(f.get("qualifying")),
    drops: f.get("drops"), byClass: !!f.get("byClass"), ties: f.get("ties"),
    skip: events.filter(e => !counted.has(e.subsession_id)).map(e => e.subsession_id),
    playoffs: { enabled: !!f.get("po"), regularRaces: f.get("regularRaces"), minStarts: f.get("minStarts"), field: f.get("field"),
      seedBonus: list(f.get("seedBonus")), winBonus: f.get("winBonus"), winIn: !!f.get("winIn"), rounds },
  });
}

function rulesProblems(r) {
  const out = [];
  if (r.points.source === "table" && !r.points.table.length) out.push("Our own points table is chosen but no points were entered.");
  const po = r.playoffs;
  if (po.enabled) {
    if (!po.rounds.length) out.push("Playoffs are on but no rounds were entered.");
    if (po.rounds.length && po.rounds[0].drivers !== po.field) out.push(`The first round has ${po.rounds[0].drivers} drivers but ${po.field} make the playoffs.`);
    po.rounds.forEach((x, i) => { const nx = po.rounds[i + 1]; if (nx && nx.drivers > x.drivers) out.push(`${nx.name} has more drivers than ${x.name}.`); });
    if (po.rounds.slice(0, -1).some(x => x.finale)) out.push("Only the last round can be the final.");
  }
  return out;
}

function outList(rules, events, edit) {
  const names = new Map();
  for (const e of events) for (const r of e.results) names.set(r.cust_id, `${r.car_number ? "#" + r.car_number + " " : ""}${r.name}`);
  const out = rules.playoffs.out;
  let h = `<h2 id="out">Not in the playoffs</h2>`;
  h += out.length ? `<div class="wrap"><table><tr><th>Driver</th><th>Why</th>${edit ? "<th></th>" : ""}</tr>` + out.map(o => `<tr><td>${driverLink(o.cust, names.get(o.cust) || o.cust)}</td>
    <td style="white-space:normal">${esc(o.reason)}</td>${edit ? `<td><form method="post" action="#out"><input type="hidden" name="action" value="out_remove"><input type="hidden" name="cust" value="${o.cust}"><button class="link">Put back</button></form></td>` : ""}</tr>`).join("") + `</table></div>`
    : `<p class="hint">Nobody. Every driver with enough starts can make the playoffs.</p>`;
  if (edit) h += `<form method="post" action="#out"><input type="hidden" name="action" value="out_add">
    <p class="tag">For a driver who withdrew or isn't allowed in. They're skipped when the field is filled and the next driver takes the spot; their points and wins stay.</p>
    <div class="grid"><label>Driver<br><select name="cust">${[...names].sort((a, b) => a[1].localeCompare(b[1])).filter(([c]) => !out.some(o => o.cust === c)).map(([c, n]) => `<option value="${c}">${esc(n)}</option>`).join("")}</select></label>
</div><label for="outwhy">Why (shown on the standings)</label><input type="text" id="outwhy" name="reason" maxlength="120" placeholder="Withdrew from the playoffs" required style="width:100%;max-width:520px">
    <p><button class="btn ghost">Take out of the playoffs</button></p></form>`;
  return h;
}

function rulesPage(sr, seasons, season, info, rules, events, user, msg = "") {
  let body = seriesTabs(sr, "rules", seasons, season && season.id, user);
  if (!season) return page(`${sr.short_name} rules`, body + `<p class="hint">No races uploaded yet.</p>`, { user });
  body += `<p class="tag">${esc(season.name)}${info.own && info.updatedAt ? ` · last changed ${day(info.updatedAt)}` : ""}</p>`;
  if (!info.rules) body += `<p class="hint">No rules set for this season yet, so standings use iRacing's league points.</p>`;
  else if (!info.own) body += `<p class="hint">Carried over from ${esc(info.from)}. Saving below makes them this season's own.</p>`;
  if (msg) body += `<div class="msg ${/^(Saved|Taken out|Put back|Added|Renamed|Removed)/.test(msg) ? "ok" : "bad"}">${esc(msg)}</div>`;
  body += rulesSummary(rules, events);
  if (rules.playoffs.enabled) body += outList(rules, events, canEdit(user, sr));
  if (canEdit(user, sr)) body += `<h2>Change the rules</h2>` + rulesForm(rules, events) + (sr.past ? "" : nextSeasonForm(sr, seasons));
  return page(`${sr.short_name} rules`, body, { user });
}

// Add the next season before its first race (Series Directors and Admins, Rules tab). One upcoming season per series.
function nextSeasonForm(sr, seasons) {
  const up = seasons.find(se => se.upcoming), S = `${BASE}/${esc(sr.slug)}`, only = seasons.length < 2;
  const note = `When the first race of a new iRacing season arrives, it takes over this season with its rules${sr.teams ? " and teams" : ""}, and the season takes iRacing's name.`;
  if (!up) return `<h2 id="season">Next season</h2><p class="tag">Add the next season before its first race, to set its rules${sr.teams ? ", teams" : ""} and signups ahead of time. It starts with this series' latest rules. ${note}</p>
    <form method="post" action="${S}/rules#season"><input type="hidden" name="action" value="season_add"><label for="sn">Season name</label><input type="text" id="sn" name="name" maxlength="60" required placeholder="2027 Season 1">
    <button class="primary">Add season</button></form>`;
  return `<h2 id="season">${only ? "This season" : "Next season"}</h2><p class="tag"><b>${esc(up.name)}</b> has no races yet. ${only ? "" : `Pick it at the top of this tab to set its rules${sr.teams ? ", and on the Teams tab to set its teams" : ""}. `}${note}</p>
    <form method="post" action="${S}/rules#season"><input type="hidden" name="action" value="season_add"><label for="sn">Season name</label><input type="text" id="sn" name="name" maxlength="60" required value="${esc(up.name)}">
    <button>Rename</button></form>${only || up.races ? "" : sr.lead_up
      ? `<p class="tag" style="white-space:normal"><b>${esc(sr.short_name)} has moved on to ${esc(up.name)}:</b> every tab opens on it. The earlier seasons are still in the season box.</p>
        <form method="post" action="${S}/rules#season">${`<input type="hidden" name="action" value="season_unlead">`}<button class="btn ghost">Go back to ${esc((seasons.find(se => !se.upcoming) || {}).name || "the last season")}</button> <span class="tag">Tabs open on the last season raced again, until ${esc(up.name)} has its first results.</span></form>`
      : `<form method="post" action="${S}/rules#season" onsubmit="return confirm('Move on to ${esc(up.name).replace(/'/g, "\\'")}? Every tab of ${esc(sr.short_name).replace(/'/g, "\\'")} will open on it for everyone. Results and Standings say No races yet until its first race. The last season stays in the season box.')"><input type="hidden" name="action" value="season_lead"><p style="margin:14px 0 4px"><button class="btn">Move on to ${esc(up.name)}</button>
        <span class="tag" style="white-space:normal">Makes ${esc(up.name)} the season every tab opens on, before its first race. Otherwise that happens by itself when its first results arrive.</span></p></form>`}${only ? "" : `<form method="post" action="${S}/rules#season" onsubmit="return confirm('Remove ${esc(up.name).replace(/'/g, "\\'")}? The rules and teams set for it go too.')"><input type="hidden" name="action" value="season_remove"><button class="link">Remove this season</button></form>`}`;
}

function penaltiesPage(sr, seasons, season, list, events, user, msg = "") {
  let body = seriesTabs(sr, "penalties", seasons, season && season.id, user);
  if (!season) return page(`${sr.short_name} penalties`, body + `<p class="hint">No races uploaded yet.</p>`, { user });
  const edit = canEdit(user, sr);
  body += `<p class="tag">${esc(season.name)}</p>`;
  if (msg) body += `<div class="msg bad">${esc(msg)}</div>`;
  body += list.length ? `<div class="wrap"><table><tr><th>Race</th><th>Driver</th><th class="n">Points</th><th>Reason</th>${edit ? "<th></th>" : ""}</tr>` +
    list.map(a => `<tr><td><a href="${BASE}/results/${a.subsession_id}">${day(a.start_time)}</a> · ${esc(a.track)}</td><td>${driverLink(a.cust_id, a.name || a.cust_id)}</td>
      <td class="n"><b>${num(a.points)}</b></td><td style="white-space:normal">${esc(a.reason)}</td>
      ${edit ? `<td><form method="post"><input type="hidden" name="delete" value="${a.id}"><button class="link" onclick="return confirm('Remove this?')">Remove</button></form></td>` : ""}</tr>`).join("") + `</table></div>`
    : `<p class="hint">No penalties or adjustments this season.</p>`;
  if (edit && events.length) {
    const drivers = Object.fromEntries(events.map(e => [e.subsession_id, e.results.sort((a, b) => a.finish_pos - b.finish_pos).map(r => [r.cust_id, `P${r.finish_pos} #${r.car_number} ${r.name}`])]));
    body += `<h2>Add a penalty or adjustment</h2><form method="post" id="pf">
      <label for="race">Race</label><select id="race" name="sub">${[...events].reverse().map(e => `<option value="${e.subsession_id}">${day(e.start_time)} · ${esc(e.track)}</option>`).join("")}</select>
      <label for="drv">Driver</label><select id="drv" name="cust"></select>
      <label for="pts">Points (negative for a penalty)</label><input type="number" id="pts" name="points" placeholder="-25" required>
      <label for="why">Reason (shown to drivers)</label><input type="text" id="why" name="reason" maxlength="200" required>
      <p><button class="btn">Add</button></p></form>
<script>const D=${JSON.stringify(drivers).replace(/</g, "\\u003c")},R=document.getElementById('race'),V=document.getElementById('drv');
const fill=()=>{V.innerHTML='';for(const [id,t] of D[R.value]||[]){const o=document.createElement('option');o.value=id;o.textContent=t;V.append(o);}};R.onchange=fill;fill();</script>`;
  }
  return page(`${sr.short_name} penalties`, body, { user });
}

function uploadPage(user) {
  return page("Upload results", `<h1>Upload results</h1><p class="sub">The results file from the iRacing members site: League > Results > the race > Export.
    JSON is best (it also has qualifying, practice and cautions). CSV works too if you keep its original file name. Uploading the same race again replaces it.</p>
    <form id="f" class="drop"><p>Drop files here, or</p><input type="file" id="file" accept=".json,.csv" multiple><p><button class="btn">Upload</button></p></form>
    <div id="out"></div>
<script>
const f=document.getElementById('f'),inp=document.getElementById('file'),out=document.getElementById('out');
const say=(t,cls,href)=>{const d=document.createElement('div');d.className='msg '+cls;d.textContent=t;if(href){const a=document.createElement('a');a.href=href;a.textContent=' Open';d.append(' ',a);}out.prepend(d);};
async function send(files){for(const file of files){const fd=new FormData();fd.append('file',file);
  try{const r=await fetch('${BASE}/api/upload',{method:'POST',body:fd});const j=await r.json();
    if(j.ok)say(file.name+': '+j.track+', '+j.results+' drivers'+(j.replaced?' (replaced the earlier upload'+(j.fixesCleared?', and its '+j.fixesCleared+' result fix'+(j.fixesCleared===1?'':'es')+': redo any that still apply':'')+')':''),j.fixesCleared?'bad':'ok','${BASE}/results/'+j.subsessionId);
    else say(file.name+': '+j.error,'bad');}catch(e){say(file.name+': upload failed, check your connection','bad');}}}
f.onsubmit=e=>{e.preventDefault();if(inp.files.length)send([...inp.files]);};
f.ondragover=e=>{e.preventDefault();f.classList.add('on');};f.ondragleave=()=>f.classList.remove('on');
f.ondrop=e=>{e.preventDefault();f.classList.remove('on');send([...e.dataTransfer.files]);};
</script>`, { user });
}

async function upload(request, env, user) {
  const form = await request.formData().catch(() => null), file = form && form.get("file");
  if (!file || typeof file === "string") return json({ ok: false, error: "No file was sent." }, 400);
  if (file.size > 5e6) return json({ ok: false, error: "That file is too big to be a results export." }, 400);
  let ev;
  try { ev = await placeEvent(env.DB, parseExport(await file.text(), file.name || "")); } catch (e) { return json({ ok: false, error: e.message }, 400); }
  const sr = ev.league.id ? await seriesById(env.DB, ev.league.id) : null;
  // uploaded from a schedule line: it must be that series' race
  const sched = form.get("schedule") ? await scheduleEntry(env.DB, Number(form.get("schedule"))) : null;
  if (form.get("schedule") && !sched) return json({ ok: false, error: "That schedule line isn't there any more. Reload the page." }, 404);
  if (sched && sched.series_id !== ev.league.id) {
    const want = await seriesById(env.DB, sched.series_id);
    return json({ ok: false, error: `That file is ${sr ? `a ${sr.short_name} race` : `from iRacing league ${ev.league.id}`}, not ${want ? want.short_name : "this series"}. Nothing was uploaded.` }, 400);
  }
  if (!user.admin && !canEdit(user, sr)) return json({ ok: false, error: sr ? `You can't upload ${sr.short_name} results. Ask an Admin to assign you that series.` : "Only Admins can upload the first race of a new series." }, 403);
  const had = await getEvent(env.DB, ev.subsessionId || 0);
  try {
    const r = await importEvent(env.DB, ev, `discord:${user.id}:${user.name}`);
    await logChange(env.DB, { by: `discord:${user.id}:${user.name}`, seriesId: ev.league.id, sub: r.subsessionId, kind: "upload",
      summary: `Results uploaded: ${ev.track}${had ? " (replaced the earlier upload)" : ""}${r.fixesCleared ? `, ${r.fixesCleared} fix${r.fixesCleared === 1 ? "" : "es"} cleared` : ""}${seasonNote(r, ev)}` });
    const origin = new URL(request.url).origin;
    const posts = r.nowOfficial ? await postOfficial(env.DB, r.subsessionId, origin) : 0;
    if (r.wasOfficial) await updatePosted(env.DB, r.subsessionId, origin);
    let linked = null;
    if (sched) {
      linked = await linkScheduleTo(env.DB, sched.id, r.subsessionId);
      if (linked.ok) await logChange(env.DB, { by: `discord:${user.id}:${user.name}`, seriesId: sched.series_id, sub: r.subsessionId, kind: "schedule",
        summary: `Results attached to the schedule: ${sched.track}, ${day(sched.starts_at)}` });
    }
    return json({ ok: true, ...r, track: ev.track, replaced: !!had, posts, linked });
  } catch (e) { return json({ ok: false, error: e.message }, 400); }
}

const KIND = { signup: "Signup", upload: "Upload", overlay: "Overlay", official: "Official", fix: "Fix", remove: "Removed", penalty: "Penalty", unpenalty: "Penalty removed",
  rules: "Rules", series: "Series", roster: "Drivers", schedule: "Schedule", webhook: "Discord", key: "Overlay key", merge: "Merge", separate: "Separate", note: "" };
function historyPage(rows, user, only = null, choices = []) {
  const when = t => { const d = new Date(t); return isNaN(d) ? "" : d.toLocaleString("en-US", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/New_York" }) + " ET"; };
  let body = `<h1>History${only ? `: ${esc(only.short_name)}` : ""}</h1><p class="sub">Who changed what on the site, newest first${only ? `, for ${esc(only.short_name)} only` : user.overlord ? "" : user.admin ? " (every series)" : " (your series)"}.</p>`;
  if (choices.length > 1) body += `<form method="get" class="season"><select name="series" onchange="this.form.submit()"><option value="">All ${user.admin ? "" : "your "}series</option>${choices.map(x =>
    `<option value="${esc(x.slug)}"${only && only.id === x.id ? " selected" : ""}>${esc(x.short_name)}</option>`).join("")}</select></form>`;
  body += rows.length ? `<div class="wrap"><table><tr><th>When</th><th>Who</th><th>Series</th><th>What</th></tr>` + rows.map(c => `<tr><td>${when(c.at)}</td><td>${esc(whoName(c.by))}</td>
    <td>${c.slug ? `<a href="${BASE}/${esc(c.slug)}">${esc(c.short_name)}</a>` : ""}</td>
    <td style="white-space:normal">${KIND[c.kind] ? `<span class="cls">${esc(KIND[c.kind])}</span>` : ""}${c.subsession_id && c.track ? `<a href="${BASE}/results/${c.subsession_id}">${esc(c.summary)}</a>` : esc(c.summary)}</td></tr>`).join("") + `</table></div>`
    : `<p class="hint">Nothing yet.</p>`;
  return page("History", body, { user });
}

// The roles the bot must never be able to give: the staff roles and Pit Crew (a paid membership). Used to refuse them
// as driver roles and to warn when the bot's role sits above one of them.
async function staffRoles(db, env) {
  return [["Admin", env.DISCORD_ROLE_ID], ["Race Control", await getSetting(db, "steward_role")], ["Producer", await getSetting(db, "producer_role")],
    ["Series Director", await getSetting(db, "official_role")], ["Pit Crew", await getSetting(db, "pitcrew_role")], ["GLR Warrior", await getSetting(db, "warrior_role")]].filter(x => x[1]).map(([label, id]) => ({ label, id: String(id) }));
}
// what the site wants the bot to give (Verified, Unverified, each series' driver role) and what it must not reach
async function botPlan(db, env) {
  const managed = [["Verified", await getSetting(db, "verified_role")], ["Unverified", await getSetting(db, "unverified_role")]].filter(x => x[1]).map(([label, id]) => ({ label, id }));
  for (const s of await listSeries(db)) if (s.driver_role) managed.push({ label: `${s.short_name} drivers`, id: s.driver_role });
  return { managed, protect: await staffRoles(db, env) };
}
const BOT_STATE = { ok: ["Can give it", "good"], missing: ["No role with that ID in the server", "bad"], above: ["Can't: this role is at or above the bot's role. Drag the bot's role above it", "bad"],
  managed: ["Can't: Discord looks after this role itself (another bot's role, or boosters)", "bad"], everyone: ["That's the server's @everyone, not a role", "bad"] };
// the Test the bot report: changes nothing in Discord
function botReport(rep) {
  if (!rep) return "";
  if (!rep.ok) return `<div class="msg bad">${esc(rep.error)}</div>`;
  const bad = [];
  if (!rep.canManage) bad.push("The bot doesn't have the Manage Roles permission, so it can't give any role. In Discord: Server Settings › Roles › the bot's role › Permissions › Manage Roles.");
  if (rep.admin) bad.push("The bot has the Administrator permission. It only needs Manage Roles: take Administrator off its role.");
  else if (rep.extra) bad.push("The bot's role has other permissions too. It only needs Manage Roles: turn the others off.");
  if (rep.exposed.length) bad.push(`The bot's role sits above ${rep.exposed.join(", ")}, so Discord would let it give ${rep.exposed.length === 1 ? "that role" : "those roles"}. The site never does, but drag the bot's role below ${rep.exposed.length === 1 ? "it" : "them"} to be safe.`);
  const rows = rep.roles.map(r => { const [t, c] = r.state === "ok" && !rep.canManage ? ["Below the bot's role, but the bot has no Manage Roles permission", "bad"] : BOT_STATE[r.state];
    return `<tr><td>${esc(r.label)}</td><td>${esc(r.name || "")}<br><span class="tag">${esc(r.id)}</span></td><td style="white-space:normal"><span class="st ${c}">${c === "good" ? "OK" : "Problem"}</span> ${t}</td></tr>`; }).join("");
  const allGood = rep.canManage && !bad.length && rep.roles.length && rep.roles.every(r => r.state === "ok");
  return `<div class="msg ${allGood ? "ok" : "bad"}">${allGood ? "The bot is ready: it can give every role below, and nothing it shouldn't." : "The bot was reached, but something needs fixing. See below."}</div>
    <p class="tag" style="white-space:normal">Bot: <b>${esc(rep.bot.name)}</b>. Its highest role in the server: <b>${rep.top ? esc(rep.top.name) : "none (only @everyone)"}</b>. Tested just now; nothing was changed in Discord.</p>
    ${bad.length ? `<ul class="todo">${bad.map(b => `<li>${esc(b)}</li>`).join("")}</ul>` : ""}
    ${rep.roles.length ? `<div class="wrap"><table><tr><th>For</th><th>Role in Discord</th><th>Can the bot give it?</th></tr>${rows}</table></div>` : `<p class="hint">No roles to test yet: save the Verified role above, or a series' drivers' role on its Edit series page.</p>`}
    ${rep.reach.length ? `<p class="tag" style="white-space:normal"><b>Other roles Discord would let the bot give</b> (they're below its role): ${rep.reach.map(r => esc(r.name)).join(", ")}. The site only ever gives the roles in the table. If a role here matters, like GLR Warrior, drag the bot's role below it.</p>` : rep.canManage ? `<p class="tag">Discord wouldn't let the bot give any other role. Good.</p>` : ""}`;
}
function driverRolesHtml(roles) {
  const box = (name, label, hint) => `<label for="r_${name}">${label}</label><input type="text" id="r_${name}" name="${name}" value="${esc(roles[name] || "")}" maxlength="25" inputmode="numeric" style="max-width:260px"><p class="tag" style="white-space:normal">${hint}</p>`;
  return `<h2 id="roles">Driver roles in Discord</h2>
  <p class="tag" style="white-space:normal">For driver onboarding: drivers will register on the site, and the site's Discord bot will give them their roles. Here you say which roles are which, and test that the bot can reach them. The site gives a role only when a driver registers, and only once registration is open (below). Each series' own drivers' role is on its Edit series page.</p>
  ${roles.msg ? `<div class="msg ${/^Saved/.test(roles.msg) ? "ok" : "bad"}">${esc(roles.msg)}</div>` : ""}
  <form method="post" action="#roles"><input type="hidden" name="action" value="roles">
  ${box("verified_role", "Verified role (role ID)", "Given when a driver finishes registering.")}
  ${box("unverified_role", "Unverified role (role ID)", "Taken off when a driver finishes registering. Leave empty if there isn't one.")}
  ${box("pitcrew_role", "Pit Crew role (role ID)", "Checked when a driver signs up for a series that needs Pit Crew membership. The site only looks at this role; it never gives it.")}
  ${box("warrior_role", "GLR Warrior role (role ID)", "The site never gives this role: someone checks the driver and gives it by hand. It's here so the Registrations page can show who said yes to military or first responder and doesn't have it yet, and so Test the bot can warn if the bot could reach it.")}
  <p><button class="btn">Save driver roles</button></p></form>
  <h2 id="registration">Driver registration</h2>
  ${roles.regMsg ? `<div class="msg ${/^Saved/.test(roles.regMsg) ? "ok" : "bad"}">${esc(roles.regMsg)}</div>` : ""}
  <form method="post" action="#registration"><input type="hidden" name="action" value="registration">
  <label class="chk"><input type="checkbox" name="registration_open"${roles.open ? " checked" : ""}> <span><b>Registration is open:</b> the first time someone signs in they land on the Register page (<a href="${BASE}/register">glrhub.app/register</a>), and finishing it gives the Verified role and takes off Unverified. The menu's Sign in link reads "Sign in / Register", and people who are signed in but haven't registered get a Register link. While this is off, only you can use that page, to try it, and a first sign-in asks the old "Which driver are you?" question.</span></label>
  <p><button class="btn">Save registration settings</button> <span class="tag">${roles.count || 0} registered so far${roles.count ? ` · <a href="${BASE}/registrations">Registrations</a>` : ""}</span></p></form>
  <form method="post" action="#roles"><input type="hidden" name="action" value="bot_test"><p><button class="btn ghost">Test the bot</button> <span class="tag">${roles.bot ? "Asks Discord what the bot can do. Changes nothing." : "<b>Not set up yet:</b> the bot's password isn't in Cloudflare (the DISCORD_BOT_TOKEN secret)."}</span></p></form>
  ${botReport(roles.report)}`;
}

function settingsPage(cur, short, user, msg = "", stewardRole = "", producerRole = "", officialRole = "", help = { on: true, key: false }, roles = {}) {
  let body = `<h1>Site settings</h1><p class="sub">How the site looks for everyone.</p>${msg ? `<div class="msg ${/^Saved/.test(msg) ? "ok" : "bad"}">${esc(msg)}</div>` : ""}
  <form method="post"><fieldset><legend>Theme</legend>${Object.entries(THEMES).map(([k, t]) => `<label class="chk"><input type="radio" name="theme" value="${k}"${k === cur ? " checked" : ""}>
    <span><b>${esc(t.label)}</b> <span class="tag">${esc(t.note)}</span> <a href="${BASE}?theme=${k}" target="_blank">Preview</a></span></label>`).join("")}</fieldset>
  <label for="ls">League short name (in the VSPEED theme's header, e.g. GLR)</label><input type="text" id="ls" name="short" value="${esc(short)}" maxlength="20">
  <label for="sr">Race Control role (Discord role ID; its members are stewards for every series)</label><input type="text" id="sr" name="steward_role" value="${esc(stewardRole)}" maxlength="25" inputmode="numeric">
  <p class="tag">Stewards review protests and make decisions on each race's stewards' report. Each Series Director can steward their own series too. In Discord: Server Settings › Roles › right-click the role › Copy Role ID.</p>
  <label for="pr">Producer role (Discord role ID; its members can sign a broadcast overlay in to the site)</label><input type="text" id="pr" name="producer_role" value="${esc(producerRole)}" maxlength="25" inputmode="numeric">
  <p class="tag">A signed-in overlay sends race results and shows race control's calls in the penalty box, as that Producer. Admins count as Producers. Overlay keys still work too.</p>
  <label for="so">Series Director role (Discord role ID; its members run the series an Admin assigns them)</label><input type="text" id="so" name="official_role" value="${esc(officialRole)}" maxlength="25" inputmode="numeric">
  <p class="tag">Assign each Series Director their series on the <a href="${BASE}/accounts">Accounts</a> page. ${officialRole ? "" : "<b>Until this is saved, nobody is a Series Director.</b> "}Taking the role away in Discord removes all their series within 15 minutes.</p>
  <fieldset><legend>Help chat</legend><label class="chk"><input type="checkbox" name="help_on" value="1"${help.on ? " checked" : ""}>
    <span><b>Help</b> (the bubble in the bottom-right corner) for Series Directors, Race Control and Admins: an AI helper that answers questions about using the site (it can't see or change anything). <a href="${BASE}/help/log">What people asked</a></span></label>
    ${help.key ? "" : `<p class="tag"><b>Not working yet:</b> the Anthropic API key isn't in Cloudflare (the ANTHROPIC_API_KEY secret), so Help stays hidden.</p>`}</fieldset>
  <p><button class="btn">Save</button></p></form>
  ${driverRolesHtml(roles)}
  ${user.ownerSet ? `<p class="tag"><b>Overlord only.</b> Only you see this page, Overlay keys, the Help chat's question log, the Overlay block column on Accounts, and History for accounts, settings and keys. Admins keep everything else. You're the overlord because your Discord user ID is the OVERLORD_ID secret in Cloudflare.</p>` : ""}`;
  return page("Site settings", body, { user });
}

// fill in a page's theme: the chosen theme, or ?theme= to preview another
let themeCache = null;                  // read from the database at most once a minute (and only for that database)
async function siteTheme(db, url) {
  if (!themeCache || themeCache.db !== db || Date.now() - themeCache.t > 60000) {
    let theme = "", short = "";
    try { [theme, short] = await Promise.all([getSetting(db, "theme"), getSetting(db, "league_short")]); } catch (e) { console.error(e); }
    themeCache = { db, t: Date.now(), theme: themeOf(theme || "glr"), short: short || "GLR" };
  }
  const want = url.searchParams.get("theme");
  return { t: themeCache.t, short: themeCache.short, theme: want && THEMES[want] ? want : themeCache.theme };
}
// the dark mode switch in the header (themes with a dark mode): flips the page and remembers the choice in a cookie for a year
const SUN = `<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4.2"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1 7 17M17 7l2.1-2.1"/></svg>`;
const MOON = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/></svg>`;
const MODE_SWITCH = `<button type="button" class="mode" id="modeSw" role="switch" aria-checked="false" aria-label="Dark mode" title="Dark mode">
<span class="knob">${SUN}${MOON}</span></button><script>(()=>{const b=document.getElementById("modeSw"),h=document.documentElement,
show=()=>b.setAttribute("aria-checked",h.classList.contains("dark"));show();b.onclick=()=>{const d=h.classList.toggle("dark");show();
try{document.cookie="glr_mode="+(d?"dark":"light")+";path=/;max-age=31536000;samesite=lax"}catch(e){}}})()</script>`;
async function applyTheme(res, db, url, request) {
  if (!(res.headers.get("content-type") || "").startsWith("text/html")) return res;
  const { theme, short } = await siteTheme(db, url), t = THEMES[theme];
  // dark is how the site opens (Dec 2026); light is for someone who has switched to it (the switch's cookie says so)
  const dark = !!t.dark && !(request && cookies(request).glr_mode === "light");
  const html = (await res.text())
    .replace("__THEME_MODE__", dark ? ` class="dark"` : "")
    .replace("__THEME_VARS__", t.vars)
    .replace("__THEME_FONTS__", t.fonts ? `<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin><link rel="stylesheet" href="${t.fonts}">` : "")
    .replace("__THEME_CSS__", t.css + (t.dark || ""))
    .replace("__THEME_SWITCH__", t.dark ? MODE_SWITCH : "")
    .replace("__THEME_BRAND__", t.brand(esc(short)))
    // a named site (the GLR theme is GLR HUB): its name after each page's title; the home page is just the name
    .replace(/<title>([^<]*)<\/title>/, (m, x) => !t.name ? m : `<title>${/^VSPEED GLR/.test(x) ? t.name : `${x} · ${t.name}`}</title>`);
  return new Response(html, { status: res.status, headers: res.headers });
}

/* ---------- widgets: small pages for other websites (in an iframe) and OBS/vMix ---------- */

const ORIGIN = SITE;     // widget links and the embed code: the site's own address (glrhub.app since Nov 7 2026)
const widgetPage = (title, body, { bg = "transparent", refresh = 0 } = {}) => new Response(`<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${esc(title)}</title>__THEME_FONTS__<style>
:root{__THEME_VARS__}*{box-sizing:border-box}body{margin:0;color:var(--text);font:14px/1.45 system-ui,Segoe UI,Arial,sans-serif}
a{color:var(--link);text-decoration:none}a:hover{text-decoration:underline}.wt{display:flex;justify-content:space-between;align-items:baseline;gap:10px;margin:0 0 6px}
.wt b{font-size:17px;text-transform:uppercase}.wt span{color:var(--dim);font-size:12px}.box{border:1px solid var(--line);border-radius:6px;overflow:hidden;background:var(--card)}
table{border-collapse:collapse;width:100%;font-variant-numeric:tabular-nums}th,td{padding:6px 9px;text-align:left;white-space:nowrap}td.n,th.n{text-align:right}
th{font-size:11px;color:var(--dim);font-weight:600;text-transform:uppercase;letter-spacing:.04em;border-bottom:1px solid var(--line)}
tr+tr td{border-top:1px solid var(--line)}tr.cut td{border-top:2px solid var(--accent)!important}td.nm{white-space:normal}.tag{color:var(--dim);font-size:12px}
.st{font-size:11px;font-weight:700;color:#c47a00}.st.good{color:#1e9d46}.st.bad{color:#d33}.more{display:block;text-align:right;font-size:12px;margin-top:6px}
.cls{display:inline-block;font-size:10px;font-weight:700;padding:0 5px;border-radius:3px;background:#7774;margin-right:4px}.empty{padding:14px;color:var(--dim)}
.chg{font-size:11px;font-weight:600;padding-left:0;padding-right:2px}.chg .up{color:#1e9d46}.chg .dn{color:#d33}
__THEME_CSS__
html,body{background:${bg === "page" ? "var(--bg)" : "transparent"}!important}main,header{all:unset}body{padding:2px}
th{background:transparent}
</style></head><body>${body}
<script>(function(){var last=0;function send(){var h=document.documentElement.scrollHeight;if(h!==last){last=h;parent.postMessage({glrWidget:true,h:h},"*");}}
addEventListener("load",send);addEventListener("resize",send);setInterval(send,1000);
document.querySelectorAll('time[datetime]').forEach(function(t){try{var d=new Date(t.getAttribute('datetime'));t.textContent=d.toLocaleString(undefined,{weekday:'short',month:'short',day:'numeric',hour:'numeric',minute:'2-digit',timeZoneName:'short'});}catch(e){}});
${refresh ? `setTimeout(function(){location.reload();},${refresh * 1000});` : ""}})();</script></body></html>`,
  { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "public, max-age=60" } });

const wLink = (path, label) => `<a href="${ORIGIN}${path}" target="_blank" rel="noopener">${label}</a>`;
const wDriver = (id, name) => wLink(`${BASE}/drivers/${id}`, esc(name));

function standingsWidget(sr, season, st, rows, cls) {
  let body = `<div class="wt"><b>${esc(sr.short_name)} standings</b><span>${season ? esc(season.name) : ""}</span></div>`;
  if (!st || !st.events.length) return body + `<div class="box empty">No races yet this season.</div>`;
  const groups = cls ? st.groups.filter(g => g.carClass.toLowerCase() === cls.toLowerCase()) : st.groups;
  const po = st.rules.playoffs;
  for (const g of groups.length ? groups : st.groups) {
    if (st.groups.length > 1) body += `<div class="wt" style="margin-top:8px"><b style="font-size:14px">${esc(g.carClass)}</b></div>`;
    const p = g.playoffs;
    if (po.enabled && p && p.started) {
      const cur = p.current, cutAt = !cur.finale && cur.spots < cur.rows.length ? cur.rows.findIndex(r => !r.through) : -1;
      body += `<div class="tag" style="margin:-2px 0 6px">${esc(cur.name)}${(cur.finale || cur.last) && cur.complete ? " · final" : ` - after race ${cur.ran} of ${cur.races}`}</div>`;
      body += `<div class="box"><table><tr><th class="n">Pos</th><th></th><th>Driver</th><th class="n">Pts</th><th class="n">${cur.finale || cur.last ? "Behind" : "To cut"}</th><th></th></tr>` +
        cur.rows.slice(0, rows).map((r, i) => `<tr${i === cutAt ? ' class="cut"' : ""}><td class="n">${r.pos}</td>${chgCell(r.chg)}<td class="nm">${r.number ? `<span class="tag">#${esc(r.number)}</span> ` : ""}${wDriver(r.custId, r.name)}</td>
          <td class="n"><b>${r.points}</b></td><td class="n">${cur.finale || cur.last ? (r.behind ? -r.behind : "") : r.toCut != null && !/win/.test(r.status) ? (r.toCut > 0 ? "+" : "") + r.toCut : ""}</td>
          <td>${r.status ? `<span class="st ${/Advanced|Champion/.test(r.status) ? "good" : /Out/.test(r.status) ? "bad" : ""}">${esc(r.status)}</span>` : ""}</td></tr>`).join("") + `</table></div>`;
    } else {
      const cut = po.enabled ? cutRow(g) : 0;
      body += `<div class="box"><table><tr><th class="n">Pos</th><th></th><th>Driver</th><th class="n">Pts</th><th class="n">Behind</th><th class="n">Wins</th></tr>` +
        g.regular.slice(0, rows).map((s, i) => `<tr${cut && i === cut ? ' class="cut"' : ""}>
          <td class="n">${s.pos}</td>${chgCell(s.chg)}<td class="nm">${s.number ? `<span class="tag">#${esc(s.number)}</span> ` : ""}${wDriver(s.custId, s.name)}</td>
          <td class="n"><b>${s.points}</b></td><td class="n">${s.behind ? -s.behind : ""}</td><td class="n">${s.wins || ""}</td></tr>`).join("") + `</table></div>`;
    }
  }
  return body + wLink(`${BASE}/${sr.slug}/standings`, "Full standings ›").replace("<a ", '<a class="more" ');
}

// team standings (a series with team points, the Warrior series)
function teamsWidget(sr, season, ts, rows) {
  let body = `<div class="wt"><b>${esc(sr.short_name)} team standings</b><span>${season ? esc(season.name) : ""}</span></div>`;
  if (!ts || !ts.teams.length) return body + `<div class="box empty">No teams yet this season.</div>`;
  const top = ts.teams[0].total;
  body += `<div class="box"><table><tr><th class="n">Pos</th><th>Team</th><th class="n">Pts</th><th class="n">Behind</th></tr>` +
    ts.teams.slice(0, rows).map(t => `<tr><td class="n">${t.pos}</td><td class="nm">${esc(t.name)}</td><td class="n"><b>${teamNum(t.total)}</b></td>
      <td class="n">${t.total < top ? "-" + teamNum(Math.round((top - t.total) * 1000) / 1000) : ""}</td></tr>`).join("") + `</table></div>`;
  return body + wLink(`${BASE}/${sr.slug}/teams`, "Full team standings ›").replace("<a ", '<a class="more" ');
}

function scheduleWidget(sr, rows, n) {
  const up = rows.filter(r => !r.subsession_id && Date.parse(r.starts_at) >= Date.now() - 4 * 3600e3).slice(0, n);
  let body = `<div class="wt"><b>${esc(sr.short_name)} schedule</b><span>Upcoming races</span></div>`;
  body += up.length ? `<div class="box"><table>` + up.map(r => `<tr><td>${when(r.starts_at)}</td><td class="nm"><b>${esc(r.track)}</b>${r.layout ? ` <span class="tag">${esc(r.layout)}</span>` : ""}
    ${[r.length, r.notes].filter(Boolean).length ? `<br><span class="tag">${[r.length, r.notes].filter(Boolean).map(esc).join(" · ")}</span>` : ""}</td></tr>`).join("") + `</table></div>`
    : `<div class="box empty">No upcoming races on the schedule.</div>`;
  return body + wLink(`${BASE}/${sr.slug}/schedule`, "Full schedule ›").replace("<a ", '<a class="more" ');
}

function resultsWidget(sr, ev, n) {
  if (!ev) return `<div class="wt"><b>${esc(sr.short_name)} results</b></div><div class="box empty">No races yet.</div>`;
  const race = (ev.sessions.race || []).slice().sort((a, b) => a.finish_pos - b.finish_pos);
  const classes = [...new Set(race.map(r => r.car_class || ""))], multi = classes.length > 1;
  let body = `<div class="wt"><b>${esc(sr.short_name)}: ${esc(ev.track)}</b><span>${day(ev.start_time)}${ev.status === "provisional" ? " · provisional" : ""}</span></div>`;
  for (const c of classes) {
    const list = race.filter(r => (r.car_class || "") === c);
    if (multi) body += `<div class="wt" style="margin-top:8px"><b style="font-size:14px">${esc(c)}</b></div>`;
    body += `<div class="box"><table><tr><th class="n">Pos</th><th>Driver</th><th class="n">Gap</th><th class="n">Led</th></tr>` + list.slice(0, n).map(r => `<tr>
      <td class="n">${multi ? r.class_pos ?? "" : r.finish_pos}</td><td class="nm">${r.car_number ? `<span class="tag">#${esc(r.car_number)}</span> ` : ""}${wDriver(r.cust_id, r.name)}</td>
      <td class="n">${gap(r, multi)}</td><td class="n">${r.laps_led || ""}</td></tr>`).join("") + `</table></div>`;
  }
  return body + wLink(`${BASE}/results/${ev.subsession_id}`, "Full results ›").replace("<a ", '<a class="more" ');
}

function embedPage(sr, user, classes) {
  const W = [["standings", "Standings", 10], ...(sr.teams ? [["teams", "Team standings", 12]] : []), ["schedule", "Schedule", 5], ["results", "Latest results", 10]];
  let body = seriesTabs(sr, "embed", [], null, user).replace(/<nav class="tabs">[\s\S]*<\/nav>/, "");
  body += `<h2>Embed on a website</h2><p class="hint">Pick a widget, set it up, then copy the code. On a WordPress/Elementor page: Edit with Elementor › drag an <b>HTML</b> element onto the page › paste the code › Update.
    The widget keeps itself up to date and sizes itself to fit. The same link (without the code around it) works as a browser source in OBS or vMix.</p>
  <div class="grid" style="margin:10px 0"><label>Widget<br><select id="ew">${W.map(([k, l]) => `<option value="${k}">${l}</option>`).join("")}</select></label>
    <label>Rows<br><input type="number" id="er" min="1" max="60" value="10"></label>
    <label>Look<br><select id="et"><option value="">Site theme</option>${Object.entries(THEMES).map(([k, t]) => `<option value="${k}">${esc(t.label)}</option>`).join("")}</select></label>
    <label>Background<br><select id="eb"><option value="transparent">See-through</option><option value="page">Theme background</option></select></label>
    ${classes.length > 1 ? `<label>Class<br><select id="ec"><option value="">All classes</option>${classes.map(c => `<option>${esc(c)}</option>`).join("")}</select></label>` : ""}
    <label>Reload (OBS)<br><select id="ef"><option value="">Off (websites)</option><option value="60">Every minute</option><option value="300">Every 5 minutes</option></select></label></div>
  <label>Code for a website</label><textarea id="ecode" rows="5" readonly style="width:100%;font:12px monospace;padding:8px;border:1px solid var(--line);border-radius:6px;background:var(--card);color:var(--text)"></textarea>
  <p><button class="btn" type="button" id="ecopy">Copy code</button> <button class="btn ghost" type="button" id="ecopy2">Copy link only (OBS / vMix)</button></p>
  <h2>Preview</h2><div style="border:1px dashed var(--line);border-radius:6px;padding:12px;max-width:640px"><iframe id="eprev" data-glr-widget style="width:100%;border:0;height:300px" title="Preview"></iframe></div>
<script>
const O=${JSON.stringify(ORIGIN)},S=${JSON.stringify(`${BASE}/${sr.slug}/widget/`)},D=${JSON.stringify(Object.fromEntries(W.map(([k, , r]) => [k, r])))};
const $=id=>document.getElementById(id);
function url(){const w=$('ew').value,q=new URLSearchParams();q.set('rows',$('er').value||D[w]);if($('et').value)q.set('theme',$('et').value);if($('eb').value!=='transparent')q.set('bg',$('eb').value);
  if($('ec')&&$('ec').value)q.set('class',$('ec').value);if($('ef').value)q.set('refresh',$('ef').value);return O+S+w+'?'+q.toString();}
function code(u){return '<iframe src="'+u+'" title="${esc(sr.short_name)}" data-glr-widget style="width:100%;border:0;overflow:hidden;min-height:120px" scrolling="no" loading="lazy"></iframe>\\n'+
 '<script>window.addEventListener("message",function(e){if(e.origin!=="'+O+'"||!e.data||!e.data.glrWidget)return;document.querySelectorAll("iframe[data-glr-widget]").forEach(function(f){if(f.contentWindow===e.source)f.style.height=e.data.h+"px";});});<\\/script>';}
function upd(){const u=url();$('ecode').value=code(u);$('eprev').src=u.replace(O,'');}
['ew','er','et','eb','ec','ef'].forEach(i=>{if($(i))$(i).onchange=()=>{if(i==='ew')$('er').value=D[$('ew').value];upd();};});$('er').oninput=upd;
const cp=t=>{navigator.clipboard.writeText(t).then(()=>alert('Copied'),()=>{$('ecode').select();document.execCommand('copy');});};
$('ecopy').onclick=()=>cp($('ecode').value);$('ecopy2').onclick=()=>cp(url());
window.addEventListener('message',e=>{if(e.data&&e.data.glrWidget&&e.source===$('eprev').contentWindow)$('eprev').style.height=e.data.h+'px';});upd();
</script>`;
  return page(`${sr.short_name} embed`, body, { user });
}

// series as the public sees them: never the webhook links
// what the public series API sends: only the fields named here. Nov 9 2026: the old version removed three webhook
// fields by name, so hook_teams (added later) went out to everyone. A new column is private until it's added here.
const PUB_SERIES = ["id", "name", "short_name", "slug", "teams", "hidden", "past", "races", "latest", "latestEvent"];
// "logo": the address of the series' logo on this site, as the pages use it (an uploaded one changes address when it's
// replaced), or "" when it has none. The overlay downloads it for its Series list (Nov 2026).
const pub = sr => ({ ...Object.fromEntries(PUB_SERIES.filter(k => k in sr).map(k => [k, sr[k]])), logo: logoUrl(sr) });
const sameOrigin = (request, url) => request.headers.get("origin") === url.origin;
const bearer = request => (/^Bearer\s+(\S+)$/i.exec(request.headers.get("authorization") || "") || [])[1] || "";

function keysPage(keys, user, { newKey = "", newKind = "overlay", msg = "", rc = [], ov = [] } = {}) {
  let body = `<h1>Overlay keys</h1><p class="sub">A key lets a Producer's overlay send its race results here when a race ends. They arrive as Provisional and the official iRacing results file replaces them when it's uploaded. A key can only send results: it can't change rules, penalties or anything else.</p>`;
  if (newKey) body += `<div class="msg ok"><b>New key, shown only this once.</b> ${newKind === "import" ? "Use it for the backfill, then turn it off below." : "Paste it into the overlay: control panel › Setup › League site upload."}<code class="key">${esc(newKey)}</code></div>`;
  if (msg) body += `<div class="msg bad">${esc(msg)}</div>`;
  body += `<form method="post"><label for="kn">Name (whose overlay is it?)</label><input type="text" id="kn" name="name" maxlength="60" required>
    <label class="chk"><input type="checkbox" name="import"> Import key instead: official iRacing results from the iRacing members site, for a one-time backfill of past races. Turn it off when the backfill is done.</label>
    <p><button class="btn">Make a key</button></p></form>`;
  body += keys.length ? `<h2>Keys</h2><div class="wrap"><table><tr><th>Name</th><th>Made</th><th>Last used</th><th class="n">Races sent</th><th></th></tr>` +
    keys.map(k => `<tr><td>${esc(k.name)}${k.kind === "import" ? ` <span class="cls">Import</span>` : ""}${k.revoked ? ` <span class="tag">(turned off)</span>` : ""}</td><td>${day(k.created_at)}</td><td>${k.last_used ? day(k.last_used) : "Never"}</td>
      <td class="n">${k.uses}</td><td>${k.revoked ? "" : `<form method="post"><input type="hidden" name="revoke" value="${k.id}"><button class="link" onclick="return confirm('Turn this key off? That overlay stops sending results until it gets a new key.')">Turn off</button></form>`}</td></tr>`).join("") + `</table></div>` : "";
  const signedIn = (list, who, prog) => list.length ? `<div class="wrap"><table><tr><th>${who}</th><th>PC</th><th>Signed in</th><th>Last used</th><th></th></tr>` + list.map(r => `<tr><td>${esc(r.name)}</td><td><code>${esc(r.label || "")}</code></td>
      <td>${day(new Date(r.created).toISOString())}</td><td>${r.last_used ? day(new Date(r.last_used).toISOString()) : ""}</td>
      <td><form method="post"><input type="hidden" name="rc_revoke" value="${esc(r.id)}"><button class="link" onclick="return confirm('Sign this PC out of ${prog}?')">Sign out</button></form></td></tr>`).join("") + `</table></div>`
      : `<p class="hint">None yet.</p>`;
  body += `<h2>Overlay sign-ins</h2><p class="sub">Producers' PCs whose broadcast overlay is signed in with Discord (instead of an overlay key). Each acts as that Producer, with their Discord roles. They sign in from the overlay; turn one off here if a PC is lost or shouldn't send results any more.</p>`
    + signedIn(ov, "Producer", "the overlay");
  body += `<h2>Race control sign-ins</h2><p class="sub">Stewards' PCs signed in to race control. Each acts as that steward, with their Discord roles. They sign in from race control; turn one off here if a PC is lost or shouldn't send calls any more.</p>`
    + signedIn(rc, "Steward", "race control");
  return page("Overlay keys", body, { user });
}

// the page a person opens from race control or the broadcast overlay to let it act as them
const LINK_TEXT = {
  rc: { title: "Race control sign-in", what: "<b>Race control</b> (stewarding, not the broadcast overlay) on a PC is asking to send calls to this site as you",
    keep: "the Race Control role in the league's Discord, or the Series Director role there with a series an Admin has assigned you", where: "race control" },
  ov: { title: "Broadcast overlay sign-in", what: "The <b>broadcast overlay</b> (the graphics program a Producer runs, not race control) on a PC is asking to send race results to this site and read race control's calls, as you",
    keep: "the Producer role in the league's Discord", where: "the overlay" },
};
function linkPage(kind, code, user, { done = false, msg = "" } = {}) {   // msg: a problem, so no Allow button
  const t = LINK_TEXT[kind];
  let body = `<h1>${t.title}</h1>`;
  if (msg) body += `<div class="msg bad">${esc(msg)}</div>`;
  if (done) return page(t.title, body + `<div class="msg ok">Done. ${kind === "ov" ? "The broadcast overlay" : "Race control"} on that PC is signed in as ${esc(user.name)}. You can close this page.</div>`, { user });
  if (msg) return page(t.title, body, { user });
  body += `<p class="sub">${t.what}, <b>${esc(user.name)}</b>.</p>
    <p>Check this code matches the one ${t.where} shows:</p><p style="font:700 28px/1.2 'JetBrains Mono',monospace;letter-spacing:.08em">${esc(code)}</p>
    <form method="post"><input type="hidden" name="code" value="${esc(code)}"><p><button class="btn">Allow</button> <a href="${BASE}/">Cancel</a></p></form>
    <p class="tag">It keeps working while you have ${t.keep}. Sign it out in ${t.where}, or on the Keys page.</p>`;
  return page(t.title, body, { user });
}

/**
 * Who is calling an overlay endpoint: an overlay key, a producer's overlay sign-in (vsov_), or race control's
 * sign-in (vsrc_, for results from a race with no broadcast, and the calls). -> { key } or { error, status }.
 * key: { id, name, via: "key" | "ov" | "rc", user? }. count: a race sent (adds to the key's "races sent").
 */
// the announcer relay's producer-code signature, exactly as relay/src/index.js signature(): base64url of
// HMAC-SHA256(CHANNEL_SECRET, "producer:" + show), first 32 characters. Change both together or links break.
async function relaySignature(secret, show) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  let b = "";
  for (const x of new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode("producer:" + show)))) b += String.fromCharCode(x);
  return btoa(b).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "").slice(0, 32);
}

// who is calling an overlay endpoint: an overlay key, a producer's sign-in, or race control's sign-in.
// fresh: read the producer's Discord roles now (the start-up check).
async function overlayCaller(request, env, db, count, fresh = false) {
  const k = await checkKey(db, bearer(request), "overlay", count);
  if (k) return { key: { ...k, via: "key" } };
  const prod = await overlayUser(request, env, fresh);
  if (prod) {
    if (prod.overlayBlock) return { error: BLOCK_MSG, status: 403, blocked: true };
    if (!prod.producer) return { error: "You don't have the Producer role in the league's Discord any more. Ask an Admin.", status: 403 };
    return { key: { id: 0, name: `overlay (${prod.name})`, via: "ov", user: prod } };
  }
  const rcu = await raceControlUser(request, env);
  if (rcu) {
    if (rcu.overlayBlock) return { error: BLOCK_MSG, status: 403, blocked: true };
    return { key: { id: 0, name: `race control (${rcu.name})`, via: "rc", user: rcu } };
  }
  return { error: "The site doesn't recognise this key or sign-in. Sign the overlay in again, or make a new key on the site's Overlay keys page.", status: 401 };
}

// the Help chat's browser script, shared by the Help page and the corner bubble (they're never on one page together).
// The conversation is kept for this browser tab only, so it carries on across pages.
const HELP_JS = `  const chat=document.getElementById('chat'),q=document.getElementById('q'),go=document.getElementById('go'),leftEl=document.getElementById('left');let turns=[];const KEY='glrhelp';const save=()=>{try{sessionStorage.setItem(KEY,JSON.stringify(turns.slice(-12)))}catch(e){}};
  const esc=t=>t.replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
  // the answer is plain text with a little markdown: bold, bullets, and site paths become links
  const fmt=t=>esc(t).replace(/\\*\\*([^*]+)\\*\\*/g,'<b>$1</b>').replace(/(^|[\\s(])((?:https:\\/\\/glrhub\\.app)?\\/[a-z0-9][a-z0-9\\/_-]*)/gi,(m,a,p)=>a+'<a href="'+p.replace(/^https:\\/\\/glrhub\\.app/,'')+'">'+p+'</a>').replace(/^\\s*[-*] /gm,'• ').replace(/\\n/g,'<br>');
  const add=(cls,html)=>{const d=document.createElement('div');d.className='m '+cls;d.innerHTML=html;chat.appendChild(d);d.scrollIntoView({block:'nearest'});return d;};
  document.getElementById('clear').onclick=()=>{turns=[];chat.innerHTML='';save();q.focus();};
  try{for(const t of JSON.parse(sessionStorage.getItem(KEY)||'[]'))if(t&&t.content){turns.push(t);add(t.role==='user'?'u':'a',t.role==='user'?esc(t.content).replace(/\\n/g,'<br>'):fmt(t.content));}}catch(e){}
  q.addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();document.getElementById('ask').requestSubmit();}});
  document.getElementById('ask').onsubmit=async e=>{e.preventDefault();const text=q.value.trim();if(!text||go.disabled)return;
    add('u',esc(text).replace(/\\n/g,'<br>'));turns.push({role:'user',content:text});save();q.value='';go.disabled=true;const wait=add('a','<span class="tag">Thinking…</span>');
    try{const r=await fetch('${BASE}/api/help',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({messages:turns})});const j=await r.json();
      if(j.ok){wait.innerHTML=fmt(j.answer);turns.push({role:'assistant',content:j.answer});save();}else{wait.className='m a e';wait.textContent=j.error||'Something went wrong.';turns.pop();save();}
      if(typeof j.left==='number')leftEl.textContent=j.left>0?j.left+' questions left today':'No questions left today';
    }catch(err){wait.className='m a e';wait.textContent="Couldn't reach the site. Check your connection and try again.";turns.pop();save();}
    go.disabled=false;q.focus();};
`;
// the Help bubble in the bottom-right corner of every page, for directors, race control and admins: opens a small chat panel
function helpWidget(user) {
  return `<button type="button" id="hc-open" class="hc-open" aria-expanded="false" aria-controls="hc-panel" title="Ask how to do something on GLR HUB"><b>?</b> Ask AI Eddie</button>
<section id="hc-panel" class="hc-panel" hidden aria-label="Help chat"><div class="hc-top"><b>Ask AI Eddie</b><span class="tag">Answers from the site's guides. It can't see or change anything, and it can be wrong.</span><button type="button" class="link" id="hc-close" aria-label="Close help">×</button></div>
<div id="chat" class="help" aria-live="polite"><div class="m a">Ask how to do something on GLR HUB, like "How do I make a race official?"</div></div>
<form id="ask" class="helpask"><textarea id="q" rows="2" maxlength="2000" placeholder="Type your question" required></textarea>
<div class="hc-row"><button class="btn" id="go">Ask</button><button type="button" class="link" id="clear">Start over</button><span class="tag" id="left"></span>${user.overlord ? `<a class="tag" href="${BASE}/help/log">What people asked</a>` : ""}</div></form></section>
<style>.hc-open{position:fixed;right:18px;bottom:18px;z-index:50;display:flex;align-items:center;gap:8px;padding:9px 16px 9px 10px;border-radius:999px;border:0;background:var(--accent);color:#fff;font:inherit;font-size:15px;font-weight:700;cursor:pointer;box-shadow:0 4px 14px rgba(0,0,0,.35)}
.hc-open b{display:inline-flex;align-items:center;justify-content:center;width:24px;height:24px;border-radius:50%;background:rgba(255,255,255,.25)}.hc-open[aria-expanded=true]{display:none}
.hc-panel{position:fixed;right:18px;bottom:18px;z-index:51;width:min(390px,calc(100vw - 24px));height:min(560px,calc(100vh - 36px));display:flex;flex-direction:column;background:var(--bg);color:var(--text);border:1px solid var(--line);border-radius:12px;box-shadow:0 10px 30px rgba(0,0,0,.45);overflow:hidden}
.hc-panel[hidden]{display:none}.hc-top{display:flex;align-items:flex-start;gap:8px;padding:10px 12px;border-bottom:1px solid var(--line)}.hc-top .tag{flex:1;font-size:12px;white-space:normal}.hc-top button{font-size:24px;line-height:1;padding:0 2px}
.hc-panel .help{flex:1;overflow-y:auto;margin:0;padding:10px 12px}.hc-panel .help .m{font-size:14px}.hc-panel .helpask{padding:8px 12px 10px;border-top:1px solid var(--line);margin:0}
.hc-panel textarea{font-size:14px;resize:none}.hc-row{display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-top:6px}
.help{display:flex;flex-direction:column;gap:10px}.help .m{padding:9px 12px;border-radius:8px;border:1px solid var(--line);background:var(--card);white-space:normal;line-height:1.45}
.help .u{align-self:flex-end;max-width:85%;background:transparent}.help .a{max-width:95%}.help .e{border-color:#d33}</style>
<script>${HELP_JS}</script>
<script>(()=>{const o=document.getElementById('hc-open'),p=document.getElementById('hc-panel'),c=document.getElementById('chat');
const show=v=>{p.hidden=!v;o.setAttribute('aria-expanded',v);try{sessionStorage.setItem('glrhelp-open',v?'1':'')}catch(e){}if(v){c.scrollTop=c.scrollHeight;document.getElementById('q').focus();}};
o.onclick=()=>show(true);document.getElementById('hc-close').onclick=()=>show(false);
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!p.hidden)show(false);});
try{if(sessionStorage.getItem('glrhelp-open'))show(true);}catch(e){}})();</script>`;
}

// ---- Season signups and car numbers (Nov 2026; the rules are in signups.js) ----
const etParts = iso => { const d = new Date(iso); if (isNaN(d)) return { date: "", time: "" };
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" })
    .formatToParts(d).map(x => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` }; };
const SIGNUP_CSS = `<style>.su{border:1px solid var(--line);border-radius:10px;background:var(--card);padding:12px 16px;margin:12px 0}.su h2{margin:0 0 2px;font-size:18px}.su p{margin:6px 0}
.su .pick{display:flex;align-items:center;gap:10px;flex-wrap:wrap}.su input[type=text]{width:90px}.su .nums{white-space:normal;line-height:1.7}
.pill{display:inline-block;border-radius:999px;padding:1px 9px;font-size:12px;font-weight:600;border:1px solid var(--line)}.pill.ok{border-color:#2a7;color:#2a7}.pill.wait{border-color:#b80;color:#b80}.pill.no{border-color:#a33;color:#d55}
.holds{display:grid;grid-template-columns:repeat(auto-fill,minmax(230px,1fr));gap:6px;margin:8px 0 4px}
.hold{display:flex;align-items:center;gap:10px;border:1px solid var(--line);border-radius:8px;background:var(--card);padding:5px 6px 5px 10px;min-width:0}
.hold .hn{font-weight:700;min-width:36px;font-variant-numeric:tabular-nums}.hold .hw{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.hold.freed{border-style:dashed}.hold.freed .hw{color:var(--dim)}.hold form{margin:0}
.hbtn{font:600 12px/1 inherit;font-family:inherit;border:1px solid var(--line);border-radius:6px;background:none;color:var(--text);padding:5px 9px;cursor:pointer;white-space:nowrap}
.hbtn:hover,.hbtn:focus-visible{border-color:var(--accent);color:var(--accent)}</style>`;
// The two times on the director's signups form are Eastern, and the rest of the site shows times in the viewer's own
// zone. TEST - ignore dry run, Dec 20, 2026: 5:05 and 5:20 PM typed in Central were taken as Eastern, so signups were
// already open to everyone when they were opened, and a new driver signed up in what was meant to be
// keep-your-number week. Under each box the page now says what the time is in the viewer's zone and how far away it
// is, and asks before saving an open-to-everyone time that has already passed.
const ROUND_TIMES_JS = `<script>(()=>{const f=document.querySelector('input[name=keep_date]');if(!f)return;const form=f.form;
const et=(d,t)=>{const m=/^(\\d{4})-(\\d{2})-(\\d{2})$/.exec(d||''),h=/^(\\d{1,2}):(\\d{2})/.exec(t||'12:00');if(!m||!h)return null;
  const fmt=new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',hourCycle:'h23',year:'numeric',month:'numeric',day:'numeric',hour:'numeric',minute:'numeric'});
  for(const off of[4,5]){const u=Date.UTC(+m[1],+m[2]-1,+m[3],+h[1]+off,+h[2]);const p=Object.fromEntries(fmt.formatToParts(new Date(u)).map(x=>[x.type,x.value]));
    if(+p.year===+m[1]&&+p.month===+m[2]&&+p.day===+m[3]&&+p.hour===+h[1]&&+p.minute===+h[2])return u;}
  return Date.UTC(+m[1],+m[2]-1,+m[3],+h[1]+5,+h[2]);};
const span=ms=>{const n=Math.round(Math.abs(ms)/6e4);if(n<1)return'less than a minute';const d=Math.floor(n/1440),h=Math.floor(n%1440/60),mi=n%60,p=(x,w)=>x+' '+w+(x===1?'':'s');
  return d?p(d,'day')+(h?' '+p(h,'hour'):''):h?p(h,'hour')+(mi?' '+p(mi,'minute'):''):p(mi,'minute');};
const at=k=>et(form[k+'_date'].value,form[k+'_time'].value);
const show=k=>{const u=at(k),el=document.getElementById('tz-'+k);if(!el)return;if(u===null){el.textContent='';return;}
  const mine=new Date(u).toLocaleString([], {weekday:'short',month:'short',day:'numeric',hour:'numeric',minute:'2-digit',timeZoneName:'short'}),ms=u-Date.now();
  el.innerHTML='';el.append('In your time: '+mine+'. ');const b=document.createElement(ms<0?'b':'span');b.textContent=ms<0?'That was '+span(ms)+' ago.':'In '+span(ms)+'.';el.append(b);};
const all=()=>{show('keep');show('open');};
['keep_date','keep_time','open_date','open_time'].forEach(n=>form[n].addEventListener('input',all));all();setInterval(all,30000);
form.addEventListener('submit',e=>{const o=at('open');if(o!==null&&o<=Date.now()&&!confirm('"Opens to everyone" is already in the past ('+span(o-Date.now())+' ago, Eastern time).\\n\\nSignups will be open to everyone straight away: there will be no keep-your-number week.\\n\\nContinue?'))e.preventDefault();});
})();</script>`;
const windowLine = (round, state) => state === "soon" ? `Signups start ${when(round.keep_at)}.`
  : state === "keep" ? `<b>Keep-your-number week.</b> Drivers who raced last season can keep their number. Signups open to everyone ${when(round.open_at)}.`
  : state === "open" ? `<b>Open to everyone:</b> first come, first served.` : `Signups are closed.`;
const takenLine = list => { const a = activeOf(list); return a.length ? `<p class="tag nums">Taken (${a.length}): ${a.map(x => `#${esc(x.number)}`).join(", ")}</p>` : `<p class="tag">No numbers taken yet.</p>`; };

// the entry list at the top of a series' Drivers tab
function entryList(sr, { round, list }, user) {
  const state = roundState(round);
  let h = SIGNUP_CSS + `<h2>${esc(round.name)} entry list</h2><p class="tag">${list.length} driver${list.length === 1 ? "" : "s"} signed up. ${windowLine(round, state)}${state === "keep" || state === "open" ? ` <a href="${BASE}/signup">Sign up</a>` : ""}${canEdit(user, sr) ? ` · <a href="${BASE}/${esc(sr.slug)}/signups">Manage signups</a>` : ""}</p>`;
  if (list.length) h += `<div class="wrap" style="margin-bottom:18px"><table><tr><th class="n">#</th><th>Driver</th><th>Signup</th></tr>${list.map(x =>
    `<tr><td class="n"><b>${esc(x.number)}</b></td><td>${esc(x.name)}</td><td>${x.status === "approved" ? `<span class="pill ok">Approved</span>` : `<span class="pill wait">Waiting for the Series Director</span>`}</td></tr>`).join("")}</table></div>`;
  return h + `<h2>Everyone who has raced</h2>`;
}

// the Sign up page: every series taking signups on one form
// full or part time, and the series' own question, on a series' card of the Sign up page
const signupExtras = c => { const r = c.round, q = seriesQuestion(r), m = c.mine && c.mine.status === "pending" ? c.mine : null, com = c.com || (m && m.commitment) || "", ans = c.ans || (m && m.answer) || "";
  return `<div class="pick" style="margin-top:8px"><label style="margin:0">I'll race <select name="c_${r.id}"><option value="">Choose</option>${Object.keys(COMMIT).map(k => `<option value="${k}"${k === com ? " selected" : ""}>${COMMIT[k]} (${COMMIT_HINT[k]})</option>`).join("")}</select></label>
    ${q ? `<label style="margin:0">${esc(q.question)} <select name="a_${r.id}"><option value="">Choose</option>${q.options.map(o => `<option${o === ans ? " selected" : ""}>${esc(o)}</option>`).join("")}</select></label>` : ""}</div>`; };
const PIT_URL = "https://goatlockerracing.org/pit-crew/";
// the Discord role line on a signup: given, taken off, or why not yet
const roleLine = (x, name) => !x.role_want ? "" : x.role_ok ? (x.role_want === "give" ? `<span class="st good">Given</span> ${esc(name)}` : `<span class="st">Taken off</span>`)
  : `<span class="st bad">${x.role_want === "give" ? "Not given yet" : "Not taken off yet"}</span> ${esc(x.role_error || "Waiting.")}`;

function signupPage(user, cards, { msgs = [], same = "", pit = "", mustRegister = false } = {}) {
  let body = SIGNUP_CSS + `<h1>Sign up</h1><p class="sub">Sign up for the series you want to race in next season and pick your car number in each. Numbers are separate for each series. Every signup is checked by the Series Director before it's final.</p>`;
  for (const m of msgs) body += `<div class="msg ${m.ok ? "ok" : "bad"}">${esc(m.text)}</div>`;
  if (!cards.length) return page("Sign up", body + `<p class="hint">No series is taking signups right now.</p>`, { user });
  if (!user) body += `<p class="hint"><a href="${BASE}/login?back=${BASE}/signup">Sign in with Discord</a> to sign up.</p>`;
  else if (mustRegister) body += `<div class="su"><h2>First: register</h2><p>Registering is one page, once. It tells the site which driver you are and gives you the Verified role in the GLR Discord. Then come back here to pick your series.</p>
    <p><a class="btn" style="text-decoration:none;display:inline-block" href="${BASE}/register?back=${BASE}/signup">Register</a></p></div>`;
  else if (!user.cust) body += `<div class="su"><h2>First: which driver are you?</h2>
    <p>If you've raced in GLR before, <a href="${BASE}/me/driver?back=${BASE}/signup"><b>pick yourself from the list</b></a>.</p>
    <p>If you haven't raced in GLR yet, tell us who you are:</p>
    <form method="post"><input type="hidden" name="action" value="newdriver"><div class="grid"><label>Your iRacing ID<br><input type="number" name="cust" required min="1"></label>
    <label>Your name, as in iRacing<br><input type="text" name="name" maxlength="60" required></label></div>
    <p class="tag">Your iRacing ID is the customer ID number on your iRacing account page.</p><p><button class="btn">That's me</button></p></form></div>`;
  const can = !!(user && user.cust) && !mustRegister, anyOpen = cards.some(c => c.state === "open" && !(c.mine && c.mine.status === "approved"));
  let form = "", pickable = 0;
  if (can && anyOpen) form += `<div class="su"><div class="pick"><label for="same" style="margin:0"><b>Same number in every series I tick:</b></label>
    <input type="text" id="same" name="same" inputmode="numeric" maxlength="4" value="${esc(same)}" placeholder="24">
    <span class="tag">Used wherever it's free and a series' own box is empty. Where it's taken, you'll be asked for another.</span></div></div>`;
  for (const c of cards) {
    const { round: r, state, list, hold, mine } = c, active = mine && (mine.status === "pending" || mine.status === "approved");
    let h = `<div class="su"><h2><a href="${BASE}/${esc(r.slug)}/drivers">${esc(r.short_name)}</a> · ${esc(r.name)}</h2><p class="tag">${windowLine(r, state)}</p>`;
    if (r.needs_pitcrew) h += `<p class="tag" style="white-space:normal"><b>Needs an active Pit Crew membership.</b>${!user || !pit ? "" : (user.roles || []).includes(pit) ? " You have the Pit Crew role in Discord." : ` You don't have the Pit Crew role in Discord, so you can't sign up for this series yet. Join or renew at <a href="${PIT_URL}" target="_blank" rel="noopener noreferrer">goatlockerracing.org/pit-crew</a>.`}</p>`;
    if (active) h += `<p><b>#${esc(mine.number)}</b>${mine.commitment ? ` · ${COMMIT[mine.commitment]}` : ""}${mine.answer ? ` · ${esc(mine.answer)}` : ""} ${mine.status === "approved" ? `<span class="pill ok">Approved</span> <span class="tag">To change it, ask the Series Director.</span>${mine.role_want === "give" ? `<br><span class="tag">The ${esc(r.short_name)} role in Discord:</span> ${roleLine(mine, "")}` : ""}`
      : `<span class="pill wait">Waiting for the Series Director</span> <button class="link" form="wd" name="withdraw" value="${r.id}">Withdraw</button>`}</p>`;
    else if (mine && mine.status === "declined") h += `<p><span class="pill no">Declined</span> #${esc(mine.number)}: ${esc(mine.note)} <span class="tag">You can sign up again.</span></p>`;
    else if (mine && mine.status === "released") h += `<p><span class="pill no">Released</span> The Series Director released your #${esc(mine.number)}. <span class="tag">You can sign up again.</span></p>`;
    if (can && !(mine && mine.status === "approved")) {
      if (state === "keep" && !active) {
        if (hold && hold.mine) { pickable++; h += `<label class="chk"><input type="checkbox" name="s_${r.id}" value="1" checked> <span>Keep <b>#${esc(hold.number)}</b>, my number last season</span></label>` + signupExtras(c); }
        else h += `<p class="tag">${hold && hold.released ? `Last season you ran #${esc(hold.number)}. The Series Director has released that number, so it isn't held for anyone this week. Ask the Series Director if you want it.` : hold ? `Last season you and ${esc(hold.holder)} both ran #${esc(hold.number)}, and it's held for ${esc(hold.holder)}, who ran it in more races.` : `You didn't race in ${esc(r.short_name)} last season, so there's no number to keep.`} You can pick a number when signups open to everyone.</p>`;
      } else if (state === "open") {
        pickable++;
        h += `<div class="pick"><label class="chk" style="margin:0"><input type="checkbox" name="s_${r.id}" value="1"${c.ticked ? " checked" : ""}> <span>${active ? "Change my number to" : "Sign me up, with number"}</span></label>
          <input type="text" name="n_${r.id}" inputmode="numeric" maxlength="4" value="${esc(c.value || "")}" placeholder="${active ? esc(mine.number) : "#"}"></div>` + signupExtras(c);
      }
    }
    if (state !== "soon") h += takenLine(list);
    form += h + `</div>`;
  }
  body += `<form method="post" id="wd"><input type="hidden" name="action" value="withdraw"></form><form method="post"><input type="hidden" name="action" value="signup">${form}${pickable ? `<p><button class="btn">Sign up</button> <span class="tag">A number is 1 to 3 digits. 7, 07 and 007 are different numbers, as in iRacing.</span></p>` : ""}</form>`;
  return page("Sign up", body, { user });
}

// a series' signups, for its directors and admins: open them, approve, change, release, add
// Everyone who can be put in a broadcast seat: { people: [{ id, name, producer, announcer }], note } (see the Broadcast route)
async function crewPeopleOf(env, db) {
  let note = ""; const pr = await getSetting(db, "producer_role"), an = await getSetting(db, "announcer_role"), roles = await accountRoles(db), by = new Map();
  for (const a of await listAccounts(db)) { const r = roles.get(a.discord_id) || [], p = { id: a.discord_id, name: a.name || a.discord_id, producer: !!pr && r.includes(pr), announcer: !!an && r.includes(an) }; if (p.producer || p.announcer) by.set(p.id, p); }
  let saved = null; try { saved = JSON.parse(await getSetting(db, "bc_people") || "null"); } catch {}
  if (!(saved && saved.pr === pr && saved.an === an && Date.now() - saved.at < 10 * 60e3)) {
    const m = botConfigured(env) ? await listMembers(env) : { ok: false, error: "The site's Discord bot isn't set up, so the lists only have people the site has seen sign in with a role." };
    if (m.ok) { saved = { at: Date.now(), pr, an, list: m.members.map(x => ({ id: x.id, name: x.name, producer: !!pr && x.roles.includes(pr), announcer: !!an && x.roles.includes(an) })).filter(p => p.producer || p.announcer) };
      await setSetting(db, "bc_people", JSON.stringify(saved)); }
    else { saved = null; note = `${m.error} The lists only have people the site has seen sign in with a role.`; }
  }
  if (saved) { by.clear(); for (const p of saved.list) by.set(p.id, p); note = `The lists have everyone in the GLR Discord with the GLR Producer or GLR Announcer role (${saved.list.length}), read from Discord ${Math.max(0, Math.round((Date.now() - saved.at) / 60e3))} min ago.`; }

  return { people: [...by.values()].sort((x, y) => x.name.localeCompare(y.name)), note };
}

/* ---------- the Broadcast page (broadcast.js): the crew's season seats, single nights, and the calendar ---------- */
const BC_CSS = `<style>.bcs{display:grid;grid-template-columns:repeat(auto-fill,minmax(310px,1fr));gap:12px;margin:8px 0}
.bc{border:1px solid var(--line);border-radius:10px;background:var(--card);padding:12px 14px}.bc h3{margin:0;font-size:16px}.bc .ssn{color:var(--dim);font-size:12px;margin:10px 0 2px;text-transform:uppercase;letter-spacing:.04em}
.seat{display:flex;align-items:center;gap:10px;padding:6px 0;border-top:1px solid var(--line);flex-wrap:wrap}.seat .sl{width:96px;color:var(--dim);font-size:12px}.seat .sn{flex:1;min-width:90px;font-weight:600}
.seat form,.bline form{margin:0;display:flex;gap:6px;align-items:center}.seat select{max-width:150px;padding:4px 6px;font-size:12px}
.bbtn{font:600 12px/1 inherit;font-family:inherit;border:1px solid var(--line);border-radius:6px;background:none;color:var(--text);padding:6px 10px;cursor:pointer;white-space:nowrap}
.bbtn:hover,.bbtn:focus-visible{border-color:var(--accent);color:var(--accent)}.bbtn.go{border-color:var(--accent);color:var(--accent)}
.bopen{color:#b80;font-weight:600}.bsub{font-size:11px;color:var(--dim);border:1px solid var(--line);border-radius:999px;padding:0 6px;margin-left:4px}
.blines{display:grid;gap:6px;margin:8px 0}.bline{display:flex;align-items:center;gap:12px;flex-wrap:wrap;border:1px solid var(--line);border-radius:8px;background:var(--card);padding:8px 12px}
.bline .bw{flex:1;min-width:220px}.bline.need{border-color:#b80}tr.boff td{opacity:.5}tr.bed td{background:var(--card);white-space:normal}tr.bed form{display:flex;gap:12px;flex-wrap:wrap;align-items:flex-end}
tr.bed label{font-size:12px;color:var(--dim)}tr.bed select{display:block;margin-top:2px}
.avbox{border:1px solid var(--line);border-radius:10px;background:var(--card);padding:10px 14px;margin:10px 0}.avbox.need{border-color:#b80}.avbox summary{cursor:pointer;font-weight:600}
.avd{display:grid;gap:4px;margin:8px 0;max-width:340px}.avr{display:flex;align-items:center;gap:6px}.avn{width:92px;font-size:13px;color:var(--text)}
.avb{margin:0;cursor:pointer}.avb input{position:absolute;opacity:0;width:1px;height:1px}.avb span{display:inline-block;min-width:44px;text-align:center;font:600 12px/1 inherit;font-family:inherit;border:1px solid var(--line);border-radius:6px;padding:7px 10px;color:var(--dim)}
.avb input:focus-visible+span{outline:2px solid var(--accent);outline-offset:1px}.avb:hover span{color:var(--text)}
.av-yes input:checked+span,.av.av-yes{background:rgba(40,160,80,.2);border-color:#2a8;color:var(--text)}.av-flex input:checked+span,.av.av-flex{background:rgba(200,140,0,.22);border-color:#b80;color:var(--text)}
.av-no input:checked+span,.av.av-no{background:rgba(210,60,60,.2);border-color:#c44;color:var(--text)}.av.av-booked{background:rgba(70,120,220,.2);border-color:#58c;color:var(--text)}
.av{display:inline-block;min-width:52px;text-align:center;font-size:12px;font-weight:600;border:1px solid var(--line);border-radius:6px;padding:3px 6px}
table.avt td.avc,table.avt th.avc{text-align:center;padding-left:4px;padding-right:4px}table.avt td.avnote{white-space:normal;min-width:140px;font-size:12px}</style>`;
const bcShow = sh => `<b>${esc(sh.sr.short_name)}</b> · ${esc(sh.track)}${sh.layout ? ` (${esc(sh.layout)})` : ""}`;
const bcWho = c => !c ? `<span class="tag">—</span>` : c.open ? `<span class="bopen">Open</span>${c.outName ? ` <span class="tag">${esc(c.outName)} is out</span>` : ""}` : `${esc(c.name)}${c.sub ? `<span class="bsub">sub</span>` : ""}`;

// Availability (broadcast.js): the Yes / Flex / No buttons for the seven nights, for a broadcaster's own answers and
// for an Admin changing someone's. cur: { days, note } or null.
const availFields = (cur, idp) => `<div class="avd">` + AVAIL_DAYS.map(d => `<div class="avr"><span class="avn">${d}</span>` + AVAIL_ANSWERS.map(x =>
    `<label class="avb av-${x.key}"><input type="radio" name="d_${d}" value="${x.key}"${cur && cur.days[d] === x.key ? " checked" : ""} required><span>${x.label}</span></label>`).join("") + `</div>`).join("") + `</div>
  <label for="${idp}n">Notes (optional)</label><input type="text" id="${idp}n" name="note" maxlength="200" value="${esc(cur ? cur.note : "")}" placeholder="e.g. can fill in with a day's notice">`;
const AVAIL_LABEL = { yes: "Yes", flex: "Flex", no: "No" };

function broadcastPage(user, b, msg = "", { can = {}, open = false, people = [], setup = null, peopleNote = "", avail = { ask: null, rows: [] } } = {}) {
  const me = String(user.id), boss = !!user.overlord, hid = (a, o = {}) => `<input type="hidden" name="action" value="${a}">${Object.entries(o).map(([k, v]) => `<input type="hidden" name="${k}" value="${esc(v)}">`).join("")}`;
  const roleName = r => r === "producer" ? "GLR Producer" : "GLR Announcer", pick = (role, cur = "") => people.filter(p => p[role] || p.id === cur).map(p => `<option value="${esc(p.id)}"${p.id === cur ? " selected" : ""}>${esc(p.name)}</option>`).join("");
  let body = BC_CSS + `<h1>Broadcast</h1><p class="sub">Who produces and announces each broadcast race. Take a season seat and you're on every race of that season; if you have to miss a night, say so here and someone can cover it.</p>`;
  if (msg) body += `<div class="msg ${/^(Yours|Done|Saved|Sent|Opened|Closed|Given|Thanks|You're)/.test(msg) ? "ok" : "bad"}">${esc(msg)}</div>`;
  if (!can.producer && !can.announcer) body += `<p class="hint">You can see the crew, but taking a seat needs the GLR Producer or GLR Announcer role in Discord.</p>`;
  const live = b.shows.filter(sh => !sh.off && !sh.past);

  // 0. your availability for the season being asked about. Until it's answered, the Take and Cover buttons wait.
  const myAv = avail.rows.find(r => r.id === me) || null, crew = !!(can.producer || can.announcer), gated = !!avail.ask && crew && !myAv;
  const first = `<a class="bbtn" href="#avail">Set your availability first</a>`;
  if (avail.ask && crew) body += `<details class="avbox${gated ? " need" : ""}" id="avail"${gated ? " open" : ""}><summary>Your availability · ${esc(avail.ask.name)}${myAv ? ` <span class="tag">answered ${day(myAv.at)} · change it any time</span>` : ` <span class="bopen">not answered yet</span>`}</summary>
    <p class="tag" style="white-space:normal">${gated ? "<b>Answer this before you take a seat or cover a night.</b> " : ""}For each night of the week: <b>Yes</b> you can work it, <b>No</b> you can't, or <b>Flex</b> if you can't commit but could jump in with some notice. The whole crew sees the answers.</p>
    <form method="post" action="#avail">${hid("avail_save")}${availFields(myAv, "my")}<p><button class="btn">Save my availability</button></p></form></details>`;

  // 1. nights that need someone
  const needs = live.flatMap(sh => SEATS.filter(s => sh.crew[s.key] && sh.crew[s.key].open).map(s => ({ sh, s, c: sh.crew[s.key] })));
  if (needs.length) body += `<h2 id="open">Needs a sub (${needs.length})</h2><div class="blines">` + needs.map(({ sh, s, c }) => `<div class="bline need"><div class="bw">${when(sh.starts_at)} · ${bcShow(sh)}<br><span class="tag"><b>${s.label}</b>${c.outName ? ` · ${esc(c.outName)} can't make it` : ""} · ${sh.length} hr show</span></div>
      ${c.outId === me ? `<form method="post">${hid("back", { show: sh.id, seat: s.key })}<button class="bbtn">I can make it after all</button></form>`
        : can[s.role] ? (gated ? first : `<form method="post">${hid("cover", { show: sh.id, seat: s.key })}<button class="bbtn go">I'll cover it</button></form>`) : `<span class="tag">needs ${roleName(s.role)}</span>`}</div>`).join("") + `</div>`;

  // 2. your own shows
  const mine = live.flatMap(sh => SEATS.filter(s => sh.crew[s.key] && sh.crew[s.key].id === me).map(s => ({ sh, s })));
  body += `<h2 id="mine">Your shows</h2>` + (mine.length ? `<div class="blines">` + mine.map(({ sh, s }) => `<div class="bline"><div class="bw">${when(sh.starts_at)} · ${bcShow(sh)}<br><span class="tag"><b>${s.label}</b>${sh.crew[s.key].sub ? " · covering" : ""} · ${sh.length} hr show</span></div>
      <form method="post" onsubmit="return confirm('Give up this one night? The seat opens for someone else to cover.')">${hid("miss", { show: sh.id, seat: s.key })}<button class="bbtn">I can't make it</button></form></div>`).join("") + `</div>`
    : `<p class="hint">You're not on any show coming up.</p>`);

  // 3. season seats
  body += `<h2 id="seats">Season seats</h2><p class="tag" style="white-space:normal">${open ? "<b>Seats are open:</b> take an empty one and you're on every race of that season. First come, first served." : "<b>Seats aren't open for taking right now.</b> The site owner opens them before a season."}
    The Producer seat needs the GLR Producer role and the announcer seats need GLR Announcer.</p>`;
  if (boss) body += `<form method="post" style="margin:6px 0">${hid(open ? "claim_close" : "claim_open")}<button class="btn${open ? " ghost" : ""}">${open ? "Close season seats" : "Open season seats"}</button> <span class="tag">${open ? "Broadcasters can take empty seats now." : "Nobody can take a seat until you open them. You can still fill them yourself."}</span></form>`;
  if (boss && peopleNote) body += `<p class="tag" style="white-space:normal">${esc(peopleNote)} Someone you put in a seat sees this page once they sign in to GLR HUB.</p>`;
  body += b.series.length ? `<div class="bcs">` + b.series.map(({ sr, seasons }) => `<div class="bc"><h3>${esc(sr.short_name)}</h3><span class="tag">${RACE_DAYS.includes(sr.race_day) ? `${sr.race_day} nights · ` : ""}${Number(sr.show_len) || 1.5} hr shows</span>` +
      (seasons.length ? seasons.map(se => `<div class="ssn">${esc(se.name)}${se.upcoming ? " (upcoming)" : ""}</div>` + SEATS.map(s => { const c = se.seats[s.key], ids = { series: sr.id, season: se.id, seat: s.key };
        return `<div class="seat"><span class="sl">${s.label}</span><span class="sn">${c ? esc(c.name) : `<span class="bopen">Open</span>`}</span>` +
          (c && c.id === me ? `<form method="post" onsubmit="return confirm('Give up this seat for the rest of the season?')">${hid("giveup", ids)}<button class="bbtn">Give it up</button></form>` : "") +
          (!c && open && can[s.role] ? (gated ? first : `<form method="post">${hid("take", ids)}<button class="bbtn go">Take this seat</button></form>`) : "") +
          (boss ? `<form method="post">${hid("set", ids)}<select name="who" aria-label="${s.label} for ${esc(sr.short_name)}, ${esc(se.name)}"><option value="">Empty</option>${pick(s.role, c ? c.id : "")}</select><button class="bbtn">Set</button></form>` : "") + `</div>`; }).join("")).join("")
        : `<p class="tag">No season yet.</p>`) + `</div>`).join("") + `</div>`
    : `<p class="hint">No series is marked as broadcast yet.${user.admin ? " Tick <b>This series is broadcast</b> on each series' Edit series page." : ""}</p>`;

  // 3b. availability: everyone's answers for the current ask
  if (avail.ask || user.admin) {
    body += `<h2 id="crew">Availability${avail.ask ? ` · ${esc(avail.ask.name)}` : ""}</h2>`;
    if (avail.ask) {
      // a night shows Booked when the person has a season seat on a series that races that night
      const booked = new Map();
      for (const { sr, seasons } of b.series) if (RACE_DAYS.includes(sr.race_day)) for (const se of seasons) for (const s of SEATS) { const c = se.seats[s.key]; if (!c) continue;
        const k = `${c.id} ${sr.race_day}`; if (!booked.has(k)) booked.set(k, new Set()); booked.get(k).add(sr.short_name); }
      const byId = new Map(avail.rows.map(r => [r.id, r])), known = new Map(people.map(p => [p.id, p]));
      const rows = [...avail.rows.map(r => ({ id: r.id, name: r.name, r })), ...people.filter(p => !byId.has(p.id)).map(p => ({ id: p.id, name: p.name, r: null }))];
      const roleOf = id => { const p = known.get(id); return !p ? "" : p.producer && p.announcer ? "Announcer + Producer" : p.producer ? "Producer" : "Announcer"; };
      const waiting = rows.filter(x => !x.r);
      body += `<p class="tag" style="white-space:normal">What each broadcaster said for ${esc(avail.ask.name)}. <b>Flex</b>: can't commit to that night, but could jump in with some notice. <b>Booked</b>: has a season seat on a series that races that night.</p>`
        + (rows.length ? `<div class="wrap"><table class="avt"><tr><th>Name</th><th>Role</th>${AVAIL_DAYS.map(d => `<th class="avc">${d.slice(0, 3)}</th>`).join("")}<th>Notes</th>${user.admin ? "<th></th>" : ""}</tr>` + rows.map(x => `<tr><td><b>${esc(x.name)}</b></td><td class="tag">${roleOf(x.id)}</td>` +
            AVAIL_DAYS.map(d => { const bk = booked.get(`${x.id} ${d}`);
              return bk ? `<td class="avc"><span class="av av-booked" title="${esc([...bk].join(", "))}${x.r ? ` · answered ${AVAIL_LABEL[x.r.days[d]] || "nothing"}` : ""}">Booked</span></td>`
                : x.r ? `<td class="avc"><span class="av av-${esc(x.r.days[d] || "")}">${AVAIL_LABEL[x.r.days[d]] || "—"}</span></td>` : `<td class="avc"><span class="tag">—</span></td>`; }).join("") +
            `<td class="avnote">${x.r ? esc(x.r.note) : `<span class="tag">Not answered yet</span>`}</td>${user.admin ? `<td><button class="link" type="button" onclick="const t=this.closest('tr').nextElementSibling;t.hidden=!t.hidden">Edit</button></td>` : ""}</tr>` +
            (user.admin ? `<tr class="bed" hidden><td colspan="${AVAIL_DAYS.length + 4}"><form method="post" action="#crew" style="display:block">${hid("avail_set", { who: x.id })}<p class="tag" style="margin:0 0 6px">${esc(x.name)}'s availability for ${esc(avail.ask.name)}</p>${availFields(x.r, `e${esc(x.id)}`)}<p><button class="btn">Save</button></p></form></td></tr>` : "")).join("") + `</table></div>`
          : `<p class="hint">Nobody has answered yet.</p>`)
        + (waiting.length ? `<p class="tag" style="white-space:normal"><b>Not answered yet (${waiting.length}):</b> ${waiting.map(x => esc(x.name)).join(", ")}</p>` : rows.length ? `<p class="tag">Everyone has answered.</p>` : "");
    }
    if (user.admin) body += `<form method="post" action="#crew" style="margin:10px 0;display:flex;gap:8px;align-items:center;flex-wrap:wrap"${avail.ask ? ` onsubmit="return confirm('Ask everyone again? This clears all the answers you have now.')"` : ""}>${hid("avail_ask")}
      <input type="text" name="name" maxlength="40" placeholder="e.g. Spring 2027" aria-label="Name of the season to ask about" style="max-width:200px" required><button class="btn${avail.ask ? " ghost" : ""}">Ask for availability</button>
      <span class="tag" style="white-space:normal">${avail.ask ? "Starts a new ask: everyone's answers are cleared, and nobody can take a seat until they've answered again." : "Not asked yet, so nothing is held back. Once you ask, a broadcaster has to answer before taking a seat."} It's posted in the crew channel if a webhook is saved.</span></form>`;
  }

  // 4. the calendar
  body += `<h2 id="cal">Coming up</h2>`;
  if (!b.shows.length) body += `<p class="hint">No broadcast races on the schedule in the next ten weeks. They come from each series' Schedule tab.</p>`;
  else body += `<div class="wrap"><table><tr><th>When</th><th>Show</th><th class="n">Length</th>${SEATS.map(s => `<th>${s.label}</th>`).join("")}${boss ? "<th></th>" : ""}</tr>` + b.shows.map(sh => `<tr${sh.off ? ' class="boff"' : ""}><td>${when(sh.starts_at)}</td><td>${bcShow(sh)}${sh.off ? ` <span class="cls">Not broadcast</span>` : ""}</td>
      <td class="n">${sh.length} hr</td>${SEATS.map(s => `<td>${sh.off ? "" : bcWho(sh.crew[s.key])}</td>`).join("")}${boss ? `<td><button class="link" type="button" onclick="const t=this.closest('tr').nextElementSibling;t.hidden=!t.hidden">Edit</button></td>` : ""}</tr>` +
      (boss ? `<tr class="bed" hidden><td colspan="${SEATS.length + 4}"><form method="post" action="#cal">${hid("show_edit", { show: sh.id })}
        <label>Show length<select name="length"><option value="">Usual (${Number(sh.sr.show_len) || 1.5} hr)</option>${LENGTHS.map(l => `<option value="${l}"${sh.ownLength && sh.length === l ? " selected" : ""}>${l} hr</option>`).join("")}</select></label>
        ${SEATS.map(s => `<label>${s.label}<select name="n_${s.key}"><option value="">No change</option><option value="reset">Follow the season seat</option><option value="open">Open for a sub</option>${pick(s.role)}</select></label>`).join("")}
        <label class="chk" style="margin:0"><input type="checkbox" name="off"${sh.off ? " checked" : ""}> Not broadcast this night</label><button class="btn">Save</button></form></td></tr>` : "")).join("") + `</table></div>`;

  // 5. set-up (the site owner)
  if (boss && setup) body += `<h2 id="setup">Set-up</h2><form method="post" action="#setup">${hid("setup")}
    <label for="ar">GLR Announcer role (Discord role ID)</label><input type="text" id="ar" name="announcer_role" value="${esc(setup.announcer)}" maxlength="25" inputmode="numeric" placeholder="e.g. 1356009300920766667">
    <p class="tag" style="white-space:normal">Its members can take the announcer seats. The producer seat uses the Producer role saved on Settings${setup.producer ? "" : " (<b>not set yet</b>)"}. People see this page after they next sign in with the role.</p>
    <label for="bh">Crew channel webhook (Discord)</label><input type="text" id="bh" name="bc_hook" maxlength="200" placeholder="${setup.hook ? "Saved. Paste a new link to replace it" : "https://discord.com/api/webhooks/…"}" autocomplete="off">
    <p class="tag" style="white-space:normal">${setup.hook ? "A webhook is saved." : "No webhook yet, so nothing is posted."} When a seat opens for one night, the site posts it in that channel with a link back here. In Discord: the channel's settings › Integrations › Webhooks › New Webhook › Copy Webhook URL.</p>
    ${setup.hook ? `<label class="chk"><input type="checkbox" name="hook_off"> Stop posting (remove the saved webhook)</label>` : ""}
    <p><button class="btn">Save set-up</button></p></form>
    ${setup.hook ? `<form method="post" action="#setup" style="margin:10px 0">${hid("hook_test")}<button class="btn ghost">Send a test post</button> <span class="tag">Posts one made-up open-seat message in the crew channel, laid out like a real one and marked as a test. Nothing on the site changes.</span></form>` : ""}
    <p class="tag" style="white-space:normal">Which series are broadcast, and each one's usual show length, are on that series' Edit series page.</p>`;
  return page("Broadcast", body, { user });
}

/* ---------- the Pay page (pay.js): the site owner only ---------- */
const PAY_CSS = `<style>.paynav{display:flex;align-items:center;gap:14px;flex-wrap:wrap;margin:10px 0}.paynav h2{margin:0}.paynav a{text-decoration:none}
.paysum{display:flex;gap:10px;flex-wrap:wrap;margin:8px 0 12px}.paysum div{border:1px solid var(--line);border-radius:10px;background:var(--card);padding:8px 14px;min-width:150px}
.paysum b{display:block;font-size:20px}.paysum span{color:var(--dim);font-size:12px}.paysum .good b{color:#2a7}.paysum .warn b{color:#b80}.paysum .over b{color:#d55}
td.m,th.m{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}td.due{font-weight:700}td.zero{color:#2a7}tr.tot td{font-weight:700;border-top:2px solid var(--line)}
.payform{display:flex;gap:10px;flex-wrap:wrap;align-items:flex-end;margin:8px 0}.payform label{font-size:12px;color:var(--dim)}.payform input,.payform select{display:block;margin-top:2px}
.payform input[type=number]{width:110px}.payform input[type=text]{width:240px}.norate{color:#d55;font-size:11px;font-weight:600;margin-left:6px}
tr.plines td{background:var(--card);white-space:normal;font-size:13px}.pl{color:var(--dim)}</style>`;
const usd = n => { const v = Math.round((Number(n) || 0) * 100) / 100; return `${v < 0 ? "-" : ""}$${Math.abs(v).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`; };
const hrs = n => String(Math.round((Number(n) || 0) * 100) / 100);

function payPage(user, p, year, msg = "", { people = [], rates = [], today = "" } = {}) {
  const hid = (a, o = {}) => `<input type="hidden" name="action" value="${a}">${Object.entries(o).map(([k, v]) => `<input type="hidden" name="${k}" value="${esc(v)}">`).join("")}`;
  const here = `${BASE}/pay?m=${p.month}`, prev = nextMonth(p.month, -1), next = nextMonth(p.month);
  // everyone who can be picked: the crew in Discord, plus anyone already on this month or with a rate
  const known = new Map(); for (const x of people) known.set(x.id, x.name); for (const r of p.rows) if (!known.has(r.id)) known.set(r.id, r.name); for (const r of rates) if (!known.has(r.discord_id)) known.set(r.discord_id, r.name);
  const who = (cur = "") => `<option value="">Pick a person</option>` + [...known].sort((a, b) => a[1].localeCompare(b[1])).map(([id, name]) => `<option value="${esc(id)}"${id === cur ? " selected" : ""}>${esc(name)}</option>`).join("");
  const seatPick = role => people.filter(x => x[role]).map(x => `<option value="${esc(x.id)}">${esc(x.name)}</option>`).join("");
  let body = BC_CSS + PAY_CSS + `<h1>Pay</h1><p class="sub">Broadcast crew pay. Only you see this page; nobody else sees any of it, and broadcasters never see their own. Who worked each show comes from the <a href="${BASE}/broadcast">Broadcast</a> page.</p>`;
  if (msg) body += `<div class="msg ${/^(Saved|Added|Removed|Closed|Reopened|Recorded)/.test(msg) ? "ok" : "bad"}">${esc(msg)}</div>`;

  // the month
  body += `<div class="paynav">${prev >= PAY_START ? `<a href="${BASE}/pay?m=${prev}">‹ ${esc(monthName(prev))}</a>` : ""}<h2>${esc(monthName(p.month))}</h2><a href="${BASE}/pay?m=${next}">${esc(monthName(next))} ›</a>
    ${p.closed ? `<span class="cls">Closed ${day(p.closed)}</span><form method="post" action="${here}" style="margin:0" onsubmit="return confirm('Reopen ${esc(monthName(p.month))}? Its show pay follows the lineup and rates again.')">${hid("reopen")}<button class="link">Reopen</button></form>`
      : `<form method="post" action="${here}" style="margin:0" onsubmit="return confirm('Close ${esc(monthName(p.month))}? Its show pay is frozen as it is now. You can still add adjustments and payments.')">${hid("close")}<button class="link">Close this month</button></form>`}</div>`;
  const b = p.budget, state = p.total > b.max ? ["over", `Over the max by ${usd(p.total - b.max)}`] : p.total > b.target ? ["warn", `Over target by ${usd(p.total - b.target)}`] : ["good", `Under target by ${usd(b.target - p.total)}`];
  body += `<div class="paysum"><div class="${state[0]}"><b>${usd(p.total)}</b><span>Month total · ${state[1]}</span></div><div><b>${usd(p.paid)}</b><span>Paid</span></div><div><b>${usd(p.balance)}</b><span>Balance due</span></div>
    <div><b>${usd(b.target)} / ${usd(b.max)}</b><span>Budget: target / max</span></div></div>`;
  if (!p.closed) body += `<p class="tag" style="white-space:normal">Worked out for the whole month from the schedule and the crew as they stand now. It changes when someone subs, a night is marked not broadcast, a show's length changes, or a rate does.</p>`;
  else body += `<p class="tag" style="white-space:normal">This month is closed: its show pay is as it was on ${day(p.closed)}.${p.drift ? ` <b>The lineup, lengths or rates have changed since</b>, so reopening it would change the numbers.` : ""} Adjustments and payments can still be added.</p>`;
  body += p.rows.length ? `<div class="wrap"><table><tr><th>Name</th><th class="m" title="Shows produced">Prod. shifts</th><th class="m" title="Hours produced">Prod. hrs</th><th class="m" title="Shows announced">Ann. shifts</th><th class="m" title="Hours announced">Ann. hrs</th><th class="m">Show pay</th><th class="m">Adjust.</th><th class="m">Earned</th><th class="m">Paid</th><th class="m">Balance due</th><th></th></tr>` +
    p.rows.map(r => `<tr><td>${esc(r.name)}${r.noRate ? `<span class="norate">no rate</span>` : ""}</td><td class="m">${r.pShifts || ""}</td><td class="m">${r.pHours ? hrs(r.pHours) : ""}</td><td class="m">${r.aShifts || ""}</td><td class="m">${r.aHours ? hrs(r.aHours) : ""}</td>
      <td class="m">${usd(r.showPay)}</td><td class="m">${r.adjust ? usd(r.adjust) : ""}</td><td class="m">${usd(r.total)}</td><td class="m">${r.paid ? usd(r.paid) : ""}</td><td class="m due${r.balance === 0 && r.total > 0 ? " zero" : ""}">${usd(r.balance)}</td>
      <td>${r.lines.length ? `<button class="link" type="button" onclick="const t=this.closest('tr').nextElementSibling;t.hidden=!t.hidden">Shows</button>` : ""}</td></tr>
      <tr class="plines" hidden><td colspan="11">${r.lines.map(l => `${esc(l.date)} · <b>${esc(l.series)}</b> · ${esc(l.track)} · ${esc(l.seat)}${l.sub ? " (sub)" : ""} <span class="pl">· ${hrs(l.hours)} hr × ${usd(l.rate)} =</span> ${usd(l.pay)}`).join("<br>")}</td></tr>`).join("") +
    `<tr class="tot"><td>Total</td><td colspan="4"></td><td class="m">${usd(p.showPay)}</td><td class="m">${usd(p.total - p.showPay)}</td><td class="m">${usd(p.total)}</td><td class="m">${usd(p.paid)}</td><td class="m">${usd(p.balance)}</td><td></td></tr></table></div>`
    : `<p class="hint">Nobody is on a broadcast show in ${esc(monthName(p.month))} yet. Shows come from the schedules of the series marked as broadcast, and the crew from the Broadcast page.</p>`;
  if (p.rows.some(r => r.noRate)) body += `<p class="tag" style="white-space:normal"><b class="norate" style="margin:0">no rate</b> means that person has no rate line that starts on or before a show they worked, so that show pays $0. Add one under Rates.</p>`;

  // the month's shows
  body += `<h2 id="shows">Shows in ${esc(monthName(p.month))} (${p.shows.filter(s => !s.off).length})</h2>`;
  if (p.shows.length) body += `<div class="wrap"><table><tr><th>Date</th><th>Show</th><th class="m">Length</th>${SEATS.map(s => `<th>${s.label}</th>`).join("")}${p.closed ? "" : "<th></th>"}</tr>` + p.shows.map(sh => `<tr${sh.off ? ' class="boff"' : ""}><td>${esc(sh.date)}</td><td><b>${esc(sh.series)}</b> · ${esc(sh.track)}${sh.off ? ` <span class="cls">Not broadcast</span>` : ""}</td><td class="m">${hrs(sh.length)} hr</td>
      ${sh.seats.map(c => `<td>${sh.off ? "" : c.id ? `${esc(c.name)}${c.sub ? `<span class="bsub">sub</span>` : ""} <span class="pl">${usd(c.pay)}</span>${c.noRate ? `<span class="norate">no rate</span>` : ""}` : c.open ? `<span class="bopen">Open</span>` : `<span class="tag">—</span>`}</td>`).join("")}
      ${p.closed ? "" : `<td><button class="link" type="button" onclick="const t=this.closest('tr').nextElementSibling;t.hidden=!t.hidden">Edit</button></td>`}</tr>` +
      (p.closed ? "" : `<tr class="bed" hidden><td colspan="7"><form method="post" action="${here}#shows">${hid("show_edit", { show: sh.id })}
        <label>Show length<select name="length"><option value="">Usual (${hrs(sh.usual)} hr)</option>${LENGTHS.map(l => `<option value="${l}"${sh.ownLength && sh.length === l ? " selected" : ""}>${l} hr</option>`).join("")}</select></label>
        ${SEATS.map(s => `<label>${s.label}<select name="n_${s.key}"><option value="">No change</option><option value="reset">Follow the season seat</option><option value="open">Nobody (open)</option>${seatPick(s.role)}</select></label>`).join("")}
        <label class="chk" style="margin:0"><input type="checkbox" name="off"${sh.off ? " checked" : ""}> Not broadcast this night</label><button class="btn">Save</button></form></td></tr>`)).join("") + `</table></div>`
      + (p.closed ? "" : `<p class="tag" style="white-space:normal">Edit puts right who worked a night, the show's length, or a night that wasn't broadcast. Changes made here don't post in the crew channel.</p>`);
  else body += `<p class="hint">No broadcast races on the schedule this month.</p>`;

  // adjustments and payments
  const lines = (list, kind, cols) => list.length ? `<div class="wrap"><table><tr>${cols.map(c => `<th${c[2] ? ' class="m"' : ""}>${c[0]}</th>`).join("")}<th></th></tr>` + list.map(x => `<tr>${cols.map(c => `<td${c[2] ? ' class="m"' : ' style="white-space:normal"'}>${c[1](x)}</td>`).join("")}
      <td><form method="post" action="${here}#${kind}" style="margin:0" onsubmit="return confirm('Remove this line?')">${hid("entry_remove", { kind, id: x.id })}<button class="link">Remove</button></form></td></tr>`).join("") + `</table></div>` : "";
  body += `<h2 id="adjust">Adjustments</h2>` + lines(p.adjustments, "adjust", [["Name", x => esc(x.name)], ["Amount", x => usd(x.amount), 1], ["Reason", x => esc(x.reason)]]) + `<form method="post" action="${here}#adjust" class="payform">${hid("adjust_add")}
    <label>Person<select name="who" required>${who()}</select></label><label>Amount ($)<input type="number" name="amount" step="0.01" required placeholder="25 or -10"></label><label>Reason<input type="text" name="reason" maxlength="160" required></label><button class="btn ghost">Add adjustment</button></form>
    <p class="tag">A bonus is a plain number; a deduction has a minus sign.</p>`;
  body += `<h2 id="paid">Payments</h2>` + lines(p.payments, "paid", [["Name", x => esc(x.name)], ["Amount", x => usd(x.amount), 1], ["Date paid", x => esc(x.paid_on)], ["Note", x => esc(x.note)]]) + `<form method="post" action="${here}#paid" class="payform">${hid("paid_add")}
    <label>Person<select name="who" required>${who()}</select></label><label>Amount ($)<input type="number" name="amount" step="0.01" min="0.01" required></label><label>Date paid<input type="date" name="paid_on" value="${esc(today)}" required></label>
    <label>Note<input type="text" name="note" maxlength="160" placeholder="PayPal, Cash App, who it went to…"></label><button class="btn ghost">Record payment</button></form>
    <p class="tag">Recorded against ${esc(monthName(p.month))}. Nothing is sent from here: it's your record of what you paid.</p>`;

  // rates
  const latest = new Map(); for (const r of rates) if (!latest.has(r.discord_id) || r.start_date <= today && (latest.get(r.discord_id).start_date > today || r.start_date > latest.get(r.discord_id).start_date)) latest.set(r.discord_id, r);
  body += `<h2 id="rates">Rates</h2><p class="tag" style="white-space:normal">Dollars an hour for each role. A show uses the latest line that starts on or before its date, so a raise is a new line with the date it starts: don't remove the old one, or earlier months would change.</p>`;
  body += rates.length ? `<div class="wrap"><table><tr><th>Name</th><th>Starts</th><th class="m">Producer $/hr</th><th class="m">Announcer $/hr</th><th>Note</th><th></th></tr>` + rates.map(r => `<tr><td>${esc(r.name)}${latest.get(r.discord_id) === r ? ` <span class="cls">now</span>` : ""}</td><td>${esc(r.start_date)}</td><td class="m">${usd(r.producer)}</td><td class="m">${usd(r.announcer)}</td><td style="white-space:normal">${esc(r.note)}</td>
      <td><form method="post" action="${here}#rates" style="margin:0" onsubmit="return confirm('Remove this rate line? Shows that used it go back to the line before it, or to no rate.')">${hid("rate_remove", { id: r.id })}<button class="link">Remove</button></form></td></tr>`).join("") + `</table></div>` : `<p class="hint">No rates yet. Until someone has one, their shows pay $0.</p>`;
  body += `<form method="post" action="${here}#rates" class="payform">${hid("rate_add")}<label>Person<select name="who" required>${who()}</select></label><label>Starts<input type="date" name="start" value="${PAY_START}-01" required></label>
    <label>Producer $/hr<input type="number" name="producer" step="0.01" min="0" required></label><label>Announcer $/hr<input type="number" name="announcer" step="0.01" min="0" required></label><label>Note<input type="text" name="note" maxlength="120" placeholder="Starting rate"></label><button class="btn ghost">Add rate</button></form>`;

  // budget
  body += `<h2 id="budget">Monthly budget</h2><form method="post" action="${here}#budget" class="payform">${hid("budget")}<label>Target ($)<input type="number" name="target" step="0.01" min="1" value="${b.target}" required></label><label>Max ($)<input type="number" name="max" step="0.01" min="1" value="${b.max}" required></label><button class="btn ghost">Save budget</button></form>`;

  // the year
  body += `<h2 id="year">${esc(year.year)} so far</h2>` + (year.rows.length ? `<div class="wrap"><table><tr><th>Name</th>${year.months.map(m => `<th class="m"><a href="${BASE}/pay?m=${m}">${esc(monthName(m).slice(0, 3))}</a></th>`).join("")}<th class="m">Earned</th><th class="m">Paid</th><th class="m">Unpaid</th></tr>` +
    year.rows.map(r => `<tr><td>${esc(r.name)}</td>${year.months.map(m => `<td class="m">${r.byMonth[m] ? usd(r.byMonth[m]) : ""}</td>`).join("")}<td class="m">${usd(r.earned)}</td><td class="m">${usd(r.paid)}</td><td class="m due${r.unpaid === 0 && r.earned > 0 ? " zero" : ""}">${usd(r.unpaid)}</td></tr>`).join("") +
    `<tr class="tot"><td>Total</td>${year.months.map(() => "<td></td>").join("")}<td class="m">${usd(year.earned)}</td><td class="m">${usd(year.paid)}</td><td class="m">${usd(year.unpaid)}</td></tr></table></div>
    <p><a class="btn ghost" style="text-decoration:none;display:inline-block" href="${BASE}/pay.csv?year=${esc(year.year)}">Download ${esc(year.year)} as a spreadsheet file</a> <span class="tag">Earned is show pay plus adjustments, through the month being worked now.</span></p>` : `<p class="hint">Nothing earned in ${esc(year.year)} yet.</p>`);
  return page("Pay", body, { user });
}

function signupsAllPage(user, rows, msg = "", v = null) {
  const live = r => ["soon", "keep", "open"].includes(r.state), can = rows.filter(r => !live(r));
  let body = SIGNUP_CSS + `<h1>Open signups for every series</h1><p class="sub">One set of dates for every series you tick. Each series is opened exactly as its own Director tab would open it, and its Series Director can change its dates, add a question, approve drivers and close it from there afterwards.</p>`;
  if (msg) body += `<div class="msg ${/^Opened/.test(msg) && !/Stopped at/.test(msg) ? "ok" : "bad"}">${esc(msg)}</div>`;
  const val = k => esc(v ? v[k] : k.endsWith("_time") ? "12:00" : "");
  const line = r => { const nm = v ? v.names.get(r.sr.id) || "" : (r.up && r.up.name) || "", on = v ? v.ticked.has(r.sr.id) : !r.sr.hidden;
    return `<tr><td><label class="chk"><input type="checkbox" name="s_${r.sr.id}"${on ? " checked" : ""}> <b>${esc(r.sr.short_name)}</b></label>${r.sr.hidden ? ` <span class="cls">Hidden</span>` : ""}</td>
      <td><input type="text" name="n_${r.sr.id}" maxlength="60" placeholder="2027 Season 1" value="${esc(nm)}" aria-label="Season name for ${esc(r.sr.short_name)}" style="max-width:280px"></td>
      <td class="tag" style="white-space:normal">${r.state === "closed" ? `${esc(r.round.name)}: closed` : "No signups yet"}${r.up ? ` · upcoming season: ${esc(r.up.name)}` : ""}</td></tr>`; };
  if (can.length) body += `<form method="post"><div class="grid"><label>Keep-your-number week starts (Eastern)<br><input type="date" name="keep_date" required value="${val("keep_date")}"> <input type="time" name="keep_time" value="${val("keep_time")}" style="width:120px"><span class="tag tzline" id="tz-keep" style="display:block;white-space:normal"></span></label>
    <label>Opens to everyone (Eastern)<br><input type="date" name="open_date" required value="${val("open_date")}"> <input type="time" name="open_time" value="${val("open_time")}" style="width:120px"><span class="tag tzline" id="tz-open" style="display:block;white-space:normal"></span></label></div>
    <p class="tag">Times are Eastern, whatever time zone you're in: the line under each box says what it is in your own time and how far away it is. In the first window, drivers who raced last season can keep their number and nobody else can take it. After that, every number not kept is first come, first served.</p>
    <div class="wrap"><table><tr><th>Series</th><th>Season name</th><th>Now</th></tr>${can.map(line).join("")}</table></div>
    <p class="tag">Each series needs its own season name. One is filled in where the series already has an upcoming season; opening signups adds that season if it isn't there. Untick a series to leave it alone.</p>
    <p><button class="btn">Open signups for the ticked series</button></p></form>${ROUND_TIMES_JS}`;
  else body += `<p class="hint">Every series already has signups open.</p>`;
  const open = rows.filter(live);
  if (open.length) body += `<h2>Already open</h2><p class="tag">Not changed from this page. Change a series' dates or close it on its own page.</p><div class="wrap"><table><tr><th>Series</th><th>Season</th><th>Now</th></tr>${open.map(r => `<tr><td><a href="${BASE}/${esc(r.sr.slug)}/signups">${esc(r.sr.short_name)}</a></td><td>${esc(r.round.name)}</td><td style="white-space:normal">${windowLine(r.round, r.state)}</td></tr>`).join("")}</table></div>`;
  return page("Open signups for every series", body, { user });
}

function signupsAdminPage(sr, user, { round, list = [], held = null, flags = null, msg = "", upcoming = null, away = [], freed = [] } = {}) {
  const S = `${BASE}/${esc(sr.slug)}`, state = roundState(round), hid = (a, id) => `<input type="hidden" name="action" value="${a}">${id ? `<input type="hidden" name="id" value="${id}">` : ""}`;
  let body = seriesTabs(sr, "director", [], null, user) + SIGNUP_CSS + `<p class="crumb"><a href="${S}/director">Director</a> › Signups and car numbers</p>`;
  if (msg) body += `<div class="msg ${/^(Saved|Opened|Closed|Reopened|Approved|Declined|Released|Changed|Added|Given|Taken)/.test(msg) ? "ok" : "bad"}" id="top">${esc(msg)}</div>`;
  const k = round && state !== "closed" ? etParts(round.keep_at) : { date: "", time: "12:00" }, o = round && state !== "closed" ? etParts(round.open_at) : { date: "", time: "12:00" };
  body += `<h2>${!round ? "Open signups" : state === "closed" ? "Open signups for a new season" : esc(round.name)}</h2>`;
  if (user.admin && (!round || state === "closed")) body += `<p class="tag">Admins: <a href="${BASE}/signup/all">open signups for every series at once</a>.</p>`;
  if (round) body += `<p class="tag">${state === "closed" ? `${esc(round.name)}: signups are closed.` : windowLine(round, state)} ${state === "closed"
    ? `<form method="post" style="display:inline">${hid("reopen")}<button class="link">Reopen them</button></form>`
    : `<form method="post" style="display:inline" onsubmit="return confirm('Close signups? Drivers can\\'t sign up or change after this. You still can.')">${hid("close")}<button class="link">Close signups</button></form>`}</p>`;
  body += `<form method="post">${hid("round")}<label for="rn">Season name</label><input type="text" id="rn" name="name" maxlength="60" required placeholder="2027 Season 1" value="${round && state !== "closed" ? esc(round.name) : upcoming ? esc(upcoming.name) : ""}">
    <div class="grid"><label>Keep-your-number week starts (Eastern)<br><input type="date" name="keep_date" required value="${k.date}"> <input type="time" name="keep_time" value="${k.time}" style="width:120px"><span class="tag tzline" id="tz-keep" style="display:block;white-space:normal"></span></label>
    <label>Opens to everyone (Eastern)<br><input type="date" name="open_date" required value="${o.date}"> <input type="time" name="open_time" value="${o.time}" style="width:120px"><span class="tag tzline" id="tz-open" style="display:block;white-space:normal"></span></label></div>
    <p class="tag">Times are Eastern, whatever time zone you're in: the line under each box says what it is in your own time and how far away it is. In the first window, drivers who raced last season can keep their number and nobody else can take it. After that, every number not kept is first come, first served. Every signup waits for your approval.</p>
    <p><button class="btn">${round && state !== "closed" ? "Save" : "Open signups"}</button></p></form>${ROUND_TIMES_JS}`;
  const sq = seriesQuestion(sr);
  const questionForm = `<h2 id="question">A question for drivers signing up</h2><p class="tag" style="white-space:normal">One extra question on this series' signup, with a list of answers to pick from: for example the class and car in a multi-class series. Leave the question empty to ask nothing. ${sq ? `Asked now: <b>${esc(sq.question)}</b> (${sq.options.length} answers).` : "Nothing is asked now."}</p>
    <form method="post" action="#question">${hid("question")}<label for="qq">Question</label><input type="text" id="qq" name="question" maxlength="120" value="${esc(sr.question || "")}" placeholder="Which class and car will you race?" style="max-width:520px">
    <label for="qo">Answers, one per line</label><textarea id="qo" name="options" rows="6" style="max-width:520px">${esc(sr.question_options || "")}</textarea><p><button class="btn ghost">Save question</button></p></form>`;
  if (!round) return page(`${sr.short_name} signups`, body + questionForm, { user });
  if (!sr.driver_role) body += `<p class="tag" style="white-space:normal"><b>No Discord role is set for ${esc(sr.short_name)}'s drivers,</b> so approving a signup gives no role. An Admin can set it on <a href="${S}/edit">Edit series</a>.</p>`;
  if (sr.needs_pitcrew) body += `<p class="tag" style="white-space:normal"><b>This series needs Pit Crew membership.</b> A driver without the Pit Crew role in Discord can't sign themself up. Signing a driver up yourself, below, skips that check.</p>`;
  const racing = x => `${COMMIT[x.commitment] || ""}${x.answer ? `${x.commitment ? " · " : ""}${esc(x.answer)}` : ""}`;

  if (flags) body += `<h2 id="flags">Car numbers in the last race</h2><p class="tag"><a href="${BASE}/results/${flags.event.subsession_id}">${day(flags.event.start_time)} · ${esc(flags.event.track)}</a>. Nothing is blocked: this is for you to follow up.</p><ul class="todo">
    ${flags.different.map(x => `<li><b>${esc(x.name)}</b> ran #${esc(x.ran)}, signed up as #${esc(x.signed)}.</li>`).join("")}
    ${flags.unsigned.map(x => `<li><b>${esc(x.name)}</b> raced${x.ran ? ` as #${esc(x.ran)}` : ""} ${x.waiting ? "with a signup still waiting for approval" : "without signing up"}.</li>`).join("")}</ul>`;

  const waiting = list.filter(x => x.status === "pending"), active = activeOf(list);
  body += `<h2>Waiting for you (${waiting.length})</h2>`;
  body += waiting.length ? `<div class="wrap"><table><tr><th class="n">#</th><th>Driver</th><th>Racing</th><th>Signed up</th><th></th></tr>${waiting.map(x => `<tr><td class="n"><b>${esc(x.number)}</b></td>
    <td>${driverLink(x.cust_id, x.name)}${x.kept ? ` <span class="tag">kept from last season</span>` : ""}</td><td style="white-space:normal">${racing(x)}</td><td>${when(x.created_at)}</td>
    <td style="white-space:normal"><form method="post" style="display:inline">${hid("approve", x.id)}<button class="btn">Approve</button></form>
      <form method="post" style="display:inline-flex;gap:6px;margin-left:10px">${hid("decline", x.id)}<input type="text" name="reason" maxlength="200" placeholder="Reason (the driver sees it)" required style="width:220px"><button class="link">Decline</button></form></td></tr>`).join("")}</table></div>`
    : `<p class="hint">No signups waiting.</p>`;

  body += `<h2>Entry list (${active.length})</h2><p class="tag"><a href="${S}/signups.csv">Download as CSV</a> to enter the numbers in the iRacing league: the site can't set them there. A number is only freed when you decline or release it.</p>`;
  if (active.length) body += `<div class="wrap"><table><tr><th class="n">#</th><th>Driver</th><th class="n">iRacing ID</th><th>Racing</th><th>Signup</th><th>Discord role</th><th>Change number</th><th></th></tr>${active.map(x => `<tr><td class="n"><b>${esc(x.number)}</b></td>
    <td>${driverLink(x.cust_id, x.name)}</td><td class="n tag">${x.cust_id}</td><td style="white-space:normal">${racing(x)}</td><td>${x.status === "approved" ? `<span class="pill ok">Approved</span>` : `<span class="pill wait">Waiting</span>`}</td>
    <td style="white-space:normal">${roleLine(x, "")}${x.role_want && !x.role_ok ? `<form method="post" style="display:inline">${hid("role", x.id)} <button class="link">Try again</button></form>` : ""}</td>
    <td><form method="post" style="display:inline-flex;gap:6px">${hid("number", x.id)}<input type="text" name="number" inputmode="numeric" maxlength="4" required style="width:70px"><button class="link">Change</button></form></td>
    <td><form method="post" onsubmit="return confirm('Release #${esc(x.number)}? ${esc(String(x.name).replace(/['"\\]/g, ""))} comes off the entry list and the number is free.')">${hid("release", x.id)}<button class="link">Release</button></form></td></tr>`).join("")}</table></div>`;
  // Held numbers, one to a box (Dec 21, 2026: as one run-on line with a Release link after each name it was hard to
  // read, and the link looked like the text around it).
  const holdBox = (act, x, who, label, ask, cls = "") => `<div class="hold${cls}"><span class="hn">#${esc(x.number)}</span><span class="hw" title="${esc(who)}">${esc(who)}</span>
    <form method="post" action="#holds" onsubmit="return confirm('${ask}')">${hid(act)}<input type="hidden" name="number" value="${esc(x.number)}"><button class="hbtn" aria-label="${label} number ${esc(x.number)}">${label}</button></form></div>`;
  if ((held && held.length) || freed.length) body += `<h2 id="holds">Held numbers</h2>`;
  if (held && held.length) body += `<p class="tag" style="white-space:normal"><b>${held.length} number${held.length === 1 ? " is" : "s are"} held for last season's drivers until ${when(round.open_at)}.</b> Each is held for whoever ran it in the most races last season, under the name from their latest race. If one is held for the wrong driver, release it, then sign the right driver up with it below.</p>
    <div class="holds">${held.map(x => holdBox("hold_release", x, x.name, "Release", `Release #${esc(x.number)}? It is no longer held for anyone this season. You can give it to a driver now, and anyone can pick it once signups open to everyone.`)).join("")}</div>`;
  if (freed.length) body += `<p class="tag" style="white-space:normal"><b>Released, not held this season</b> (who each was held for):</p>
    <div class="holds">${freed.map(x => holdBox("hold_restore", x, x.name, "Put back", `Hold #${esc(x.number)} again?`, " freed")).join("")}</div>`;

  body += `<h2>Sign a driver up yourself</h2><form method="post">${hid("add")}<div class="grid"><label>iRacing ID<br><input type="number" name="cust" required min="1"></label>
    <label>Car number<br><input type="text" name="number" inputmode="numeric" maxlength="4" required style="width:90px"></label>
    <label>Racing<br><select name="commitment">${Object.keys(COMMIT).map(k => `<option value="${k}">${COMMIT[k]}</option>`).join("")}</select></label>${sq ? `<label>${esc(sq.question)}<br><select name="answer"><option value="">Not said</option>${sq.options.map(o => `<option>${esc(o)}</option>`).join("")}</select></label>` : ""}</div>
    <label for="an">Name</label><input type="text" id="an" name="name" maxlength="80">
    <p class="tag">Approved straight away, and they get the series' Discord role. Leave the name empty for a driver the site already knows. If they're already signed up, this changes their number.</p><p><button class="btn">Sign up</button></p></form>`;
  // last season's drivers who haven't signed up again: they keep the series' Discord role until the director clears it
  if (away.length) {
    const can = away.filter(x => x.discord_id && !(x.cleared_at && x.ok));
    body += `<h2 id="away">Raced last season, not signed up (${away.length})</h2><p class="tag" style="white-space:normal">Drivers keep the ${esc(sr.short_name)} role in Discord between seasons. Once the new season is under way, this is where you take it off the ones who didn't come back. Nothing here happens by itself, and a driver who signs up later gets the role again when you approve them.${sr.driver_role ? "" : " <b>No Discord role is set for this series, so there's nothing to take off.</b>"}</p>
      <div class="wrap"><table><tr><th>Driver</th><th class="n">Races last season</th><th>${esc(sr.short_name)} role in Discord</th></tr>${away.map(x => `<tr><td>${driverLink(x.cust_id, x.name)}</td><td class="n">${x.races}</td>
        <td style="white-space:normal">${!sr.driver_role ? "" : x.cleared_at && x.ok ? `<span class="st">Taken off</span> ${day(x.cleared_at)}` : !x.discord_id ? `<span class="tag">Never signed in to GLR HUB: take it off in Discord</span>`
          : `${x.cleared_at ? `<span class="st bad">Not taken off</span> ${esc(x.error)} ` : ""}<form method="post" action="#away" style="display:inline">${hid("clear")}<input type="hidden" name="cust" value="${x.cust_id}"><button class="link">Take the role off</button></form>`}</td></tr>`).join("")}</table></div>
      ${sr.driver_role && can.length > 1 ? `<form method="post" action="#away" onsubmit="return confirm('Take the ${esc(sr.short_name).replace(/'/g, "\\'")} role off all ${can.length} drivers in Discord?')">${hid("clear_all")}<p><button class="btn ghost">Take the role off all ${can.length}</button></p></form>` : ""}`;
  }
  const gone = list.filter(x => x.status === "declined" || x.status === "released" || x.status === "withdrawn").sort((a, b) => b.id - a.id).slice(0, 30);
  if (gone.length) body += `<h2>No longer signed up</h2><div class="wrap"><table><tr><th class="n">#</th><th>Driver</th><th>What happened</th></tr>${gone.map(x => `<tr><td class="n">${esc(x.number)}</td><td>${esc(x.name)}</td>
    <td style="white-space:normal">${x.status === "declined" ? `Declined by ${esc(whoName(x.decided_by))}: ${esc(x.note)}` : x.status === "released" ? `Released by ${esc(whoName(x.decided_by))}` : "Withdrawn by the driver"} · ${day(x.decided_at)}</td></tr>`).join("")}</table></div>`;
  return page(`${sr.short_name} signups`, body + questionForm, { user });
}

// the routes for /signup and /<series>/signups[.csv]; null when the path is something else
// signups whose season is over close by themselves (signups.js); History says so
async function autoCloseSignups(db) {
  for (const r of await closeFinishedRounds(db)) await logChange(db, { by: "site", seriesId: r.series_id, kind: "signup", summary: `Signups closed by themselves for ${r.name}: the season's last scheduled race is official` });
}
// what happened to the Discord role, as a sentence for the director, and into History
async function roleReport(db, by, sr, s, rr) {
  if (!rr || rr.none) return "";
  const give = rr.want === "give";
  await logChange(db, { by, seriesId: sr.id, kind: "signup", summary: rr.ok ? `Discord role ${give ? "given to" : "taken off"} ${s.name} (${sr.short_name})` : `Couldn't ${give ? "give" : "take off"} ${s.name}'s Discord role (${sr.short_name}): ${rr.error}` });
  return rr.ok ? (give ? ` They have the ${sr.short_name} role in Discord.` : ` The ${sr.short_name} role was taken off in Discord.`)
    : ` The Discord role wasn't ${give ? "given" : "taken off"}: ${rr.error}${rr.retry ? " The site will keep trying." : ""}`;
}

async function signupRoutes(request, env, db, url, path, user) {
  let m;
  if (path === `${BASE}/signup`) {
    await autoCloseSignups(db);
    const pit = await getSetting(db, "pitcrew_role") || "";
    // once registration is open, a driver registers before signing up for a series
    const mustRegister = !!user && await getSetting(db, "registration_open") === "1" && !await getRegistration(db, user.id);
    const rounds = (await liveRounds(db)).filter(r => shown({ hidden: r.hidden, id: r.series_id }, user)), msgs = [], vals = new Map();
    let same = "";
    if (request.method === "POST") {
      if (!user) return Response.redirect(`${url.origin}${BASE}/login?back=${BASE}/signup`, 302);
      if (!sameOrigin(request, url)) return notFound("Sign up from the Sign up page.", user);
      const f = await request.formData(), by = `discord:${user.id}:${user.name}`, wd = Number(f.get("withdraw")) || 0;
      if (f.get("action") === "newdriver" && !user.cust) {
        try {
          const d = await newDriver(db, f.get("cust"), f.get("name"));
          if (d.existed) msgs.push({ text: "That iRacing ID is already on GLR HUB. Use \"pick yourself from the list\" instead." });
          else {
            const r = await linkDriver(db, user.id, user.name, d.cust);
            if (r.claim) msgs.push({ text: "That iRacing ID is linked to another account. An Admin has to sort that out." });
            else { user.cust = d.cust; user.driverName = d.name; user.noDriver = false;
              await logChange(db, { by, kind: "account", summary: `${user.name} joined as a new driver: ${d.name} (${d.cust})` });
              msgs.push({ ok: true, text: `Welcome, ${d.name}. Now pick your series and numbers.` }); }
          }
        } catch (e) { msgs.push({ text: e.message }); }
      } else if (mustRegister) msgs.push({ text: "Register first: it's one page, once." });
      else if (!user.cust) msgs.push({ text: "First tell the site which driver you are." });
      else if (wd) {
        const r = rounds.find(x => x.id === wd);
        try { if (!r) throw new Error("Signups aren't open for that series."); const s = await withdraw(db, r, user.cust); msgs.push({ ok: true, text: `${r.short_name}: your signup for #${s.number} is withdrawn.` }); }
        catch (e) { msgs.push({ text: e.message }); }
      } else {
        same = String(f.get("same") || "").trim();
        const h = new Map();
        for (const r of rounds) {
          if (!f.get(`s_${r.id}`)) continue;
          const state = roundState(r);
          let num = String(f.get(`n_${r.id}`) || "").trim() || same;
          const com = String(f.get(`c_${r.id}`) || ""), ans = String(f.get(`a_${r.id}`) || ""), q = seriesQuestion(r);
          try {
            if (r.needs_pitcrew && pit && !(user.roles || []).includes(pit)) throw new Error("this series needs an active Pit Crew membership, and you don't have the Pit Crew role in Discord. Join or renew at goatlockerracing.org/pit-crew. If you just did, sign out and in again so the site sees it.");
            if (!COMMIT[com]) throw new Error("say whether you'll race full time or part time.");
            if (q && !q.options.includes(ans)) throw new Error(`answer the question: ${q.question}`);
            if (state === "keep") { if (!h.has(r.id)) h.set(r.id, await holds(db, r)); const mine = h.get(r.id).byCust.get(user.cust); num = mine && mine.mine ? mine.number : ""; }
            if (!num) throw new Error("pick a number.");
            const res = await signUp(db, r, { cust: user.cust, discordId: user.id, name: user.driverName || user.name, number: num, by, commitment: com, answer: q ? ans : "" });
            msgs.push({ ok: true, text: `${r.short_name}: #${res.number} is ${res.changed ? "your number now" : "yours"}${res.status === "approved" ? "." : ", waiting for the Series Director's approval."}` });
          } catch (e) { msgs.push({ text: `${r.short_name}: ${e.message}` }); vals.set(r.id, { num: String(f.get(`n_${r.id}`) || "").trim(), com, ans }); }
        }
        if (!msgs.length) msgs.push({ text: "Tick the series you want to sign up for." });
      }
    }
    const cards = [];
    for (const r of rounds) {
      const state = roundState(r), list = await listSignups(db, r.id);
      const hold = user && user.cust && state === "keep" ? (await holds(db, r)).byCust.get(user.cust) || null : null;
      cards.push({ round: r, state, list, hold, mine: user && user.cust ? mineIn(list, user.cust) : null, ticked: vals.has(r.id), value: (vals.get(r.id) || {}).num || "", com: (vals.get(r.id) || {}).com || "", ans: (vals.get(r.id) || {}).ans || "" });
    }
    return signupPage(user, cards, { msgs, same, pit, mustRegister });
  }
  // Open signups for every series at once (Admins; Dec 20, 2026). Until then each series was opened on its own
  // Director tab, ten times over at the start of a season. Each ticked series is opened exactly as its own form would:
  // same two times for all, its own season name. A series with signups already open is never touched here.
  if (path === `${BASE}/signup/all`) {
    if (!user) return Response.redirect(`${url.origin}${BASE}/login?back=${BASE}/signup/all`, 302);
    if (!user.admin) return notFound("Only Admins can open signups for every series at once. Series Directors open their own on the Director tab.", user);
    await autoCloseSignups(db);
    const load = async () => { const out = [];
      for (const sr of (await listSeries(db)).filter(x => !x.past)) { const round = await currentRound(db, sr.id); out.push({ sr, round, state: roundState(round), up: await upcomingSeason(db, sr.id) }); }
      return out; };
    let rows = await load(), msg = "", v = null;
    if (request.method === "POST") {
      if (!sameOrigin(request, url)) return notFound("Open signups from this page.", user);
      const f = await request.formData(), by = `discord:${user.id}:${user.name}`, done = [];
      v = { keep_date: f.get("keep_date") || "", keep_time: f.get("keep_time") || "", open_date: f.get("open_date") || "", open_time: f.get("open_time") || "", names: new Map(), ticked: new Set() };
      for (const r of rows) { v.names.set(r.sr.id, String(f.get(`n_${r.sr.id}`) || "").trim()); if (f.get(`s_${r.sr.id}`)) v.ticked.add(r.sr.id); }
      const want = rows.filter(r => v.ticked.has(r.sr.id) && !["soon", "keep", "open"].includes(r.state)), noName = want.filter(r => !v.names.get(r.sr.id));
      if (!want.length) msg = "Tick at least one series.";
      else if (noName.length) msg = `Name the season for ${noName.map(r => r.sr.short_name).join(", ")}, like 2027 Season 1. Nothing was opened.`;
      else {
        let stopped = "";
        for (const r of want) {
          try {
            const sv = await saveRound(db, r.sr.id, { name: v.names.get(r.sr.id), keepDate: v.keep_date, keepTime: v.keep_time, openDate: v.open_date, openTime: v.open_time }, by);
            await setUpcomingSeason(db, r.sr.id, sv.name).catch(() => {});          // signups are for the upcoming season: the two share one name
            await logChange(db, { by, seriesId: r.sr.id, kind: "signup", summary: `Signups opened for ${sv.name}: keep-your-number from ${day(sv.keep)}, open to everyone from ${day(sv.open)} (opened for several series at once)` });
            done.push({ name: r.sr.short_name, sv });
          } catch (e) { stopped = `${done.length ? " Stopped at " : ""}${r.sr.short_name}: ${e.message}`; break; }
        }
        if (done.length) {
          const sv = done[0].sv, nowAt = Date.now();
          msg = `Opened signups for ${done.length} series: ${done.map(d => d.name).join(", ")}.` + (Date.parse(sv.open) <= nowAt ? " They are open to everyone now: the open-to-everyone time has already passed (times are Eastern)."
            : Date.parse(sv.keep) <= nowAt ? ` Keep-your-number week is on; they open to everyone ${day(sv.open)}.` : ` Nobody can sign up until ${day(sv.keep)}.`) + (stopped ? ` ${stopped}` : "");
          if (!stopped) v = null;
        } else msg = stopped || "Nothing was opened.";
        rows = await load();
      }
    }
    return signupsAllPage(user, rows, msg, v);
  }
  if ((m = path.match(/^\/([a-z0-9-]+)\/signups(\.csv)?$/))) {
    let sr = await getSeries(db, m[1]);
    if (!sr) return null;
    if (!user) return Response.redirect(`${url.origin}${BASE}/login?back=${BASE}/${sr.slug}/signups`, 302);
    if (!canEdit(user, sr)) return notFound("Only this series' Series Directors and Admins manage its signups. The entry list is on the Drivers tab.", user);
    await autoCloseSignups(db);
    let round = await currentRound(db, sr.id), msg = "";
    if (m[2]) return new Response(entryCsv(round ? await listSignups(db, round.id) : []), { headers: {
      "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="${sr.slug}-entry-list.csv"`, "cache-control": "no-store" } });
    if (request.method === "POST") {
      if (!sameOrigin(request, url)) return notFound("You can't change this series.", user);
      const f = await request.formData(), a = f.get("action"), id = Number(f.get("id")) || 0, by = `discord:${user.id}:${user.name}`;
      const log = summary => logChange(db, { by, seriesId: sr.id, kind: "signup", summary });
      try {
        if (a === "round") {
          if (sr.past) throw new Error(`${sr.short_name} is a past series: it doesn't take signups.`);
          const r = await saveRound(db, sr.id, { name: f.get("name"), keepDate: f.get("keep_date"), keepTime: f.get("keep_time"), openDate: f.get("open_date"), openTime: f.get("open_time") }, by);
          // signups are for the upcoming season: opening them adds it if it isn't there, and the two share one name
          const up = await upcomingSeason(db, sr.id);
          if (r.created || (up && round && up.name === round.name)) await setUpcomingSeason(db, sr.id, r.name).catch(() => {});
          await log(`${r.created ? "Signups opened" : "Signup dates changed"} for ${r.name}: keep-your-number from ${day(r.keep)}, open to everyone from ${day(r.open)}`);
          const nowAt = Date.now(), stands = Date.parse(r.open) <= nowAt ? " They are open to everyone now: the open-to-everyone time has already passed (times are Eastern)."
            : Date.parse(r.keep) <= nowAt ? ` Keep-your-number week is on; they open to everyone ${day(r.open)}.` : ` Nobody can sign up until ${day(r.keep)}.`;
          msg = (r.created ? `Opened signups for ${r.name}.` : "Saved.") + stands;
        } else if (a === "question") {
          const q = cleanQuestion(f.get("question"), f.get("options"));
          await setSeriesQuestion(db, sr.id, q);
          await log(q.question ? `Signup question set: ${q.question} (${q.options.length} answers)` : "Signup question removed");
          sr = await getSeries(db, sr.slug);
          msg = q.question ? "Saved the question." : "Saved: no question is asked.";
        } else if (!round) throw new Error("Open signups first.");
        else if (a === "close" || a === "reopen") { await closeRound(db, round.id, a === "close"); await log(`Signups ${a === "close" ? "closed" : "reopened"} for ${round.name}`); msg = a === "close" ? "Closed signups." : "Reopened signups."; }
        else if (a === "approve" || a === "decline") {
          const s = await decide(db, sr.id, id, a === "approve", f.get("reason"), by);
          await log(a === "approve" ? `Signup approved: ${s.name} #${s.number} (${round.name})` : `Signup declined: ${s.name} #${s.number} (${round.name}): ${String(f.get("reason")).trim()}`);
          // the series' Discord role follows the decision: given on approval, taken off on a decline
          await wantRole(db, id, a === "approve" ? "give" : "take");
          msg = (a === "approve" ? `Approved ${s.name}, #${s.number}.` : `Declined ${s.name}. #${s.number} is free.`) + await roleReport(db, by, sr, s, await applySeriesRole(env, db, id, { manual: true }));
        } else if (a === "hold_release") {
          const h = await releaseHold(db, round, f.get("number"), by); await log(`Held number released: #${h.number}, was held for ${h.name} (${round.name})`);
          msg = `Released #${h.number}: it's no longer held for ${h.name}. Sign a driver up with it below, or leave it for when signups open to everyone.`;
        } else if (a === "hold_restore") {
          const h = await restoreHold(db, round, f.get("number")); await log(`Held number put back: #${h.number}, held for ${h.name} again (${round.name})`);
          msg = `Saved: #${h.number} is held again.`;
        } else if (a === "release") {
          const s = await release(db, sr.id, id, by); await log(`Number released: #${s.number}, ${s.name} (${round.name})`);
          await wantRole(db, id, "take");
          msg = `Released #${s.number}. ${s.name} is off the entry list.` + await roleReport(db, by, sr, s, await applySeriesRole(env, db, id, { manual: true }));
        } else if (a === "clear" || a === "clear_all") {
          // last season's drivers who didn't sign up again: take the series' role off, one or all of them
          const who = a === "clear" ? [Number(f.get("cust")) || 0] : (await notBack(db, round)).filter(x => x.discord_id && !(x.cleared_at && x.ok)).map(x => x.cust_id);
          const done = [], failed = [];
          for (const c of who) {
            const r = await clearRole(env, db, sr, round, c, by);
            await log(r.ok ? `Discord role taken off ${r.name} (${sr.short_name}): didn't sign up for ${round.name}` : `Couldn't take off ${r.name}'s Discord role (${sr.short_name}): ${r.error}`);
            (r.ok ? done : failed).push(r);
          }
          msg = a === "clear" ? (done.length ? `Taken off: ${done[0].name} no longer has the ${sr.short_name} role in Discord.` : `The role wasn't taken off ${failed[0].name}: ${failed[0].error}`)
            : `Taken off ${done.length} driver${done.length === 1 ? "" : "s"}.${failed.length ? ` ${failed.length} couldn't be done: ${failed[0].error}` : ""}`;
        } else if (a === "role") {
          const s = (await listSignups(db, round.id)).find(x => x.id === id);
          if (!s || !s.role_want) throw new Error("There's no Discord role waiting for that signup.");
          const rr = await applySeriesRole(env, db, id, { manual: true }), told = await roleReport(db, by, sr, s, rr);
          msg = rr.ok ? (rr.want === "give" ? `Given: ${s.name} has the ${sr.short_name} role in Discord.` : `Taken off: ${s.name} no longer has the ${sr.short_name} role in Discord.`) : told.trim();
        }
        else if (a === "number") { const s = await changeNumber(db, sr.id, id, f.get("number"), by); await log(`Car number changed: ${s.name} #${s.number} → #${s.to} (${round.name})`); msg = `Changed ${s.name} to #${s.to}.`; }
        else if (a === "add") {
          const cust = Number(f.get("cust")) || 0, known = cust ? await getDriver(db, cust) : null, name = String(f.get("name") || "").trim() || (known && known.name) || "";
          if (!cust) throw new Error("Enter the driver's iRacing ID.");
          if (!name) throw new Error("Enter the driver's name: the site doesn't know that iRacing ID yet.");
          const com = COMMIT[String(f.get("commitment") || "")] ? String(f.get("commitment")) : "", sq = seriesQuestion(sr), ans = sq && sq.options.includes(String(f.get("answer") || "")) ? String(f.get("answer")) : "";
          const r = await signUp(db, round, { cust, name, number: f.get("number"), by, director: true, commitment: com, answer: ans });
          await log(`${r.changed ? `Car number changed: ${name} #${r.was} → #${r.number}` : `Driver signed up by a Series Director or Admin: ${name} #${r.number}`} (${round.name})`);
          // approved at once, so the series' Discord role is given now (unless they have it from this signup already)
          const row = (await listSignups(db, round.id)).find(x => x.id === r.id);
          let told = "";
          if (row && !(row.role_want === "give" && row.role_ok)) { await wantRole(db, row.id, "give"); told = await roleReport(db, by, sr, { name }, await applySeriesRole(env, db, row.id, { manual: true })); }
          msg = `Added ${name}, #${r.number}.` + told;
        }
      } catch (e) { msg = e.message; }
      round = await currentRound(db, sr.id);
    }
    const list = round ? await listSignups(db, round.id) : [], state = roundState(round);
    let held = null, freed = [];
    if (round && (state === "soon" || state === "keep")) { const have = new Set(activeOf(list).map(x => x.number)), hs = await holds(db, round);
      held = [...hs.byNumber].filter(([n]) => !have.has(n)).map(([number, x]) => ({ number, name: x.name })).sort((a, b) => Number(a.number) - Number(b.number));
      freed = hs.released.filter(x => !have.has(x.number)).sort((a, b) => Number(a.number) - Number(b.number)); }
    return signupsAdminPage(sr, user, { round, list, held, freed, flags: await raceFlags(db, round), msg, upcoming: await upcomingSeason(db, sr.id), away: round ? await notBack(db, round) : [] });
  }
  return null;
}

// The Help chat (directors and admins): the page, the question endpoint, and the admins' log of questions
async function helpRoute(request, env, db, url, path, user) {
  if (path === `${BASE}/help/log`) {
    if (!user) return Response.redirect(`${url.origin}${BASE}/login?back=${BASE}/help/log`, 302);
    if (!user.overlord) return notFound("Check the link.", user);            // overlord only
    return helpLogPage(user, await listHelp(db));
  }
  if (path === `${BASE}/help`) {
    if (!user) return Response.redirect(`${url.origin}${BASE}/login?back=${BASE}/help`, 302);
    if (!user.help) return notFound(user.official || user.steward ? "The Help chat is switched off right now." : "Help is for Series Directors, Race Control and Admins.", user);
    return helpPage(user, HELP_PER_DAY - await helpToday(db, user.id));
  }
  // POST /api/help {messages: [{role, content}]}: the question is the last user message
  if (request.method !== "POST") return json({ ok: false, error: "Use POST." }, 405);
  if (!sameOrigin(request, url)) return json({ ok: false, error: "Ask from the Help page." }, 403);
  if (!user) return json({ ok: false, error: "Sign in again." }, 401);
  if (!user.help) return json({ ok: false, error: user.official || user.steward ? "The Help chat is switched off right now." : "Help is for Series Directors, Race Control and Admins." }, 403);
  let body = null;
  try { body = await request.json(); } catch (e) { /* handled below */ }
  const turns = cleanTurns(body && body.messages);
  if (!turns) return json({ ok: false, error: "Type a question first." }, 400);
  const used = await helpToday(db, user.id);
  if (used >= HELP_PER_DAY) return json({ ok: false, error: `That's today's ${HELP_PER_DAY} questions. Ask again tomorrow, or ask an Admin in the GLR Discord.`, left: 0 }, 429);
  const names = user.admin ? [] : (await listSeries(db)).filter(x => (user.directs || []).includes(x.id)).map(x => x.name);
  const question = turns[turns.length - 1].content;
  let answer;
  try { answer = await askClaude(env, systemPrompt(user, names), turns); }
  catch (e) { await logHelp(db, { id: user.id, name: user.name, question, answer: "(no answer: " + e.message + ")" }); return json({ ok: false, error: e.message, left: HELP_PER_DAY - used - 1 }, 502); }
  await logHelp(db, { id: user.id, name: user.name, question, answer });
  return json({ ok: true, answer, left: HELP_PER_DAY - used - 1 });
}

function helpPage(user, left) {
  const body = `<h1>Ask AI Eddie</h1><p class="sub">Ask how to do something on GLR HUB, like "How do I make a race official?" or "Why are my standings wrong?". The helper knows the site's guides. It can't see your series' data or change anything, and it can be wrong: if something doesn't look right, ask an Admin in the GLR Discord.</p>
  <div id="chat" class="help" aria-live="polite"></div>
  <form id="ask" class="helpask"><textarea id="q" rows="3" maxlength="2000" placeholder="Type your question" required></textarea>
  <p><button class="btn" id="go">Ask</button> <button type="button" class="link" id="clear">Start over</button> <span class="tag" id="left">${left > 0 ? `${left} questions left today` : "No questions left today"}</span>${user.overlord ? ` · <a href="${BASE}/help/log">What people asked</a>` : ""}</p></form>
  <style>.help{display:flex;flex-direction:column;gap:10px;margin:14px 0}.help .m{padding:10px 14px;border-radius:8px;border:1px solid var(--line);background:var(--card);white-space:normal;line-height:1.45}
  .help .u{align-self:flex-end;max-width:85%;background:transparent}.help .a{max-width:95%}.help .e{border-color:#d33}.helpask textarea{max-width:900px}</style>
  <script>${HELP_JS}</script>`;
  return page("Help", body, { user });
}

function helpLogPage(user, rows) {
  const body = `<h1>What people asked the helper</h1><p class="sub">The latest ${rows.length} questions to the Help chat, newest first. Questions that come up often are a sign a page or guide needs to be clearer. Only Admins see this.</p>
  ${rows.length ? `<table><tr><th>When</th><th>Who</th><th>Question</th><th>Answer</th></tr>${rows.map(r => `<tr class="r"><td>${day(r.at)}</td><td>${esc(r.name || r.discord_id)}</td>
    <td style="white-space:pre-wrap;min-width:220px">${esc(r.question)}</td><td style="white-space:pre-wrap;min-width:320px;font-size:14px">${esc(r.answer || "")}</td></tr>`).join("")}</table>` : `<p class="hint">Nobody has asked anything yet.</p>`}`;
  return page("Help questions", body, { user });
}

const site = {
  async scheduled(event, env, ctx) {
    ctx.waitUntil(processQueue(env.DB, 15, env));       // retry Discord posts that are waiting
    ctx.waitUntil(retryPendingRoles(env, env.DB).catch(e => console.error(e)));       // and registered drivers still waiting for their Discord role
    ctx.waitUntil(retrySeriesRoles(env, env.DB).catch(e => console.error(e)));        // and series roles still waiting on Discord
    ctx.waitUntil(autoCloseSignups(env.DB).catch(e => console.error(e)));             // and signups whose season is over
  },

  async fetch(request, env, ctx) {
    const u = new URL(request.url);
    if (u.hostname === OLD_HOST) {
      if (u.pathname !== OLD_BASE && !u.pathname.startsWith(OLD_BASE + "/")) return new Response("Not found", { status: 404 });
      const rest = u.pathname.slice(OLD_BASE.length) || "/";
      // overlays and race control already out there send to vspeedlivetiming.app/glr/api/...: a program can't follow a
      // forward with what it sent, so these are answered here, as if they came to glrhub.app
      if (rest.startsWith("/api/")) {
        request = new Request(SITE + rest + u.search, request);
        return applyTheme(await site.route(request, env, ctx), env.DB, new URL(request.url), request);
      }
      return Response.redirect(SITE + rest + u.search, 301);     // pages, widgets, sign-in: the same page on glrhub.app
    }
    return applyTheme(await site.route(request, env, ctx), env.DB, new URL(request.url), request);
  },

  async route(request, env, ctx) {
    const url = new URL(request.url);
    const kick = () => { if (ctx) ctx.waitUntil(processQueue(env.DB, 15, env).catch(e => console.error(e))); };
    const path = url.pathname.replace(/\/+$/, "") || "/";
    const db = env.DB;
    try {
      if (path === `${BASE}/health`) {
        let state = "not connected";
        try { state = (await db.prepare("SELECT 1 AS ok").first()).ok === 1 ? "connected" : "unexpected answer"; } catch (e) { state = "error: " + e.message; }
        return json({ ok: state === "connected", db: state });
      }
      let m;
      if (path === `${BASE}/login`) {
        if (!configured(env)) return page("Sign in", `<h1>Sign in</h1><p class="sub">Discord sign-in isn't set up yet.</p>`);
        return login(env, url, url.searchParams.get("back") || "/");
      }
      if (path === `${BASE}/auth/callback`) {
        if (!configured(env)) return notFound("Discord sign-in isn't set up yet.");
        const r = await callback(request, env, url);
        return r.response || page("Sign in", `<h1>Couldn't sign you in</h1><p class="sub">${r.name ? `Signed in to Discord as ${esc(r.name)}. ` : ""}${esc(r.error)}</p>
          <p><a href="${BASE}/login">Try again</a></p>`, { status: 403 });
      }
      if (path === `${BASE}/logout` && request.method === "POST" && sameOrigin(request, url)) return logout(request, env);
      let user = await currentUser(request, env);
      // "Sign up" in the header while any series is taking season signups (pages only, not the API or widgets)
      NAV.signup = !/\/(api|widget)\//.test(path) && (await liveRounds(db)).some(r => shown({ hidden: r.hidden, id: r.series_id }, user));
      // Register in the menu: while registration is open, for someone signed in who hasn't registered yet
      // (a visitor has one link, "Sign in / Register": signing in the first time leads to the Register page. Eddie, Dec 19, 2026)
      NAV.regOpen = !/\/(api|widget)\//.test(path) && await getSetting(db, "registration_open") === "1";
      NAV.register = NAV.regOpen && !!user && !await getRegistration(db, user.id);
      const hiddenIds = path === `${BASE}/api/schedule` ? new Set((await listSeries(db)).filter(x => x.hidden).map(x => x.id)) : new Set();
      // the Help chat: directors, race control and admins, once the API key is in Cloudflare and an admin hasn't switched it off
      if (user && (user.official || user.steward) && env.ANTHROPIC_API_KEY && await getSetting(db, "help_off") !== "1") user.help = true;
      if (path === `${BASE}/help` || path === `${BASE}/api/help` || path === `${BASE}/help/log`) {
        const r = await helpRoute(request, env, db, url, path, user);
        if (r) return r;
      }
      if (path === `${BASE}/signup` || path === `${BASE}/signup/all` || /\/signups(\.csv)?$/.test(path)) {
        const r = await signupRoutes(request, env, db, url, path, user);
        if (r) return r;
      }
      if (path === `${BASE}/upload`) return !user ? Response.redirect(`${url.origin}${BASE}/login?back=${BASE}/upload`, 302) : user.official ? uploadPage(user) : notFound("Only Series Directors and Admins can upload results.", user);
      if (path === `${BASE}/api/upload`) {
        if (request.method !== "POST") return json({ ok: false, error: "Use POST." }, 405);
        if (!user) return json({ ok: false, error: "Sign in as a Series Director or Admin first." }, 401);
        if (!user.official) return json({ ok: false, error: "Only Series Directors and Admins can upload results." }, 403);
        if (!sameOrigin(request, url)) return json({ ok: false, error: "Upload from the site's upload page." }, 403);
        const res = await upload(request, env, user);
        kick();
        return res;
      }
      if (path === `${BASE}/api/import`) {
        const cors = { "access-control-allow-origin": "https://members-ng.iracing.com", "access-control-allow-headers": "authorization, content-type",
          "access-control-allow-methods": "POST, OPTIONS", "access-control-max-age": "600", vary: "origin" };
        const cj = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { "content-type": "application/json", "cache-control": "no-store", ...cors } });
        if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
        if (request.method !== "POST") return cj({ ok: false, error: "Use POST." }, 405);
        const key = await checkKey(db, bearer(request), "import");
        if (!key) return cj({ ok: false, error: "That isn't a working import key." }, 401);
        let ev;
        try { ev = await placeEvent(db, parseExport(await request.text(), "")); } catch (e) { return cj({ ok: false, error: e.message }, 400); }
        const had = await getEvent(db, ev.subsessionId || 0);
        try {
          const by = `import:${key.id}:${key.name}`, r = await importEvent(db, ev, by);
          await logChange(db, { by, seriesId: ev.league.id, sub: r.subsessionId, kind: "upload", summary: `Results imported from iRacing: ${ev.track}${had ? " (replaced the earlier copy)" : ""}${seasonNote(r, ev)}` });
          return cj({ ok: true, subsessionId: r.subsessionId, track: ev.track, drivers: r.results, replaced: !!had });
        } catch (e) { return cj({ ok: false, error: e.message }, 400); }
      }
      // the broadcast overlay reads race control's calls for the race it's showing (for the penalty box). Same as race
      // control's GET, without the stewards' names.
      if ((m = path.match(/^\/api\/overlay\/calls\/(\d+)$/))) {
        const who = await overlayCaller(request, env, db, false);
        if (who.error) return json({ ok: false, error: who.error, ...(who.blocked ? { blocked: true } : {}) }, who.status);
        const calls = (await raceCalls(db, Number(m[1]))).map(({ madeBy, withdrawnBy, ...c }) => c);
        return json({ ok: true, subsessionId: Number(m[1]), calls });
      }
      // POST /api/overlay/announcer {"show": "<the overlay's current show, or empty>"}: this producer's announcer show and
      // producer code for the relay (Nov 2026). Only a producer's own overlay sign-in; the code is a key: it goes to that
      // producer only, and is never logged or shown on a page.
      if (path === `${BASE}/api/overlay/announcer`) {
        if (request.method !== "POST") return json({ ok: false, error: "Use POST." }, 405);
        const who = await overlayCaller(request, env, db, false);
        if (who.error) return json({ ok: false, error: who.error, ...(who.blocked ? { blocked: true } : {}) }, who.status);
        if (who.key.via !== "ov") return json({ ok: false, error: "Sign the overlay in with Discord (Setup tab) to get an announcer link. Overlay keys and race control can't." }, 403);
        if (!env.CHANNEL_SECRET) return json({ ok: false, error: "The announcer relay isn't set up on GLR HUB yet" }, 503);
        let body = {};
        try { body = await request.json(); } catch (e) { /* no body: make a show from their name */ }
        const u = who.key.user;
        const show = await announcerShow(db, u.id, String((body && body.show) || "").trim().toLowerCase(), u.name);
        return json({ ok: true, show, code: `https://vspeedlivetiming.app/k/${show}.${await relaySignature(env.CHANNEL_SECRET, show)}` });
      }
      if (path === `${BASE}/api/overlay/check` || path === `${BASE}/api/overlay/results`) {
        const check = path.endsWith("/check");
        // the start-up check reads the producer's roles from Discord now; overlay keys are counted as before
        const who = await overlayCaller(request, env, db, true, check);
        if (who.error) return json({ ok: false, error: who.error, ...(who.blocked ? { blocked: true } : {}) }, who.status);
        const key = who.key;
        // perms: what this sign-in may do (a Discord sign-in only; an overlay key answers as before and can't open the overlay)
        if (check) return json({ ok: true, name: key.name, ...(key.user ? { user: { id: key.user.id, name: key.user.name } } : {}), ...(key.via === "ov" ? { perms: key.user.perms } : {}) });
        if (request.method !== "POST") return json({ ok: false, error: "Use POST." }, 405);
        let ev;
        try { ev = parseOverlay(await request.json()); } catch (e) { return json({ ok: false, error: e.message }, 400); }
        if (key.via === "rc" && !canSteward(key.user, await seriesById(db, ev.league.id)))
          return json({ ok: false, error: "You're not a steward for this series." }, 403);
        const r = await importOverlay(db, ev, key.user ? `discord:${key.user.id}:${key.user.name}` : `overlay:${key.id}:${key.name}`);
        if (r.ok && !r.skipped) await logChange(db, { by: key.user ? `discord:${key.user.id}:${key.user.name}` : `overlay:${key.id}:${key.name}`, seriesId: ev.league.id, sub: ev.subsessionId, kind: "overlay",
          summary: `Provisional results from the overlay: ${ev.track}${r.replaced ? " (updated)" : ""}` });
        return json(r, r.status || 200);
      }
      // a program signing in (race control: /api/rc/..., the overlay: /api/overlay/...): a code, Allow, a token
      if ((m = path.match(/^\/api\/(rc|overlay)\/link(\/poll)?$/)) && request.method === "POST") {
        const kind = m[1] === "rc" ? "rc" : "ov";
        let body = {};
        try { body = (await request.json()) || {}; } catch (e) { /* no body is fine */ }
        return json({ ok: true, ...(m[2] ? await linkPoll(env, body.poll || "", kind) : await linkStart(env, url, body.pc || "", kind)) });
      }
      if (path === `${BASE}/api/overlay/signout` && request.method === "POST") return json({ ok: await programSignOut(request, env, "ov") });
      if ((m = path.match(/^\/(rc|overlay)\/link$/))) {
        const kind = m[1] === "rc" ? "rc" : "ov", t = LINK_TEXT[kind];
        const code = String(url.searchParams.get("code") || "").toUpperCase();
        if (!user) return Response.redirect(`${url.origin}${BASE}/login?back=${encodeURIComponent(`${PROGRAMS[kind].page}?code=${code}`)}`, 302);
        const l = await linkFind(env, code);
        if (!l || l.kind !== kind) return linkPage(kind, code, user, { msg: `That code has expired or was already used. Press Sign in in ${t.where} again.` });
        if (kind === "ov" && user.overlayBlock) return linkPage(kind, code, user, { msg: BLOCK_MSG });
        const allowed = kind === "ov" ? user.producer : (await listSeries(db)).some(x => canSteward(user, x));
        if (!allowed) return linkPage(kind, code, user, { msg: kind === "ov"
          ? "The overlay needs the Producer role in the league's Discord. Ask an Admin."
          : "Race control needs the Race Control role, or the Series Director role with a series assigned to you. Ask an Admin." });
        if (request.method === "POST" && sameOrigin(request, url)) {
          const f = await request.formData();
          if (!await linkAllow(request, env, String(f.get("code") || ""), user)) return linkPage(kind, code, user, { msg: `That code has expired. Press Sign in in ${t.where} again.` });
          await logChange(db, { by: `discord:${user.id}:${user.name}`, kind: "key", summary: `${kind === "ov" ? "Broadcast overlay" : "Race control"} signed in on PC ${l.pc || "(unnamed)"}` });
          return linkPage(kind, code, user, { done: true });
        }
        return linkPage(kind, code, user);
      }
      if (path.startsWith(`${BASE}/api/rc/`)) {
        if (path === `${BASE}/api/rc/signout` && request.method === "POST") return json({ ok: await programSignOut(request, env, "rc") });
        const rcu = await raceControlUser(request, env);
        if (!rcu) return json({ ok: false, error: "Race control isn't signed in to the site (or the sign-in was turned off). Sign in again from race control." }, 401);
        const all = await listSeries(db), mine = all.filter(x => canSteward(rcu, x));
        if (path === `${BASE}/api/rc/check`) {
          if (!mine.length) return json({ ok: false, error: "You can't steward any series now: no Race Control role, and no series assigned to you with the Series Director role. Ask an Admin." }, 403);
          return json({ ok: true, user: { id: rcu.id, name: rcu.name }, series: rcu.steward ? "all" : mine.map(x => x.id) });
        }
        if ((m = path.match(/^\/api\/rc\/races\/(\d+)$/))) {
          const sub = Number(m[1]), by = `discord:${rcu.id}:${rcu.name}`;
          if (request.method === "PUT") {
            let file;
            try { file = await request.json(); } catch (e) { return json({ ok: false, error: "The race file isn't valid JSON." }, 400); }
            if (!file || file.type !== "vspeed_race_control") return json({ ok: false, error: "That isn't a race control file." }, 400);
            if (Number(file.subsessionId) !== sub) return json({ ok: false, error: "The race file is for another session." }, 400);
            const sr = all.find(x => x.id === Number(file.leagueId));
            if (!sr) return json({ ok: false, error: `iRacing league ${file.leagueId} isn't a GLR series on this site.` }, 404);
            if (!canSteward(rcu, sr)) return json({ ok: false, error: `You're not a steward for ${sr.short_name}.` }, 403);
            const ev0 = await db.prepare(`SELECT series_id FROM events WHERE subsession_id = ?`).bind(sub).first();
            if (ev0 && ev0.series_id !== sr.id) return json({ ok: false, error: "That session belongs to another series on the site." }, 400);
            let r;
            try { r = await saveRaceCalls(db, sub, file, by); } catch (e) { return json({ ok: false, error: e.message }, 400); }
            if (r.added.length || r.changed.length) {
              await logChange(db, { by, seriesId: sr.id, sub, kind: "decision", summary: `Race control: ${r.added.length} new call${r.added.length === 1 ? "" : "s"}${r.changed.length ? `, ${r.changed.length} changing the order` : ""}, ${String(file.track || "")}` });
              const ev = await getEvent(db, sub);
              if (ev && ev.status === "official") {           // the site's rule: Discord posts once the race is official
                for (const a of r.added) {
                  const d = ev.decisions.find(x => x.rc_uid === a.uid);
                  if (d && d.kind !== "none" && sr.hook_penalties) await enqueue(db, sr.id, "penalties", "decision", sub, decisionPost(sr, ev, { ...d, text: decisionText(d) }, url.origin));
                }
                if (r.changed.length) await updatePosted(db, sub, url.origin);
                kick();
              }
            }
            return json({ ok: true, decisions: await raceCalls(db, sub) });
          }
          // the race's series: from its results, or (before they're in) from the calls already sent
          const ev0 = await db.prepare(`SELECT series_id FROM events WHERE subsession_id = ? UNION ALL SELECT series_id FROM decisions WHERE subsession_id = ? LIMIT 1`).bind(sub, sub).first();
          if (ev0 && !canSteward(rcu, all.find(x => x.id === ev0.series_id))) return json({ ok: false, error: "You're not a steward for that series." }, 403);
          return json({ ok: true, subsessionId: sub, decisions: await raceCalls(db, sub) });
        }
        return json({ ok: false, error: "Unknown race control request." }, 404);
      }
      if (path === `${BASE}/keys`) {
        if (!user) return Response.redirect(`${url.origin}${BASE}/login?back=${BASE}/keys`, 302);
        if (!user.overlord) return notFound("Check the link.", user);        // overlord only: to anyone else it isn't there
        if (request.method === "POST") {
          if (!sameOrigin(request, url)) return keysPage(await listKeys(db), user, { msg: "Do this from this page." });
          const f = await request.formData();
          const who = `discord:${user.id}:${user.name}`;
          if (f.get("rc_revoke")) {
            const r = await revokeProgramSession(env, f.get("rc_revoke"));
            if (r) await logChange(db, { by: who, kind: "key", summary: `${r.kind === "ov" ? "Overlay" : "Race control"} signed out: ${r.name}` });
            return Response.redirect(`${url.origin}${BASE}/keys`, 303);
          }
          if (f.get("revoke")) {
            const k = (await listKeys(db)).find(x => x.id === Number(f.get("revoke")));
            await revokeKey(db, Number(f.get("revoke")));
            await logChange(db, { by: who, kind: "key", summary: `Overlay key turned off: ${k ? k.name : f.get("revoke")}` });
            return Response.redirect(`${url.origin}${BASE}/keys`, 303);
          }
          try {
            const kind = f.get("import") ? "import" : "overlay";
            const k = await createKey(db, f.get("name"), who, kind);
            await logChange(db, { by: who, kind: "key", summary: `${kind === "import" ? "Import" : "Overlay"} key made: ${String(f.get("name")).trim()}` });
            return keysPage(await listKeys(db), user, { newKey: k, newKind: kind, rc: await listProgramSessions(env, "rc"), ov: await listProgramSessions(env, "ov") });
          }
          catch (e) { return keysPage(await listKeys(db), user, { msg: e.message, rc: await listProgramSessions(env, "rc"), ov: await listProgramSessions(env, "ov") }); }
        }
        return keysPage(await listKeys(db), user, { rc: await listProgramSessions(env, "rc"), ov: await listProgramSessions(env, "ov") });
      }
      if (path === `${BASE}/api/me`) return json({ ok: true, user, signIn: configured(env) });
      if (path === `${BASE}/api/events`) return json({ ok: true, events: await listEvents(db, { season: Number(url.searchParams.get("season")) || 0 }) });
      if (path === `${BASE}/api/series`) return json({ ok: true, series: (await listSeries(db)).map(pub) });
      if ((m = path.match(/^\/api\/series\/([a-z0-9-]+)$/))) { const sr = await getSeries(db, m[1]); return sr ? json({ ok: true, series: pub(sr) }) : json({ ok: false, error: "No such series" }, 404); }
      if ((m = path.match(/^\/api\/results\/(\d+)$/))) { const ev = await getEvent(db, Number(m[1])); if (ev) ev.decisions = ev.decisions.map(({ made_by, adj_id, ...d }) => d); return ev ? json({ ok: true, event: ev }) : json({ ok: false, error: "No such race" }, 404); }
      if ((m = path.match(/^\/api\/drivers\/(\d+)$/))) { const d = await getDriver(db, Number(m[1])); return d ? json({ ok: true, driver: d }) : json({ ok: false, error: "No such driver" }, 404); }
      if (path === "/") {
        const next = new Map();
        for (const r of await upcoming(db, 120)) if (!next.has(r.series_id)) next.set(r.series_id, r);
        const all = await listSeries(db), off = new Set(all.filter(x => !shown(x, user)).map(x => x.id));
        return homePage(all.filter(x => !off.has(x.id)), (await listEvents(db, { limit: 15 + (off.size ? 40 : 0) })).filter(e => !off.has(e.series_id)).slice(0, 15), user, next,
          // the line after a series was deleted (Edit series): only for the one who can delete, so a link can't put words on the home page
          user && user.overlord && /^Deleted /.test(url.searchParams.get("done") || "") ? url.searchParams.get("done").slice(0, 80) + "." : "");
      }
      if ((m = path.match(/^\/results\/(\d+)\/stewards$/))) {
        const sub = Number(m[1]);
        let ev = await getEvent(db, sub);
        if (!ev) return notFound("No race with that session number has been uploaded.", user);
        const sr = await seriesById(db, ev.series_id), steward = canSteward(user, sr);
        let msg = "";
        if (request.method === "POST") {
          if (!user || !sameOrigin(request, url)) return notFound("Sign in first.", user);
          const f = await request.formData(), a = f.get("action"), by = `discord:${user.id}:${user.name}`;
          const pid = Number(f.get("id")) || 0, p = pid ? await getProtest(db, pid) : null;
          try {
            if (a === "link") {
              const r = await linkDriver(db, user.id, user.name, Number(f.get("cust")));
              if (r.claim) {
                const dn = ev.sessions.race.find(x => x.cust_id === Number(f.get("cust")));
                await logChange(db, { by, kind: "account", summary: `${user.name} says they're ${dn ? dn.name : f.get("cust")}, who is linked to ${r.holder}: waiting for an Admin` });
                throw new Error("That driver is already linked to another Discord account, so an Admin will check it. You can file your protest once they've sorted it out.");
              }
              user = await currentUser(request, env);
              await logChange(db, { by, kind: "account", summary: `${user.name} linked to driver ${user.driverName}` });
              msg = `Linked: you're ${user.driverName}. Now fill in your protest.`;
            } else if (a === "protest") {
              if (!user.cust) throw new Error("First pick which driver you are (below).");
              const id = await fileProtest(db, { sub, filedBy: by, filer: user.cust, against: f.get("against"), lap: f.get("lap"), what: f.get("what"), video: f.get("video") });
              const vs = ev.sessions.race.find(r => r.cust_id === Number(f.get("against")));
              await logChange(db, { by, seriesId: ev.series_id, sub, kind: "protest", summary: `Protest ${id} filed: ${ev.track}${vs ? `, against ${vs.name}` : ""}` });
              msg = `Protest filed (number ${id}). The stewards will review it; check back here for their decision.`;
            } else if (a === "withdraw" && p && p.subsession_id === sub && p.filer_cust === user.cust && p.status === "open") {
              await setProtestStatus(db, pid, "withdrawn", by);
              await logChange(db, { by, seriesId: ev.series_id, sub, kind: "protest", summary: `Protest ${pid} withdrawn: ${ev.track}` });
              msg = "Withdrawn.";
            } else if (!steward) {
              return notFound("Only stewards can do that.", user);
            } else if (a === "decide") {
              const forP = Number(f.get("protest")) ? await getProtest(db, Number(f.get("protest"))) : null;
              if (involvedIn(user, forP)) throw new Error(OWN_PROTEST);
              if (user.cust && Number(f.get("cust")) === user.cust) throw new Error(OWN_CAR);
              const r = await addDecision(db, { sub, protestId: Number(f.get("protest")) || null, cust: Number(f.get("cust")), kind: String(f.get("kind")), amount: f.get("amount"), reason: f.get("reason") }, by);
              ev = await getEvent(db, sub);
              const d = ev.decisions.find(x => x.id === r.id);
              await logChange(db, { by, seriesId: ev.series_id, sub, kind: "decision", summary: `Stewards: ${d.name}: ${r.text} (${d.reason})${d.protest_id ? `, protest ${d.protest_id}` : ""}` });
              if (ev.status === "official" && d.kind !== "none") {
                if (sr.hook_penalties) await enqueue(db, sr.id, "penalties", "decision", sub, decisionPost(sr, ev, { ...d, text: r.text }, url.origin));
                if (CHANGES_ORDER(d.kind)) await updatePosted(db, sub, url.origin);
                kick();
              }
              msg = `Decision saved: ${d.name}: ${r.text}.`;
            } else if (a === "edit") {
              const was = ev.decisions.find(x => x.id === Number(f.get("id")));
              if (!was) throw new Error("That decision isn't on this race any more.");
              if (user.cust && was.cust_id === user.cust) throw new Error(OWN_CAR);
              if (was.protest_id && involvedIn(user, await getProtest(db, was.protest_id))) throw new Error(OWN_PROTEST);
              const r = await editDecision(db, sub, was.id, { kind: String(f.get("kind")), amount: f.get("amount"), reason: f.get("reason") }, by);
              await logChange(db, { by, seriesId: ev.series_id, sub, kind: "decision", summary: `Stewards changed a decision: ${was.name}: ${r.before.text} (${r.before.reason}) → ${r.after.text} (${r.after.reason})${was.source === "race control" ? ", a race control call" : ""}` });
              ev = await getEvent(db, sub);
              if (ev.status === "official" && (CHANGES_ORDER(r.before.kind) || CHANGES_ORDER(r.after.kind))) { await updatePosted(db, sub, url.origin); kick(); }
              msg = `Decision saved: ${was.name}: now ${r.after.text}.`;
            } else if (a === "undo") {
              const was = ev.decisions.find(x => x.id === Number(f.get("id")));
              if (was && user.cust && was.cust_id === user.cust) throw new Error(OWN_CAR);
              if (was && was.protest_id && involvedIn(user, await getProtest(db, was.protest_id))) throw new Error(OWN_PROTEST);
              const d = await deleteDecision(db, sub, Number(f.get("id")), by, "Withdrawn on the site");
              if (d) {
                await logChange(db, { by, seriesId: ev.series_id, sub, kind: "decision", summary: `Stewards ${d.withdrawn ? "withdrew a race control call" : "took back a decision"}: ${decisionText(d)} (${d.reason})` });
                ev = await getEvent(db, sub);
                if (ev.status === "official" && CHANGES_ORDER(d.kind)) { await updatePosted(db, sub, url.origin); kick(); }
              }
              msg = d && d.withdrawn ? "Withdrawn." : "Removed.";
            } else if (a === "report") {
              if (!canEdit(user, sr)) throw new Error("Only the series' Series Directors and Admins can send the penalty report.");
              if (!sr.hook_penalties) throw new Error("Add a Penalties webhook on Edit series first.");
              const items = await penaltyItems(db, ev);
              if (!items.length) throw new Error("No penalties to send for this race.");
              await enqueue(db, sr.id, "penalties", "report", sub, penaltyReportPost(sr, ev, items, url.origin));
              const out = await processQueue(db, 15, env);
              await logChange(db, { by, seriesId: sr.id, sub, kind: "webhook", summary: `Penalty report for ${ev.track} posted to Discord by hand (${items.length})` });
              msg = out.includes("sent") ? `Sent: the penalty report (${items.length} penalt${items.length === 1 ? "y" : "ies"}). Check the channel.` : "It didn't go through; see Waiting to post on Edit series.";
            } else if ((a === "close" || a === "reopen") && p && p.subsession_id === sub) {
              if (involvedIn(user, p)) throw new Error(OWN_PROTEST);
              await setProtestStatus(db, pid, a === "close" ? "withdrawn" : "open", by);
              await logChange(db, { by, seriesId: ev.series_id, sub, kind: "protest", summary: `Protest ${pid} ${a === "close" ? "closed without a decision" : "reopened"}: ${ev.track}` });
              msg = a === "close" ? "Closed." : "Reopened.";
            }
          } catch (e) { msg = e.message; }
          ev = await getEvent(db, sub);
        }
        return stewardsPage(ev, user, { protests: await listProtests(db, { sub }), steward, msg, report: canEdit(user, sr) ? { hook: !!sr.hook_penalties, slug: sr.slug } : null });
      }
      if (path === `${BASE}/downloads`) {
        if (!user) return Response.redirect(`${url.origin}${BASE}/login?back=${BASE}/downloads`, 302);
        if (!user.producer && !usesRaceControl(user)) return notFound("Downloads are for Producers and Race Control.", user);
        return downloadsPage(user, await latestRelease(db));
      }
      if (path === `${BASE}/register`) {
        // Register (register.js): who you are, once. It took over "Which driver are you?" (Dec 19, 2026): a driver who
        // has raced picks themself, a new driver types their iRacing ID, and someone who doesn't race says so. All
        // three are registered and get the Verified role in Discord.
        const open = await getSetting(db, "registration_open") === "1", by = user ? `discord:${user.id}:${user.name}` : "";
        const safe = b => /^\/(?!\/)/.test(String(b || "")) ? String(b) : "";
        const f = request.method === "POST" && user ? await request.formData() : null;
        const back = safe(f ? f.get("back") : url.searchParams.get("back")), change = !!(f ? f.get("change") : url.searchParams.get("change")), first = url.searchParams.has("first");
        const view = async (msg = "", v = {}) => {
          const claims = user ? await listClaims(db, { discordId: user.id }) : [], choosing = user && (change || !(user.cust || user.noDriver));
          const q = !choosing ? "" : url.searchParams.has("q") ? url.searchParams.get("q") : v.q != null ? v.q : claims.length ? "" : normName(user.driverName || user.name);
          let found = q ? await searchDrivers(db, q) : [];
          if (!found.length && q && /^\d+$/.test(q.trim())) { const d = await getDriver(db, Number(q)); if (d) found = [{ cust_id: d.cust_id, name: d.name, also: "", taken: !!await linkedAccount(db, d.cust_id) }]; }
          return registerPage(user, { open, reg: user ? await getRegistration(db, user.id) : null, v, msg, signups: NAV.signup, verifiedSet: !!await getSetting(db, "verified_role"), q, found, claims, back, first, change });
        };
        if (!f || (!open && !user.overlord)) return view();
        if (!sameOrigin(request, url)) return notFound("Register from the Register page.", user);
        // the roles step, run again for someone already registered
        const roles = async firstTime => {
          const r = await grantVerified(env, db, user.id, { manual: true });
          await logChange(db, { by, kind: "account", summary: r.ok ? `Verified role given in Discord to ${user.name}` : `Couldn't give ${user.name} the Verified role in Discord: ${r.error}` });
          return r.ok ? (firstTime ? "You're registered. The Verified role is yours in the GLR Discord." : "The Verified role is yours in the GLR Discord.")
            : `${firstTime ? "You're registered, but the Discord role hasn't been given yet" : "Not yet"}: ${r.error}${r.retry ? " The site will keep trying." : ""}`;
        };
        if (f.get("action") === "roles") return view(await getRegistration(db, user.id) ? await roles(false) : "Register first.");
        const linked = !!(user.cust || user.noDriver);
        const v = { who: String(f.get("who") || (linked && !change ? "keep" : "")), name: String(f.get("name") || ""), new_cust: String(f.get("new_cust") || "").trim(), military: String(f.get("military") || ""), branch: String(f.get("branch") || ""), q: String(f.get("q") || "") };
        try {
          const clean = cleanRegistration(v), had = await getRegistration(db, user.id);
          if (v.who === "keep" && !linked) v.who = "";
          if (!v.who) throw new Error("Say who you are: pick yourself from the list, or \"I'm new to GLR\", or \"I don't race\".");
          if (v.who !== "keep") {
            // which driver they are, as the old "Which driver are you?" page did it: a driver someone else holds isn't
            // moved, it becomes a dispute for an Admin, and this person isn't registered as them
            const made = v.who === "new" ? await newDriver(db, v.new_cust, clean.name) : null, isNew = !!made && !made.existed;
            const cust = v.who === "none" ? 0 : made ? made.cust : Number(v.who.replace(/^cust:/, "")) || -1;
            const link = await linkDriver(db, user.id, user.name, cust), dn = cust ? (await getDriver(db, cust) || {}).name || String(cust) : "";
            if (link.claim) {
              await logChange(db, { by, kind: "account", summary: `${user.name} says they're ${dn}, who is linked to ${link.holder}: waiting for an Admin` });
              throw new Error(`${dn} is already linked to another Discord account, so an Admin will check it. ${had ? "Your registration stays as it was until then." : "You're not registered yet: come back here once they've sorted it out, or pick another choice."}`);
            }
            user.cust = cust || null; user.driverName = dn; user.noDriver = !cust;
            await logChange(db, { by, kind: "account", summary: !cust ? `${user.name} said they don't race` : isNew ? `${user.name} joined as a new driver: ${dn} (${cust})` : `${user.name} linked to driver ${dn}` });
          }
          await saveRegistration(db, { discordId: user.id, cust: user.cust || 0, ...clean });
          // a director may have approved this driver for a series before the site knew their Discord account
          if (user.cust) for (const rr of await giveWaitingRoles(env, db, user.cust)) if (!rr.none) await logChange(db, { by, kind: "signup", summary: rr.ok ? `Discord role given to ${user.name} (${rr.series})` : `Couldn't give ${user.name}'s Discord role (${rr.series}): ${rr.error}` });
          if (had) return view("Saved.");
          await logChange(db, { by, kind: "account", summary: user.cust ? `${user.name} registered as a driver: ${clean.name} (iRacing ID ${user.cust})` : `${user.name} registered: ${clean.name}, doesn't race` });
          return view(await roles(true));
        } catch (e) { return view(e.message, v); }
      }
      // The Broadcast page (Dec 22, 2026): the crew's season seats and single nights. For people with the GLR Producer
      // or GLR Announcer role; Admins can look; only the site owner changes other people's seats.
      if (path === `${BASE}/broadcast`) {
        if (!user) return Response.redirect(`${url.origin}${BASE}/login?back=${BASE}/broadcast`, 302);
        if (!user.crew && !user.admin) return notFound("The Broadcast page is for the broadcast crew: people with the GLR Producer or GLR Announcer role in Discord. If you just got the role, sign out and in again.", user);
        const by = `discord:${user.id}:${user.name}`, boss = !!user.overlord;
        // Who can be put in a seat: everyone in the GLR Discord with either role. The site only learns a person's roles
        // when they use the site, so right after the announcer role was saved the lists were empty (Dec 22, 2026). The
        // bot's member list knows everyone, whether or not they've ever signed in; it's asked at most every 10 minutes.
        // If Discord can't be asked, the lists fall back to people the site has seen with a role.
        let peopleNote = "";
        const crewPeople = async () => { const r = await crewPeopleOf(env, db); peopleNote = r.note; return r.people; };
        let msg = "";
        if (request.method === "POST") {
          if (!sameOrigin(request, url)) return notFound("Use the Broadcast page.", user);
          const f = await request.formData(), a = String(f.get("action") || "");
          const seatArgs = { seriesId: Number(f.get("series")), seasonId: Number(f.get("season")), seat: String(f.get("seat") || "") }, nightArgs = { showId: Number(f.get("show")), seat: String(f.get("seat") || "") };
          const log = (seriesId, summary) => logChange(db, { by, seriesId, kind: "broadcast", summary });
          const at = sh => `${sh.sr.short_name}, ${sh.track}, ${day(sh.starts_at)}`;
          // a seat opened for one night: tell the crew's channel, if a webhook is saved
          const tell = async (sh, seat, outName) => { if (!await getSetting(db, "bc_hook")) return ""; await enqueue(db, sh.sr.id, "broadcast", "open-seat", null, openSeatPost(sh, seat, outName, url.origin)); kick(); return " It's posted in the crew channel."; };
          try {
            if (a === "take") { const r = await takeSeat(db, user, seatArgs); await log(r.sr.id, `${user.name} took the ${r.seat} seat for ${r.season}`); msg = `Yours: ${r.seat} for ${r.sr.short_name}, ${r.season}. You're on every race of the season.`; }
            else if (a === "giveup") { const r = await giveUpSeat(db, user, seatArgs); await log(r.sr.id, `${user.name} gave up the ${r.seat} seat for ${r.season}`); msg = `Done: you've given up the ${r.seat} seat for ${r.sr.short_name}, ${r.season}.`; }
            else if (a === "miss") { const r = await missNight(db, user, nightArgs); await log(r.show.sr.id, `${user.name} can't make ${at(r.show)} (${r.seat}): the seat is open for a sub`); msg = `Thanks for saying so. Your ${r.seat} seat for ${at(r.show)} is open for a sub.` + await tell(r.show, r.seat, r.outName); }
            else if (a === "back") { const r = await backNight(db, user, nightArgs); await log(r.show.sr.id, `${user.name} can make ${at(r.show)} after all (${r.seat})`); msg = `You're back on ${at(r.show)} as ${r.seat}.`; }
            else if (a === "cover") { const r = await coverNight(db, user, nightArgs); await log(r.show.sr.id, `${user.name} is covering ${r.seat} for ${at(r.show)}${r.outName ? ` (${r.outName} is out)` : ""}`); msg = `Yours: you're covering ${r.seat} for ${at(r.show)}.`; }
            else if (a === "avail_save" || a === "avail_set" || a === "avail_ask") {
              // availability (Dec 26, 2026): a broadcaster's own answers; Admins ask for a new season and can change anyone's
              const days = Object.fromEntries(AVAIL_DAYS.map(d => [d, String(f.get(`d_${d}`) || "")])), note = String(f.get("note") || "");
              const said = r => AVAIL_DAYS.map(d => `${d.slice(0, 3)} ${AVAIL_ANSWERS.find(x => x.key === r.days[d]).label}`).join(", ");
              if (a === "avail_save") { const can = await crewRoles(db, user);
                if (!can.producer && !can.announcer) throw new Error("Availability is for people with the GLR Producer or GLR Announcer role in Discord.");
                const r = await saveAvailability(db, { id: user.id, name: user.name }, days, note, by);
                await logChange(db, { by, kind: "broadcast", summary: `${user.name} set their availability for ${r.ask.name}: ${said(r)}` }); msg = `Saved: your availability for ${r.ask.name}. You can change it any time.`; }
              else if (!user.admin) msg = "Only Admins can do that.";
              else if (a === "avail_set") { const id = String(f.get("who") || ""), who = (await crewPeople()).find(p => p.id === id) || (await availability(db)).rows.find(r => r.id === id);
                if (!who) throw new Error("That person isn't in the crew list.");
                const r = await saveAvailability(db, { id: who.id, name: who.name }, days, note, by);
                await logChange(db, { by, kind: "broadcast", summary: `${who.name}'s availability for ${r.ask.name} set by ${user.name}: ${said(r)}` }); msg = `Saved: ${who.name}'s availability for ${r.ask.name}.`; }
              else { const r = await askAvailability(db, f.get("name")); let told = "";
                if (await getSetting(db, "bc_hook")) { await enqueue(db, 0, "broadcast", "availability", null, availPost(r.name, url.origin)); kick(); told = " It's posted in the crew channel."; }
                await logChange(db, { by, kind: "broadcast", summary: `Broadcast availability asked for ${r.name}: earlier answers cleared` }); msg = `Done: availability for ${r.name} is open. Nobody can take a seat until they've answered.${told}`; }
            }
            else if (!boss) msg = "Only the site owner can do that.";
            else if (a === "claim_open" || a === "claim_close") { await setSetting(db, "bc_claim", a === "claim_open" ? "1" : "0");
              await logChange(db, { by, kind: "broadcast", summary: a === "claim_open" ? "Broadcast season seats opened: the crew can take empty seats" : "Broadcast season seats closed" }); msg = a === "claim_open" ? "Opened: broadcasters can take empty season seats now." : "Closed: nobody can take a season seat until you open them again."; }
            else if (a === "set") { const id = String(f.get("who") || ""), who = id ? (await crewPeople()).find(p => p.id === id) : null;
              if (id && !who) throw new Error("Pick someone from the list.");
              const r = await setSeat(db, by, { ...seatArgs, who });
              if (!r.same) await log(r.sr.id, who ? `${who.name} put in the ${r.seat} seat for ${r.season}${r.was ? ` (was ${r.was})` : ""}` : `${r.seat} seat for ${r.season} emptied (was ${r.was})`);
              msg = r.same ? "Saved: nothing changed." : who ? `Saved: ${who.name} has the ${r.seat} seat for ${r.sr.short_name}, ${r.season}.` : `Saved: the ${r.seat} seat for ${r.sr.short_name}, ${r.season} is empty.`; }
            else if (a === "show_edit") { const people = await crewPeople(), did = [];
              const s = await setShow(db, { showId: nightArgs.showId, length: String(f.get("length") || ""), off: f.has("off") });
              if (s.changed.length) { did.push(s.changed.join(", ")); await log(s.show.sr.id, `Broadcast of ${at(s.show)}: ${s.changed.join(", ")}`); }
              let told = "";
              for (const st of SEATS) { const v = String(f.get(`n_${st.key}`) || ""); if (!v) continue;
                const to = v === "reset" || v === "open" ? v : people.find(p => p.id === v); if (!to) throw new Error("Pick someone from the list.");
                const r = await setNight(db, by, { showId: nightArgs.showId, seat: st.key, to }); if (r.same) continue;
                did.push(`${r.seat} ${r.did}`); await log(r.show.sr.id, `${r.seat} for ${at(r.show)} ${r.did}`);
                if (r.opened) told = await tell(r.show, r.seat, r.outName); }
              msg = did.length ? `Saved: ${did.join("; ")}.${told}` : "Saved: nothing changed."; }
            else if (a === "hook_test") {
              // One post, sent straight away (not queued), so the answer here says whether Discord took it. It's laid out
              // exactly like a real open-seat post, so the crew see what one looks like (Eddie, Dec 22, 2026): the first
              // broadcast series, its next race if it has one, and a made-up announcer. It's marked as a test top and bottom.
              const hook = await getSetting(db, "bc_hook");
              if (!hook) throw new Error("Save a crew channel webhook first.");
              const b = await board(db), first = b.shows.find(x => !x.off) || null, sr = first ? first.sr : (b.series[0] || {}).sr || { short_name: "Sample Series", show_len: 1.5 };
              const mock = first || { sr, track: "Sample Speedway", starts_at: new Date(Math.ceil((Date.now() + 3 * 864e5) / 3600e3) * 3600e3).toISOString(), length: LENGTHS.includes(Number(sr.show_len)) ? Number(sr.show_len) : 1.5 };
              const post = openSeatPost(mock, "Announcer 1", "Sample Announcer", url.origin), e = post.embeds[0];
              e.title = `TEST · ${e.title}`; e.description = `**This is a test. No seat is actually open.**\n\n${e.description}`; e.footer = { text: "GLR HUB · this is only a test" };
              let res = null;
              try { res = await fetch(`${hook}?wait=true`, { method: "POST", headers: { "content-type": "application/json" }, signal: AbortSignal.timeout(8000),
                body: JSON.stringify({ username: "GLR HUB", allowed_mentions: { parse: [] }, ...post }) }); } catch { res = null; }
              await logChange(db, { by, kind: "broadcast", summary: res && res.ok ? "Broadcast crew channel: test post sent" : `Broadcast crew channel: test post failed (${res ? res.status : "no answer"})` });
              msg = res && res.ok ? "Sent: a test post is in the crew channel. Check Discord." : !res ? "Discord didn't answer. Try again in a minute."
                : [401, 403, 404].includes(res.status) ? "Discord doesn't know that webhook any more (was it deleted?). Paste a new link in Set-up." : `Discord answered ${res.status}, so the test didn't go through.`; }
            else if (a === "setup") { const an = String(f.get("announcer_role") || "").trim(), hook = String(f.get("bc_hook") || "").trim(), did = [];
              if (an && !isRoleId(an)) throw new Error("The GLR Announcer role should be a role ID (numbers only), or empty. Nothing was saved.");
              if (hook && !HOOK_RE.test(hook)) throw new Error("That isn't a Discord webhook link. In Discord: channel settings › Integrations › Webhooks › Copy Webhook URL. Nothing was saved.");
              if (an !== (await getSetting(db, "announcer_role") || "")) { await setSetting(db, "announcer_role", an); did.push(an ? "GLR Announcer role set" : "GLR Announcer role removed"); }
              if (hook) { await setSetting(db, "bc_hook", hook); did.push("crew channel webhook saved"); }
              else if (f.has("hook_off") && await getSetting(db, "bc_hook")) { await setSetting(db, "bc_hook", ""); did.push("crew channel webhook removed"); }
              if (did.length) await logChange(db, { by, kind: "broadcast", summary: `Broadcast set-up: ${did.join(", ")}` });
              msg = did.length ? `Saved: ${did.join(", ")}.` : "Saved: nothing changed."; }
            else msg = "Nothing to do.";
          } catch (e) { msg = e.message; }
        }
        const bcPeople = await crewPeople();
        return broadcastPage(user, await board(db), msg, { can: await crewRoles(db, user), open: await seatsOpen(db), people: bcPeople, peopleNote, avail: await availability(db),
          setup: boss ? { announcer: await getSetting(db, "announcer_role") || "", producer: !!(await getSetting(db, "producer_role")), hook: !!(await getSetting(db, "bc_hook")) } : null });
      }
      // Pay (Dec 22, 2026): broadcast crew pay, the site owner only. Its History lines carry no series, so only the
      // owner's History has them.
      if (path === `${BASE}/pay` || path === `${BASE}/pay.csv`) {
        if (!user) return Response.redirect(`${url.origin}${BASE}/login?back=${BASE}/pay`, 302);
        if (!user.overlord) return notFound("Check the link.", user);
        const by = `discord:${user.id}:${user.name}`, today = etDate(new Date().toISOString());
        if (path.endsWith(".csv")) { const y = /^\d{4}$/.test(url.searchParams.get("year") || "") ? url.searchParams.get("year") : currentMonth().slice(0, 4);
          return new Response(yearCsv(await yearPay(db, y)), { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="glr-broadcast-pay-${y}.csv"`, "cache-control": "no-store" } }); }
        const month = isMonth(url.searchParams.get("m")) && url.searchParams.get("m") >= PAY_START ? url.searchParams.get("m") : currentMonth();
        const crew = await crewPeopleOf(env, db), log = summary => logChange(db, { by, kind: "pay", summary });
        let msg = "";
        if (request.method === "POST") {
          if (!sameOrigin(request, url)) return notFound("Use the Pay page.", user);
          const f = await request.formData(), a = String(f.get("action") || ""), id = String(f.get("who") || "");
          // a person picked on a form: from the crew in Discord, or someone already in the pay records
          const person = async () => { if (!id) throw new Error("Pick a person."); const c = crew.people.find(x => x.id === id); if (c) return c;
            const r = await db.prepare(`SELECT name FROM pay_rates WHERE discord_id = ?1 UNION SELECT name FROM bc_seats WHERE discord_id = ?1 UNION SELECT name FROM bc_nights WHERE discord_id = ?1 LIMIT 1`).bind(id).first();
            if (!r) throw new Error("Pick someone from the list."); return { id, name: r.name }; };
          try {
            if (a === "rate_add") { const w = await person(), r = await addRate(db, { id: w.id, name: w.name, start: f.get("start"), producer: f.get("producer"), announcer: f.get("announcer"), note: f.get("note") });
              await log(`Pay rate for ${w.name} from ${r.start}: producer ${usd(r.producer)}/hr, announcer ${usd(r.announcer)}/hr`); msg = `Added: ${w.name}, from ${r.start}, producer ${usd(r.producer)} and announcer ${usd(r.announcer)} an hour.`; }
            else if (a === "rate_remove") { const r = await removeRate(db, f.get("id")); await log(`Pay rate line removed: ${r.name}, from ${r.start_date}`); msg = `Removed ${r.name}'s rate line from ${r.start_date}.`; }
            else if (a === "adjust_add") { const w = await person(), r = await addPayAdjustment(db, { month, id: w.id, name: w.name, amount: f.get("amount"), reason: f.get("reason") });
              await log(`Pay adjustment for ${monthName(month)}: ${w.name} ${usd(r.amount)} (${String(f.get("reason")).trim()})`); msg = `Added: ${usd(r.amount)} for ${w.name} in ${monthName(month)}.`; }
            else if (a === "paid_add") { const w = await person(), r = await addPayment(db, { month, id: w.id, name: w.name, amount: f.get("amount"), paidOn: f.get("paid_on"), note: f.get("note") });
              await log(`Payment recorded for ${monthName(month)}: ${w.name} ${usd(r.amount)}`); msg = `Recorded: ${usd(r.amount)} paid to ${w.name} for ${monthName(month)}.`; }
            else if (a === "entry_remove") { const r = await removeEntry(db, String(f.get("kind")), f.get("id")); await log(`Pay ${f.get("kind") === "paid" ? "payment" : "adjustment"} removed: ${r.name} ${usd(r.amount)} (${monthName(r.month)})`); msg = `Removed the ${usd(r.amount)} line for ${r.name}.`; }
            else if (a === "close") { const m = await closeMonth(db, month); await log(`Pay month closed: ${monthName(month)}, ${usd(m.total)}`); msg = `Closed ${monthName(month)} at ${usd(m.total)}. Its show pay won't move now.`; }
            else if (a === "reopen") { await reopenMonth(db, month); await log(`Pay month reopened: ${monthName(month)}`); msg = `Reopened ${monthName(month)}. Its show pay follows the lineup and rates again.`; }
            else if (a === "budget") { const r = await setBudget(db, { target: f.get("target"), max: f.get("max") }); await log(`Pay budget set: target ${usd(r.target)}, max ${usd(r.max)} a month`); msg = `Saved: target ${usd(r.target)}, max ${usd(r.max)} a month.`; }
            else if (a === "show_edit") {
              if ((await monthPay(db, month)).closed) throw new Error(`${monthName(month)} is closed. Reopen it to change its shows.`);
              const showId = Number(f.get("show")), did = [], s = await setShow(db, { showId, length: String(f.get("length") || ""), off: f.has("off") });
              if (s.changed.length) did.push(s.changed.join(", "));
              for (const st of SEATS) { const v = String(f.get(`n_${st.key}`) || ""); if (!v) continue;
                const to = v === "reset" || v === "open" ? v : crew.people.find(x => x.id === v); if (!to) throw new Error("Pick someone from the list.");
                const r = await setNight(db, by, { showId, seat: st.key, to }); if (!r.same) did.push(`${r.seat} ${r.did}`); }
              if (did.length) await logChange(db, { by, seriesId: s.show.sr.id, kind: "broadcast", summary: `Broadcast of ${s.show.sr.short_name}, ${s.show.track}, ${day(s.show.starts_at)}: ${did.join("; ")}` });
              msg = did.length ? `Saved: ${did.join("; ")}.` : "Saved: nothing changed."; }
            else msg = "Nothing to do.";
          } catch (e) { msg = e.message; }
        }
        return payPage(user, await monthPay(db, month), await yearPay(db, month.slice(0, 4)), msg, { people: crew.people, rates: await listRates(db), today });
      }
      if (path === `${BASE}/registrations`) {
        if (!user) return Response.redirect(`${url.origin}${BASE}/login?back=${BASE}/registrations`, 302);
        if (!user.admin) return notFound("Check the link.", user);              // Admins only: the military answer is private
        let msg = "", discord = null;
        if (request.method === "POST" && sameOrigin(request, url)) {
          const f = await request.formData(), id = String(f.get("id") || ""), reg = f.get("action") === "roles" ? await getRegistration(db, id) : null;
          if (f.get("action") === "members") discord = await listMembers(env);          // reads the server's member list; changes nothing
          if (f.get("action") === "remove") {
            // the site owner only: it undoes something a person did for themself
            if (!user.overlord) msg = "Only the site owner can remove a registration.";
            else if (id === String(user.id)) msg = "You can't remove your own registration here: it would sign you out. Change it on the Register page.";
            else try {
              const who = (await listRegistrations(db)).find(x => x.discord_id === id), out = await removeRegistration(env, db, id);
              const nm = (who && who.discord_name) || out.name;
              await logChange(db, { by: `discord:${user.id}:${user.name}`, kind: "account", summary: `Registration removed: ${nm} (${out.name}). ${!out.roles ? "No Discord roles were changed" : out.roles.ok ? "Verified taken off in Discord" : `Discord roles not changed: ${out.roles.error}`}` });
              msg = `Removed ${out.name}'s registration. They're signed out and will be asked to register the next time they sign in.` + (!out.roles ? "" : out.roles.ok ? " Verified is off in Discord." : ` Their Discord roles weren't changed (${out.roles.error}): take Verified off by hand.`);
            } catch (e) { msg = e.message; }
          }
          if (reg) {
            const r = await grantVerified(env, db, id, { manual: true }), who = (await listRegistrations(db)).find(x => x.discord_id === id) || reg;
            await logChange(db, { by: `discord:${user.id}:${user.name}`, kind: "account", summary: r.ok ? `Verified role given in Discord to ${who.discord_name || reg.name}` : `Couldn't give ${who.discord_name || reg.name} the Verified role in Discord: ${r.error}` });
            msg = r.ok ? `Given: ${reg.name} has the Verified role.` : `Not yet for ${reg.name}: ${r.error}`;
          }
        }
        const regs = await listRegistrations(db), have = new Set(regs.map(r => r.discord_id));
        // with the member list just read, each person's roles are known for certain (the GLR Warrior list has no "not known")
        const roles = await accountRoles(db);
        if (discord && discord.ok) for (const m of discord.members) roles.set(m.id, m.roles);
        return registrationsPage(user, regs, msg, { unregistered: (await listAccounts(db)).filter(a => !have.has(a.discord_id)), roles, warrior: await getSetting(db, "warrior_role") || "",
          discord, verified: await getSetting(db, "verified_role") || "", unverifiedRole: await getSetting(db, "unverified_role") || "" });
      }
      if (path === `${BASE}/me/driver`) {
        // which driver are you? Asked once after signing in; open any time from My races or Protests ("Not you?")
        const back0 = url.searchParams.get("back") || "/";
        if (!user) return Response.redirect(`${url.origin}${BASE}/login?back=${encodeURIComponent(`${BASE}/me/driver?back=${encodeURIComponent(back0)}`)}`, 302);
        // once registration is open, this question is part of the Register page (Dec 19, 2026)
        if (request.method !== "POST" && await getSetting(db, "registration_open") === "1") {
          const to = new URLSearchParams({ change: "1", back: back0 });
          if (url.searchParams.has("first")) to.set("first", "1");
          if (url.searchParams.has("q")) to.set("q", url.searchParams.get("q"));
          return Response.redirect(`${url.origin}${BASE}/register?${to}`, 302);
        }
        let msg = "", back = back0;
        if (request.method === "POST" && sameOrigin(request, url)) {
          const f = await request.formData(), cust = Number(f.get("cust")) || 0, by = `discord:${user.id}:${user.name}`;
          back = String(f.get("back") || "/");
          try {
            const r = await linkDriver(db, user.id, user.name, cust);
            const dn = cust ? (await getDriver(db, cust) || {}).name || String(cust) : "";
            if (r.claim) {
              await logChange(db, { by, kind: "account", summary: `${user.name} says they're ${dn}, who is linked to ${r.holder}: waiting for an Admin` });
            } else {
              await logChange(db, { by, kind: "account", summary: cust ? `${user.name} linked to driver ${dn}` : `${user.name} said they don't race` });
              return Response.redirect(`${url.origin}${/^\/(?!\/)/.test(back) ? back : "/"}`, 303);
            }
          } catch (e) { msg = e.message; }
        }
        const claims = await listClaims(db, { discordId: user.id });
        const q = url.searchParams.has("q") ? url.searchParams.get("q") : (user.cust || user.noDriver || claims.length ? "" : normName(user.name));
        let found = q ? await searchDrivers(db, q) : [];
        if (!found.length && q && /^\d+$/.test(q.trim())) { const d = await getDriver(db, Number(q)); if (d) found = [{ cust_id: d.cust_id, name: d.name, also: "", taken: !!await linkedAccount(db, d.cust_id) }]; }
        return whichDriverPage(user, { q, found, back: /^\/(?!\/)/.test(back) ? back : "/", first: url.searchParams.has("first"), claims, msg });
      }
      if (path === `${BASE}/me`) {
        if (!user) return Response.redirect(`${url.origin}${BASE}/login?back=${BASE}/me`, 302);
        const d = user.cust ? await getDriver(db, user.cust) : null;
        if (!d) return Response.redirect(`${url.origin}${BASE}/me/driver?back=${BASE}/me`, 302);
        await addSeriesPoints(db, d);
        return myRacesPage(user, d, { protests: await listProtests(db, { involving: user.cust, limit: 50 }), decisions: await decisionsFor(db, user.cust) });
      }
      if (path === `${BASE}/accounts`) {
        if (!user) return Response.redirect(`${url.origin}${BASE}/login?back=${BASE}/accounts`, 302);
        if (!user.admin) return notFound("Only Admins can see accounts.", user);
        let msg = "";
        if (request.method === "POST" && sameOrigin(request, url)) {
          const f = await request.formData(), a = f.get("action"), by = `discord:${user.id}:${user.name}`;
          const nameOf = async id => ((await listAccounts(db)).find(x => x.discord_id === id) || {}).name || id;
          try {
            if (a === "approve" || a === "reject") {
              const c = await decideClaim(db, Number(f.get("claim")), a === "approve", by);
              if (c) {
                await logChange(db, { by, kind: "account", summary: a === "approve" ? `Admin gave driver ${c.driver} to ${c.discord_name}${c.moved_from ? ` (was linked to ${c.moved_from})` : ""}` : `Admin turned down ${c.discord_name}'s claim to be ${c.driver}` });
                msg = a === "approve" ? `Approved: ${c.discord_name} is now ${c.driver}.` : `Rejected: ${c.discord_name} isn't linked to ${c.driver}.`;
              }
            } else if (a === "direct" || a === "undirect") {
              const id = String(f.get("id")), nm = await nameOf(id), sr = await seriesById(db, Number(f.get("series")));
              if (!sr) throw new Error("Pick a series.");
              await setDirector(db, id, sr.id, a === "direct", by);
              await logChange(db, { by, seriesId: sr.id, kind: "account", summary: a === "direct" ? `Admin made ${nm} a Series Director of ${sr.short_name}` : `Admin removed ${nm} as a Series Director of ${sr.short_name}` });
              msg = a === "direct" ? `Set: ${nm} directs ${sr.short_name}.` : `Set: ${nm} no longer directs ${sr.short_name}.`;
            } else if (a === "recheck") {
              const id = String(f.get("id")), nm = await nameOf(id), r = await recheckRoles(env, request, id), so = await getSetting(db, "official_role");
              msg = r.status === "ok" ? (r.roles.includes(so) ? `Set: Discord says ${nm} has the Series Director role now.` : `${nm} doesn't have the Series Director role in Discord right now. Check the role in Discord, and the role ID on Site settings.`)
                : r.status === "none" ? `${nm} isn't signed in to the site right now, so it can't ask Discord about them. It checks when they next sign in.`
                : r.status === "left" ? `${nm} isn't in the league's Discord server any more.`
                : r.status === "revoked" ? `${nm} disconnected GLR HUB in Discord. They need to sign in again.`
                : "Discord didn't answer. Try again in a minute.";
            } else if (a === "block" || a === "unblock") {
              if (!user.overlord) throw new Error("You can't change that.");
              const id = String(f.get("id")), nm = await nameOf(id);
              if (id === user.id) throw new Error("You can't block yourself.");
              await setBlock(db, id, a === "block", by);
              await logChange(db, { by, kind: "account", summary: a === "block" ? `Admin blocked ${nm} from the broadcast overlay` : `Admin unblocked ${nm}: overlay access follows their Discord roles again` });
              msg = a === "block" ? `Set: ${nm} is blocked from the overlay.` : `Set: ${nm} is unblocked.`;
            } else if (a === "unlink") {
              const id = String(f.get("id")), nm = await nameOf(id);
              await unlinkDriver(db, id);
              await logChange(db, { by, kind: "account", summary: `Admin unlinked ${nm} from their driver` });
              msg = `Unlinked ${nm}. They're asked which driver they are at their next sign-in.`;
            } else if (a === "set") {
              const id = String(f.get("id")), txt = String(f.get("driver") || "").trim(), nm = await nameOf(id);
              let cust = null;
              if (/^i don.?t race$/i.test(txt)) cust = 0;
              else if (/\((\d+)\)\s*$/.test(txt) || /^\d+$/.test(txt)) cust = Number((txt.match(/(\d+)\)?\s*$/) || [])[1]);
              else { const hit = await searchDrivers(db, txt, 2); if (hit.length === 1 || (hit.length && hit[0].score === 0)) cust = hit[0].cust_id; }
              if (cust === null) throw new Error(`Couldn't tell which driver "${txt}" is. Pick one from the list, or type their iRacing ID.`);
              const was = await setLink(db, id, cust);
              const dn = cust ? (await getDriver(db, cust) || {}).name || cust : "";
              await logChange(db, { by, kind: "account", summary: cust ? `Admin linked ${nm} to driver ${dn}${was ? ` (was linked to ${was})` : ""}` : `Admin set ${nm} as not a driver` });
              msg = cust ? `Set: ${nm} is ${dn}.${was ? ` ${was} was unlinked.` : ""}` : `Set: ${nm} doesn't race.`;
            }
          } catch (e) { msg = e.message; }
        }
        return accountsPage(user, { accounts: await listAccounts(db), claims: await listClaims(db), all: await findDrivers(db), msg,
          series: await listSeries(db), directors: await listDirectors(db), roles: await accountRoles(db), officialRole: await getSetting(db, "official_role"), blocks: await listBlocks(db) });
      }
      if (path === `${BASE}/protests`) {
        if (!user) return Response.redirect(`${url.origin}${BASE}/login?back=${BASE}/protests`, 302);
        const msg = "";
        const all = await listSeries(db), mineSeries = user.steward ? null : all.filter(x => canSteward(user, x)).map(x => x.id);
        const steward = user.steward || (mineSeries && mineSeries.length > 0);
        const list = steward ? await listProtests(db, { seriesIds: mineSeries, limit: 80 }) : [];
        return protestsPage(user, { steward, msg, open: list.filter(p => p.status === "open"), recent: list.filter(p => p.status !== "open").slice(0, 30),
          mine: user.cust ? await listProtests(db, { filer: user.cust, limit: 50 }) : [] });
      }
      if ((m = path.match(/^\/results\/(\d+)$/))) {
        const sub = Number(m[1]);
        let ev = await getEvent(db, sub);
        if (!ev) return notFound("No race with that session number has been uploaded.", user);
        const edit = canEdit(user, await seriesById(db, ev.series_id));
        let msg = "";
        if (request.method === "POST") {
          if (!edit || !sameOrigin(request, url)) return notFound("You can't change this race.", user);
          const f = await request.formData(), who = `discord:${user.id}:${user.name}`;
          if (f.get("action") === "delete") {
            await logChange(db, { by: who, seriesId: ev.series_id, kind: "remove", summary: `Race removed: ${ev.track}, ${day(ev.start_time)} (iRacing session ${sub})` });
            await deleteEvent(db, sub);
            return Response.redirect(`${url.origin}${BASE}/${ev.slug || ""}`, 303);
          }
          if (f.get("action") === "starts") {
            try {
              const t = await startUpcomingWith(db, sub);
              await logChange(db, { by: who, seriesId: ev.series_id, sub, kind: "series", summary: `${t.season} made the season prepared as ${t.was}, by hand: its rules, teams and schedule moved to it (${ev.track}, ${day(ev.start_time)})` });
              msg = `Done: ${t.season} is the season that was prepared as ${t.was}. Its rules, teams and schedule are on it now.`;
            } catch (e) { msg = e.message; }
            ev = await getEvent(db, sub);
            return resultPage(ev, user, { fixes: await listFixes(db, sub), edit, msg, score: await raceScore(db, ev), seasons: edit && ev.series_id ? await seasonsOf(db, ev.series_id) : [] });
          }
          if (f.get("action") === "season") {
            try {
              const name = await setEventSeason(db, sub, Number(f.get("season")));
              await logChange(db, { by: who, seriesId: ev.series_id, sub, kind: "series", summary: `Race added to ${name}: ${ev.track}, ${day(ev.start_time)} (run outside the season in iRacing)` });
              msg = `Added to ${name}. It counts in the standings now.`;
            } catch (e) { msg = e.message; }
            ev = await getEvent(db, sub);
            return resultPage(ev, user, { fixes: await listFixes(db, sub), edit, msg, score: await raceScore(db, ev), seasons: edit && ev.series_id ? await seasonsOf(db, ev.series_id) : [] });
          }
          if (f.get("action") === "official") {
            if (await markOfficial(db, sub, who)) {
              await logChange(db, { by: who, seriesId: ev.series_id, sub, kind: "official", summary: `Results marked official: ${ev.track}` });
              const n = await postOfficial(db, sub, url.origin);
              msg = "Marked official." + (n ? " Posting to Discord." : "");
              kick();
            }
            ev = await getEvent(db, sub);
            return resultPage(ev, user, { fixes: await listFixes(db, sub), edit, msg, score: await raceScore(db, ev), seasons: edit && ev.series_id ? await seasonsOf(db, ev.series_id) : [] });
          }
          try {
            const cust = Number(f.get("cust")), change = await fixResult(db, sub, cust, { finish_pos: f.get("finish_pos"), laps: f.get("laps"), laps_led: f.get("laps_led"),
              incidents: f.get("incidents"), league_points: f.get("league_points"), reason_out: f.get("reason_out") }, f.get("reason"), who);
            msg = "Fixed: " + change;
            ev = await getEvent(db, sub);
            await logChange(db, { by: who, seriesId: ev.series_id, sub, kind: "fix",
              summary: `Result fixed: ${(ev.sessions.race.find(r => r.cust_id === cust) || {}).name || cust}: ${change} (${String(f.get("reason")).trim()})` });
            if (ev.status === "official") {
              const sr = await seriesById(db, ev.series_id), name = (ev.sessions.race.find(r => r.cust_id === cust) || {}).name || "";
              if (sr.hook_penalties) await enqueue(db, sr.id, "penalties", "fix", sub, fixPost(sr, ev, name, change, f.get("reason"), url.origin));
              await updatePosted(db, sub, url.origin);
              kick();
            }
          } catch (e) { msg = e.message; }
        }
        return resultPage(ev, user, { fixes: await listFixes(db, sub), edit, msg, score: await raceScore(db, ev), seasons: edit && ev.series_id ? await seasonsOf(db, ev.series_id) : [] });
      }
      if ((m = path.match(/^\/logo\/(\d+)$/))) {
        const a = await getLogo(db, Number(m[1]));
        if (!a) return new Response("Not found", { status: 404 });
        return new Response(Uint8Array.from(atob(a.data), c => c.charCodeAt(0)), { headers: { "content-type": a.mime, "cache-control": "public, max-age=86400", "x-content-type-options": "nosniff" } });
      }
      // Add series (admins): a series by its iRacing league ID, before its first race
      if (path === `${BASE}/series/add`) {
        if (!user) return Response.redirect(`${url.origin}${BASE}/login?back=${BASE}/series/add`, 302);
        if (!user.admin) return notFound("Only Admins can add a series.", user);
        let err = "", v = {};
        if (request.method === "POST") {
          if (!sameOrigin(request, url)) return notFound("Add the series from this page.", user);
          const f = await request.formData();
          v = { id: f.get("id"), shortName: f.get("short_name"), slug: f.get("slug"), name: f.get("name"), past: !!f.get("past") };
          try {
            const r = await addSeries(db, v);
            // a new series scores from our own points table from its first race (the GLR table; change it on the Rules
            // tab), so a race sent by the overlay is never worth 0. Bonuses and playoffs are left for the Rules tab.
            if (!r.past) await saveRules(db, -r.id, { ...DEFAULT_RULES, points: { ...DEFAULT_RULES.points, source: "table", table: GLR_TABLE } }, `discord:${user.id}:${user.name}`);
            await logChange(db, { by: `discord:${user.id}:${user.name}`, seriesId: r.id, kind: "series", summary: r.past ? `Past series added: ${r.shortName} (/${r.slug}), no league ID` : `Series added: ${r.shortName} (/${r.slug}), iRacing league ${r.id}` });
            return Response.redirect(`${url.origin}${BASE}/${r.slug}/edit`, 303);
          } catch (e) { err = e.message; }
        }
        return addSeriesPage(user, err, v);
      }
      if ((m = path.match(/^\/theme\/([\w.-]+)$/))) {
        const a = ASSETS[m[1]];
        if (!a) return new Response("Not found", { status: 404 });
        return new Response(Uint8Array.from(atob(a.data), c => c.charCodeAt(0)), { headers: { "content-type": a.type, "cache-control": "public, max-age=86400" } });
      }
      if (path === `${BASE}/settings`) {
        if (!user) return Response.redirect(`${url.origin}${BASE}/login?back=${BASE}/settings`, 302);
        if (!user.overlord) return notFound("Check the link.", user);        // overlord only
        let msg = "", rmsg = "", regMsg = "", report = null;
        if (request.method === "POST") {
          if (!sameOrigin(request, url)) return notFound("Save from this page.", user);
          const f = await request.formData(), theme = String(f.get("theme") || ""), short = String(f.get("short") || "").trim().slice(0, 20);
          const rc = String(f.get("steward_role") || "").trim(), pr = String(f.get("producer_role") || "").trim(), so = String(f.get("official_role") || "").trim();
          const act = String(f.get("action") || ""), by = `discord:${user.id}:${user.name}`;
          if (act === "roles") {
            // which Discord roles are the drivers' roles: saved here, tested with Test the bot
            const KEYS = [["verified_role", "Verified"], ["unverified_role", "Unverified"], ["pitcrew_role", "Pit Crew"], ["warrior_role", "GLR Warrior"]];
            const v = Object.fromEntries(KEYS.map(([k]) => [k, f.has(k) ? String(f.get(k) || "").trim() : ""])), staff = (await staffRoles(db, env)).filter(x => x.label !== "Pit Crew" && x.label !== "GLR Warrior");
            const wrong = KEYS.find(([k]) => v[k] && !isRoleId(v[k])), clash = KEYS.map(([k, label]) => ({ label, hit: staff.find(x => x.id === v[k]) })).find(x => x.hit);
            const set = KEYS.map(([k]) => v[k]).filter(Boolean), taken = (await listSeries(db)).find(s => s.driver_role && set.includes(s.driver_role));
            if (wrong) rmsg = `The ${wrong[1]} role should be a Discord role ID (numbers only), or empty. Nothing was saved.`;
            else if (clash) rmsg = `The ${clash.label} role can't be the ${clash.hit.label} role. Nothing was saved.`;
            else if (new Set(set).size !== set.length) rmsg = "Verified, Unverified, Pit Crew and GLR Warrior have to be different roles. Nothing was saved.";
            else if (taken) rmsg = `That role is already ${taken.short_name}'s drivers' role. Nothing was saved.`;
            else {
              for (const [k, label] of KEYS) if (v[k] !== (await getSetting(db, k) || "")) {
                await setSetting(db, k, v[k]);
                await logChange(db, { by, kind: "series", summary: v[k] ? `${label} role (Discord) set to ${v[k]}` : `${label} role (Discord) removed` });
              }
              rmsg = "Saved the driver roles. Press Test the bot to check them.";
            }
          } else if (act === "registration") {
            const on = f.has("registration_open") ? "1" : "";
            if (on && !await getSetting(db, "verified_role")) regMsg = "Save the Verified role first: registering gives that role. Nothing was saved.";
            else if (on && !botConfigured(env)) regMsg = "The bot's password isn't in Cloudflare yet, so the site can't give roles. Nothing was saved.";
            else {
              if (on !== (await getSetting(db, "registration_open") || "")) { await setSetting(db, "registration_open", on); await logChange(db, { by, kind: "series", summary: on ? "Driver registration opened" : "Driver registration closed" }); }
              regMsg = on ? "Saved. Registration is open." : "Saved. Registration is closed: only you can use the Register page.";
            }
          } else if (act === "bot_test") report = await checkBot(env, await botPlan(db, env));
          else if (!THEMES[theme]) msg = "Pick a theme.";
          else if (rc && !/^\d{5,25}$/.test(rc)) msg = "The Race Control role should be a Discord role ID (numbers only), or empty.";
          else if (pr && !/^\d{5,25}$/.test(pr)) msg = "The Producer role should be a Discord role ID (numbers only), or empty.";
          else if (so && !/^\d{5,25}$/.test(so)) msg = "The Series Director role should be a Discord role ID (numbers only), or empty.";
          else {
            await setSetting(db, "theme", theme); await setSetting(db, "league_short", short || "GLR");
            if (rc !== await getSetting(db, "steward_role")) {
              await setSetting(db, "steward_role", rc);
              await logChange(db, { by: `discord:${user.id}:${user.name}`, kind: "series", summary: rc ? `Race Control role set to ${rc}` : "Race Control role removed" });
            }
            if (pr !== (await getSetting(db, "producer_role") || "")) {
              await setSetting(db, "producer_role", pr);
              await logChange(db, { by: `discord:${user.id}:${user.name}`, kind: "series", summary: pr ? `Producer role set to ${pr}` : "Producer role removed" });
            }
            if (so !== (await getSetting(db, "official_role") || "")) {
              await setSetting(db, "official_role", so);
              await logChange(db, { by: `discord:${user.id}:${user.name}`, kind: "series", summary: so ? `Series Director role set to ${so}: Series Directors are now assigned on the Accounts page` : "Series Director role removed: nobody is a Series Director until it's saved again" });
            }
            const helpOff = f.get("help_on") ? "" : "1";
            if (helpOff !== (await getSetting(db, "help_off") || "")) {
              await setSetting(db, "help_off", helpOff);
              await logChange(db, { by: `discord:${user.id}:${user.name}`, kind: "series", summary: helpOff ? "Help chat turned off" : "Help chat turned on" });
            }
            themeCache = null;
            await logChange(db, { by: `discord:${user.id}:${user.name}`, kind: "series", summary: `Site theme set to ${THEMES[theme].label}${short ? `, short name ${short}` : ""}` });
            msg = "Saved.";
          }
        }
        const cur = await siteTheme(db, new URL(url.origin + BASE));
        return settingsPage(cur.theme, cur.short, user, msg, await getSetting(db, "steward_role"), await getSetting(db, "producer_role"), await getSetting(db, "official_role"),
          { on: await getSetting(db, "help_off") !== "1", key: !!env.ANTHROPIC_API_KEY },
          { verified_role: await getSetting(db, "verified_role"), unverified_role: await getSetting(db, "unverified_role"), pitcrew_role: await getSetting(db, "pitcrew_role"), warrior_role: await getSetting(db, "warrior_role"), bot: botConfigured(env), msg: rmsg, report,
            open: await getSetting(db, "registration_open") === "1", regMsg, count: await countRegistrations(db) });
      }
      if (path === `${BASE}/history`) {
        if (!user) return Response.redirect(`${url.origin}${BASE}/login?back=${BASE}/history`, 302);
        if (!user.official) return notFound("History is for Series Directors and Admins.", user);
        // the overlord sees everything; admins see every series' changes (not accounts, settings or keys); directors their series
        const every = await listSeries(db), mine = user.overlord ? null : user.admin ? every.map(x => x.id) : user.directs;
        const choices = every.filter(x => !mine || mine.includes(x.id));
        const only = url.searchParams.get("series") ? choices.find(x => x.slug === url.searchParams.get("series")) || null : null;   // one series (the Director tab's link)
        return historyPage(await listChanges(db, { seriesIds: only ? [only.id] : mine }), user, only, choices);
      }
      if ((m = path.match(/^\/drivers\/(\d+)\/info$/))) {
        const d = await getDriver(db, Number(m[1]));
        if (!d) return notFound("No such driver.", user);
        if (!user) return Response.redirect(`${url.origin}${BASE}/login?back=${encodeURIComponent(path)}`, 302);
        if (!canEditDriver(user, d)) return notFound("Only the driver (signed in and linked to this driver), an Admin or their series' Series Director can change this.", user);
        let msg = "";
        if (request.method === "POST" && sameOrigin(request, url)) {
          const f = await request.formData();
          const changed = await saveProfile(db, d.cust_id, Object.fromEntries(Object.keys(PROFILE_FIELDS).map(k => [k, f.get(k)])), `discord:${user.id}:${user.name}`);
          if (changed.length) await logChange(db, { by: `discord:${user.id}:${user.name}`, kind: "driver", summary: `${user.cust === d.cust_id ? `${d.name} updated their` : `${user.name} updated ${d.name}'s`} driver info (${changed.join(", ")})` });
          msg = changed.length ? "Saved. It's on the driver page now." : "Saved. Nothing had changed.";
          d.profile = (await getDriver(db, d.cust_id)).profile;
        }
        return profilePage(d, user, msg);
      }
      if ((m = path.match(/^\/drivers\/(\d+)$/))) {
        const cust = Number(m[1]);
        let msg = "";
        if (request.method === "POST") {
          if (!user || !user.admin || !sameOrigin(request, url)) return notFound("Only Admins can merge drivers.", user);
          const f = await request.formData(), who = `discord:${user.id}:${user.name}`;
          try {
            if (f.get("action") === "separate") {
              const from = Number(f.get("from")), n = await separateDriver(db, cust, from);
              const [ka, kb] = await Promise.all([getDriver(db, cust), getDriver(db, from)]);
              await logChange(db, { by: who, kind: "separate", summary: `Drivers separated again: ${kb ? kb.name : ""} (${from}) got ${n} race${n === 1 ? "" : "s"} back from ${ka ? ka.name : ""} (${cust})` });
              msg = `Separated: iRacing ID ${from} has its ${n} race${n === 1 ? "" : "s"} back.`;
            } else {
              const other = Number((/(\d{3,})\)?\s*$/.exec(String(f.get("other") || "")) || [])[1]);
              const r = await mergeDrivers(db, cust, other, who);
              await logChange(db, { by: who, kind: "merge", summary: `Drivers merged: ${r.merged} (${other}) into ${r.kept} (${cust})` });
              msg = `Merged: ${r.merged}'s races are now on this driver.`;
            }
          } catch (e) { msg = e.message; }
        }
        let d = await getDriver(db, cust);
        if (!d) {
          const added = (await listRoster(db)).filter(r => r.cust_id === cust);
          if (!added.length) return notFound("No driver with that iRacing ID has raced here yet.", user);
          d = { cust_id: cust, name: added[0].name, names: [], races: [] };
        }
        const discord = user && user.official ? await linkedAccount(db, cust) : null;
        await addSeriesPoints(db, d);
        return driverPage(d, user, user && user.admin ? { aliases: await aliasesOf(db, cust), all: await findDrivers(db), msg, discord } : { discord });
      }
      if ((m = path.match(/^\/api\/standings\/([a-z0-9-]+)$/))) {
        const sr = await getSeries(db, m[1]);
        if (!sr) return json({ ok: false, error: "No such series" }, 404);
        const seasons = await seasonsOf(db, sr.id), season = pickSeason(seasons, url);
        if (!season) return json({ ok: true, series: sr.short_name, season: null, groups: [] });
        const st = await seasonStandings(db, sr, season);
        return json({ ok: true, series: sr.short_name, season: { id: season.id, name: season.name }, rules: st.rules, groups: st.groups, adjustments: st.adj });
      }
      if (path === `${BASE}/schedule`) { const off = new Set((await listSeries(db)).filter(x => !shown(x, user)).map(x => x.id));
        return leagueSchedulePage((await upcoming(db)).filter(r => !off.has(r.series_id)), user); }
      if (path === `${BASE}/api/schedule`) return json({ ok: true, races: (await upcoming(db)).filter(r => !hiddenIds.has(r.series_id)).map(r => ({ series: r.short_name, slug: r.slug, startsAt: r.starts_at, track: r.track, notes: r.notes })) });
      // a season's schedule picture, read into lines for the Schedule tab's paste box (schedule-picture.js). Adds nothing itself.
      if ((m = path.match(/^\/([a-z0-9-]+)\/schedule\/picture$/))) {
        const sr = await getSeries(db, m[1]);
        if (!sr) return json({ ok: false, error: "No such series" }, 404);
        if (request.method !== "POST") return json({ ok: false, error: "Use POST." }, 405);
        if (!user) return json({ ok: false, error: "Sign in again." }, 401);
        if (!canEdit(user, sr) || !sameOrigin(request, url)) return json({ ok: false, error: "You can't change this series." }, 403);
        if (!env.ANTHROPIC_API_KEY) return json({ ok: false, error: "The picture reader isn't set up. Type the races in." }, 503);
        const form = await request.formData().catch(() => null), file = form && form.get("file");
        if (!file || typeof file === "string") return json({ ok: false, error: "No picture was sent." }, 400);
        if (file.size > PICTURE_MAX_BYTES) return json({ ok: false, error: "That picture is too big (5 MB at most). Save a smaller copy, or type the races in." }, 400);
        const bytes = new Uint8Array(await file.arrayBuffer()), type = pictureType(bytes);
        if (!type) return json({ ok: false, error: "That isn't a picture the reader takes. Use a PNG or JPG." }, 400);
        const used = await picturesToday(db, user.id);
        if (used >= PICTURE_PER_DAY) return json({ ok: false, error: `That's today's ${PICTURE_PER_DAY} pictures. Type the races in, or try again tomorrow.` }, 429);
        let lines = [], err = "";
        try { lines = await readSchedulePicture(env, bytes, type); } catch (e) { err = e.message; }
        await logPicture(db, { id: user.id, seriesId: sr.id, races: lines.length });
        if (err) return json({ ok: false, error: err }, 502);
        return json({ ok: true, races: lines.length, lines: lines.join("\n") });
      }
      if ((m = path.match(/^\/(?:api\/series\/)?([a-z0-9-]+)\/schedule$/))) {
        const sr = await getSeries(db, m[1]), api = path.startsWith(`${BASE}/api/`);
        if (!sr) return api ? json({ ok: false, error: "No such series" }, 404) : notFound("No series at that address.", user);
        let msg = "";
        if (request.method === "POST" && !api) {
          if (!canEdit(user, sr) || !sameOrigin(request, url)) return notFound("You can't change this series.", user);
          const f = await request.formData(), who = `discord:${user.id}:${user.name}`;
          // Races added go into the season the season box shows (Dec 2026); a series with one season has no box, and its
          // lines are placed by date. A line's own season can be changed on its Edit line.
          const pSeasons = await seasonsOf(db, sr.id), into = pSeasons.length > 1 ? pickSeason(pSeasons, url) : null;
          const moved = pSeasons.find(se => se.id === Number(f.get("season")));
          try {
            if (f.get("edit")) {
              const r = await editSchedule(db, sr.id, Number(f.get("edit")), { date: f.get("date"), time: f.get("time"), track: f.get("track"), layout: f.get("layout"), length: f.get("length"), notes: f.get("notes"), season: moved ? moved.id : null });
              await logChange(db, { by: who, seriesId: sr.id, kind: "schedule", summary: `Schedule line changed: ${r.track}, ${day(r.at)}` });
              msg = `Saved ${r.track}.`;
            } else if (f.get("remove")) {
              const r = await deleteSchedule(db, sr.id, Number(f.get("remove")));
              if (r) await logChange(db, { by: who, seriesId: sr.id, kind: "schedule", summary: `Removed from the schedule: ${r.track}, ${day(r.starts_at)}` });
              msg = "Removed.";
            } else if (f.has("bulk")) {
              const n = await addScheduleLines(db, sr.id, f.get("bulk"), who, into && into.id);
              await logChange(db, { by: who, seriesId: sr.id, kind: "schedule", summary: `${n} race${n === 1 ? "" : "s"} added to the schedule${into ? ` (${into.name})` : ""}` });
              msg = `Added ${n} race${n === 1 ? "" : "s"}${into ? ` to ${into.name}` : ""}.`;
            } else {
              const r = await addSchedule(db, sr.id, { date: f.get("date"), time: f.get("time"), track: f.get("track"), layout: f.get("layout"), length: f.get("length"), notes: f.get("notes"), season: into && into.id }, who);
              await logChange(db, { by: who, seriesId: sr.id, kind: "schedule", summary: `Added to the schedule: ${r.track}, ${day(r.at)}${into ? ` (${into.name})` : ""}` });
              msg = `Added ${r.track}${into ? ` to ${into.name}` : ""}.`;
            }
            // Saved: send the browser to a fresh copy of the page, so reloading it can't send the form again.
            // Gen 4, Dec 6, 2026: the page reloads itself after "Upload results", and each reload added the
            // race that had been added last (Legacy Texas, a dozen times).
            return Response.redirect(`${url.origin}${path}?${/^-?\d+$/.test(url.searchParams.get("season") || "") ? `season=${url.searchParams.get("season")}&` : ""}done=${encodeURIComponent(msg)}`, 303);
          } catch (e) { msg = e.message; }
        } else if (!api && /^(Added|Removed|Saved) /.test(url.searchParams.get("done") || "")) msg = url.searchParams.get("done").slice(0, 160);
        const rows = await listSchedule(db, sr.id);
        if (api) return json({ ok: true, series: sr.short_name, races: rows.map(r => ({ startsAt: r.starts_at, track: r.track, layout: r.layout, length: r.length, notes: r.notes, subsessionId: r.subsession_id || null })) });
        const w = new Map((await listEvents(db, { series: sr.id })).map(e => [e.subsession_id, e.winners]));
        const schedSeasons = await seasonsOf(db, sr.id);
        return schedulePage(sr, rows, w, user, msg, ((await upcomingSeason(db, sr.id)) || {}).name || "", !!env.ANTHROPIC_API_KEY, schedSeasons, pickSeason(schedSeasons, url));
      }
      if ((m = path.match(/^\/([a-z0-9-]+)\/widget\/(standings|teams|schedule|results)$/))) {
        const sr = await getSeries(db, m[1]);
        if (!sr) return new Response("No such series", { status: 404 });
        const rows = Math.max(1, Math.min(60, Number(url.searchParams.get("rows")) || 10));
        const opts = { bg: url.searchParams.get("bg") === "page" ? "page" : "transparent", refresh: Math.max(0, Math.min(3600, Number(url.searchParams.get("refresh")) || 0)) };
        if (opts.refresh && opts.refresh < 30) opts.refresh = 30;
        if (m[2] === "standings") {
          const seasons = await seasonsOf(db, sr.id), season = pickSeason(seasons, url);
          return widgetPage(`${sr.short_name} standings`, standingsWidget(sr, season, season && await seasonStandings(db, sr, season), rows, url.searchParams.get("class") || ""), opts);
        }
        if (m[2] === "teams") {
          if (!sr.teams) return new Response("This series doesn't have team points", { status: 404 });
          const seasons = await seasonsOf(db, sr.id), season = pickSeason(seasons, url), teams = season ? await getTeams(db, sr.id, season.id) : [];
          return widgetPage(`${sr.short_name} team standings`, teamsWidget(sr, season, teams.length ? teamStandings(teams, await seasonStandings(db, sr, season)) : null, rows), opts);
        }
        if (m[2] === "schedule") return widgetPage(`${sr.short_name} schedule`, scheduleWidget(sr, await listSchedule(db, sr.id), rows), opts);
        const last = (await listEvents(db, { series: sr.id, limit: 1 }))[0];
        return widgetPage(`${sr.short_name} results`, resultsWidget(sr, last && await getEvent(db, last.subsession_id), rows), opts);
      }
      if ((m = path.match(/^\/([a-z0-9-]+)\/director$/))) {
        const sr = await getSeries(db, m[1]);
        if (!sr) return notFound("No such series.", user);
        if (!user) return Response.redirect(`${url.origin}${BASE}/login?back=${encodeURIComponent(path)}`, 302);
        if (!canEdit(user, sr)) return notFound("This page is for the series' Series Directors.", user);
        const seasonList = await seasonsOf(db, sr.id), nowSeason = seasonList.find(se => !se.upcoming) || null;
        let msg = "";
        if (request.method === "POST") {
          const f = await request.formData(), sub = Number(f.get("sub")), n = Number(f.get("n"));
          if (f.get("action") === "drift_ok" && sub && n > 0 && nowSeason && (await seasonEvents(db, nowSeason.id)).some(e => e.subsession_id === sub)) {
            await setSetting(db, `drift_ok_${sub}`, n);
            await logChange(db, { by: `discord:${user.id}:${user.name}`, seriesId: sr.id, sub, kind: "rules", summary: `Points check: ${n} result${n === 1 ? "" : "s"} that differ from iRacing's points left as they are` });
            msg = "Left as it is. It comes back only if the number of differences changes.";
          }
          if (f.get("action") === "drift_ok_all" && nowSeason) {
            const st = await seasonStandings(db, sr, nowSeason), all = pointsHealth(st.rules, st.events, st, await pointsExtras(db, nowSeason.id)).drift;
            for (const d of all) await setSetting(db, `drift_ok_${d.event.subsession_id}`, d.n);
            if (all.length) await logChange(db, { by: `discord:${user.id}:${user.name}`, seriesId: sr.id, kind: "rules", summary: `Points check: differences from iRacing's points in ${all.length} race${all.length === 1 ? "" : "s"} left as they are` });
            msg = "Left as they are. A race comes back only if the number of differences in it changes.";
          }
        }
        // the points check never stops the tab from opening
        const points = nowSeason ? await (async () => { const st = await seasonStandings(db, sr, nowSeason);
          return { season: nowSeason, ...pointsHealth(st.rules, st.events, st, await pointsExtras(db, nowSeason.id)) }; })().catch(e => { console.log(`points check failed for ${sr.slug}: ${e && e.message}`); return null; }) : null;
        return directorPage(sr, seasonList, user, { points, msg, seasonId: (pickSeason(seasonList, url) || {}).id || null,
          provisional: (await listEvents(db, { series: sr.id })).filter(e => e.status !== "official"),
          protests: await listProtests(db, { seriesIds: [sr.id], open: true }),
          queue: await queueFor(db, sr.id),
          changes: await listChanges(db, { seriesIds: [sr.id], limit: 10 }),
          missed: await missedResults(db, sr.id),
          signup: await (async () => { const round = await currentRound(db, sr.id); if (!round) return null;
            return { round, waiting: (await listSignups(db, round.id)).filter(x => x.status === "pending").length, flags: await raceFlags(db, round) }; })(),
        });
      }
      if ((m = path.match(/^\/([a-z0-9-]+)\/embed$/))) {
        const sr = await getSeries(db, m[1]);
        if (!sr) return notFound("No series at that address.", user);
        const classes = [...new Set((await seriesEvents(db, sr.id)).slice(-3).flatMap(e => e.results.map(r => r.car_class || "")))].filter(Boolean);
        return embedPage(sr, user, classes);
      }
      if (path === `${BASE}/drivers`) return leagueDriversPage(await leagueDrivers(db, user), user);
      if (path === `${BASE}/api/drivers`) return json({ ok: true, drivers: await leagueDrivers(db, null) });
      // GET /api/series/<series>/points: the season's points rules, for the overlay's live points (Nov 2026).
      // source "iracing" means iRacing's league points: the site has no table to give, so the overlay keeps its own.
      if ((m = path.match(/^\/api\/series\/([a-z0-9-]+)\/points$/))) {
        const sr = await getSeries(db, m[1]);
        if (!sr) return json({ ok: false, error: "No such series" }, 404);
        const season = pickSeason(await seasonsOf(db, sr.id), url);
        const rules = cleanRules((season && (await getRules(db, season.id, sr.id)).rules) || DEFAULT_RULES), po = rules.playoffs;
        return json({ ok: true, series: sr.short_name, season: season && { id: season.id, name: season.name },
          source: rules.points.source, table: rules.points.table, others: rules.points.others, zeroLaps: rules.points.zeroLaps, bonus: rules.bonus, qualifying: rules.qualifying,
          // for the overlay's live points and playoff cut line (Nov 2026). Not playoffs.out: it names drivers.
          drops: rules.drops, byClass: rules.byClass, ties: rules.ties,
          playoffs: { enabled: po.enabled, field: po.field, regularRaces: po.regularRaces, minStarts: po.minStarts, winIn: po.winIn, seedBonus: po.seedBonus, winBonus: po.winBonus,
            rounds: po.rounds.map(r => ({ name: r.name, races: r.races, drivers: r.drivers })) } });
      }
      if ((m = path.match(/^\/(?:api\/series\/)?([a-z0-9-]+)\/(stats|drivers)$/))) {
        const sr = await getSeries(db, m[1]), api = path.startsWith(`${BASE}/api/`);
        if (!sr) return api ? json({ ok: false, error: "No such series" }, 404) : notFound("No series at that address.", user);
        if (m[2] === "stats") {
          const seasons = await seasonsOf(db, sr.id), all = url.searchParams.get("season") === "all";
          const season = all ? null : pickSeason(seasons, url);
          const evs = await seriesEvents(db, sr.id, all ? null : season && season.id);
          const rows = season || all ? computeStats(evs) : [];
          if (api) return json({ ok: true, series: sr.short_name, season: all ? "all" : season && { id: season.id, name: season.name }, races: evs.length, drivers: rows });
          return statsPage(sr, seasons, all ? "all" : season && season.id, rows, evs.length, user);
        }
        let msg = "";
        if (request.method === "POST" && !api) {
          if (!canEdit(user, sr) || !sameOrigin(request, url)) return notFound("You can't change this series.", user);
          const f = await request.formData(), who = `discord:${user.id}:${user.name}`;
          try {
            if (f.get("remove")) {
              const n = await removeRoster(db, sr.id, Number(f.get("remove")));
              await logChange(db, { by: who, seriesId: sr.id, kind: "roster", summary: `Driver removed from the list: ${n || f.get("remove")}` });
              msg = `Removed ${n || "the driver"} from the list.`;
            } else {
              const r = await addRoster(db, sr.id, { cust: f.get("cust"), name: f.get("name"), number: f.get("number") }, who);
              await logChange(db, { by: who, seriesId: sr.id, kind: "roster", summary: `Driver added to the list: ${r.name} (${r.cust})${r.number ? ` #${r.number}` : ""}` });
              msg = `Added ${r.name}.`;
            }
          } catch (e) { msg = e.message; }
        }
        // the Drivers tab follows the season box: who raced that season, or everyone with "All seasons". The data address
        // and a series with one season keep the whole list.
        const dSeasons = await seasonsOf(db, sr.id), dAll = api || dSeasons.length < 2 || url.searchParams.get("season") === "all", dSeason = dAll ? null : pickSeason(dSeasons, url);
        const [rows, allRoster] = await Promise.all([seriesEvents(db, sr.id, dSeason ? dSeason.id : null).then(computeStats), listRoster(db, sr.id)]);
        // drivers added by hand haven't raced: they're listed with everyone, the season being raced and the upcoming one
        const roster = dAll || dSeason.upcoming || dSeason === dSeasons[0] ? allRoster : [];
        if (api) return json({ ok: true, series: sr.short_name, drivers: rows.map(r => ({ custId: r.custId, name: r.name, number: r.number, starts: r.starts, wins: r.wins, first: r.first, last: r.last })),
          added: roster.map(r => ({ custId: r.cust_id, name: r.name, number: r.car_number })) });
        const round = await currentRound(db, sr.id);
        // the entry list from signups shows with the upcoming season, or with the season being raced when there's none
        const dUp = dSeasons.find(se => se.upcoming);
        const showEntry = round && (dSeasons.length < 2 || (dSeason && (dSeason.upcoming || (dSeason === dSeasons[0] && !dSeasons.some(se => se.upcoming)))));
        return seriesDriversPage(sr, rows, roster, user, msg, showEntry ? { round, list: activeOf(await listSignups(db, round.id)) } : null,
          dSeasons, dSeasons.length < 2 ? null : dAll ? "all" : dSeason.id, dSeason ? dSeason.name : "",
          // the entry list is with the upcoming season: say so where it isn't shown, so signups aren't missed
          round && !showEntry && dUp ? `<p class="tag">Signups for ${esc(round.name)}: <a href="${BASE}/${esc(sr.slug)}/drivers?season=${dUp.id}">see its entry list</a>.</p>` : "");
      }
      if ((m = path.match(/^\/([a-z0-9-]+)\/(standings|teams)\/card$/))) {          // the picture for Discord (standings cards, above)
        const sr = await getSeries(db, m[1]);
        const seasons = sr ? await seasonsOf(db, sr.id) : [], season = sr && pickSeason(seasons, url);
        if (!sr || !season || (m[2] === "teams" && !sr.teams)) return notFound("No standings at that address.", user);
        const st = await seasonStandings(db, sr, season);
        return m[2] === "teams" ? teamsCard(sr, season, teamStandings(await getTeams(db, sr.id, season.id), st), url.origin) : standingsCard(sr, season, st, url.origin);
      }
      if ((m = path.match(/^\/([a-z0-9-]+)\/(standings|rules|penalties|teams)$/))) {
        const sr = await getSeries(db, m[1]);
        if (!sr) return notFound("No series at that address.", user);
        const seasons = await seasonsOf(db, sr.id), season = pickSeason(seasons, url);
        const back = () => Response.redirect(`${url.origin}${path}${seasons.length > 1 ? `?season=${season.id}` : ""}`, 303);
        if (request.method === "POST" && (!season || !canEdit(user, sr) || !sameOrigin(request, url))) return notFound("You can't change this series.", user);
        if (m[2] === "standings") return standingsPage(sr, seasons, season, season && await seasonStandings(db, sr, season), user);
        if (m[2] === "teams") {
          if (!sr.teams) return notFound("This series doesn't have team points.", user);
          if (!season) return teamsPage(sr, seasons, null, user);
          if (url.searchParams.has("csv")) return new Response(teamsCsv(await getTeams(db, sr.id, season.id)), { headers: {
            "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="${sr.slug}-teams.csv"`, "cache-control": "no-store" } });
          let problems = [], msg = "";
          if (request.method === "POST") {
            const f = await request.formData(), file = f.get("file");
            let r = null;
            if (f.get("action") === "clear") r = { teams: [], problems: [] };
            else if (!file || typeof file === "string" || !file.size) msg = "Pick a CSV file to upload.";
            else if (file.size > 200000) msg = "That file is too big to be a team list.";
            else r = parseTeams(await file.text(), await driversForMatching(db, sr.id));
            if (r) {
              problems = r.problems;
              if (!problems.length) {
                await saveTeams(db, sr.id, season.id, r.teams);
                const n = r.teams.reduce((a, t) => a + t.custs.length, 0);
                await logChange(db, { by: `discord:${user.id}:${user.name}`, seriesId: sr.id, kind: "series", summary: r.teams.length ? `Teams for ${season.name} saved: ${r.teams.length} teams, ${n} drivers` : `Teams for ${season.name} removed` });
                msg = r.teams.length ? `Saved: ${r.teams.length} teams, ${n} drivers.` : "Saved: this season has no teams now.";
              }
            }
          }
          const teams = await getTeams(db, sr.id, season.id);
          const ts = teams.length ? teamStandings(teams, (await seasonStandings(db, sr, season))) : null;
          return teamsPage(sr, seasons, season, user, { teams, ts, problems, msg });
        }
        if (m[2] === "rules") {
          const info = season ? await getRules(db, season.id, sr.id) : {};
          const events = season ? await seasonEvents(db, season.id) : [];
          let rules = cleanRules(info.rules || DEFAULT_RULES);
          if (request.method === "POST") {
            const f = await request.formData(), by = `discord:${user.id}:${user.name}`, a = f.get("action");
            if (a === "season_add" || a === "season_remove" || a === "season_lead" || a === "season_unlead") {
              let note;
              try {
                if (a === "season_lead" || a === "season_unlead") {
                  const r = await setLeadUp(db, sr.id, a === "season_lead");
                  note = a === "season_lead" ? `Moved on: every tab of ${sr.short_name} opens on ${r.name} now.` : `Saved: the tabs open on the last season raced again, until ${r.name} has results.`;
                  await logChange(db, { by, seriesId: sr.id, kind: "rules", summary: a === "season_lead" ? `Moved on to ${r.name}: it opens first on every tab` : `Went back from ${r.name}: the last season raced opens first again` });
                } else if (a === "season_add") {
                  if (sr.past) throw new Error(`${sr.short_name} is a past series: it doesn't get new seasons.`);
                  const r = await setUpcomingSeason(db, sr.id, f.get("name"));
                  note = r.created ? `Added ${r.name}. Pick it at the top of this tab to set its rules.` : r.was === r.name ? "Saved." : `Renamed ${r.was} to ${r.name}.`;
                  if (r.created || r.was !== r.name) await logChange(db, { by, seriesId: sr.id, kind: "rules", summary: r.created ? `Season added: ${r.name}` : `Season renamed: ${r.was} to ${r.name}` });
                } else {
                  const nm = await removeUpcomingSeason(db, sr.id);
                  note = `Removed ${nm}.`;
                  await logChange(db, { by, seriesId: sr.id, kind: "rules", summary: `Season removed: ${nm}` });
                }
              } catch (e) { note = e.message; }
              const list = await seasonsOf(db, sr.id), cur = list.find(se => se.id === season.id) || list[0];
              const inf = await getRules(db, cur.id, sr.id);
              return rulesPage(await getSeries(db, sr.slug), list, cur, inf, cleanRules(inf.rules || DEFAULT_RULES), await seasonEvents(db, cur.id), user, note);
            }
            if (a === "out_add" || a === "out_remove") {
              const cust = Number(f.get("cust")), reason = String(f.get("reason") || "").trim().slice(0, 120);
              const name = (events.flatMap(e => e.results).find(r => r.cust_id === cust) || {}).name || String(cust);
              let note;
              if (a === "out_add") {
                if (!cust || !reason) return rulesPage(sr, seasons, season, info, rules, events, user, "Pick the driver and say why.");
                rules = cleanRules({ ...rules, playoffs: { ...rules.playoffs, out: [...rules.playoffs.out.filter(o => o.cust !== cust), { cust, reason }] } });
                note = `Taken out of the playoffs: ${name} (${reason})`;
              } else {
                rules = cleanRules({ ...rules, playoffs: { ...rules.playoffs, out: rules.playoffs.out.filter(o => o.cust !== cust) } });
                note = `Put back in the playoff picture: ${name}`;
              }
              await saveRules(db, season.id, rules, by);
              await logChange(db, { by, seriesId: sr.id, kind: "rules", summary: `${note}, ${season.name}` });
              return rulesPage(sr, seasons, season, { rules, own: true, updatedAt: new Date().toISOString() }, rules, events, user, note + ".");
            }
            const keepOut = rules.playoffs.out;               // the form doesn't carry the not-in-the-playoffs list: keep it
            const was = rules.points.source;
            rules = rulesFromForm(f, events);
            rules.playoffs.out = keepOut;
            // iRacing's league points is only kept by a season already on it (Dec 2026): a season on its own table
            // or on field size can't be moved to it, whatever the form sends
            if (rules.points.source === "iracing" && was !== "iracing") rules.points.source = was;
            const bad = rulesProblems(rules);
            if (bad.length) return rulesPage(sr, seasons, season, info, rules, events, user, "Not saved: " + bad.join(" "));
            await saveRules(db, season.id, rules, `discord:${user.id}:${user.name}`);
            await logChange(db, { by: `discord:${user.id}:${user.name}`, seriesId: sr.id, kind: "rules", summary: `Rules saved for ${season.name}` });
            return rulesPage(sr, seasons, season, { rules, own: true, updatedAt: new Date().toISOString() }, rules, events, user, "Saved. Standings use these rules now.");
          }
          return rulesPage(sr, seasons, season, info, rules, events, user);
        }
        const events = season ? await seasonEvents(db, season.id) : [];
        if (request.method === "POST") {
          const f = await request.formData();
          try {
            const who = `discord:${user.id}:${user.name}`;
            if (f.get("delete")) {
              const a = (await listAdjustments(db, season.id)).find(x => x.id === Number(f.get("delete")));
              await deleteAdjustment(db, season.id, Number(f.get("delete")));
              if (a) await logChange(db, { by: who, seriesId: sr.id, sub: a.subsession_id, kind: "unpenalty", summary: `Penalty removed: ${a.name || a.cust_id} ${a.points} points at ${a.track} (${a.reason})` });
            } else {
              await addAdjustment(db, season.id, { sub: Number(f.get("sub")), cust: Number(f.get("cust")), points: f.get("points"), reason: f.get("reason") }, `discord:${user.id}:${user.name}`);
              if (sr.hook_penalties) {
                const a = await db.prepare(`SELECT a.*, r.name, r.car_number FROM adjustments a JOIN results r ON r.subsession_id = a.subsession_id AND r.cust_id = a.cust_id
                    AND r.session = 'race' WHERE a.subsession_id = ? ORDER BY a.id DESC LIMIT 1`).bind(Number(f.get("sub"))).first();
                const ev = await getEvent(db, Number(f.get("sub")));
                if (a && ev) { await enqueue(db, sr.id, "penalties", "penalty", ev.subsession_id, penaltyPost(sr, ev, a, url.origin)); kick(); }
              }
              const ev2 = await getEvent(db, Number(f.get("sub"))), who2 = ev2 && (ev2.sessions.race || []).find(r => r.cust_id === Number(f.get("cust")));
              await logChange(db, { by: who, seriesId: sr.id, sub: Number(f.get("sub")), kind: "penalty",
                summary: `Penalty: ${who2 ? who2.name : f.get("cust")} ${Number(f.get("points")) > 0 ? "+" : ""}${Math.round(Number(f.get("points")))} points at ${ev2 ? ev2.track : ""} (${String(f.get("reason")).trim()})` });
            }
            return back();
          } catch (e) { return penaltiesPage(sr, seasons, season, await listAdjustments(db, season.id), events, user, e.message); }
        }
        return penaltiesPage(sr, seasons, season, season ? await listAdjustments(db, season.id) : [], events, user);
      }
      if ((m = path.match(/^\/([a-z0-9-]+)\/edit$/))) {
        const sr = await getSeries(db, m[1]);
        if (!sr) return notFound("No series at that address.", user);
        if (!user) return Response.redirect(`${url.origin}${BASE}/login?back=${encodeURIComponent(path)}`, 302);
        if (!canEdit(user, sr)) return notFound("You can't change this series.", user);
        if (request.method === "POST") {
          if (!sameOrigin(request, url)) return seriesEditPage(sr, user, "Save from this page.");
          const f = await request.formData(), act = f.get("action");
          if (act === "delete_series") {
            if (!user.overlord) return notFound("Check the link.", user);          // overlord only: to anyone else it isn't there
            if (String(f.get("confirm") || "").trim().toLowerCase() !== sr.short_name.toLowerCase())
              return seriesEditPage(sr, user, `Type ${sr.short_name} to confirm. Nothing was deleted.`, await queueFor(db, sr.id), "", await dirOpts(db, sr.id, env, user));
            const r = await deleteSeries(db, sr.id);
            const n = (v, one) => `${v} ${one}${v === 1 ? "" : "s"}`;
            await logChange(db, { by: `discord:${user.id}:${user.name}`, seriesId: r.id, kind: "series",
              summary: `Series deleted: ${r.shortName} (/${r.slug}${r.past ? ", a past series" : `, iRacing league ${r.id}`}), with ${n(r.seasons, "season")}, ${n(r.races, "race")}, ${n(r.protests, "protest")} and ${n(r.decisions, "decision")}` });
            return Response.redirect(`${url.origin}${BASE}/?done=${encodeURIComponent(`Deleted ${r.shortName}`)}`, 303);
          }
          if (act === "retire" || act === "move_season") {
            if (!user.admin) return notFound("Only Admins can do that.", user);
            const by = `discord:${user.id}:${user.name}`;
            try {
              if (act === "retire") {
                if (String(f.get("confirm") || "").trim().toLowerCase() !== sr.short_name.toLowerCase()) throw new Error(`Type ${sr.short_name} to confirm. Nothing was changed.`);
                const r = await retireSeries(db, sr.id);
                await logChange(db, { by, seriesId: r.id, kind: "series", summary: `${r.shortName} set aside as a past series: iRacing league ${r.league} is free for another series` });
                return Response.redirect(`${url.origin}${BASE}/${r.slug}/edit#league`, 303);
              }
              const r = await moveSeason(db, Number(f.get("season")), sr.id, Number(f.get("to")));
              await logChange(db, { by, seriesId: sr.id, kind: "series", summary: `Season moved to ${r.to}: ${r.name}` });
              await logChange(db, { by, seriesId: Number(f.get("to")), kind: "series", summary: `Season moved here from ${sr.short_name}: ${r.name}` });
              return seriesEditPage(await getSeries(db, sr.slug), user, "", await queueFor(db, sr.id), "", await dirOpts(db, sr.id, env, user));
            } catch (e) { return seriesEditPage(sr, user, e.message, await queueFor(db, sr.id), "", await dirOpts(db, sr.id, env, user)); }
          }
          if (act === "logo") {
            let err = "";
            try {
              if (f.get("remove")) { await setLogo(db, sr.id, "", ""); await logChange(db, { by: `discord:${user.id}:${user.name}`, seriesId: sr.id, kind: "series", summary: "Logo removed" }); }
              else {
                const file = f.get("file"), bytes = file && typeof file.arrayBuffer === "function" ? new Uint8Array(await file.arrayBuffer()) : new Uint8Array(0);
                const mime = logoType(bytes);
                if (!bytes.length) throw new Error("Choose an image file first.");
                if (!mime) throw new Error("That isn't a PNG, JPG or WebP image.");
                if (bytes.length > 500 * 1024) throw new Error(`That image is ${Math.round(bytes.length / 1024)} KB. Use one under 500 KB.`);
                let b = ""; for (let i = 0; i < bytes.length; i += 8192) b += String.fromCharCode(...bytes.subarray(i, i + 8192));
                await setLogo(db, sr.id, mime, btoa(b));
                await logChange(db, { by: `discord:${user.id}:${user.name}`, seriesId: sr.id, kind: "series", summary: "Logo uploaded" });
              }
            } catch (e) { err = e.message; }
            return seriesEditPage(await getSeries(db, sr.slug), user, err, await queueFor(db, sr.id), "", await dirOpts(db, sr.id, env, user));
          }
          if (act === "hook" || act === "retry" || act === "discard") {
            let note = "";
            try {
              const kind = String(f.get("kind") || "");
              if (act === "retry") { await retryQueued(db, sr.id, Number(f.get("id"))); await processQueue(db, 15, env); }
              else if (act === "discard") await discardQueued(db, sr.id, Number(f.get("id")));
              else if (f.get("clear")) { await setHook(db, sr.id, kind, ""); note = "Removed.";
                await logChange(db, { by: `discord:${user.id}:${user.name}`, seriesId: sr.id, kind: "webhook", summary: `Discord ${kind} posts switched off` }); }
              else if (f.get("latest")) {
                const ev = await postLatest(db, sr, kind, url.origin);
                const out = await processQueue(db, 15, env);
                const what = kind === "teams" ? "Team standings" : kind[0].toUpperCase() + kind.slice(1);
                await logChange(db, { by: `discord:${user.id}:${user.name}`, seriesId: sr.id, sub: ev.subsession_id, kind: "webhook", summary: `${what} for ${ev.track} posted to Discord by hand` });
                note = out.includes("sent") ? `Sent: ${what.toLowerCase()} for ${ev.track}, ${day(ev.start_time)}. Check the channel.` : "It didn't go through; see Waiting to post below.";
              }
              else if (f.get("test")) {
                await enqueue(db, sr.id, kind, "test", null, { embeds: [{ title: `${sr.short_name}: test post`, color: 0xFF0D40,
                  description: `This channel will get the ${sr.short_name} ${kind === "teams" ? "team standings" : kind} posts from GLR HUB.`, url: `${url.origin}${BASE}/${sr.slug}` }] });
                const out = await processQueue(db, 15, env);
                note = out.includes("sent") ? "Test sent. Check the channel." : "The test didn't go through; see Waiting to post below.";
              } else {
                const u = String(f.get("url") || "").trim();
                if (!u) throw new Error("Paste the webhook link first.");
                await setHook(db, sr.id, kind, u); note = "Saved. Press Send test to check it.";
                await logChange(db, { by: `discord:${user.id}:${user.name}`, seriesId: sr.id, kind: "webhook", summary: `Discord ${kind} webhook ${sr[`hook_${kind}`] ? "replaced" : "set"}` });
              }
            } catch (e) { note = e.message; }
            return seriesEditPage(await getSeries(db, sr.slug), user, "", await queueFor(db, sr.id), note, await dirOpts(db, sr.id, env, user));
          }
          try {
            const who = `discord:${user.id}:${user.name}`;
            if (f.has("full_name") && String(f.get("full_name") || "").trim().replace(/\s+/g, " ").slice(0, 120) !== (sr.full_name || "")) {
              const v = await setSeriesFullName(db, sr.id, f.get("full_name"));
              await logChange(db, { by: who, seriesId: sr.id, kind: "series", summary: v ? `Full name set to "${v}"` : "Full name cleared: iRacing's league name shows again" });
            }
            if (f.has("race_day") && String(f.get("race_day") || "") !== (sr.race_day || "")) {
              const d = await setSeriesRaceDay(db, sr.id, f.get("race_day"));
              await logChange(db, { by: who, seriesId: sr.id, kind: "series", summary: d ? `Race night set to ${d} nights` : "Race night cleared" });
            }
            if (user.admin && f.has("teams_form")) {
              const dr = String(f.get("driver_role") || "").trim(), pit = f.has("needs_pitcrew");
              if (dr && !isRoleId(dr)) throw new Error("The drivers' Discord role should be a role ID (numbers only), or empty. Nothing was saved.");
              const no = dr ? (await notDriverRoles(db, env)).find(x => x.id === dr) : null, other = dr ? (await listSeries(db)).find(x => x.id !== sr.id && x.driver_role === dr) : null;
              if (no) throw new Error(/Verified/i.test(no.label) ? `That's the ${no.label} role, which every registered driver gets. Pick the series' own role. Nothing was saved.` : `That's the ${no.label} role. The site never gives staff or Pit Crew roles. Nothing was saved.`);
              if (other) throw new Error(`That role is already ${other.short_name}'s drivers' role. Nothing was saved.`);
              if (dr !== (sr.driver_role || "") || pit !== !!sr.needs_pitcrew) {
                await setSeriesDiscord(db, sr.id, { driverRole: dr, needsPitCrew: pit });
                if (dr !== (sr.driver_role || "")) await logChange(db, { by: who, seriesId: sr.id, kind: "series", summary: dr ? `Drivers' Discord role set to ${dr}` : "Drivers' Discord role removed" });
                if (pit !== !!sr.needs_pitcrew) await logChange(db, { by: who, seriesId: sr.id, kind: "series", summary: pit ? "Marked as needing Pit Crew membership" : "No longer needs Pit Crew membership" });
              }
            }
            if (user.admin && f.has("teams_form") && f.has("show_len") && (f.has("broadcast") !== !!sr.broadcast || Number(f.get("show_len")) !== (Number(sr.show_len) || 1.5))) {
              const r = await setSeriesBroadcast(db, sr.id, { broadcast: f.has("broadcast"), length: f.get("show_len") });
              await logChange(db, { by: who, seriesId: sr.id, kind: "series", summary: r.broadcast ? `Marked as broadcast, ${r.length} hr shows` : "No longer marked as broadcast" });
            }
            if (user.admin && f.has("teams_form") && f.has("hidden") !== !!sr.hidden) {
              await setSeriesHidden(db, sr.id, f.has("hidden"));
              await logChange(db, { by: who, seriesId: sr.id, kind: "series", summary: f.has("hidden") ? "Hidden from the Series List" : "Shown on the Series List again" });
            }
            if (user.admin && f.has("teams_form") && f.has("teams") !== !!sr.teams) {
              await setSeriesTeams(db, sr.id, f.has("teams"));
              await logChange(db, { by: who, seriesId: sr.id, kind: "series", summary: f.has("teams") ? "Team points turned on (Teams tab)" : "Team points turned off" });
            }
            const r = await updateSeries(db, sr.id, { shortName: f.get("short_name"), slug: f.get("slug") });
            if (r.shortName !== sr.short_name || r.slug !== sr.slug)
              await logChange(db, { by: who, seriesId: sr.id, kind: "series", summary: `Name or address changed: ${sr.short_name} (/${sr.slug}) → ${r.shortName} (/${r.slug})` });
            return Response.redirect(`${url.origin}${BASE}/${r.slug}`, 303); }
          catch (e) { return seriesEditPage({ ...sr, short_name: f.get("short_name") || sr.short_name, slug: f.get("slug") || sr.slug }, user, e.message, await queueFor(db, sr.id), "", await dirOpts(db, sr.id, env, user)); }
        }
        return seriesEditPage(sr, user, "", await queueFor(db, sr.id), "", await dirOpts(db, sr.id, env, user));
      }
      if ((m = path.match(/^\/([a-z0-9-]+)$/))) { const sr = await getSeries(db, m[1]); if (sr) return seriesPage(sr, user, url, await seasonsOf(db, sr.id)); }
      return notFound("Check the link.", user);
    } catch (e) {
      console.error(e);
      return path.startsWith(`${BASE}/api/`) ? json({ ok: false, error: "Something went wrong on the server." }, 500)
        : page("Error", `<h1>Something went wrong</h1><p class="sub">Try again in a minute.</p>`, { status: 500 });
    }
  },
};

export default site;
