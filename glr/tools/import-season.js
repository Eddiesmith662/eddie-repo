/*
 * Import a season's official results from iRacing into GLR HUB, for several series in one go.
 *
 * READ FIRST: this borrows the producer's normal iRacing login for automated access to the members site. It was run
 * once, in November 2026, as a one-time backfill (55 races). The race control chat later flagged that iRacing's terms
 * forbid scraping the members site. Decide with the producer before running it again; the other way is the JSON
 * exports on the site's Upload results page, which needs none of this.
 *
 * Not part of the site. How it was run:
 *  1. The producer signs in to iRacing themselves at members-ng.iracing.com. Nobody else types the password.
 *  2. On the site's Keys page, make a key with "Import key instead" ticked (the first one was named "iRacing backfill
 *     (Nov 2026)"). It is shown only once.
 *  3. Open https://members-ng.iracing.com/web/racing/leagues/my-leagues, open the browser console (F12 > Console),
 *     paste this script with the key in place of the placeholder, and run it. It has to run on that page: it uses the
 *     iRacing login there, and the site's /api/import only accepts requests from that address.
 *  4. It takes a couple of minutes. For each series in L it lists the season's races with results, fetches each race's
 *     full results (the same data as the JSON export) and sends it to /api/import, pausing 0.4 s between races. At
 *     the end it shows how many races went in per series, and any that failed with the reason.
 *  5. Check the site: the races are official and attached to their schedule lines, nothing is posted to Discord, and
 *     each one is in History as an import.
 *  6. Turn the import key off on the Keys page, and check the site refuses it.
 *
 * Before using it again:
 *  - L is each series' iRacing league ID and season ID as of November 2026. Another season needs its own season ID,
 *    a league ID that has been given to another series needs updating, and Gen 4 and Next Gen AM are not in the list.
 *  - Make a new import key each time and turn it off afterwards. Never save a real key in this file.
 *  - /bff/pub/proxy/data/ is what the members site used for its own data in November 2026. It is not a public
 *    interface and may have changed.
 *  - The send address is the site's current one, glrhub.app (it was vspeedlivetiming.app/glr when this was run). The
 *    import has not been run through either address since the site moved.
 *  - Importing a race that is already on the site replaces it, the same as uploading its file again.
 */
const KEY = 'PASTE_THE_IMPORT_KEY_HERE';   // vsglr_ + 48 characters, from the Keys page
const get = async u => { const r = await fetch('/bff/pub/proxy/data/' + u, { credentials: 'include' }); if (!r.ok) throw new Error('iRacing ' + r.status); const j = await r.json(); return j.link ? (await fetch(j.link)).json() : j; };
const L = { ARCA: [9310, 136210], GN: [9309, 136203], Foundation: [11390, 136333], SportsCar: [12070, 136206], Warrior: [11059, 136199], NextGen: [6838, 136208] };
const out = {}, fails = [];
for (const [k, [lid, sid]] of Object.entries(L)) {
  const ss = ((await get(`league/season_sessions?league_id=${lid}&season_id=${sid}&results_only=true`)).sessions || []);
  out[k] = 0;
  for (const s of ss) {
    try {
      const d = await get(`results/get?subsession_id=${s.subsession_id}&include_licenses=false`);
      const r = await fetch('https://glrhub.app/api/import', { method: 'POST', headers: { authorization: 'Bearer ' + KEY, 'content-type': 'application/json' }, body: JSON.stringify(d) });
      const j = await r.json();
      if (j.ok) out[k]++; else fails.push(k + ' ' + s.subsession_id + ': ' + j.error);
    } catch (e) { fails.push(k + ' ' + s.subsession_id + ': ' + e.message); }
    await new Promise(r => setTimeout(r, 400));
  }
}
({ imported: out, fails })
