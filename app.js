/* Matchday Board — football fixtures dashboard that keeps the iPad awake.
   Data: ESPN's public JSON feed (no key needed). */
(() => {
'use strict';

const BASE = 'https://site.api.espn.com/apis/site/v2/sports/soccer/';
const PROXY = 'https://corsproxy.io/?url=';   // used only if a direct request is blocked
const FULL_REFRESH_MS = 10 * 60 * 1000;      // every 10 minutes
const LIVE_REFRESH_MS = 60 * 1000;           // every minute while a match is on
const RESULTS_DAYS = 3;

// Leagues you can browse to pick teams
const PICK_LEAGUES = [
  ['ind.1','Indian Super League'], ['ind.2','I-League'],
  ['eng.1','English Premier League'], ['eng.2','English Championship'],
  ['esp.1','Spanish La Liga'], ['ita.1','Italian Serie A'], ['ger.1','German Bundesliga'],
  ['fra.1','French Ligue 1'], ['por.1','Portuguese Primeira Liga'], ['ned.1','Dutch Eredivisie'],
  ['sco.1','Scottish Premiership'], ['tur.1','Turkish Super Lig'], ['ksa.1','Saudi Pro League'],
  ['usa.1','MLS'], ['bra.1','Brazilian Serie A'], ['arg.1','Argentine Liga Profesional'],
  ['mex.1','Liga MX'], ['jpn.1','Japanese J1 League'], ['aus.1','Australian A-League'],
  ['fifa.world','National teams — World Cup nations'],
  ['uefa.nations','National teams — Europe'],
  ['afc.asian.cup','National teams — Asia'],
  ['conmebol.america','National teams — South America'],
  ['caf.nations','National teams — Africa'],
  ['concacaf.gold','National teams — North & Central America'],
];
// Cups, continental and international competitions always checked for your teams
const EXTRA_COMPS = [
  'uefa.champions','uefa.europa','uefa.europa.conf','uefa.super_cup',
  'eng.fa','eng.league_cup','eng.charity','esp.copa_del_rey','esp.super_cup',
  'ita.coppa_italia','ita.super_cup','ger.dfb_pokal','ger.super_cup','fra.coupe_de_france',
  'ned.knvb_beker','por.taca.portugal','sco.tennents','club.friendly','fifa.cwc',
  'afc.champions','afc.cup','conmebol.libertadores','conmebol.sudamericana','concacaf.champions',
  'fifa.friendly','uefa.nations','uefa.euroq','uefa.euro','afc.asian.cup','afc.asian.cupq',
  'caf.nations','caf.nations_qual','conmebol.america','concacaf.gold','concacaf.nations.league',
  'fifa.world','fifa.worldq.afc','fifa.worldq.uefa','fifa.worldq.conmebol','fifa.worldq.caf','fifa.worldq.concacaf'
];
const COMP_NAMES = Object.fromEntries(PICK_LEAGUES.filter(l => !l[1].startsWith('National')));
Object.assign(COMP_NAMES, {
  'uefa.champions':'Champions League','uefa.europa':'Europa League','uefa.europa.conf':'Conference League',
  'eng.fa':'FA Cup','eng.league_cup':'Carabao Cup','esp.copa_del_rey':'Copa del Rey','ita.coppa_italia':'Coppa Italia',
  'ger.dfb_pokal':'DFB-Pokal','fra.coupe_de_france':'Coupe de France','fifa.friendly':'International friendly',
  'uefa.nations':'UEFA Nations League','fifa.world':'FIFA World Cup','afc.asian.cup':'AFC Asian Cup','club.friendly':'Club friendly'
});

/* ---------- storage ---------- */
const store = {
  get(k, d) { try { const v = localStorage.getItem('md_' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('md_' + k, JSON.stringify(v)); } catch {} }
};
let favs = store.get('favs', []);           // [{id,name,logo,league}]
let opts = Object.assign({ days: 14, clock: '24', night: true }, store.get('opts', {}));
let events = store.get('events', []);       // cached parsed events
let lastOk = store.get('lastOk', 0);

const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]));
const safeUrl = u => (typeof u === 'string' && /^https:\/\//.test(u)) ? u : '';

/* ---------- time helpers ---------- */
const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
function fmtTime(d) {
  return d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: opts.clock === '12' }).replace(/\s*(am|pm)/i, (m, x) => ' ' + x.toUpperCase());
}
function dayKey(d) { return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate(); }
function dayLabel(d) {
  const now = new Date(), t = new Date(now); t.setDate(now.getDate() + 1);
  const y = new Date(now); y.setDate(now.getDate() - 1);
  if (dayKey(d) === dayKey(now)) return 'Today';
  if (dayKey(d) === dayKey(t)) return 'Tomorrow';
  if (dayKey(d) === dayKey(y)) return 'Yesterday';
  return d.toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'short' });
}
function ymd(d) { return '' + d.getFullYear() + String(d.getMonth() + 1).padStart(2, '0') + String(d.getDate()).padStart(2, '0'); }
function countdown(ms) {
  if (ms <= 0) return 'Kicking off';
  const m = Math.floor(ms / 60000), d = Math.floor(m / 1440), h = Math.floor((m % 1440) / 60), mm = m % 60;
  if (d > 0) return `in ${d}d ${h}h`;
  if (h > 0) return `in ${h}h ${mm}m`;
  return `in ${mm} min`;
}

