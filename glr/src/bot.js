/*
 * The GLR HUB Discord bot (Dec 2026): gives and takes roles in the league's Discord server, for driver onboarding
 * (plan: glr/onboarding-plan.md). Until now the site could only read a person's own roles, with their sign-in.
 *
 * The bot is the same Discord application the site signs people in with, with a bot added. Its password is the
 * DISCORD_BOT_TOKEN secret in Cloudflare, never in the repo. It needs one permission, Manage Roles.
 *
 * How Discord decides: a bot can give or take a role only if it has Manage Roles and the role sits BELOW the bot's
 * own highest role in the server's role list. So where the bot's role is dragged to is the real limit on it. The
 * site adds its own: it only ever touches the roles named to it as `allowed` (Verified, Unverified and each series'
 * driver role), whatever Discord would let the bot do. GLR Warrior and the staff roles are never among them.
 *
 *   botConfigured(env)                          the secret and the server ID are there
 *   checkBot(env, { managed, protect })         what the bot can and can't do right now; changes nothing
 *   giveRole(env, allowed, userId, roleId, why) / takeRole(...)      -> { ok } or { ok: false, error, retry }
 *   listMembers(env)                            everyone in the server (needs the bot's Server Members Intent); reads only
 */
const API = "https://discord.com/api/v10";
const MANAGE_ROLES = 1n << 28n, ADMINISTRATOR = 1n << 3n;
export const botTiming = { ms: 5000 };          // every call to Discord gets 5 seconds (as in auth.js); tests shorten it

export const botConfigured = env => !!(env.DISCORD_BOT_TOKEN && env.DISCORD_GUILD_ID);
export const isRoleId = v => /^\d{5,25}$/.test(String(v || ""));

async function call(env, method, path, why = "") {
  const headers = { authorization: `Bot ${env.DISCORD_BOT_TOKEN}` };
  if (why) headers["x-audit-log-reason"] = encodeURIComponent(why.slice(0, 200));      // shows in the server's Audit Log
  try { return await fetch(API + path, { method, headers, signal: AbortSignal.timeout(botTiming.ms) }); }
  catch (e) { console.warn(`discord bot: ${method} ${path.replace(/\d{5,}/g, "…")} got no answer (${e.name})`); return null; }
}
const perms = r => { try { return BigInt(r.permissions || "0"); } catch { return 0n; } };

/*
 * What the bot can do right now. managed = [{ label, id }] the roles the site wants to give; protect = [{ label, id }]
 * roles the bot must not be able to give (staff roles, Pit Crew). Returns
 *   { ok: false, error }                                         the bot can't be reached or isn't in the server
 *   { ok: true, bot, top, canManage, admin, extra, roles: [{ label, id, name, state }], reach: [name], exposed: [label] }
 * state: "ok" | "missing" (no such role) | "above" (at or above the bot's role) | "managed" (belongs to another bot or
 * to boosters: nobody can give it) | "everyone". reach: [{ id, name }] every other role the bot could give that the site
 * doesn't ask for, highest first; exposed: the protected ones among them. ok on a role means Discord would let the bot give it today.
 */
export async function checkBot(env, { managed = [], protect = [] } = {}) {
  if (!env.DISCORD_BOT_TOKEN) return { ok: false, error: "The bot's password isn't in Cloudflare yet (the DISCORD_BOT_TOKEN secret)." };
  if (!env.DISCORD_GUILD_ID) return { ok: false, error: "The Discord server's ID isn't in Cloudflare (DISCORD_GUILD_ID)." };
  const g = env.DISCORD_GUILD_ID, meR = await call(env, "GET", "/users/@me");
  if (!meR) return { ok: false, error: "Discord didn't answer. Try again in a minute." };
  if (meR.status === 401) return { ok: false, error: "Discord turned the bot's password down. Copy a new one from the Discord Developer Portal (Bot > Reset Token) into the DISCORD_BOT_TOKEN secret." };
  if (!meR.ok) return { ok: false, error: `Discord answered ${meR.status} when asked who the bot is.` };
  const me = await meR.json(), [memR, rolesR] = await Promise.all([call(env, "GET", `/guilds/${g}/members/${me.id}`), call(env, "GET", `/guilds/${g}/roles`)]);
  if (!memR || !rolesR) return { ok: false, error: "Discord didn't answer. Try again in a minute." };
  if (memR.status === 404 || memR.status === 403 || rolesR.status === 403 || rolesR.status === 404)
    return { ok: false, error: `The bot (${me.username}) isn't in the GLR Discord server yet. Invite it with the Manage Roles permission.` };
  if (!memR.ok || !rolesR.ok) return { ok: false, error: `Discord answered ${memR.ok ? rolesR.status : memR.status} when asked about the bot's roles.` };
  const member = await memR.json(), all = await rolesR.json(), byId = new Map(all.map(r => [r.id, r]));
  const mine = (member.roles || []).map(id => byId.get(id)).filter(Boolean), everyone = byId.get(g);
  const top = mine.reduce((a, r) => (!a || r.position > a.position ? r : a), null);
  const own = mine.reduce((p, r) => p | perms(r), 0n), has = own | (everyone ? perms(everyone) : 0n);
  const admin = !!(has & ADMINISTRATOR), canManage = admin || !!(has & MANAGE_ROLES), pos = top ? top.position : 0;
  const state = id => { const r = byId.get(id); return !r ? "missing" : id === g ? "everyone" : r.managed ? "managed" : r.position >= pos ? "above" : "ok"; };
  const wanted = new Set(managed.map(m => m.id));
  const reachable = all.filter(r => r.id !== g && !r.managed && r.position < pos && !wanted.has(r.id)).sort((a, b) => b.position - a.position);
  return {
    ok: true, bot: { id: me.id, name: me.username }, top: top ? { name: top.name, position: top.position } : null, canManage, admin,
    extra: !admin && (own & ~MANAGE_ROLES) !== 0n,          // the bot's own roles carry permissions it doesn't need
    roles: managed.map(m => ({ ...m, name: (byId.get(m.id) || {}).name || "", state: state(m.id) })),
    reach: canManage ? reachable.map(r => ({ id: r.id, name: r.name })) : [],
    exposed: canManage ? protect.filter(p => p.id && state(p.id) === "ok").map(p => p.label) : [],
  };
}

