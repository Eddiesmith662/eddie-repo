/*
 * Import a season's official results from iRacing into GLR HUB, for several series in one go.
 *
 * Not part of the site: it is pasted into the browser's console (F12 > Console) on the iRacing members site, while
 * signed in there. For each series in L (iRacing league ID, season ID) it lists the season's sessions that have
 * results, fetches each one's results from iRacing, and posts them to the site's /api/import. When it finishes it
 * shows how many races were imported per series, and any that failed with the reason.
 *
 * KEY is an import key from the site's Keys page. Paste it in only in the console; never save a real key in this file.
 * Importing a race that is already on the site replaces it, the same as uploading its file again.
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
      const r = await fetch('https://vspeedlivetiming.app/glr/api/import', { method: 'POST', headers: { authorization: 'Bearer ' + KEY, 'content-type': 'application/json' }, body: JSON.stringify(d) });
      const j = await r.json();
      if (j.ok) out[k]++; else fails.push(k + ' ' + s.subsession_id + ': ' + j.error);
    } catch (e) { fails.push(k + ' ' + s.subsession_id + ': ' + e.message); }
    await new Promise(r => setTimeout(r, 400));
  }
}
({ imported: out, fails })