/* ---------- clock ---------- */
function tickClock() {
  const now = new Date();
  const parts = now.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: opts.clock === '12' }).split(/\s+/);
  $('time').innerHTML = esc(parts[0]) + (parts[1] ? `<small>${esc(parts[1].toUpperCase())}</small>` : '');
  $('date').textContent = now.toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  const h = now.getHours();
  $('dim').classList.toggle('on', !!opts.night && (h >= 23 || h < 7));
}

/* ---------- keep awake ---------- */
let wakeLock = null, usingVideo = false;
async function keepAwake() {
  if ('wakeLock' in navigator) {
    try {
      wakeLock = await navigator.wakeLock.request('screen');
      wakeLock.addEventListener('release', () => { wakeLock = null; showAwake(); });
      showAwake(); return;
    } catch (e) { /* fall through to video */ }
  }
  try { await $('keepVideo').play(); usingVideo = true; } catch (e) { usingVideo = false; }
  showAwake();
}
function showAwake() {
  const on = !!wakeLock || usingVideo;
  const b = $('awakeBtn');
  b.classList.toggle('on', on); b.classList.toggle('off', !on);
  $('awakeTxt').textContent = on ? 'Screen stays on' : 'Tap to keep screen on';
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') { keepAwake(); refresh(); }
});

/* ---------- fetching ---------- */
let viaProxy = false;
async function getJSON(url) {
  if (!viaProxy) {
    try {
      const r = await fetch(url, { cache: 'no-store' });
      if (r.ok) return await r.json();
      if (r.status === 400 || r.status === 404) return null;
    } catch (e) { viaProxy = true; }
  }
  try {
    const r = await fetch(PROXY + encodeURIComponent(url), { cache: 'no-store' });
    return r.ok ? await r.json() : null;
  } catch (e) { return null; }
}

function teamOf(c) {
  const t = c.team || {};
  const logo = t.logo || (t.logos && t.logos[0] && t.logos[0].href) || '';
  let score = c.score;
  if (score && typeof score === 'object') score = score.displayValue ?? score.value;
  return { id: String(t.id || ''), name: t.shortDisplayName || t.displayName || t.name || '?', logo, score: score == null ? '' : String(score), home: c.homeAway === 'home' };
}
function parseEvent(ev, slug, compName) {
  const comp = ev.competitions && ev.competitions[0];
  if (!comp || !comp.competitors) return null;
  const teams = comp.competitors.map(teamOf);
  teams.sort((a, b) => (b.home ? 1 : 0) - (a.home ? 1 : 0));
  const st = (comp.status || ev.status || {});
  const type = st.type || {};
  const name = compName || (ev.league && ev.league.name) || COMP_NAMES[slug] || '';
  return {
    id: String(ev.id), date: ev.date, slug,
    comp: name,
    state: type.state || 'pre',               // pre | in | post
    detail: type.shortDetail || type.detail || '',
    clock: st.displayClock || '',
    completed: !!type.completed,
    venue: comp.venue && comp.venue.fullName || '',
    home: teams[0], away: teams[1] || { id: '', name: '?', logo: '', score: '' }
  };
}

