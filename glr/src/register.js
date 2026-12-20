/*
 * Driver registration (Dec 2026), step 2 of driver onboarding (plan: glr/onboarding-plan.md). It replaces the Google
 * form and the honor-system verify button in the GLR Discord: a driver signs in with Discord, registers once on the
 * site, and the site's bot gives them the Verified role and takes off Unverified.
 *
 * Eddie's decisions (Dec 18, 2026):
 * - Register once, for good. Each season a driver only goes through the series sign up.
 * - Verified is given as soon as registration is finished; no Admin approves it.
 * - The form asks: name, iRacing Customer ID, and "Active or retired military or first responder?" with the branch.
 *   No email, no car manufacturer, and nothing about Xtreme Scoring (GLR HUB replaces it).
 * - The military answer is information only, private to Admins and the driver. The site never gives the GLR Warrior
 *   role: someone still checks and gives it by hand, so nobody gets that access by ticking a box.
 *
 * A registration is saved first and the roles follow. If Discord can't be reached, or the person isn't in the server
 * yet, the registration stands and the roles wait: the timed job tries again, and so can the driver or an Admin.
 */
import { ensureSchema, getSetting } from "./db.js";
import { giveRole, takeRole, botConfigured } from "./bot.js";

export const BRANCHES = ["Air Force", "Army", "Coast Guard", "Marine", "Navy", "First Responder (Police, Fire/EMS)"];
const MAX_TRIES = 20;          // after this many tries by the timed job, a person has to press Try again
const nowIso = () => new Date().toISOString();

export async function getRegistration(db, discordId) {
  await ensureSchema(db);
  return db.prepare(`SELECT * FROM registrations WHERE discord_id = ?`).bind(String(discordId)).first();
}

// what the form sent, checked: throws a message for the person, or returns the clean values
export function cleanRegistration({ name, military, branch }) {
  const nm = String(name || "").trim().replace(/\s+/g, " ").slice(0, 60);
  if (nm.length < 3) throw new Error("Enter your name.");
  const mil = String(military || "");
  if (mil !== "yes" && mil !== "no") throw new Error("Answer the military or first responder question, Yes or No.");
  const br = mil === "yes" && BRANCHES.includes(String(branch || "")) ? String(branch) : "";
  return { name: nm, military: mil === "yes" ? 1 : 0, branch: br };
}

// save a registration (the first time, or a change to it). The date it was first made is kept.
export async function saveRegistration(db, { discordId, cust, name, military, branch }) {
  await ensureSchema(db);
  const now = nowIso();
  await db.prepare(`INSERT INTO registrations (discord_id, cust_id, name, military, branch, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?6)
      ON CONFLICT(discord_id) DO UPDATE SET cust_id = ?2, name = ?3, military = ?4, branch = ?5, updated_at = ?6`)
    .bind(String(discordId), Number(cust), name, military ? 1 : 0, branch || "", now).run();
  return getRegistration(db, discordId);
}

// everyone who has registered, newest first, with their Discord name and their driver's name (Admins)
export async function listRegistrations(db) {
  await ensureSchema(db);
  return (await db.prepare(`SELECT r.*, a.name AS discord_name, d.name AS driver_name FROM registrations r
      LEFT JOIN accounts a ON a.discord_id = r.discord_id LEFT JOIN drivers d ON d.cust_id = r.cust_id ORDER BY r.created_at DESC`).all()).results;
}
export async function countRegistrations(db) {
  await ensureSchema(db);
  return (await db.prepare(`SELECT COUNT(*) AS n FROM registrations`).first()).n;
}

/*
 * Give a registered driver their Discord roles: Verified on, Unverified off. Only those two roles are ever touched
 * here. Returns { ok } or { ok: false, error, retry }, and records it on the registration: roles_at when done, else
 * the reason and whether the timed job should try again.
 */
