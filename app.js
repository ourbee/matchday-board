/* Matchday Board — football fixtures dashboard that keeps the iPad awake.
   Data: ESPN's public JSON feed (no key needed). */
(() => {
'use strict';

const BASE = 'https://site.api.espn.com/apis/site/v2/sports/soccer/';
const LEAGUES_URL = 'https://site.api.espn.com/apis/site/v2/leagues/dropdown?sport=soccer&limit=500';
const TZ = 'Asia/Kolkata';
const FULL_REFRESH_MS = 10 * 60 * 1000;      // every 10 minutes
const LIVE_REFRESH_MS = 60 * 1000;           // every minute while a match is on
const RESULTS_DAYS = 3;
const DAY_MS = 86400000;

// The teams and competitions that you can pick come from teams.json (built by tools/build-teams.js).

/* ---------- storage ---------- */
const store = {
  get(k, d) { try { const v = localStorage.getItem('md_' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('md_' + k, JSON.stringify(v)); } catch {} }
};
let favs = store.get('favs', []);           // teams I follow: [{id,name,logo,league}]
let comps = store.get('comps', []);         // whole competitions I follow: [{id,name}]
let opts = Object.assign({ days: 14, clock: '24', night: true }, store.get('opts', {}));
let dayCache = store.get('days', {});       // { 'YYYYMMDD': { t: fetchedAt, k: favKey, ev: [parsed events of my teams] } }
let leagueNames = store.get('leagueNames', null); // { ts, map: { leagueId: name } }
let lastOk = store.get('lastOk', 0);
let events = [];

const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]));
const safeUrl = u => (typeof u === 'string' && /^https:\/\//.test(u)) ? u : '';

/* ---------- time helpers (always Asia/Kolkata) ---------- */
const partsFmt = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' });
function zp(d) { const o = {}; for (const p of partsFmt.formatToParts(d)) o[p.type] = p.value; return o; }
function ymd(d) { const p = zp(d); return p.year + p.month + p.day; }
const dayKey = ymd;
function hourOf(d) { return Number(zp(d).hour) % 24; }
function fmtTime(d) {
  return d.toLocaleTimeString('en-IN', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hour12: opts.clock === '12' }).replace(/\s*(am|pm)/i, (m, x) => ' ' + x.toUpperCase());
}
function dayLabel(d) {
  const now = Date.now(), k = dayKey(d);
  if (k === dayKey(new Date(now))) return 'Today';
  if (k === dayKey(new Date(now + DAY_MS))) return 'Tomorrow';
  if (k === dayKey(new Date(now - DAY_MS))) return 'Yesterday';
  return d.toLocaleDateString('en-IN', { timeZone: TZ, weekday: 'long', day: 'numeric', month: 'short' });
}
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
  const parts = now.toLocaleTimeString('en-IN', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hour12: opts.clock === '12' }).split(/\s+/);
  $('time').innerHTML = esc(parts[0]) + (parts[1] ? `<small>${esc(parts[1].toUpperCase())}</small>` : '');
  $('date').textContent = now.toLocaleDateString('en-IN', { timeZone: TZ, weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  const h = hourOf(now);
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
async function getJSON(url) {
  try {
    const r = await fetch(url, { cache: 'no-store' });
    return r.ok ? await r.json() : null;
  } catch (e) { return null; }
}

// ESPN lists every competition with a number. We keep that list for 30 days to show competition names.
async function ensureLeagues() {
  if (leagueNames && Date.now() - leagueNames.ts < 30 * DAY_MS) return;
  const data = await getJSON(LEAGUES_URL);
  if (data && Array.isArray(data.leagues)) {
    const map = {};
    data.leagues.forEach(l => { map[l.id] = l.name; });
    leagueNames = { ts: Date.now(), map };
    store.set('leagueNames', leagueNames);
  }
}
function leagueId(ev) { const m = /~l:(\d+)/.exec(ev.uid || ''); return m ? m[1] : ''; }
function compName(ev) {
  const id = leagueId(ev);
  return (id && leagueNames && leagueNames.map[id]) || '';
}

function teamOf(c) {
  const t = c.team || {};
  const logo = t.logo || (t.logos && t.logos[0] && t.logos[0].href) || '';
  let score = c.score;
  if (score && typeof score === 'object') score = score.displayValue ?? score.value;   // objects in team schedules, strings in scoreboards
  return { id: String(t.id || ''), name: (t.shortDisplayName || t.displayName || t.name || '?').trim(), logo, score: score == null ? '' : String(score), home: c.homeAway === 'home' };
}
function parseEvent(ev) {
  const comp = ev.competitions && ev.competitions[0];
  if (!comp || !comp.competitors) return null;
  const teams = comp.competitors.map(teamOf);
  teams.sort((a, b) => (b.home ? 1 : 0) - (a.home ? 1 : 0));
  const st = (comp.status || ev.status || {});
  const type = st.type || {};
  return {
    id: String(ev.id), date: ev.date,
    lid: leagueId(ev),
    comp: compName(ev),
    state: type.state || 'pre',               // pre | in | post
    detail: type.shortDetail || type.detail || '',
    clock: st.displayClock || '',
    completed: !!type.completed,
    venue: comp.venue && comp.venue.fullName || '',
    home: teams[0], away: teams[1] || { id: '', name: '?', logo: '', score: '' }
  };
}

function favIds() { return new Set(favs.map(f => String(f.id))); }
function compIds() { return new Set(comps.map(c => String(c.id))); }
function favKey() { return favs.map(f => String(f.id)).sort().join(',') + '|' + comps.map(c => String(c.id)).sort().join(','); }
function isMine(e, ids, cids) { return ids.has(e.home.id) || ids.has(e.away.id) || cids.has(e.lid); }

// One request gives every soccer match of one day. We keep only the matches of my teams.
async function fetchDay(key) {
  const data = await getJSON(`${BASE}all/scoreboard?dates=${key}&limit=1000`);
  if (!data || !Array.isArray(data.events)) return null;
  const ids = favIds(), cids = compIds();
  return data.events.map(parseEvent).filter(e => e && isMine(e, ids, cids));
}
async function pool(items, n, fn) {
  const out = new Array(items.length); let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length) { const j = i++; out[j] = await fn(items[j]); }
  }));
  return out;
}
function buildEvents() {
  const k = favKey(), now = Date.now();
  const from = now - RESULTS_DAYS * DAY_MS, to = now + (Number(opts.days) + 1) * DAY_MS;
  const map = new Map();
  for (const key of Object.keys(dayCache).sort()) {
    const c = dayCache[key];
    if (!c || c.k !== k) continue;
    for (const e of c.ev) { const t = new Date(e.date).getTime(); if (t >= from && t <= to) map.set(e.id, e); }
  }
  return [...map.values()].sort((a, b) => new Date(a.date) - new Date(b.date));
}