function favIds() { return new Set(favs.map(f => String(f.id))); }

async function fetchScoreboard(slug, from, to) {
  const data = await getJSON(`${BASE}${slug}/scoreboard?dates=${ymd(from)}-${ymd(to)}&limit=500`);
  if (!data || !data.events) return [];
  const cname = data.leagues && data.leagues[0] && data.leagues[0].name;
  return data.events.map(e => parseEvent(e, slug, cname)).filter(Boolean);
}
async function fetchTeamSchedule(f, fixture) {
  const data = await getJSON(`${BASE}${f.league}/teams/${f.id}/schedule${fixture ? '?fixture=true' : ''}`);
  if (!data || !data.events) return [];
  return data.events.map(e => parseEvent(e, f.league, null)).filter(Boolean);
}

let refreshing = false, liveTimer = null;
async function refresh(onlySlugs) {
  if (refreshing || !favs.length) { render(); return; }
  refreshing = true; $('refreshBtn').classList.add('spin');
  if (!onlySlugs) viaProxy = false;
  const from = new Date(); from.setDate(from.getDate() - RESULTS_DAYS);
  const to = new Date(); to.setDate(to.getDate() + Number(opts.days));
  const ids = favIds();
  const slugs = onlySlugs || [...new Set([...favs.map(f => f.league), ...EXTRA_COMPS])];
  const jobs = slugs.map(s => fetchScoreboard(s, from, to));
  if (!onlySlugs) favs.forEach(f => jobs.push(fetchTeamSchedule(f, true), fetchTeamSchedule(f, false)));
  const results = await Promise.all(jobs.map(j => j.catch(() => [])));
  const got = results.flat();
  let anyData = results.some(r => r.length);
  const map = new Map(onlySlugs ? events.map(e => [e.id, e]) : []);
  for (const e of got) {
    if (!ids.has(e.home.id) && !ids.has(e.away.id)) continue;
    const t = new Date(e.date);
    if (t < from || t > new Date(to.getTime() + 86400000)) continue;
    const prev = map.get(e.id);
    // prefer scoreboard data (has live clock) and a real competition name
    if (!prev || (e.comp && !prev.comp) || e.state !== 'pre' || prev.state === 'pre') map.set(e.id, Object.assign({}, prev, e, { comp: e.comp || (prev && prev.comp) || '' }));
  }
  if (anyData || onlySlugs) {
    events = [...map.values()].sort((a, b) => new Date(a.date) - new Date(b.date));
    lastOk = Date.now();
    store.set('events', events); store.set('lastOk', lastOk);
  }
  refreshing = false; $('refreshBtn').classList.remove('spin');
  render(anyData || onlySlugs ? null : 'Could not reach the match feed — showing saved fixtures.');
  scheduleLive();
}
function scheduleLive() {
  clearTimeout(liveTimer);
  const now = Date.now();
  const hot = events.filter(e => e.state === 'in' || (e.state === 'pre' && new Date(e.date) - now < 15 * 60000 && new Date(e.date) - now > -3 * 3600000));
  if (hot.length) liveTimer = setTimeout(() => refresh([...new Set(hot.map(e => e.slug))]), LIVE_REFRESH_MS);
}