export async function grantVerified(env, db, discordId, { manual = false } = {}) {
  const reg = await getRegistration(db, discordId);
  if (!reg) return { ok: false, error: "Not registered.", retry: false };
  const verified = await getSetting(db, "verified_role"), unverified = await getSetting(db, "unverified_role");
  let out;
  if (!verified) out = { ok: false, error: "The Verified role isn't set on the site yet.", retry: true };
  else if (!botConfigured(env)) out = { ok: false, error: "The site's Discord bot isn't set up yet.", retry: true };
  else {
    const allowed = [verified, unverified].filter(Boolean);
    out = await giveRole(env, allowed, discordId, verified, "Registered on GLR HUB");
    if (out.ok && unverified) {
      const off = await takeRole(env, allowed, discordId, unverified, "Registered on GLR HUB");
      if (!off.ok) out = { ok: false, error: `Verified was given, but Unverified couldn't be taken off: ${off.error}`, retry: off.retry };
    }
  }
  await db.prepare(`UPDATE registrations SET roles_at = ?2, roles_error = ?3, roles_retry = ?4, roles_tries = ?5 WHERE discord_id = ?1`)
    .bind(String(discordId), out.ok ? nowIso() : null, out.ok ? "" : out.error, out.ok || !out.retry ? 0 : 1, out.ok ? 0 : manual ? 1 : (reg.roles_tries || 0) + 1).run();
  return out;
}

// the timed job: registrations whose roles are still waiting on Discord. Returns how many were tried and how many worked.
export async function retryPendingRoles(env, db, limit = 10) {
  await ensureSchema(db);
  const rows = (await db.prepare(`SELECT discord_id FROM registrations WHERE roles_at IS NULL AND roles_retry = 1 AND roles_tries < ? ORDER BY updated_at LIMIT ?`).bind(MAX_TRIES, limit).all()).results;
  let done = 0;
  for (const r of rows) if ((await grantVerified(env, db, r.discord_id)).ok) done++;
  return { tried: rows.length, done };
}

/*
 * Remove someone's registration (the site owner, Registrations page; Dec 20, 2026), so their next visit starts from
 * the beginning: they sign in and land on the Register page again. Asked for after the signups dry run, to try
 * registering a second time with the same Discord account.
 *
 * Goes: the registration, their link to a driver (and a claim on one still waiting), and their sign-ins, so they're
 * signed out everywhere. In Discord, Verified comes off and Unverified goes back on, so Discord and the site agree.
 * Stays: the driver and its results, their signups and car numbers, and every series' drivers' role.
 * Returns { name, roles: { ok } | { ok: false, error } | null } (null: no bot or no Verified role set, nothing to do).
 */
export async function removeRegistration(env, db, discordId) {
  const reg = await getRegistration(db, discordId);
  if (!reg) throw new Error("That person isn't registered.");
  const id = String(discordId);
  await db.batch([
    db.prepare(`DELETE FROM registrations WHERE discord_id = ?`).bind(id),
    db.prepare(`DELETE FROM driver_links WHERE discord_id = ?`).bind(id),
    db.prepare(`DELETE FROM link_claims WHERE discord_id = ? AND status = 'open'`).bind(id),
    db.prepare(`DELETE FROM sessions WHERE discord_id = ?`).bind(id),
  ]);
  const verified = await getSetting(db, "verified_role"), unverified = await getSetting(db, "unverified_role");
  let roles = null;
  if (verified && botConfigured(env)) {
    const allowed = [verified, unverified].filter(Boolean);
    roles = await takeRole(env, allowed, id, verified, "Registration removed on GLR HUB");
    if (roles.ok && unverified) {
      const on = await giveRole(env, allowed, id, unverified, "Registration removed on GLR HUB");
      if (!on.ok) roles = { ok: false, error: `Verified was taken off, but Unverified couldn't be put back: ${on.error}` };
    }
  }
  return { name: reg.name, roles };
}