// The roles the bot could give right now, as [{ id, name }] highest first, without the ones in `exclude` (role IDs):
// for picking a series' drivers' role by name. null when the bot isn't set up or Discord can't be asked.
export async function givableRoles(env, exclude = []) {
  if (!botConfigured(env)) return null;
  const rep = await checkBot(env, { managed: [] }), skip = new Set(exclude.map(String));
  return rep.ok && rep.canManage ? rep.reach.filter(r => !skip.has(r.id)) : null;
}

async function setRole(env, allowed, method, userId, roleId, why) {
  if (!botConfigured(env)) return { ok: false, error: "The Discord bot isn't set up yet.", retry: false };
  if (!isRoleId(roleId) || !isRoleId(userId)) return { ok: false, error: "That isn't a Discord ID.", retry: false };
  // the site's own limit: only the roles it was told it may give, whatever Discord would allow
  if (!(allowed instanceof Set ? allowed : new Set(allowed)).has(String(roleId))) return { ok: false, error: "The site doesn't give that role.", retry: false };
  const r = await call(env, method, `/guilds/${env.DISCORD_GUILD_ID}/members/${userId}/roles/${roleId}`, why);
  if (!r) return { ok: false, error: "Discord didn't answer.", retry: true };
  if (r.status === 204 || r.status === 200) return { ok: true };
  if (r.status === 429 || r.status >= 500) return { ok: false, error: `Discord is busy (${r.status}).`, retry: true };
  if (r.status === 403) return { ok: false, error: "Discord wouldn't let the bot change that role: the bot's role must sit above it in the server's role list, with Manage Roles.", retry: false };
  if (r.status === 404) return { ok: false, error: "That person isn't in the Discord server, or the role is gone.", retry: false };
  if (r.status === 401) return { ok: false, error: "Discord turned the bot's password down.", retry: false };
  return { ok: false, error: `Discord answered ${r.status}.`, retry: false };
}
export const giveRole = (env, allowed, userId, roleId, why = "") => setRole(env, allowed, "PUT", userId, roleId, why);
export const takeRole = (env, allowed, userId, roleId, why = "") => setRole(env, allowed, "DELETE", userId, roleId, why);

/*
 * Everyone in the Discord server, for the Admins' list of people who have never signed in to GLR HUB (Eddie, Dec 19,
 * 2026). Reads only. Discord gives a bot the member list only when "Server Members Intent" is switched on for it in
 * the Developer Portal (Bot > Privileged Gateway Intents); without it this says so. Bots are left out.
 * Returns { ok: true, members: [{ id, name, roles, joined }] } or { ok: false, error }.
 */
export async function listMembers(env) {
  if (!botConfigured(env)) return { ok: false, error: "The site's Discord bot isn't set up yet." };
  const members = [];
  let after = "0";
  for (let page = 0; page < 30; page++) {                       // 1,000 a page: 30,000 members at most
    const r = await call(env, "GET", `/guilds/${env.DISCORD_GUILD_ID}/members?limit=1000&after=${after}`);
    if (!r) return { ok: false, error: "Discord didn't answer. Try again in a minute." };
    if (r.status === 403) return { ok: false, error: "Discord wouldn't give the bot the member list. Switch on Server Members Intent for the bot: Discord Developer Portal > the app > Bot > Privileged Gateway Intents, then Save Changes." };
    if (r.status === 401) return { ok: false, error: "Discord turned the bot's password down." };
    if (!r.ok) return { ok: false, error: `Discord answered ${r.status} when asked for the member list.` };
    const rows = await r.json();
    if (!Array.isArray(rows) || !rows.length) break;
    for (const m of rows) if (m.user && !m.user.bot) members.push({ id: String(m.user.id), name: m.nick || m.user.global_name || m.user.username || String(m.user.id), roles: m.roles || [], joined: m.joined_at || "" });
    after = String(rows[rows.length - 1].user.id);
    if (rows.length < 1000) break;
  }
  return { ok: true, members };
}