/* ---------- rendering ---------- */
function crest(t, cls) {
  const u = safeUrl(t.logo);
  return u ? `<img class="${cls}" src="${esc(u)}" alt="" loading="lazy">` : `<span class="${cls} ph">${esc((t.name || '?').slice(0, 1))}</span>`;
}
function renderHero() {
  const now = Date.now(), ids = favIds();
  if (!favs.length) {
    $('hero').innerHTML = `<div class="empty"><h3>Pick your teams</h3><p>Add the clubs and national sides you follow, and their next matches will appear here.</p><button class="big-btn" id="heroAdd" type="button">Add teams</button></div>`;
    $('heroAdd').onclick = openDrawer; return;
  }
  const live = events.find(e => e.state === 'in');
  const next = live || events.find(e => e.state === 'pre' && new Date(e.date) > now - 3 * 3600000);
  if (!next) {
    $('hero').innerHTML = `<div class="empty"><h3>No matches in the next ${esc(opts.days)} days</h3><p>Try a longer window in settings, or add more teams.</p></div>`; return;
  }
  const d = new Date(next.date);
  const side = t => `<div class="side${ids.has(t.id) ? ' fav' : ''}">${crest(t, 'crest')}<div class="nm">${esc(t.name)}</div></div>`;
  const mid = next.state === 'in'
    ? `<div class="score">${esc(next.home.score || 0)}–${esc(next.away.score || 0)}</div><div class="clockmin">${esc(next.detail || next.clock)}</div>`
    : `<div class="kick">${esc(fmtTime(d))}</div><div class="kday">${esc(dayLabel(d))}</div><div class="count" id="countdown" data-t="${d.getTime()}">${esc(countdown(d - now))}</div>`;
  $('hero').innerHTML = `
    <div class="hero-label">${next.state === 'in' ? '<span class="live-tag">LIVE</span>' : '<span>Next match</span>'}<span class="comp">${esc(next.comp)}</span></div>
    <div class="match">${side(next.home)}<div class="mid">${mid}</div>${side(next.away)}</div>
    ${next.venue ? `<div class="venue">${esc(next.venue)}</div>` : ''}`;
}
function teamSpan(t, ids, withScore) {
  const mini = safeUrl(t.logo) ? `<img src="${esc(safeUrl(t.logo))}" alt="" loading="lazy">` : '<span class="mini"></span>';
  return `<span class="tm${ids.has(t.id) ? ' fav' : ''}">${mini}${esc(t.name)}${withScore ? ` <span class="sc">${esc(t.score)}</span>` : ''}</span>`;
}
function renderRows(list, isResult) {
  const ids = favIds();
  const groups = [];
  for (const e of list) {
    const d = new Date(e.date), k = dayKey(d);
    let g = groups[groups.length - 1];
    if (!g || g.k !== k) groups.push(g = { k, label: dayLabel(d), items: [] });
    g.items.push(e);
  }
  return groups.map(g => `<div class="dayblock"><div class="day">${esc(g.label)}</div>${g.items.map(e => {
    const d = new Date(e.date);
    const showScore = e.state !== 'pre';
    const t = e.state === 'in' ? `<div class="t live">LIVE ${esc(e.clock || '')}</div>`
      : isResult ? `<div class="t">${esc(e.detail || 'FT')}</div>` : `<div class="t">${esc(fmtTime(d))}</div>`;
    return `<div class="row${isResult ? ' res' : ''}">${t}<div class="teams">${teamSpan(e.home, ids, showScore)}<span class="vs">${showScore ? '' : 'v'}</span>${teamSpan(e.away, ids, showScore)}</div><div class="meta">${esc(e.comp)}</div></div>`;
  }).join('')}</div>`).join('');
}
function render(errMsg) {
  renderHero();
  const now = Date.now();
  const upcoming = events.filter(e => e.state !== 'post' && !(e.state === 'pre' && new Date(e.date) < now - 3 * 3600000));
  const past = events.filter(e => e.state === 'post').reverse();
  $('fixtures').innerHTML = !favs.length ? '' : upcoming.length ? renderRows(upcoming, false) : `<p class="none">Nothing scheduled yet in this window.</p>`;
  $('results').innerHTML = past.length ? renderRows(past, true) : `<p class="none">No results in the last ${RESULTS_DAYS} days.</p>`;
  $('resultsBox').hidden = !favs.length;
  const st = $('status');
  st.classList.toggle('err', !!errMsg);
  st.textContent = errMsg || (lastOk ? `Updated ${new Date(lastOk).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: opts.clock === '12' })} · ${tz}` : '');
}
function tickCountdown() {
  const c = document.getElementById('countdown');
  if (c) c.textContent = countdown(Number(c.dataset.t) - Date.now());
}

