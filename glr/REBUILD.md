# GLR HUB: rebuilding from nothing

What to do if the site (glrhub.app) is gone: the Cloudflare account is lost, the database is deleted, or it has to move.
Written Dec 19, 2026, from the live site's settings. Names only: **no value of any secret is in this file, and none
should ever be added.** The values belong in a password manager.

## What the site is made of

| Piece | Where it lives | If it's lost |
| --- | --- | --- |
| The program | GitHub, `Eddiesmith662/eddie-repo`, folder `glr/` (and three copies on the producer's PC) | Nothing to do: a push rebuilds it. |
| The data | One Cloudflare D1 database, `vspeed-glr` | Restore from a backup file (step 2). |
| Settings and secrets | Cloudflare dashboard, on the Worker `vspeed-glr` | Re-enter by hand (step 4). |
| The Discord app | Discord Developer Portal, app "VSPEED GLR" (its bot is "GLR HUB") | Survives a Cloudflare loss. Only its secrets may need resetting. |
| The address | Domain `glrhub.app`, in Cloudflare | Needs the domain on the new account (step 5). |

## Backups of the data

- **Cloudflare's own rewind (Time Travel):** the database can be put back to any minute of the last few weeks from the
  Cloudflare dashboard or `wrangler d1 time-travel`. Use this first for "a bad change wrecked the data". It is no help if
  the database or the account is gone.
- **The nightly copy:** `C:\Users\<producer>\OneDrive\GLR HUB backups\glrhub-YYYY-MM-DD.sql.gz`, written at 4:00 AM by the
  Windows task "GLR HUB backup" (script: `glr/tools/backup.mjs`). The last 30 days and the first file of each month are
  kept. `backup-log.txt` in that folder has a line per run: check the latest says OK.
- A backup has everything except who was signed in. It does **not** have the settings and secrets below.
- Restore was tested Dec 19, 2026: ten pages rebuilt from that day's file matched the live site.

## The steps, in order

Needs Node on the PC. `npx wrangler …` asks to sign in to Cloudflare in the browser the first time.

1. **Cloudflare account.** Sign in (or make a new account). Note the account ID.
2. **Database.** Create it and load the newest backup:
   - `npx wrangler d1 create vspeed-glr` and copy the `database_id` it prints.
   - Unzip the newest `glrhub-….sql.gz` with 7-Zip (it's a gzip file; Windows' own "Extract all" may not open it).
   - `npx wrangler d1 execute vspeed-glr --remote --file glrhub-YYYY-MM-DD.sql`
   - If the database only needs replacing on the same account, the same two commands work under a new name.
3. **Point the program at it.** In `glr/wrangler.toml`, put the new `database_id` under `[[d1_databases]]`. Commit.
4. **Settings and secrets.** On the Worker (Settings › Variables and Secrets), add everything in the table below.
   Do this before the first deploy if possible; `keep_vars = true` in `wrangler.toml` means deploys leave them alone.
5. **Address.** Add `glrhub.app` to the account (and point the registrar's nameservers at it if the account is new).
   The routes are already in `wrangler.toml`: `glrhub.app` as a custom domain, and `vspeedlivetiming.app/glr*`, which
   only works if that domain is on the same account (it belongs to the announcer relay, Worker `vspeed-relay`).
6. **Deploy.** Either connect the repo in Cloudflare (Workers Builds: repository `Eddiesmith662/eddie-repo`, branch
   `main`, root directory `glr`), after which every push deploys; or once by hand from `glr/`: `npx wrangler deploy`.
7. **Discord.** In the Developer Portal, app "VSPEED GLR" › OAuth2 › Redirects, make sure
   `https://glrhub.app/auth/callback` is listed (it already is unless the address changed).
8. **Check.** Open glrhub.app: standings show. Sign in: your name and Settings appear (Overlord). Settings › Test the bot
   says OK. Ask AI Eddie answers. Upload a results file to a test series, or wait for the next race.
9. **Backups again.** If the account changed, make a new read-only token (D1 Read is enough) and save it over
   `%USERPROFILE%\.glr-cloudflare-token.txt`, then run `node glr\tools\backup.mjs` once and read the log line.

## Settings and secrets on the Worker

"Secret" = stored hidden in Cloudflare; "Text" = stored readable. Without the first four, nobody can sign in.

| Name | Kind | What it is | Where the value comes from |
| --- | --- | --- | --- |
| `DISCORD_CLIENT_ID` | Text | The Discord app's ID, for signing in | Developer Portal › VSPEED GLR › OAuth2 › Client ID |
| `DISCORD_CLIENT_SECRET` | Text today (should be Secret) | The Discord app's sign-in password | Same page › Client Secret. It can't be read back there, only reset; a reset needs the new value here at once. |
| `DISCORD_GUILD_ID` | Text | The GLR Discord server's ID | Discord: right-click the server › Copy Server ID (Developer Mode on) |
| `DISCORD_ROLE_ID` | Text | The Admin role's ID | Discord: Server Settings › Roles › right-click Admin › Copy Role ID |
| `OVERLORD_ID` | Secret | Eddie's Discord user ID: the one account with Settings and Overlay keys | Discord: right-click your name › Copy User ID |
| `DISCORD_BOT_TOKEN` | Secret | The bot's password, for giving roles (Verified, series roles) and the member check | Developer Portal › VSPEED GLR › Bot › Reset Token. Can't be read back, only reset. |
| `ANTHROPIC_API_KEY` | Secret | Ask AI Eddie and Read a schedule picture | console.anthropic.com › API keys (make a new one) |
| `CF_ACCOUNT_ID` | Secret | The Cloudflare account ID, for the standings picture in Discord posts | Cloudflare dashboard (the new account's ID if it changed) |
| `BROWSER_TOKEN` | Secret | A Cloudflare API token with "Browser Run - Edit", for the same picture | Cloudflare › My Profile › API Tokens (make a new one) |
| `CHANNEL_SECRET` | Secret | Signs announcer-relay links. Must be the same value as on the Worker `vspeed-relay` | The relay's own setting. Change both together or links break. |

Optional, not set today (the program has defaults): `HELP_MODEL`, `SCHEDULE_MODEL` (which AI model), `CARD_WAIT_MS`.

Without `ANTHROPIC_API_KEY` the AI features are off and the rest works. Without `CF_ACCOUNT_ID` / `BROWSER_TOKEN`
Discord posts go out without the picture. Without `DISCORD_BOT_TOKEN` no roles are given. Without `CHANNEL_SECRET`
announcer links can't be made.

## Things that come back with the database, with no extra step

Everything set on the site itself: series, seasons, rules, points, penalties, protests, schedules, signups,
registrations, Series Directors, the role IDs on the Settings page (Race Control, Producer, Verified, Unverified,
Pit Crew, GLR Warrior, each series' driver role), Discord webhook links for results posts, logos, themes, overlay keys
and History.

## Things outside the site that it depends on

- **The bot's place in Discord:** the bot "GLR HUB" must be in the server, have Manage Roles, sit above the roles it
  gives and below the staff roles, with Server Members Intent on (Developer Portal › Bot). A Cloudflare loss doesn't
  change any of this.
- **Other Cloudflare tokens on the PC:** the read-only token for backups and look-ups (above).
- **The overlay and race control** talk to the site with overlay keys, which come back with the database. If the
  address changes they need the new address.