let refreshing = false, liveTimer = null;
async function refresh(live) {
  if (refreshing) return;
  if (!favs.length && !comps.length) { events = []; render(); return; }
  refreshing = true; $('refreshBtn').classList.add('spin');
  let failed = false;
  try {
    await ensureLeagues();
    const k = favKey(), now = Date.now(), days = Number(opts.days);
    // ESPN counts days in its own time zone, so ask for one extra day at each end
    const lo = live ? -1 : -(RESULTS_DAYS + 1), hi = live ? 0 : days + 1;
    const todo = [];
    for (let o = lo; o <= hi; o++) {
      const key = ymd(new Date(now + o * DAY_MS)), c = dayCache[key];
      const ttl = live ? 0 : (o >= -1 && o <= 1) ? 9 * 60000 : o >= 2 ? 3 * 3600000 : 12 * 3600000;
      if (!c || c.k !== k || now - c.t >= ttl) todo.push(key);
    }
    const res = await pool(todo, 5, fetchDay);
    res.forEach((ev, i) => { if (ev) dayCache[todo[i]] = { t: now, k, ev }; });
    failed = todo.length > 0 && !res.some(Boolean);
    const keep = new Set();
    for (let o = -(RESULTS_DAYS + 1); o <= days + 1; o++) keep.add(ymd(new Date(now + o * DAY_MS)));
    for (const key of Object.keys(dayCache)) if (!keep.has(key)) delete dayCache[key];
    store.set('days', dayCache);
    if (!failed) { lastOk = now; store.set('lastOk', lastOk); }
  } catch (e) { failed = true; }
  events = buildEvents();
  refreshing = false; $('refreshBtn').classList.remove('spin');
  render(failed ? 'Could not reach the match feed — showing saved fixtures.' : null);
  scheduleLive();
}
function scheduleLive() {
  clearTimeout(liveTimer);
  const now = Date.now();
  const hot = events.some(e => e.state === 'in' || (e.state === 'pre' && new Date(e.date) - now < 15 * 60000 && new Date(e.date) - now > -3 * 3600000));
  if (hot) liveTimer = setTimeout(() => refresh(true), LIVE_REFRESH_MS);
}