/* ---------- settings drawer ---------- */
const teamCache = {};
async function loadLeagueTeams(slug) {
  if (teamCache[slug]) return teamCache[slug];
  const data = await getJSON(`${BASE}${slug}/teams`);
  const list = (data && data.sports && data.sports[0] && data.sports[0].leagues && data.sports[0].leagues[0] && data.sports[0].leagues[0].teams || [])
    .map(x => x.team).filter(Boolean)
    .map(t => ({ id: String(t.id), name: t.displayName || t.shortDisplayName, logo: (t.logos && t.logos[0] && t.logos[0].href) || '', league: slug }));
  list.sort((a, b) => a.name.localeCompare(b.name));
  if (list.length) teamCache[slug] = list;
  return list;
}
function leagueName(slug) { const l = PICK_LEAGUES.find(x => x[0] === slug); return l ? l[1] : slug; }
function renderMyTeams() {
  $('myTeams').innerHTML = favs.length ? favs.map(f => `<span class="chip">${safeUrl(f.logo) ? `<img src="${esc(safeUrl(f.logo))}" alt="">` : ''}${esc(f.name)}<button type="button" data-rm="${esc(f.id)}" aria-label="Remove ${esc(f.name)}">×</button></span>`).join('')
    : `<p class="none">No teams yet. Search or browse below and tap a team to add it.</p>`;
}
function renderTeamGrid(list, showLeague) {
  const ids = favIds();
  $('teamGrid').innerHTML = list.map((t, i) => `<button type="button" class="tbtn${ids.has(t.id) ? ' on' : ''}" data-i="${i}">${safeUrl(t.logo) ? `<img src="${esc(safeUrl(t.logo))}" alt="" loading="lazy">` : ''}<span>${esc(t.name)}${showLeague ? `<small>${esc(leagueName(t.league))}</small>` : ''}</span></button>`).join('');
  $('teamGrid').__list = list;
}
async function browseLeague() {
  const slug = $('leagueSel').value;
  if (!slug) { $('teamGrid').innerHTML = ''; $('pickHint').textContent = ''; return; }
  $('search').value = '';
  $('pickHint').textContent = 'Loading teams…';
  const list = await loadLeagueTeams(slug);
  $('pickHint').textContent = list.length ? 'Tap a team to add or remove it.' : 'Could not load this list right now. Check the internet connection and try again.';
  renderTeamGrid(list, false);
}
let searchTimer = null, allLoaded = false;
async function doSearch() {
  const q = $('search').value.trim().toLowerCase();
  if (q.length < 2) { $('teamGrid').innerHTML = ''; $('pickHint').textContent = ''; return; }
  $('leagueSel').value = '';
  if (!allLoaded) {
    $('pickHint').textContent = 'Looking through all leagues… (first search takes a few seconds)';
    await Promise.all(PICK_LEAGUES.map(l => loadLeagueTeams(l[0]).catch(() => [])));
    allLoaded = true;
  }
  const seen = new Set(), hits = [];
  for (const l of PICK_LEAGUES) for (const t of (teamCache[l[0]] || [])) {
    if (t.name.toLowerCase().includes(q) && !seen.has(t.id)) { seen.add(t.id); hits.push(t); }
  }
  $('pickHint').textContent = hits.length ? 'Tap a team to add or remove it.' : 'No team found with that name. Try browsing the league instead.';
  renderTeamGrid(hits.slice(0, 40), true);
}
function toggleFav(t) {
  const i = favs.findIndex(f => String(f.id) === String(t.id));
  if (i >= 0) favs.splice(i, 1); else favs.push({ id: t.id, name: t.name, logo: t.logo, league: t.league });
  store.set('favs', favs);
  renderMyTeams();
  const list = $('teamGrid').__list || [];
  renderTeamGrid(list, !$('leagueSel').value);
  dirty = true;
}
let dirty = false;
function openDrawer() {
  renderMyTeams();
  $('optDays').value = String(opts.days); $('optClock').value = opts.clock; $('optNight').checked = !!opts.night;
  $('drawer').hidden = false;
}
function closeDrawer() {
  $('drawer').hidden = true;
  if (dirty) { dirty = false; events = events.filter(e => favIds().has(e.home.id) || favIds().has(e.away.id)); refresh(); }
  else render();
}

