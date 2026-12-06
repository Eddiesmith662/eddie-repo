/*
 * Reading a season's schedule from its picture (Dec 2026). Each GLR series posts its schedule as a graphic: dates,
 * tracks, the playoff rounds. A Series Director picks that picture on the Schedule tab, Claude reads it, and the races
 * come back as lines for the "paste a whole season" box. Nothing is added here: the director checks the lines and
 * presses "Add these races" themselves. The picture is sent to Claude and not kept.
 *
 * Uses the same ANTHROPIC_API_KEY as the Help chat. The model can be changed with SCHEDULE_MODEL in Cloudflare.
 */
export const PICTURE_MODEL = "claude-haiku-5-5";
export const PICTURE_PER_DAY = 10;            // pictures per person per day (UTC)
export const PICTURE_MAX_BYTES = 5e6;
const MAX_RACES = 60;                         // the paste box takes a season at a time

// what kind of picture the bytes are, from the file itself (a file's name or type can say anything)
export function pictureType(bytes) {
  const b = bytes, at = (i, ...v) => v.every((x, k) => b[i + k] === x);
  if (b.length > 8 && at(0, 0x89, 0x50, 0x4e, 0x47)) return "image/png";
  if (b.length > 3 && at(0, 0xff, 0xd8, 0xff)) return "image/jpeg";
  if (b.length > 12 && at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x45, 0x42, 0x50)) return "image/webp";
  if (b.length > 6 && at(0, 0x47, 0x49, 0x46, 0x38)) return "image/gif";
  return "";
}

function base64(bytes) {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

const PROMPT = `This picture is a sim racing league's season schedule. List every race on it, in date order.

For each race give:
- month and day as numbers. Dates are written the US way, month first: "8.30" or "8/30" is August 30.
- year: the year if the picture shows one for that race or for the season, otherwise 0. Never guess a year.
- time: the race start time in US Eastern time, 24-hour "HH:MM", if the picture gives one (often one line for the whole schedule, like "Race 8 PM EST": use the race time, not the practice time). If it is given in another time zone, convert it to Eastern. If no race time is shown, "".
- track: the track name as written on the picture, in normal capitals ("Watkins Glen", not "WATKINS GLEN"). If the track is shown only as a logo, the name on the logo.
- layout: a track layout if one is written for that race (Oval, Road Course, a year), otherwise "".
- length: the race length if written for that race, like "100 laps" or "115 min", otherwise "".
- notes: anything else the picture says about that race, kept short. For a playoff race write the round as "Playoffs: Round of 12"; for the title race, "Championship 4" or the words used. Otherwise "".

Only list what is on the picture. Leave out sponsors, the practice time and anything that is not a race. If the picture is not a race schedule, or you cannot read it, return no races.`;

const SCHEMA = {
  type: "object", additionalProperties: false, required: ["races"],
  properties: { races: { type: "array", items: {
    type: "object", additionalProperties: false, required: ["month", "day", "year", "time", "track", "layout", "length", "notes"],
    properties: { month: { type: "integer" }, day: { type: "integer" }, year: { type: "integer" }, time: { type: "string" },
      track: { type: "string" }, layout: { type: "string" }, length: { type: "string" }, notes: { type: "string" } } } } },
};

// A date with no year gets the year that puts it nearest to today: a schedule read in December has its August races
// in the year ending and its January races in the one coming.
export function nearestYear(month, day, now = Date.now()) {
  const y = new Date(now).getUTCFullYear();
  return [y - 1, y, y + 1].map(yr => ({ yr, d: Math.abs(Date.UTC(yr, month - 1, day) - now) })).sort((a, b) => a.d - b.d)[0].yr;
}

// one part of a pasted line: commas split the parts, so a part can't hold one
const part = (s, max) => String(s || "").replace(/[\r\n\t]+/g, " ").replace(/\s*,\s*/g, "; ").replace(/\s+/g, " ").trim().slice(0, max);

function clock(time) {
  const m = /^\s*(\d{1,2}):(\d{2})\s*$/.exec(time || "");
  if (!m || +m[1] > 23 || +m[2] > 59) return "8:00 PM";
  const h = +m[1];
  return `${h % 12 || 12}:${m[2]} ${h < 12 ? "AM" : "PM"}`;
}

// what Claude read -> lines for the paste box ("date, time, track, length, notes"), in date order
export function racesToLines(races, now = Date.now()) {
  const out = [];
  for (const r of Array.isArray(races) ? races.slice(0, MAX_RACES) : []) {
    const mo = Number(r && r.month), d = Number(r && r.day);
    let track = part(r && r.track, 100);
    if (!Number.isInteger(mo) || !Number.isInteger(d) || mo < 1 || mo > 12 || d < 1 || d > 31 || !track) continue;
    const yr = Number.isInteger(r.year) && r.year >= 2000 && r.year <= 2100 ? r.year : nearestYear(mo, d, now);
    const layout = part(r.layout, 60), length = part(r.length, 40), notes = part(r.notes, 120);
    if (layout) track = `${track.replace(/ - /g, " ")} - ${layout}`;
    const date = `${yr}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
    out.push({ date, line: [date, clock(r.time), track, length, notes].filter(Boolean).join(", ") });
  }
  return out.sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : 0).map(x => x.line);
}

// ask Claude to read the picture; returns the lines, or throws with a message that can be shown
export async function readSchedulePicture(env, bytes, type, now = Date.now()) {
  const r = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "x-api-key": env.ANTHROPIC_API_KEY, "anthropic-version": "2023-06-01", "content-type": "application/json" },
    body: JSON.stringify({
      model: env.SCHEDULE_MODEL || PICTURE_MODEL, max_tokens: 8000,
      output_config: { format: { type: "json_schema", schema: SCHEMA } },
      messages: [{ role: "user", content: [
        { type: "image", source: { type: "base64", media_type: type, data: base64(bytes) } },
        { type: "text", text: PROMPT }] }],
    }),
  });
  let body = null;
  try { body = await r.json(); } catch (e) { /* not JSON */ }
  if (!r.ok) {
    console.error("schedule picture: Anthropic API", r.status, body && body.error ? body.error.message : "");
    throw new Error(r.status === 429 || r.status === 529 ? "The picture reader is busy right now. Try again in a minute, or type the races in."
      : "The picture reader isn't working right now. Type the races in, and tell an Admin.");
  }
  let races = null;
  if (body && body.stop_reason !== "refusal" && body.stop_reason !== "max_tokens") {
    try { races = JSON.parse((body.content || []).filter(b => b.type === "text").map(b => b.text).join("")).races; } catch (e) { /* handled below */ }
  }
  const lines = racesToLines(races, now);
  if (!lines.length) throw new Error("No races could be read from that picture. Try a sharper copy, or type the races in.");
  return lines;
}
