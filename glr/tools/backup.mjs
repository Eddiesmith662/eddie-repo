// A copy of the GLR HUB database, saved outside Cloudflare (Dec 2026).
//
// Cloudflare can rewind the database a few weeks by itself (Time Travel), but that doesn't help if the database or the
// account is gone. This reads every table through Cloudflare's API and writes one dated file that any SQLite program,
// or a new Cloudflare database, can load:
//     glrhub-2026-12-19.sql.gz
//
// It only reads (SELECT look-ups): nothing on the site changes. It needs no install, only Node 22.5 or newer.
//
//   node tools/backup.mjs                    -> %OneDrive%\GLR HUB backups
//   node tools/backup.mjs "D:\some folder"   -> that folder (or set GLR_BACKUP_DIR)
//
// The Cloudflare token is read from %USERPROFILE%\.glr-cloudflare-token.txt (or the file named in GLR_CF_TOKEN_FILE).
// A read-only token is enough (D1 Read). It is never printed and never written to the backup.
//
// What's in the file: everything, except who is signed in right now (the sessions table is saved empty, so a restored
// site just asks people to sign in again). It holds private things (registrations, Discord IDs, overlay keys): keep the
// folder private.
//
// Kept: every file from the last 30 days, and the first file of each month for good. Older ones are deleted.
// Each run adds a line to backup-log.txt in the same folder, and checks itself by loading the file it just wrote into
// a scratch database and counting the rows.
//
// To restore into a new Cloudflare database: unzip the file, then
//     npx wrangler d1 execute <database name> --remote --file glrhub-2026-12-19.sql
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";

const DB_NAME = "vspeed-glr", API = "https://api.cloudflare.com/client/v4", KEEP_DAYS = 30, PAGE = 500;
const EMPTY = new Set(["sessions"]);                     // saved without their rows
const dir = process.argv[2] || process.env.GLR_BACKUP_DIR || path.join(process.env.OneDrive || os.homedir(), "GLR HUB backups");
const tokenFile = process.env.GLR_CF_TOKEN_FILE || path.join(os.homedir(), ".glr-cloudflare-token.txt");
const pad = n => String(n).padStart(2, "0"), today = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const log = line => { try { fs.appendFileSync(path.join(dir, "backup-log.txt"), `${new Date().toISOString()}  ${line}\r\n`); } catch {} console.log(line); };