/* ---------- wire up ---------- */
$('leagueSel').innerHTML = '<option value="">Choose a league…</option>' + PICK_LEAGUES.map(l => `<option value="${esc(l[0])}">${esc(l[1])}</option>`).join('');
$('leagueSel').addEventListener('change', browseLeague);
$('search').addEventListener('input', () => { clearTimeout(searchTimer); searchTimer = setTimeout(doSearch, 350); });
$('teamGrid').addEventListener('click', e => {
  const b = e.target.closest('.tbtn'); if (!b) return;
  const t = ($('teamGrid').__list || [])[Number(b.dataset.i)]; if (t) toggleFav(t);
});
$('myTeams').addEventListener('click', e => {
  const b = e.target.closest('[data-rm]'); if (!b) return;
  favs = favs.filter(f => String(f.id) !== b.dataset.rm); store.set('favs', favs);
  renderMyTeams(); dirty = true;
  if ($('teamGrid').__list) renderTeamGrid($('teamGrid').__list, !$('leagueSel').value);
});
$('optDays').addEventListener('change', e => { opts.days = Number(e.target.value); store.set('opts', opts); dirty = true; });
$('optClock').addEventListener('change', e => { opts.clock = e.target.value; store.set('opts', opts); tickClock(); });
$('optNight').addEventListener('change', e => { opts.night = e.target.checked; store.set('opts', opts); tickClock(); });
$('settingsBtn').addEventListener('click', openDrawer);
$('closeDrawer').addEventListener('click', closeDrawer);
$('drawer').addEventListener('click', e => { if (e.target === $('drawer')) closeDrawer(); });
$('refreshBtn').addEventListener('click', () => { keepAwake(); refresh(); });
$('awakeBtn').addEventListener('click', keepAwake);
$('splash').addEventListener('click', () => { $('splash').hidden = true; keepAwake(); });
// tapping anywhere re-asserts keep-awake (cheap and harmless)
document.addEventListener('click', () => { if (!wakeLock && !usingVideo) keepAwake(); }, true);

tickClock(); showAwake(); render();
// try keep-awake straight away; if iPadOS allows it, skip the start screen
if ('wakeLock' in navigator) navigator.wakeLock.request('screen').then(l => { wakeLock = l; l.addEventListener('release', () => { wakeLock = null; showAwake(); }); $('splash').hidden = true; showAwake(); }).catch(() => {});
setInterval(() => { tickClock(); tickCountdown(); }, 1000);
setInterval(() => { if (!refreshing) refresh(); }, FULL_REFRESH_MS);
// every 15 minutes nudge the layout a couple of pixels (protects OLED screens)
let shift = 0;
setInterval(() => { shift = (shift + 1) % 4; $('app').style.transform = `translate(${[0, 2, 0, -2][shift]}px, ${[0, 0, 2, 0][shift]}px)`; }, 15 * 60000);
// re-render once a minute so "Today/Tomorrow" and finished matches roll over
setInterval(() => { if ($('drawer').hidden) render(); }, 60000);
refresh();

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
}
})();
