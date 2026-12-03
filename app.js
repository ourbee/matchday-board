/* Matchday Board — football fixtures dashboard that keeps the iPad awake.
   Data: ESPN's public JSON feed (no key needed). */
(() => {
'use strict';

const BASE = 'https://site.api.espn.com/apis/site/v2/sports/soccer/';
const LEAGUES_URL = 'https://site.api.espn.com/apis/site/v2/leagues/dropdown?sport=soccer&limit=500';
const TZ = 'Asia/Kolkata';
const STANDINGS = 'https://site.api.espn.com/apis/v2/sports/soccer/';
const AUTO_MS = 3 * 60 * 60 * 1000;          // "automatic" updates: every 3 hours (only if you choose this)
const LIVE_REFRESH_MS = 60 * 1000;           // every minute while a match is on (only if you choose this)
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
// auto: manual = only when I tap Refresh or change teams | open = also when the app opens | live = also every minute during a match | 3h = every 3 hours
let opts = Object.assign({ days: 14, clock: '24', night: true, theme: 'light', scope: 'all', auto: 'daily', rem: [], tab: 'matches', panel: 'football', wxAuto: 'hourly' }, store.get('opts', {}));
if (!opts.r21) { if (opts.theme === 'light') opts.theme = 'system'; if (opts.saver == null) opts.saver = true; opts.r21 = true; store.set('opts', opts); }
if (!opts.r11) { if (opts.auto === 'manual') opts.auto = 'daily'; opts.r11 = true; store.set('opts', opts); }   // release 11: daily 6 pm update
// the last 18:00 in Kolkata (as a time stamp); data older than this is refreshed by the daily update
// release 21: two update times a day, 00:00 and 18:00 Kolkata; returns the latest one that has passed
function last6pm() {
  const now = new Date(), ist = new Date(now.getTime() + 330 * 60000);
  const mid = Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate()) - 330 * 60000, six = mid + 18 * 3600000;
  return six <= now.getTime() ? six : mid;
}
// write HTML only when it changed (stops the flash of team names and crests every minute)
function setHTML(el, h) { if (!el || (el.__h === h && el.__out === el.innerHTML)) return; el.__h = h; el.innerHTML = h; el.__out = el.innerHTML; }
window.mdSetHTML = setHTML;
window.mdLast6pm = last6pm;
let formCache = store.get('form', {});      // { teamId: { t, last: [last finished matches], cs: { slug: latest stage in that competition } } }
let tableCache = store.get('tables', {});   // { slug: { t, none, name, season, groups: [{name, rows}] } }
let fired = store.get('fired', {});         // reminders that already rang: { 'eventId@minutes': time }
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
  setHTML($('time'), esc(parts[0]) + (parts[1] ? `<small>${esc(parts[1].toUpperCase())}</small>` : ''));
  const dt = now.toLocaleDateString('en-IN', { timeZone: TZ, weekday: 'long', day: 'numeric', month: 'long' });
  if ($('date').textContent !== dt) $('date').textContent = dt;
  document.body.classList.toggle('saver', !!opts.saver);
  const h = hourOf(now);
  $('dim').classList.toggle('on', !!opts.night && (h >= 23 || h < 7));
  applyTheme(h);
  checkReminders();
}

/* ---------- light / dark ---------- */
const sysDark = window.matchMedia('(prefers-color-scheme: dark)');
sysDark.addEventListener && sysDark.addEventListener('change', () => tickClock());
function applyTheme(h) {
  const t = opts.theme === 'auto' ? ((h >= 18 || h < 7) ? 'dark' : 'light')
    : opts.theme === 'system' ? (sysDark.matches ? 'dark' : 'light') : (opts.theme === 'dark' ? 'dark' : 'light');
  if (document.documentElement.dataset.theme !== t) {
    document.documentElement.dataset.theme = t;
    const m = document.querySelector('meta[name=theme-color]'); if (m) m.content = t === 'dark' ? '#0a1f16' : '#f3f6f1';
  }
  const b = $('themeTxt'); if (b) b.textContent = t === 'dark' ? 'Light mode' : 'Dark mode';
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
  if (document.visibilityState === 'visible') { keepAwake(); if (opts.auto === 'daily' ? lastOk < last6pm() : (opts.auto !== 'manual' && Date.now() - lastOk > AUTO_MS)) refresh(); }
});

/* ---------- fetching ---------- */
async function getJSON(url) {
  try {
    const r = await fetch(url, { cache: 'no-store' });
    return r.ok ? await r.json() : null;
  } catch (e) { return null; }
}