/* ---------- rendering ---------- */
function crest(t, cls) {
  const u = safeUrl(t.logo);
  return u ? `<img class="${cls}" src="${esc(u)}" alt="" loading="lazy">` : `<span class="${cls} ph">${esc((t.name || '?').slice(0, 1))}</span>`;
}
function renderHero() {
  const now = Date.now(), ids = favIds();
  if (!favs.length && !comps.length) {
    $('hero').innerHTML = `<div class="empty"><h3>Welcome to Matchday Board</h3><p>Choose the football teams that you follow. It takes 3 steps:</p>
      <ol class="steps"><li>Tap the white button “Add teams”.</li><li>Type a team name, for example “Arsenal”.</li><li>Tap the team. Then tap “Done”.</li></ol>
      <div><button class="big-btn" id="heroAdd" type="button">Add teams</button></div></div>`;
    $('heroAdd').onclick = openDrawer; return;
  }
  const live = events.find(e => e.state === 'in');
  const next = live || events.find(e => e.state === 'pre' && new Date(e.date) > now - 3 * 3600000);
  if (!next) {
    $('hero').innerHTML = `<div class="empty"><h3>No matches in the next ${esc(opts.days)} days</h3><p>Your teams have no match in this time. Tap “My teams” to add more teams, or to show more days.</p></div>`; return;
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
function renderFollowing() {
  const has = favs.length || comps.length;
  $('settingsTxt').textContent = has ? 'My teams' : 'Add teams';
  $('drawerTitle').textContent = 'My teams';
  if (!has) { $('following').innerHTML = ''; return; }
  const names = favs.map(f => esc(f.name)).concat(comps.map(c => esc(c.name) + ' (all matches)'));
  $('following').innerHTML = `<span>Following:</span> <b>${names.join(' · ')}</b> <button class="link-btn" id="changeBtn" type="button">Add or remove</button>`;
  $('changeBtn').onclick = openDrawer;
}
function render(errMsg) {
  renderHero(); renderFollowing();
  const now = Date.now(), has = favs.length || comps.length;
  const upcoming = events.filter(e => e.state !== 'post' && !(e.state === 'pre' && new Date(e.date) < now - 3 * 3600000));
  const past = events.filter(e => e.state === 'post').reverse();
  $('fixtures').innerHTML = !has ? '' : upcoming.length ? renderRows(upcoming, false) : `<p class="none">Nothing scheduled yet in this window.</p>`;
  $('results').innerHTML = past.length ? renderRows(past, true) : `<p class="none">No results in the last ${RESULTS_DAYS} days.</p>`;
  $('resultsBox').hidden = !has;
  const st = $('status');
  st.classList.toggle('err', !!errMsg);
  st.textContent = errMsg || (lastOk ? `Updated ${fmtTime(new Date(lastOk))} · ${TZ}` : '');
}
function tickCountdown() {
  const c = document.getElementById('countdown');
  if (c) c.textContent = countdown(Number(c.dataset.t) - Date.now());
}

/* ---------- settings drawer: pick teams and competitions ---------- */
const norm = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
let TEAMS = null;   // { leagues: [...], teams: [{id,name,short,logo,li,key}] }
async function loadTeams() {
  if (TEAMS) return TEAMS;
  const d = await getJSON('teams.json');
  if (d && Array.isArray(d.teams) && Array.isArray(d.leagues)) {
    TEAMS = {
      leagues: d.leagues,
      teams: d.teams.map(t => ({ id: String(t[0]), name: t[1], short: t[2], li: t[4], key: norm(t[1] + ' ' + t[2]),
        logo: t[3] ? (/^https?:/.test(t[3]) ? t[3] : d.logoPrefix + t[3]) : '' }))
    };
  }
  return TEAMS;
}
function subtitle(t) {
  const l = TEAMS.leagues[t.li];
  return !l ? '' : l.kind === 'international' ? 'National team' : l.name;
}
function chip(logo, name, attr, id) {
  return `<span class="chip">${safeUrl(logo) ? `<img src="${esc(safeUrl(logo))}" alt="">` : ''}${esc(name)}<button type="button" ${attr}="${esc(id)}" aria-label="Remove ${esc(name)}">×</button></span>`;
}
function renderMyTeams() {
  $('myTeams').innerHTML = favs.length ? favs.map(f => chip(f.logo, f.name, 'data-rm', f.id)).join('')
    : `<p class="none">No teams yet. Type a name below and tap the team.</p>`;
  $('myComps').innerHTML = comps.length ? comps.map(c => chip('', c.name, 'data-rmc', c.id)).join('')
    : `<p class="none">None. This is fine for most people.</p>`;
}
function renderTeamGrid(list) {
  const ids = favIds();
  $('teamGrid').innerHTML = list.map((t, i) => {
    const on = ids.has(t.id);
    return `<button type="button" class="tbtn${on ? ' on' : ''}" data-i="${i}">${safeUrl(t.logo) ? `<img src="${esc(safeUrl(t.logo))}" alt="" loading="lazy">` : ''}<span>${esc(t.name)}<small>${esc(subtitle(t))}</small></span><b class="add">${on ? '✓ Added' : '+ Add'}</b></button>`;
  }).join('');
  $('teamGrid').__list = list;
}
async function browseLeague() {
  const v = $('leagueSel').value;
  if (!v) { $('teamGrid').innerHTML = ''; $('pickHint').textContent = ''; return; }
  $('search').value = '';
  if (!await loadTeams()) { $('pickHint').textContent = 'Could not load the team list. Check the internet connection and try again.'; return; }
  const list = TEAMS.teams.filter(t => v === 'nat' ? TEAMS.leagues[t.li].kind === 'international' : String(t.li) === v)
    .sort((a, b) => a.name.localeCompare(b.name));
  $('pickHint').textContent = 'Tap a team to add it. Tap it again to remove it.';
  renderTeamGrid(list);
}
async function doSearch() {
  const q = norm($('search').value).trim();
  $('leagueSel').value = '';
  if (q.length < 2) { $('teamGrid').innerHTML = ''; $('pickHint').textContent = q ? 'Type at least 2 letters.' : ''; return; }
  if (!await loadTeams()) { $('pickHint').textContent = 'Could not load the team list. Check the internet connection and try again.'; return; }
  const words = q.split(/\s+/);
  const hits = TEAMS.teams.filter(t => words.every(w => t.key.includes(w)))
    .map(t => ({ t, s: t.key.startsWith(q) ? 0 : t.key.includes(' ' + q) ? 1 : 2, n: TEAMS.leagues[t.li].kind === 'international' ? 0 : 1 }))
    .sort((a, b) => a.s - b.s || a.n - b.n || a.t.name.length - b.t.name.length)
    .slice(0, 30).map(x => x.t);
  $('pickHint').textContent = hits.length ? 'Tap a team to add it. Tap it again to remove it.' : 'No team found. Check the spelling, or choose a league below the search box.';
  renderTeamGrid(hits);
}
function toggleFav(t) {
  const i = favs.findIndex(f => String(f.id) === String(t.id));
  if (i >= 0) favs.splice(i, 1); else favs.push({ id: t.id, name: t.name, logo: t.logo, league: TEAMS.leagues[t.li] ? TEAMS.leagues[t.li].slug : '' });
  store.set('favs', favs);
  renderMyTeams(); renderFollowing();
  renderTeamGrid($('teamGrid').__list || []);
  dirty = true;
}
function fillCompSelect() {
  if (!TEAMS) return;
  const groups = [['continental', 'Champions League and other club competitions'], ['league', 'Leagues'], ['cup', 'Cups'], ['international', 'National team competitions']];
  $('compSel').innerHTML = '<option value="">Choose a competition…</option>' + groups.map(([k, label]) =>
    `<optgroup label="${esc(label)}">${TEAMS.leagues.filter(l => l.kind === k).map(l => `<option value="${esc(l.id)}">${esc(l.name)}</option>`).join('')}</optgroup>`).join('');
}
function fillLeagueSelect() {
  if (!TEAMS) return;
  $('leagueSel').innerHTML = '<option value="">Choose a league…</option><option value="nat">National teams (all countries)</option>' +
    TEAMS.leagues.map((l, i) => l.kind === 'league' ? `<option value="${i}">${esc(l.name)}</option>` : '').join('');
}
let dirty = false;
async function openDrawer() {
  $('optDays').value = String(opts.days); $('optClock').value = opts.clock; $('optNight').checked = !!opts.night;
  renderMyTeams();
  $('drawer').hidden = false;
  const ok = await loadTeams();
  if (ok) { fillLeagueSelect(); fillCompSelect(); }
  else $('pickHint').textContent = 'Could not load the team list. Check the internet connection and try again.';
  const s = $('search'); if (ok && !favs.length) s.focus();
}
function closeDrawer() {
  $('drawer').hidden = true;
  $('search').value = ''; $('teamGrid').innerHTML = ''; $('pickHint').textContent = ''; $('leagueSel').value = '';
  if (dirty) { dirty = false; events = buildEvents(); render(); refresh(); }
  else render();
}

/* ---------- wire up ---------- */
$('leagueSel').addEventListener('change', browseLeague);
$('compSel').addEventListener('change', e => {
  const l = TEAMS && TEAMS.leagues.find(x => x.id === e.target.value);
  e.target.value = '';
  if (!l || comps.some(c => String(c.id) === l.id)) return;
  comps.push({ id: l.id, name: l.name }); store.set('comps', comps);
  renderMyTeams(); renderFollowing(); dirty = true;
});
$('search').addEventListener('input', () => { clearTimeout(searchTimer); searchTimer = setTimeout(doSearch, 150); });
let searchTimer = null;
$('teamGrid').addEventListener('click', e => {
  const b = e.target.closest('.tbtn'); if (!b) return;
  const t = ($('teamGrid').__list || [])[Number(b.dataset.i)]; if (t) toggleFav(t);
});
$('myTeams').addEventListener('click', e => {
  const b = e.target.closest('[data-rm]'); if (!b) return;
  favs = favs.filter(f => String(f.id) !== b.dataset.rm); store.set('favs', favs);
  renderMyTeams(); renderFollowing(); dirty = true;
  if ($('teamGrid').__list) renderTeamGrid($('teamGrid').__list);
});
$('myComps').addEventListener('click', e => {
  const b = e.target.closest('[data-rmc]'); if (!b) return;
  comps = comps.filter(c => String(c.id) !== b.dataset.rmc); store.set('comps', comps);
  renderMyTeams(); renderFollowing(); dirty = true;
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

events = buildEvents();   // show the last saved fixtures at once, also when offline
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
loadTeams();   // keep the team list ready (also saved for offline use)

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
}
})();