async function main() {
  fs.mkdirSync(dir, { recursive: true });
  let token;
  try { token = fs.readFileSync(tokenFile, "utf8").trim(); } catch { throw new Error(`No Cloudflare token file at ${tokenFile}`); }
  const call = async (p, body) => {
    const r = await fetch(API + p, { method: body ? "POST" : "GET", headers: { Authorization: `Bearer ${token}`, "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(60000) });
    const j = await r.json().catch(() => null);
    if (!j || !j.success) throw new Error(`Cloudflare said no (${r.status}): ${j && j.errors ? j.errors.map(e => e.message).join("; ") : "no answer"}`);
    return j.result;
  };
  const acct = (await call("/accounts"))[0];
  if (!acct) throw new Error("The token can't see a Cloudflare account.");
  const db = (await call(`/accounts/${acct.id}/d1/database`)).find(d => d.name === DB_NAME);
  if (!db) throw new Error(`No database called ${DB_NAME} on the account.`);
  const q = async (sql, tries = 3) => {
    for (let i = 1; ; i++) {
      try { return (await call(`/accounts/${acct.id}/d1/database/${db.uuid}/query`, { sql }))[0].results; }
      catch (e) { if (i >= tries) throw e; await new Promise(r => setTimeout(r, 2000 * i)); }
    }
  };

  const id = n => `"${String(n).replace(/"/g, '""')}"`;
  const val = v => v === null || v === undefined ? "NULL" : typeof v === "number" ? (Number.isFinite(v) ? String(v) : "NULL") : typeof v === "boolean" ? (v ? "1" : "0")
    : Array.isArray(v) && v.every(b => Number.isInteger(b) && b >= 0 && b < 256) ? `X'${Buffer.from(v).toString("hex")}'`
    : `'${(typeof v === "string" ? v : JSON.stringify(v)).replace(/'/g, "''")}'`;

  const things = await q("SELECT type, name, sql FROM sqlite_master WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' ORDER BY (type <> 'table'), name");
  const tables = things.filter(t => t.type === "table"), counts = {};
  const out = [`-- GLR HUB database (${DB_NAME}), copied ${new Date().toISOString()}`, "PRAGMA foreign_keys = OFF;", "BEGIN;"];
  for (const t of tables) out.push(t.sql.trim().replace(/;?$/, ";"));
  for (const t of tables) {
    counts[t.name] = 0;
    if (EMPTY.has(t.name)) continue;
    for (let off = 0; ; off += PAGE) {
      const rows = await q(`SELECT * FROM ${id(t.name)} ORDER BY 1, 2 LIMIT ${PAGE} OFFSET ${off}`).catch(() => q(`SELECT * FROM ${id(t.name)} ORDER BY 1 LIMIT ${PAGE} OFFSET ${off}`));
      for (const r of rows) out.push(`INSERT INTO ${id(t.name)} (${Object.keys(r).map(id).join(", ")}) VALUES (${Object.values(r).map(val).join(", ")});`);
      counts[t.name] += rows.length;
      if (rows.length < PAGE) break;
    }
  }
  // the next free number of each numbered table, so a restored site never reuses a deleted row's number
  const seq = await q("SELECT name, seq FROM sqlite_sequence").catch(() => []);
  for (const s of seq) if (!EMPTY.has(s.name)) out.push(`UPDATE sqlite_sequence SET seq = ${Number(s.seq)} WHERE name = ${val(s.name)};`,
    `INSERT INTO sqlite_sequence (name, seq) SELECT ${val(s.name)}, ${Number(s.seq)} WHERE NOT EXISTS (SELECT 1 FROM sqlite_sequence WHERE name = ${val(s.name)});`);
  for (const t of things.filter(t => t.type !== "table")) out.push(t.sql.trim().replace(/;?$/, ";"));
  out.push("COMMIT;", "");
  const sql = out.join("\n"), total = Object.values(counts).reduce((a, b) => a + b, 0);

  // check it: load the file's text into a scratch database and count the rows back
  const { DatabaseSync } = await import("node:sqlite");
  const scratch = new DatabaseSync(":memory:");
  scratch.exec(sql);
  for (const t of tables) {
    const n = scratch.prepare(`SELECT COUNT(*) AS n FROM ${id(t.name)}`).get().n;
    if (n !== counts[t.name]) throw new Error(`Check failed: ${t.name} has ${n} rows in the file, ${counts[t.name]} were read.`);
  }
  scratch.close();
  if (!tables.length || !total) throw new Error("The database came back empty: nothing saved.");

  const file = path.join(dir, `glrhub-${today()}.sql.gz`), tmp = file + ".part";
  fs.writeFileSync(tmp, zlib.gzipSync(sql, { level: 9 }));
  fs.renameSync(tmp, file);

  // tidy: keep the last KEEP_DAYS days, and the first file of each month
  const all = fs.readdirSync(dir).filter(f => /^glrhub-\d{4}-\d{2}-\d{2}\.sql\.gz$/.test(f)).sort(), firsts = new Set(), cut = today(new Date(Date.now() - KEEP_DAYS * 864e5));
  let gone = 0;
  for (const f of all) {
    const day = f.slice(7, 17), month = day.slice(0, 7), first = !firsts.has(month);
    firsts.add(month);
    if (day < cut && !first) { fs.unlinkSync(path.join(dir, f)); gone++; }
  }
  log(`OK  ${path.basename(file)}  ${(fs.statSync(file).size / 1024).toFixed(0)} KB  ${tables.length} tables, ${total} rows (results ${counts.results ?? "?"}, races ${counts.events ?? "?"})${gone ? `  removed ${gone} old file${gone === 1 ? "" : "s"}` : ""}`);
}

main().catch(e => { log(`FAILED  ${e.message}`); process.exitCode = 1; });
