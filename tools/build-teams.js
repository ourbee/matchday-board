// Builds teams.json: the list of teams and competitions that the app offers in its picker.
// Why: ESPN's team-list requests do not always allow a browser to read them (no CORS header).
// So we read the lists here, on a computer, and keep them as a file inside the app.
// Run again at the start of each season:   node tools/build-teams.js
const fs = require('fs');
const path = require('path');
const BASE = 'https://site.api.espn.com/apis/site/v2/sports/soccer/';
const DROPDOWN = 'https://site.api.espn.com/apis/site/v2/leagues/dropdown?sport=soccer&limit=500';

// Order matters: a team that is in several lists keeps the FIRST one (its home league).
const SLUGS = {
  league: ['eng.1','eng.2','eng.3','eng.4','sco.1','sco.2','wal.1','irl.1','nir.1','esp.1','esp.2','ita.1','ita.2','ger.1','ger.2','fra.1','fra.2','por.1','ned.1','ned.2','bel.1','tur.1','gre.1','rus.1','ukr.1','aut.1','sui.1','den.1','swe.1','nor.1','pol.1','cze.1','cro.1','srb.1','rou.1','hun.1','bul.1','isr.1','ind.1','ind.2','ksa.1','uae.1','qat.1','irn.1','jpn.1','jpn.2','kor.1','chn.1','tha.1','idn.1','mys.1','aus.1','nzl.1','usa.1','can.1','mex.1','bra.1','bra.2','arg.1','arg.2','col.1','chi.1','uru.1','ecu.1','per.1','par.1','ven.1','bol.1','crc.1','egy.1','rsa.1','mar.1','alg.1','tun.1','nga.1','gha.1'],
  cup: ['eng.fa','eng.league_cup','eng.charity','esp.copa_del_rey','esp.super_cup','ita.coppa_italia','ita.super_cup','ger.dfb_pokal','ger.super_cup','fra.coupe_de_france','fra.super_cup','ned.cup','por.taca.portugal','sco.tennents','usa.open','bra.copa_do_brazil'],
  continental: ['uefa.champions','uefa.europa','uefa.europa.conf','uefa.super_cup','afc.champions','afc.cup','conmebol.libertadores','conmebol.sudamericana','concacaf.champions','caf.champions','caf.confed','fifa.cwc','club.friendly'],
  international: ['fifa.world','uefa.euro','uefa.nations','conmebol.america','afc.asian.cup','caf.nations','concacaf.gold','concacaf.nations.league','fifa.worldq.uefa','fifa.worldq.afc','fifa.worldq.conmebol','fifa.worldq.caf','fifa.worldq.concacaf','uefa.euroq','fifa.friendly'],
};

// These competitions are offered to follow, but their teams are not added (too many small clubs).
const NO_TEAMS = new Set(['club.friendly']);

async function getJSON(url) {
  for (let i = 0; i < 3; i++) {
    try { const r = await fetch(url); if (r.ok) return await r.json(); if (r.status === 400 || r.status === 404) return null; } catch (e) {}
    await new Promise(r => setTimeout(r, 800));
  }
  return null;
}

(async () => {
  const dd = await getJSON(DROPDOWN);
  if (!dd) throw new Error('Cannot read the ESPN league list');
  const bySlug = {}; dd.leagues.forEach(l => { bySlug[l.slug] = l; });

  const leagues = [], teams = [], seen = new Set(), skipped = [];
  for (const kind of Object.keys(SLUGS)) {
    for (const slug of SLUGS[kind]) {
      const info = bySlug[slug];
      if (!info) { skipped.push(slug + ' (not in ESPN list)'); continue; }
      const idx = leagues.push({ slug, id: String(info.id), name: info.name, kind }) - 1;
      if (NO_TEAMS.has(slug)) { console.log(`${kind.padEnd(13)} ${slug.padEnd(26)} (competition only)`); continue; }
      const data = await getJSON(`${BASE}${slug}/teams`);
      const list = (data && data.sports && data.sports[0] && data.sports[0].leagues && data.sports[0].leagues[0] && data.sports[0].leagues[0].teams || []).map(x => x.team).filter(Boolean);
      let added = 0;
      for (const t of list) {
        const id = String(t.id);
        if (seen.has(id)) continue;
        seen.add(id); added++;
        const logo = (t.logos && t.logos[0] && t.logos[0].href) || '';
        teams.push([id, t.displayName || t.name, t.shortDisplayName || '', logo, idx]);
      }
      console.log(`${kind.padEnd(13)} ${slug.padEnd(26)} ${String(list.length).padStart(3)} teams, ${String(added).padStart(3)} new`);
    }
  }
  // shorten the logo addresses
  const prefix = 'https://a.espncdn.com/i/teamlogos/';
  teams.forEach(t => { if (t[3].startsWith(prefix)) t[3] = t[3].slice(prefix.length); });
  const out = { built: new Date().toISOString().slice(0, 10), logoPrefix: prefix, leagues, teams };
  fs.writeFileSync(path.join(__dirname, '..', 'teams.json'), JSON.stringify(out));
  console.log(`\nWrote teams.json: ${teams.length} teams, ${leagues.length} competitions.`);
  if (skipped.length) console.log('Skipped:', skipped.join(', '));
})();