// Like getJSON, but also says WHY it failed (404 = "does not exist", other = network problem)
async function getStatus(url) {
  try {
    const r = await fetch(url, { cache: 'no-store' });
    return { status: r.status, data: r.ok ? await r.json() : null };
  } catch (e) { return { status: 0, data: null }; }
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
async function refresh(live, force) {
  if (refreshing) return;
  if (!favs.length && !comps.length) { events = []; render(); renderTabs(); return; }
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
      const ttl = live ? 0 : (o >= -1 && o <= 1) ? (force ? 0 : 9 * 60000) : o >= 2 ? 3 * 3600000 : 12 * 3600000;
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
  if (!live) refreshExtras(!!force);   // recent form and tables (a few more requests, only on a full refresh)
}
function scheduleLive() {
  clearTimeout(liveTimer);
  if (opts.auto !== 'live') return;     // by default the board does NOT refresh by itself
  const now = Date.now();
  const hot = events.some(e => e.state === 'in' || (e.state === 'pre' && new Date(e.date) - now < 15 * 60000 && new Date(e.date) - now > -3 * 3600000));
  if (hot) liveTimer = setTimeout(() => refresh(true), LIVE_REFRESH_MS);
}

/* ---------- recent form and tables ---------- */
const scoreVal = s => { if (s && typeof s === 'object') s = s.displayValue ?? s.value; return s == null || s === '' ? null : Number(s); };
const isFriendly = slug => /friendly|emirates_cup/.test(slug || '');
async function fetchForm(f) {
  let d = await getJSON(`${BASE}all/teams/${f.id}/schedule`);
  if (!d) return null;
  if (!Array.isArray(d.events) || !d.events.length) {
    // For some teams (for example Bayern Munich) ESPN gives an empty list unless the season is named
    const y = Number(ymd(new Date()).slice(0, 4)), m = Number(ymd(new Date()).slice(4, 6));
    for (const yr of [m >= 7 ? y : y - 1, m >= 7 ? y + 1 : y]) {
      d = await getJSON(`${BASE}all/teams/${f.id}/schedule?season=${yr}`);
      if (d && Array.isArray(d.events) && d.events.length) break;
    }
    if (!d || !Array.isArray(d.events)) return null;
  }
  const done = [];
  for (const e of d.events) {
    const c = e.competitions && e.competitions[0]; if (!c || !c.competitors || c.competitors.length < 2) continue;
    const ty = (c.status && c.status.type) || {};
    if (ty.state !== 'post' && !ty.completed) continue;
    const l = e.league || {};
    done.push({
      d: e.date, sl: l.slug || '', lg: l.name || '', sn: (e.season && e.season.displayName) || '', st: (e.seasonType && e.seasonType.name) || '',
      c: c.competitors.map(x => [String((x.team || {}).id || ''), ((x.team || {}).shortDisplayName || (x.team || {}).displayName || '?'), scoreVal(x.score), x.homeAway === 'home' ? 1 : 0, x.winner ? 1 : 0, x.shootoutScore == null ? null : x.shootoutScore]).sort((a, b) => b[3] - a[3])
    });
  }
  done.sort((a, b) => new Date(b.d) - new Date(a.d));
  const cs = {};
  for (const m of done) {
    if (!m.sl || isFriendly(m.sl) || cs[m.sl]) continue;
    const me = m.c.find(x => x[0] === String(f.id)), ot = m.c.find(x => x !== me);
    if (!me || !ot) continue;
    cs[m.sl] = { name: m.lg, sn: m.sn, st: m.st, d: m.d, res: me[4] ? 'W' : ot[4] ? 'L' : 'D', sc: `${me[2]}–${ot[2]}`, pen: me[5] != null ? `${me[5]}–${ot[5]}` : '' };
  }
  return { last: done.slice(0, 8), cs };
}
async function fetchTable(slug) {
  const r = await getStatus(`${STANDINGS}${slug}/standings`);
  if (r.status === 400 || r.status === 404) return { none: true };
  if (!r.data) return null;
  if (!Array.isArray(r.data.children)) return { none: true };   // a cup: ESPN has no table for it
  const groups = r.data.children.map(ch => {
    const st = ch.standings || {};
    const rows = (st.entries || []).map(en => {
      const m = {}; (en.stats || []).forEach(x => { m[x.name] = x.value; });
      const t = en.team || {};
      return [String(t.id || ''), t.shortDisplayName || t.displayName || '?', m.rank || 0, m.gamesPlayed || 0, m.wins || 0, m.ties || 0, m.losses || 0, m.pointDifferential || 0, m.points || 0, (en.note && en.note.description) || ''];
    }).sort((a, b) => a[2] - b[2]);
    return { name: ch.name || '', rows };
  }).filter(g => g.rows.length);
  if (!groups.length) return { none: true };
  const first = r.data.children[0].standings || {};
  return { none: false, name: r.data.name || '', season: first.seasonDisplayName || '', groups };
}
function tableSlugs() {
  const out = new Set(), lim = Date.now() - 120 * DAY_MS;
  for (const f of favs) { const c = formCache[f.id]; if (!c) continue; for (const [sl, v] of Object.entries(c.cs || {})) if (new Date(v.d).getTime() >= lim) out.add(sl); }
  return [...out];
}
let extrasBusy = false;
async function refreshExtras(force) {
  if (extrasBusy || !favs.length) { if (!favs.length) { formCache = {}; tableCache = {}; store.set('form', formCache); store.set('tables', tableCache); renderTabs(); } return; }
  extrasBusy = true;
  try {
    const ttl = force ? 20 * 60000 : 6 * 3600000, now = Date.now();
    const need = favs.filter(f => { const c = formCache[f.id]; return !c || now - c.t >= ttl; });
    const res = await pool(need, 4, fetchForm);
    res.forEach((v, i) => { if (v) formCache[need[i].id] = Object.assign({ t: now }, v); });
    for (const id of Object.keys(formCache)) if (!favs.some(f => String(f.id) === id)) delete formCache[id];
    store.set('form', formCache);
    const slugs = tableSlugs();
    const needT = slugs.filter(sl => { const c = tableCache[sl]; return !c || now - c.t >= (c.none ? 7 * DAY_MS : ttl); });
    const resT = await pool(needT, 3, fetchTable);
    resT.forEach((v, i) => { if (v) tableCache[needT[i]] = Object.assign({ t: now }, v); });
    for (const sl of Object.keys(tableCache)) if (!slugs.includes(sl)) delete tableCache[sl];
    store.set('tables', tableCache);
  } catch (e) { /* keep what we have */ }
  extrasBusy = false;
  renderTabs();
}

/* ---------- rendering ---------- */
function crest(t, cls) {
  const u = safeUrl(t.logo);
  return u ? `<img class="${cls}" src="${esc(u)}" alt="" loading="lazy">` : `<span class="${cls} ph">${esc((t.name || '?').slice(0, 1))}</span>`;
}
// "Both my teams": a match where I follow BOTH teams (for example Liverpool v Chelsea)
const bothMine = (e, ids) => ids.has(e.home.id) && ids.has(e.away.id);
function scoped(list) {
  if (opts.scope !== 'both') return list;
  const ids = favIds();
  return list.filter(e => bothMine(e, ids));
}
function renderHero() {
  $('hero').dataset.id = ''; $('hero').classList.remove('quiet');
  const now = Date.now(), ids = favIds(), evs = scoped(events);
  if (!favs.length && !comps.length) {
    $('hero').innerHTML = `<div class="empty"><h3>Welcome to Matchday Board</h3><p>Choose the football teams that you follow. It takes 3 steps:</p>
      <ol class="steps"><li>Tap the white button “Add teams”.</li><li>Type a team name, for example “Arsenal”.</li><li>Tap the team. Then tap “Done”.</li></ol>
      <div><button class="big-btn" id="heroAdd" type="button">Add teams</button></div></div>`;
    $('heroAdd').onclick = openDrawer; return;
  }
  const live = evs.find(e => e.state === 'in');
  const next = live || evs.find(e => e.state === 'pre' && new Date(e.date) > now - 3 * 3600000);
  if (!next) {
    $('hero').innerHTML = opts.scope === 'both'
      ? `<div class="empty"><h3>No match between two of your teams</h3><p>${favs.length < 2 ? 'You follow fewer than 2 teams. Add more teams, or ' : 'No match in the next ' + esc(opts.days) + ' days. '}Tap “All my matches” below to see every match of your teams.</p></div>`
      : `<div class="empty"><h3>No matches in the next ${esc(opts.days)} days</h3><p>Your teams have no match in this time. Tap “My teams” to add more teams, or to show more days.</p></div>`;
    return;
  }
  const d = new Date(next.date);
  const side = t => `<div class="side${ids.has(t.id) ? ' fav' : ''}">${crest(t, 'crest')}<div class="nm">${esc(t.name)}</div></div>`;
  const mid = next.state === 'in'
    ? `<div class="score">${esc(next.home.score || 0)}–${esc(next.away.score || 0)}</div><div class="clockmin">${esc(next.detail || next.clock)}</div>`
    : `<div class="kick">${esc(fmtTime(d))}</div><div class="kday">${esc(dayLabel(d))}</div><div class="count" id="countdown" data-t="${d.getTime()}">${esc(countdown(d - now))}</div>`;
  $('hero').dataset.id = String(next.id);
  $('hero').classList.add('quiet');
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
let lastErr = null;
function render(errMsg) {
  if (errMsg !== undefined) lastErr = errMsg;
  renderHero(); renderFollowing(); renderScope(); renderRemLine();
  const now = Date.now(), has = favs.length || comps.length;
  const upcoming = scoped(events.filter(e => e.state !== 'post' && !(e.state === 'pre' && new Date(e.date) < now - 3 * 3600000)));
  const past = scoped(events.filter(e => e.state === 'post')).reverse();
  window.mdUpcoming = upcoming; document.dispatchEvent(new Event('md:football'));   // for the Today view (board.js)
  const none = opts.scope === 'both' ? 'No match between two of your teams in this window.' : 'Nothing scheduled yet in this window.';
  // first part: the matches of the next 3 days (at least 3 matches); the hero match is not repeated. The rest goes in the fold.
  // release 7: the next 3 matches only (the next match is a normal row); the rest goes in the fold
  const list = upcoming, n = Math.min(3, list.length);
  setHTML($('fixtures'), !has ? '' : list.length ? renderRows(list.slice(0, n), false) : `<p class="none">${none}</p>`);
  setHTML($('fixturesMore'), list.length > n ? '<div class="list-head"><h2>Later</h2></div>' + renderRows(list.slice(n), false) : '');
  setHTML($('results'), past.length ? renderRows(past, true) : `<p class="none">No results in the last ${RESULTS_DAYS} days.</p>`);
  $('resultsBox').hidden = !has;
  const st = $('status'), old = lastOk && now - lastOk > 3 * 3600000;
  st.classList.toggle('err', !!lastErr || !!old);
  st.textContent = lastErr || (old ? 'The scores are old — tap Refresh' : lastOk ? '' : 'Not updated yet — tap Refresh');
}
function renderScope() {
  const show = favs.length > 0;
  $('scopeBox').hidden = !show;
  $('scopeAll').classList.toggle('on', opts.scope !== 'both');
  $('scopeBoth').classList.toggle('on', opts.scope === 'both');
  $('scopeNote').textContent = opts.scope === 'both'
    ? (favs.length < 2 ? 'You follow fewer than 2 teams. Add more teams to see matches between them.' : 'Only matches where you follow both teams.')
    : '';
}
function tickCountdown() {
  const c = document.getElementById('countdown');
  if (c) { const v = countdown(Number(c.dataset.t) - Date.now()); if (c.textContent !== v) c.textContent = v; }
}

/* ---------- tabs: Matches | Tables | Recent form ---------- */
const ord = n => { n = Number(n); const v = n % 100; return n + (['th', 'st', 'nd', 'rd'][(v - 20) % 10] || ['th', 'st', 'nd', 'rd'][v] || 'th'); };
const signed = n => (Number(n) > 0 ? '+' : '') + n;
function shortDate(d) { return new Date(d).toLocaleDateString('en-IN', { timeZone: TZ, day: 'numeric', month: 'short' }); }
function setTab(name) {
  opts.tab = ['matches', 'tables', 'form'].includes(name) ? name : 'matches'; store.set('opts', opts);
  for (const t of ['matches', 'tables', 'form']) {
    $('tab-' + t).hidden = opts.tab !== t;
    const b = document.querySelector(`#tabs [data-tab="${t}"]`); b.classList.toggle('on', opts.tab === t); b.setAttribute('aria-selected', opts.tab === t);
  }
  renderTabs();
}
function tableHtml(g, mine) {
  return `<table class="tbl"><thead><tr><th>#</th><th class="l">Team</th><th>P</th><th>W</th><th>D</th><th>L</th><th>GD</th><th>Pts</th></tr></thead><tbody>${g.rows.map(r =>
    `<tr class="${mine.has(r[0]) ? 'me' : ''}"><td>${esc(r[2])}</td><td class="l">${esc(r[1])}${r[9] ? `<small>${esc(r[9])}</small>` : ''}</td><td>${r[3]}</td><td>${r[4]}</td><td>${r[5]}</td><td>${r[6]}</td><td>${signed(r[7])}</td><td><b>${r[8]}</b></td></tr>`).join('')}</tbody></table>`;
}
function renderTables() {
  const box = $('tablesBox');
  if (!favs.length) { box.innerHTML = '<p class="none">Add a team first. Then its league and cup tables appear here.</p>'; return; }
  const slugs = tableSlugs();
  if (!slugs.length) { box.innerHTML = `<p class="none">${extrasBusy || !Object.keys(formCache).length ? 'Loading tables… Tap Refresh if this stays empty.' : 'No current competitions found for your teams.'}</p>`; return; }
  const kind = sl => { const l = TEAMS && TEAMS.leagues.find(x => x.slug === sl); return l ? ({ league: 0, continental: 1, cup: 2, international: 3 }[l.kind] ?? 4) : 5; };
  slugs.sort((a, b) => kind(a) - kind(b));
  const mine = favIds();
  box.innerHTML = slugs.map(sl => {
    const tb = tableCache[sl];
    const here = favs.map(f => ({ f, cs: (formCache[f.id] || {}).cs && formCache[f.id].cs[sl] })).filter(x => x.cs);
    if (!here.length) return '';
    const name = here[0].cs.name || (tb && tb.name) || sl, season = here[0].cs.sn || '';
    const groups = tb && !tb.none ? tb.groups.filter(g => g.rows.some(r => mine.has(r[0]))) : [];
    const lines = here.map(({ f, cs }) => {
      let part = '';
      for (const g of groups) { const r = g.rows.find(x => x[0] === String(f.id)); if (r) { part = `<b>${ord(r[2])}</b> · ${r[8]} pts · P${r[3]} W${r[4]} D${r[5]} L${r[6]} · GD ${signed(r[7])}${r[9] ? ` <span class="zone">${esc(r[9])}</span>` : ''}`; break; } }
      const named = cs.st && cs.st !== cs.sn && !/^\d{4}/.test(cs.st);   // league seasons are named like "2026-27 Ligue 1": that is not a stage
      const stage = named ? `${part ? 'Latest stage: ' : ''}<b>${esc(cs.st)}</b> · ${cs.res === 'W' ? 'won' : cs.res === 'L' ? 'lost' : 'drew'} ${esc(cs.sc)}${cs.pen ? ` (pens ${esc(cs.pen)})` : ''}` : (part ? '' : `Last match: ${cs.res === 'W' ? 'won' : cs.res === 'L' ? 'lost' : 'drew'} ${esc(cs.sc)}`);
      return `<div class="tline"><span class="tn">${esc(f.name)}</span>${[part, stage].filter(Boolean).map(x => `<span>${x}</span>`).join('')}</div>`;
    }).join('');
    const full = groups.length ? `<details class="full"><summary>Show full table</summary>${groups.map(g => `${groups.length > 1 || (g.name && g.name !== name) ? `<div class="gname">${esc(g.name)}</div>` : ''}${tableHtml(g, mine)}`).join('')}</details>` : '';
    return `<article class="tcard"><h3>${esc(name)} <small>${esc(season)}</small></h3>${lines}${full}</article>`;
  }).join('') + `<p class="fine">Tables show the competition as ESPN has it now. Stage = the latest round your team played.</p>`;
}
function renderForm() {
  const box = $('formBox');
  if (!favs.length) { box.innerHTML = '<p class="none">Add a team first. Then its last 5 matches appear here.</p>'; return; }
  box.innerHTML = `<p class="fine2">Last 5 finished matches in all competitions. The newest match is on the left. W = won, D = drew, L = lost.</p>` + favs.map(f => {
    const c = formCache[f.id];
    if (!c) return `<article class="fcard"><h3>${esc(f.name)}</h3><p class="none">${extrasBusy ? 'Loading…' : 'No data yet. Tap Refresh.'}</p></article>`;
    const rows = c.last.slice(0, 5).map(m => {
      const me = m.c.find(x => x[0] === String(f.id)) || m.c[0], ot = m.c.find(x => x !== me);
      const res = me[4] ? 'W' : ot[4] ? 'L' : 'D';
      return { m, me, ot, res };
    });
    const pills = rows.map(r => `<span class="pill-r r${r.res}">${r.res}</span>`).join('');
    const list = rows.map(({ m, me, ot, res }) => {
      const nm = x => `<span class="${x === me ? 'mine' : ''}">${esc(x[1])}</span>`;
      const pen = me[5] != null ? ` <small>(pens ${me[5]}–${ot[5]})</small>` : '';
      return `<div class="frow"><span class="fd">${esc(shortDate(m.d))}</span><span class="fm">${nm(m.c[0])} <b class="fs">${m.c[0][2] ?? ''}–${m.c[1][2] ?? ''}</b> ${nm(m.c[1])}${pen}<small>${esc(m.lg)}${m.st && m.st !== m.sn ? ' · ' + esc(m.st) : ''}</small></span><span class="pill-r r${res}">${res}</span></div>`;
    }).join('');
    return `<article class="fcard"><div class="fhead">${crest(f, 'fcrest')}<h3>${esc(f.name)}</h3><span class="pills">${pills}</span></div>${list || '<p class="none">No finished matches found.</p>'}</article>`;
  }).join('');
}
function renderTabs() {
  if (opts.tab === 'tables') renderTables();
  else if (opts.tab === 'form') renderForm();
}

/* ---------- reminders (sound + message before a match) ---------- */
let ac = null;
function audioUnlock() {
  try {
    if (!ac) { const C = window.AudioContext || window.webkitAudioContext; if (C) ac = new C(); }
    if (ac && ac.state !== 'running') ac.resume();
  } catch (e) {}
}
function chime() {
  audioUnlock();
  if (!ac) return false;
  const t0 = ac.currentTime + 0.05;
  [[880, 0], [1175, .3], [1568, .6], [880, 1.3], [1175, 1.6], [1568, 1.9]].forEach(([f, dt]) => {
    const o = ac.createOscillator(), g = ac.createGain();
    o.type = 'sine'; o.frequency.value = f;
    g.gain.setValueAtTime(0.0001, t0 + dt); g.gain.exponentialRampToValueAtTime(0.6, t0 + dt + 0.03); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dt + 0.6);
    o.connect(g); g.connect(ac.destination); o.start(t0 + dt); o.stop(t0 + dt + 0.65);
  });
  return true;
}
const remLabel = m => m === 0 ? 'at kick-off' : m >= 60 ? `${m / 60} hour${m > 60 ? 's' : ''} before` : `${m} min before`;
function renderRemLine() {
  const el = $('remLine'); if (!el) return;
  const m = (opts.rem || []).slice().sort((a, b) => b - a);
  if (!m.length || !favs.length) { el.hidden = true; return; }
  const ready = ac && ac.state === 'running';
  el.hidden = false;
  el.innerHTML = `<span>🔔 Reminders: <b>${m.map(remLabel).join(', ')}</b></span> ` +
    (ready ? '<span class="ok">Sound is on.</span>' : '<button class="link-btn" id="remEnable" type="button">Tap here to switch the sound on</button>');
  const b = $('remEnable'); if (b) b.onclick = () => { chime(); renderRemLine(); };
}
function showAlert(lines) {
  $('alertText').innerHTML = lines.map(l => `<div>${esc(l)}</div>`).join('');
  $('alertBox').hidden = false;
}
function checkReminders() {
  const mins = opts.rem || [];
  if (!mins.length || !favs.length) return;
  const now = Date.now(), lines = [];
  for (const e of scoped(events)) {
    if (e.state !== 'pre') continue;
    const t = new Date(e.date).getTime();
    for (const m of mins) {
      const at = t - m * 60000, key = e.id + '@' + m;
      if (now >= at && now < at + 3 * 60000 && !fired[key]) {      // only ring if it is not more than 3 minutes late
        fired[key] = now;
        lines.push(`${e.home.name} v ${e.away.name} — ${m === 0 ? 'kick-off now' : 'starts in ' + m + ' min'}${e.comp ? ' (' + e.comp + ')' : ''}`);
      }
    }
  }
  if (!lines.length) return;
  for (const k of Object.keys(fired)) if (now - fired[k] > 3 * DAY_MS) delete fired[k];
  store.set('fired', fired);
  chime(); showAlert(lines);
}

/* ---------- weather (Open-Meteo: free, no key) ---------- */
const WX_URL = 'https://api.open-meteo.com/v1/forecast';
const GEO_URL = 'https://geocoding-api.open-meteo.com/v1/search';
const WX_STALE = 3 * 60 * 60000 - 5 * 60000;   // (old) weather: every 3 hours; release 21 uses the 00:00 / 18:00 times
let places = store.get('places', [{ name: 'Kolkata', admin: 'West Bengal', country: 'India', lat: 22.5626, lon: 88.363 }]);
let wxCache = store.get('wx', {});          // { 'lat,lon': { t, cur, h, d } }
const pKey = p => Number(p.lat).toFixed(2) + ',' + Number(p.lon).toFixed(2);
function wxInfo(c, night) {
  if (c === 0) return ['Clear', night ? '🌙' : '☀️'];
  if (c === 1) return ['Mostly clear', night ? '🌙' : '🌤️'];
  if (c === 2) return ['Partly cloudy', night ? '☁️' : '⛅'];
  if (c === 3) return ['Cloudy', '☁️'];
  if (c === 45 || c === 48) return ['Fog', '🌫️'];
  if (c >= 51 && c <= 57) return ['Drizzle', '🌦️'];
  if (c === 61) return ['Light rain', '🌧️'];
  if (c === 63) return ['Rain', '🌧️'];
  if (c === 65) return ['Heavy rain', '🌧️'];
  if (c === 66 || c === 67) return ['Freezing rain', '🌧️'];
  if (c >= 71 && c <= 77) return ['Snow', '❄️'];
  if (c === 80) return ['Light showers', '🌦️'];
  if (c === 81) return ['Showers', '🌧️'];
  if (c === 82) return ['Heavy showers', '⛈️'];
  if (c === 85 || c === 86) return ['Snow showers', '❄️'];
  if (c === 95) return ['Thunderstorm', '⛈️'];
  if (c === 96 || c === 99) return ['Thunderstorm and hail', '⛈️'];
  return ['No data', '🌡️'];
}
// Open-Meteo times look like "2026-12-01T14:00" and are in the time of the PLACE.
function hm(str) {
  const h = Number(str.slice(11, 13)), m = str.slice(14, 16);
  if (opts.clock === '12') return `${h % 12 || 12}${m === '00' ? '' : ':' + m} ${h < 12 ? 'AM' : 'PM'}`;
  return `${String(h).padStart(2, '0')}:${m}`;
}
async function fetchWeather(p) {
  const d = await getJSON(`${WX_URL}?latitude=${p.lat}&longitude=${p.lon}&current=temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,wind_speed_10m,is_day&hourly=temperature_2m,precipitation_probability,weather_code&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,sunrise,sunset&timezone=auto&forecast_days=4`);
  if (!d || !d.current || !d.hourly || !d.daily) return null;
  return { t: Date.now(), cur: d.current, h: { time: d.hourly.time, temp: d.hourly.temperature_2m, rain: d.hourly.precipitation_probability, code: d.hourly.weather_code }, d: d.daily };
}
let wxBusy = false;
async function refreshWeather(force) {
  if (wxBusy || !places.length) { renderWeather(); return; }
  wxBusy = true;
  if (opts.panel === 'weather') $('refreshBtn').classList.add('spin');
  const now = Date.now();
  const need = places.filter(p => { const c = wxCache[pKey(p)]; return force || !c || c.t < last6pm(); });
  const res = await pool(need, 3, fetchWeather);
  res.forEach((v, i) => { if (v) wxCache[pKey(need[i])] = v; });
  for (const k of Object.keys(wxCache)) if (!places.some(p => pKey(p) === k)) delete wxCache[k];
  store.set('wx', wxCache);
  wxBusy = false;
  $('refreshBtn').classList.remove('spin');
  wxFailed = need.length > 0 && !res.some(Boolean);
  renderWeather();
}
let wxFailed = false;
// rain window: the first run of hours (next 24 h) with a rain chance of 40% or more
function rainWindow(c, idx) {
  let a = -1, b = -1, mx = 0;
  for (const k of idx) {
    const r = c.h.rain[k] ?? 0;
    if (r >= 40) { if (a < 0) a = k; b = k; mx = Math.max(mx, r); }
    else if (a >= 0) break;
  }
  if (a < 0) return null;
  const end = c.h.time[b + 1] || c.h.time[b];
  return { from: hm(c.h.time[a]), to: hm(end), max: mx, now: a === idx[0] };
}
function hourIdx(c, n) {
  const nowHour = c.cur.time.slice(0, 13) + ':00';
  let i0 = c.h.time.findIndex(t => t >= nowHour); if (i0 < 0) i0 = 0;
  return Array.from({ length: n }, (_, k) => i0 + k).filter(k => k < c.h.time.length);
}
function renderWeather() {
  const box = $('wxBox'), more = $('wxMoreBox');
  const st = $('wxStatus');
  st.classList.toggle('err', wxFailed);
  st.textContent = wxFailed ? 'No connection to the weather service. Saved data.' : '';
  if (!places.length) { box.innerHTML = '<p class="none">No places yet. Tap More and add a place.</p>'; more.innerHTML = ''; return; }
  const p0 = places[0], c0 = wxCache[pKey(p0)];
  $('wxPlace') && ($('wxPlace').textContent = p0.name);
  if (!c0) box.innerHTML = `<p class="none">${wxBusy ? 'Loading…' : 'No data yet. Tap Refresh.'}</p>`;
  else {
    const cur = c0.cur, dly = c0.d, [lab, ico] = wxInfo(cur.weather_code, !cur.is_day);
    const rw = rainWindow(c0, hourIdx(c0, 24));
    box.innerHTML = `<div class="wx-chips">
      <div class="wx-chip wx-sky"><i>${ico}</i><span>${esc(lab)}<b>${Math.round(dly.temperature_2m_min[0])}–${Math.round(dly.temperature_2m_max[0])}°</b></span></div>
      <div class="wx-chip"><i>🌡️</i><span>Feels like<b>${Math.round(cur.apparent_temperature)}°</b></span></div>
      <div class="wx-chip"><i>🌅</i><span>Sunrise<b>${esc(hm(dly.sunrise[0]))}</b></span></div>
      <div class="wx-chip"><i>🌇</i><span>Sunset<b>${esc(hm(dly.sunset[0]))}</b></span></div>
      <div class="wx-chip"><i>💧</i><span>Humidity<b>${Math.round(cur.relative_humidity_2m)}%</b></span></div>
      <div class="wx-chip"><i>🍃</i><span>Wind<b>${Math.round(cur.wind_speed_10m)} km/h</b></span></div>
      ${rw ? `<div class="wx-chip wx-rain"><i>☔</i><span>${rw.now ? 'Rain likely now' : 'Rain likely'} · up to ${rw.max}%<b>${esc(rw.from)} – ${esc(rw.to)}</b></span></div>` : ''}
    </div>`;
  }
  more.innerHTML = places.map((p, i) => {
    const c = wxCache[pKey(p)];
    const btns = `<span class="wbtns">${i > 0 ? `<button type="button" class="link-btn" data-mainp="${i}">Make main</button>` : ''}<button type="button" class="link-btn" data-rmp="${i}">Remove</button></span>`;
    const head = `<div class="whead"><h3>${esc(p.name)}</h3>${btns}</div>`;
    if (!c) return `<article class="wcard">${head}<p class="none">No data yet.</p></article>`;
    const cur = c.cur, dly = c.d;
    const idx = hourIdx(c, 24);
    const isNight = t => { const di = dly.time.indexOf(t.slice(0, 10)); return di < 0 ? false : (t < dly.sunrise[di] || t > dly.sunset[di]); };
    const cells = idx.map((k, n) => {
      const t = c.h.time[k], [hl, hi] = wxInfo(c.h.code[k], isNight(t)), r = c.h.rain[k] ?? 0;
      return `<div class="hcell${r >= 50 ? ' wet' : ''}" title="${esc(hl)}"><div class="ht">${n === 0 ? 'Now' : esc(hm(t))}</div><div class="hi">${hi}</div><div class="tp">${Math.round(c.h.temp[k])}°</div><div class="rp">💧${r}%</div></div>`;
    }).join('');
    const days = [1, 2, 3].filter(n => n < dly.time.length).map(n => {
      const [y, m, d] = dly.time[n].split('-').map(Number), dt = new Date(y, m - 1, d);
      const name = n === 1 ? 'Tomorrow' : dt.toLocaleDateString('en-IN', { weekday: 'long' });
      const [dl, di] = wxInfo(dly.weather_code[n], false);
      return `<div class="dcell"><div class="dn">${esc(name)}</div><div class="dline"><span class="hi">${di}</span><span class="tp">${Math.round(dly.temperature_2m_max[n])}° <small>/ ${Math.round(dly.temperature_2m_min[n])}°</small></span></div><div class="rp">${esc(dl)} · 💧${dly.precipitation_probability_max[n] ?? 0}%</div></div>`;
    }).join('');
    const now = i === 0 ? '' : `<p class="wdesc">${wxInfo(cur.weather_code, !cur.is_day)[1]} <b>${Math.round(cur.temperature_2m)}°</b> · feels ${Math.round(cur.apparent_temperature)}° · 💧${Math.round(cur.relative_humidity_2m)}% · local time ${esc(hm(cur.time))}</p>`;
    return `<article class="wcard">${head}${now}
      <h4>Next 24 hours</h4><div class="whours">${cells}</div>
      <h4>Next 3 days</h4><div class="wdays">${days}</div></article>`;
  }).join('');
}
function setPanel() {
  // all panels show together on the board (release 5); the name is kept for old saved settings
  $('w-football').hidden = false; $('w-weather').hidden = false; $('settingsBtn').hidden = false;
  renderWeather(); $('wxAuto').value = opts.wxAuto; refreshWeather(false);
  updateJump();
}
let wxTimer = null;
async function searchPlaces() {
  const q = $('wxSearch').value.trim();
  if (q.length < 2) { $('wxResults').innerHTML = ''; $('wxHint').textContent = q ? 'Type at least 2 letters.' : ''; return; }
  const d = await getJSON(`${GEO_URL}?name=${encodeURIComponent(q)}&count=8&language=en&format=json`);
  if ($('wxSearch').value.trim() !== q) return;     // the text changed while we waited
  const list = (d && d.results) || [];
  $('wxHint').textContent = !d ? 'Could not search. Check the internet connection.' : list.length ? 'Tap a place to add it.' : 'No place found. Check the spelling.';
  $('wxResults').innerHTML = list.map((r, i) => {
    const on = places.some(p => pKey(p) === pKey({ lat: r.latitude, lon: r.longitude }));
    return `<button type="button" class="tbtn${on ? ' on' : ''}" data-gi="${i}"><span>${esc(r.name)}<small>${esc([r.admin1, r.country].filter(Boolean).join(', '))}</small></span><b class="add">${on ? '✓ Added' : '+ Add'}</b></button>`;
  }).join('');
  $('wxResults').__list = list;
}

/* ---------- jump buttons ---------- */
function updateJump() {
  const y = window.scrollY, max = document.documentElement.scrollHeight - window.innerHeight;
  $('jumpTop').hidden = y < 300;
  $('jumpBottom').hidden = max < 400 || y > max - 150;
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
  $('optSaver').checked = !!opts.saver; $('optDays').value = String(opts.days); $('optClock').value = opts.clock; $('optNight').checked = !!opts.night;
  $('optTheme').value = opts.theme; $('optAuto').value = opts.auto;
  document.querySelectorAll('#remBox input').forEach(i => { i.checked = (opts.rem || []).includes(Number(i.value)); });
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
$('optSaver').addEventListener('change', e => { opts.saver = e.target.checked; store.set('opts', opts); tickClock(); });
$('optNight').addEventListener('change', e => { opts.night = e.target.checked; store.set('opts', opts); tickClock(); });
$('optTheme').addEventListener('change', e => { opts.theme = e.target.value; store.set('opts', opts); tickClock(); });
$('optAuto').addEventListener('change', e => { opts.auto = e.target.value; store.set('opts', opts); scheduleLive(); scheduleAuto(); });
$('remBox').addEventListener('change', () => {
  opts.rem = [...document.querySelectorAll('#remBox input')].filter(i => i.checked).map(i => Number(i.value));
  store.set('opts', opts); audioUnlock(); renderRemLine();
});
$('remTest').addEventListener('click', () => {
  const ok = chime();
  $('remTestMsg').textContent = ok ? 'You should hear a chime now. If you hear nothing: turn up the iPad volume, and switch off silent mode.' : 'This browser cannot play sound.';
  setTimeout(renderRemLine, 300);
});
$('alertOk').addEventListener('click', () => { $('alertBox').hidden = true; });
$('themeBtn').addEventListener('click', () => { opts.theme = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'; store.set('opts', opts); tickClock(); });
$('scopeAll').addEventListener('click', () => { opts.scope = 'all'; store.set('opts', opts); render(); });
$('scopeBoth').addEventListener('click', () => { opts.scope = 'both'; store.set('opts', opts); render(); });
document.querySelectorAll('#tabs [data-tab]').forEach(b => b.addEventListener('click', () => setTab(b.dataset.tab)));
$('jumpTop').addEventListener('click', () => window.scrollTo({ top: 0, behavior: 'smooth' }));
$('jumpBottom').addEventListener('click', () => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'smooth' }));
window.addEventListener('scroll', updateJump, { passive: true });
window.addEventListener('resize', updateJump);
// the first touch on the screen switches the sound on (iPadOS needs a touch before it plays sound)
document.addEventListener('pointerdown', () => { if (!ac || ac.state !== 'running') { audioUnlock(); setTimeout(renderRemLine, 400); } }, true);
$('settingsBtn').addEventListener('click', openDrawer);
$('closeDrawer').addEventListener('click', closeDrawer);
$('drawer').addEventListener('click', e => { if (e.target === $('drawer')) closeDrawer(); });
$('refreshBtn').addEventListener('click', () => { keepAwake(); refreshWeather(true); refresh(false, true); if (window.mdBoard) window.mdBoard.reload(); });
document.querySelectorAll('#panelNav [data-panel]').forEach(b => b.addEventListener('click', () => setPanel(b.dataset.panel)));
let wxSearchTimer = null;
$('wxSearch').addEventListener('input', () => { clearTimeout(wxSearchTimer); wxSearchTimer = setTimeout(searchPlaces, 300); });
$('wxResults').addEventListener('click', e => {
  const b = e.target.closest('[data-gi]'); if (!b) return;
  const r = ($('wxResults').__list || [])[Number(b.dataset.gi)]; if (!r) return;
  const p = { name: r.name, admin: r.admin1 || '', country: r.country || '', lat: Number(r.latitude), lon: Number(r.longitude) };
  const i = places.findIndex(x => pKey(x) === pKey(p));
  if (i >= 0) places.splice(i, 1);
  else { if (places.length >= 8) { $('wxHint').textContent = 'You can keep up to 8 places. Remove one first.'; return; } places.push(p); }
  store.set('places', places); searchPlaces(); renderWeather(); refreshWeather(false);
});
$('wxMoreBox').addEventListener('click', e => {
  const rm = e.target.closest('[data-rmp]'), mk = e.target.closest('[data-mainp]');
  if (rm) places.splice(Number(rm.dataset.rmp), 1);
  else if (mk) { const [p] = places.splice(Number(mk.dataset.mainp), 1); places.unshift(p); }
  else return;
  store.set('places', places); renderWeather();
});
$('wxAuto').addEventListener('change', e => { opts.wxAuto = e.target.value; store.set('opts', opts); });
$('awakeBtn').addEventListener('click', keepAwake);
$('splash').addEventListener('click', () => { $('splash').hidden = true; keepAwake(); });
// tapping anywhere re-asserts keep-awake (cheap and harmless)
document.addEventListener('click', () => { if (!wakeLock && !usingVideo) keepAwake(); }, true);

events = buildEvents();   // show the last saved fixtures at once, also when offline
tickClock(); showAwake(); render();
// try keep-awake straight away; if iPadOS allows it, skip the start screen
if ('wakeLock' in navigator) navigator.wakeLock.request('screen').then(l => { wakeLock = l; l.addEventListener('release', () => { wakeLock = null; showAwake(); }); $('splash').hidden = true; showAwake(); }).catch(() => {});
setInterval(() => { tickClock(); tickCountdown(); }, 1000);
// No automatic refresh by default (saves battery). The "Update" option in My teams can turn it on.
let autoTimer = null;
function scheduleAuto() {
  clearInterval(autoTimer);
  if (opts.auto === '3h') autoTimer = setInterval(() => { if (!refreshing) refresh(); }, AUTO_MS);
  if (opts.auto === 'daily') autoTimer = setInterval(() => { if (!refreshing && !document.hidden && (favs.length || comps.length) && lastOk < last6pm()) refresh(); }, 60000);
}
// every 15 minutes nudge the layout a couple of pixels (protects OLED screens)
let shift = 0;
setInterval(() => { if (opts.saver) return; shift = (shift + 1) % 4; $('app').style.transform = `translate(${[0, 2, 0, -2][shift]}px, ${[0, 0, 2, 0][shift]}px)`; }, 15 * 60000);
// re-render once a minute so "Today/Tomorrow" and finished matches roll over
setInterval(() => { if ($('drawer').hidden) render(); }, 60000);
scheduleAuto();
// weather: every 30 minutes, refresh only if the data is about 3 hours old (option "Every 3 hours")
setInterval(() => { if (opts.wxAuto === 'hourly' && !document.hidden) refreshWeather(false); }, 30 * 60000);
// at start: load data only if there is none yet, or if you chose automatic updates and the data is old
if ((favs.length || comps.length) && (!lastOk || (opts.auto === 'daily' ? lastOk < last6pm() : (opts.auto !== 'manual' && Date.now() - lastOk > AUTO_MS)))) refresh();
else { scheduleLive(); if (favs.some(f => !formCache[f.id])) refreshExtras(false); }
setTab(opts.tab);
setPanel(opts.panel);
updateJump();
loadTeams().then(() => renderTabs());   // keep the team list ready (also saved for offline use)

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
}
})();
