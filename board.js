// Matchday Board — board features (release 5): drag panels, shared data (Google Sheet via Apps Script), Leaves panel.
// The secret key is typed on each device and kept ONLY in that device's localStorage. It is never in this file.
(() => {
'use strict';
const DATA_URL = 'https://script.google.com/macros/s/AKfycbx9dzG-IQM_8VBD3ti1s3oaLx8R4C8mvx9bavJdhuK2_B6GadcILDluuWsjEhFLaxzszQ/exec';
const TZ = 'Asia/Kolkata';
const $ = id => document.getElementById(id);
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const get = k => { try { return JSON.parse(localStorage.getItem('md_' + k)); } catch (e) { return null; } };
const set = (k, v) => { try { localStorage.setItem('md_' + k, JSON.stringify(v)); } catch (e) {} };

/* ---------- 1. drag panels (touch and mouse). Hold the coloured caption and move it. ---------- */
const board = $('widgets');
function applyOrder() {
  const order = get('order') || [];
  order.forEach(id => { const el = board.querySelector(`[data-panel="${id}"]`); if (el) board.appendChild(el); });
}
function saveOrder() { set('order', [...board.querySelectorAll('[data-panel]')].map(e => e.dataset.panel)); }
let drag = null;
board.addEventListener('pointerdown', e => {
  const cap = e.target.closest('.cap'); if (!cap) return;
  const w = cap.closest('[data-panel]'); if (!w) return;
  e.preventDefault();
  drag = { w, id: e.pointerId, moved: false, x: e.clientX, y: e.clientY };
  try { cap.setPointerCapture(e.pointerId); } catch (err) {}
});
board.addEventListener('pointermove', e => {
  if (!drag || e.pointerId !== drag.id) return;
  if (!drag.moved) {
    if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 8) return;
    drag.moved = true; drag.w.classList.add('dragging'); document.body.classList.add('drag-on');
  }
  // which panel is under the finger?
  const over = [...board.querySelectorAll('[data-panel]')].find(p => {
    if (p === drag.w) return false;
    const r = p.getBoundingClientRect();
    return e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
  });
  if (over) {
    const list = [...board.children], a = list.indexOf(drag.w), b = list.indexOf(over);
    board.insertBefore(drag.w, a < b ? over.nextSibling : over);
  }
  // scroll the page when the finger is near the top or bottom edge
  if (e.clientY < 60) window.scrollBy(0, -20); else if (e.clientY > innerHeight - 60) window.scrollBy(0, 20);
});
function endDrag() {
  if (!drag) return;
  drag.w.classList.remove('dragging'); document.body.classList.remove('drag-on');
  if (drag.moved) saveOrder();
  drag = null;
}
board.addEventListener('pointerup', endDrag);
board.addEventListener('pointercancel', endDrag);
applyOrder();

/* ---------- 2. shared data ---------- */
let data = get('data');            // last good copy: {data:{Leaves:[...]...}, at}
let state = 'idle', errMsg = '', badKey = false;
const key = () => { try { return localStorage.getItem('md_key') || ''; } catch (e) { return ''; } };
async function call(body) {
  const r = await fetch(DATA_URL, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(Object.assign({ key: key() }, body)) });
  const j = await r.json();
  if (!j.ok) throw new Error(j.error || 'error');
  return j;
}
async function reload() {
  if (!key()) { renderLeaves(); return; }
  state = 'loading'; renderLeaves();
  try {
    const j = await call({ action: 'read' });
    data = { data: j.data, calendar: j.calendar, timetable: j.timetable, holidays: j.holidays, at: Date.now() }; set('data', data); state = 'ok'; errMsg = '';
  } catch (e) {
    state = 'err';
    badKey = String(e.message) === 'bad key';
    errMsg = 'No connection to the Google Sheet. The board shows the last saved data.';
  }
  if (state === 'ok') badKey = false;
  renderLeaves(); renderClasses(); renderEvents();
}

/* ---------- 3. Leaves panel: EL, CL, comp offs. Half days allowed. ---------- */
const TYPES = { EL: 'EL', CL: 'CL', COMP_USED: 'Comp off taken', COMP_EARNED: 'Comp off earned' };
const COLOURS = { EL: '#cfe0fb', CL: '#ffd9b0', COMP_USED: '#b8e0b0', COMP_EARNED: '#e6f5c8' };
const todayStr = () => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date());   // YYYY-MM-DD
function serviceYearStart(d) {   // the service year starts on 27 September
  const y = Number(d.slice(0, 4)), start = `${y}-09-27`;
  return d >= start ? start : `${y - 1}-09-27`;
}
const nice = d => { const t = new Date(d + 'T12:00:00'); return isNaN(t) ? esc(d) : t.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: '2-digit' }); };
const num = v => { const n = Number(v); return isFinite(n) ? n : 0; };
const fmtDays = n => (Math.round(n * 10) / 10).toString();
let sureId = null, form = { date: '', type: 'CL', days: '1', notes: '' };

function renderLeaves() {
  const box = $('lvBox'); if (!box) return;
  if (!key() || badKey) {
    box.innerHTML = `${badKey ? '<p class="lv-err">The secret key is wrong. Type it again.</p>' : ''}<p class="intro">This panel reads your Google Sheet "Matchday Board Data". Type the secret key one time on this device.</p>
      <form id="keyForm" class="lv-form"><label class="wide">Secret key<input id="keyIn" type="password" autocomplete="off" autocapitalize="off" spellcheck="false"></label>
      <button class="text-btn wide" type="submit">Save the key</button></form>
      <p class="lv-note">The key stays only on this device. It is not in the app files.</p>`;
    return;
  }
  const rows = ((data && data.data && data.data.Leaves) || []).slice().sort((a, b) => String(b.date).localeCompare(String(a.date)));
  const sy = serviceYearStart(todayStr());
  const inYear = rows.filter(r => String(r.date) >= sy);
  const sum = (list, t) => list.filter(r => r.type === t).reduce((s, r) => s + num(r.days), 0);
  const clTaken = sum(inYear, 'CL'), elTaken = sum(inYear, 'EL');
  const comp = sum(rows, 'COMP_EARNED') - sum(rows, 'COMP_USED');
  const syEnd = `${Number(sy.slice(0, 4)) + 1}-09-26`;
  if (!form.date) form.date = todayStr();
  box.innerHTML = `
    ${state === 'err' ? `<p class="lv-err">${esc(errMsg)}</p>` : ''}
    <div class="lv-sum">
      <div style="--lc:${COLOURS.CL}"><span>CL left</span><b>${fmtDays(14 - clTaken)}</b><small>of 14 · taken ${fmtDays(clTaken)}</small></div>
      <div style="--lc:${COLOURS.EL}"><span>EL taken</span><b>${fmtDays(elTaken)}</b><small>this service year</small></div>
      <div style="--lc:${COLOURS.COMP_USED}"><span>Comp off</span><b>${fmtDays(comp)}</b><small>left to use</small></div>
    </div>
    <p class="lv-note">Service year: ${nice(sy)} to ${nice(syEnd)}. The EL balance comes in a later step (leave rules).</p>
    <h3 class="sec-h">Add a leave</h3>
    <form id="lvForm" class="lv-form">
      <label>Date<input id="lvDate" type="date" value="${esc(form.date)}" required></label>
      <label>Type<select id="lvType">${Object.entries(TYPES).map(([k, v]) => `<option value="${k}"${form.type === k ? ' selected' : ''}>${v}</option>`).join('')}</select></label>
      <label>Days<select id="lvDays">${['0.5', '1', '1.5', '2', '2.5', '3', '4', '5', '6', '7', '10', '15'].map(v => `<option${form.days === v ? ' selected' : ''}>${v}</option>`).join('')}</select></label>
      <label>Note (optional)<input id="lvNotes" type="text" value="${esc(form.notes)}" maxlength="80"></label>
      <button class="text-btn wide" type="submit"${state === 'saving' ? ' disabled' : ''}>${state === 'saving' ? 'Saving…' : 'Save'}</button>
    </form>
    <h3 class="sec-h">This service year</h3>
    <div class="lv-list">${inYear.length ? inYear.map(r => `<div class="lv-row"><b>${nice(r.date)}</b><span class="ty" style="--lc:${COLOURS[r.type] || '#eee'}">${esc(TYPES[r.type] || r.type)}</span>
      <span>${fmtDays(num(r.days))} day${num(r.days) === 1 ? '' : 's'}${r.notes ? ' · ' + esc(r.notes) : ''}</span>
      <button type="button" data-del="${esc(r.id)}" class="${sureId === String(r.id) ? 'sure' : ''}">${sureId === String(r.id) ? 'Delete?' : '✕'}</button></div>`).join('') : '<p class="lv-note">No leave in this service year.</p>'}</div>
    <p class="lv-note">${state === 'loading' ? 'Loading…' : data && data.at ? 'Updated ' + new Date(data.at).toLocaleTimeString('en-IN', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hour12: false }) : ''}
      · <button type="button" class="link-btn" id="keyForget">Change the secret key</button></p>`;
}

document.addEventListener('submit', async e => {
  if (e.target.id === 'keyForm') {
    e.preventDefault();
    const k = $('keyIn').value.trim(); if (!k) return;
    try { localStorage.setItem('md_key', k); } catch (err) {}
    badKey = false; reload();
  } else if (e.target.id === 'lvForm') {
    e.preventDefault();
    form = { date: $('lvDate').value, type: $('lvType').value, days: $('lvDays').value, notes: $('lvNotes').value.trim() };
    if (!form.date) return;
    state = 'saving'; renderLeaves();
    try {
      await call({ action: 'save', tab: 'Leaves', row: { date: form.date, type: form.type, days: Number(form.days), notes: form.notes } });
      form = { date: '', type: form.type, days: '1', notes: '' };
      await reload();
    } catch (err) { state = 'err'; errMsg = 'Could not save. Check the internet connection and try again.'; renderLeaves(); }
  }
});
document.addEventListener('click', async e => {
  const del = e.target.closest('[data-del]');
  if (del) {
    const id = del.dataset.del;
    if (sureId !== id) { sureId = id; renderLeaves(); setTimeout(() => { if (sureId === id) { sureId = null; renderLeaves(); } }, 5000); return; }
    sureId = null;
    try { await call({ action: 'delete', tab: 'Leaves', id }); await reload(); }
    catch (err) { state = 'err'; errMsg = 'Could not delete. Check the internet connection.'; renderLeaves(); }
  }
  if (e.target.id === 'keyForget') { try { localStorage.removeItem('md_key'); } catch (err) {} renderLeaves(); }
});
// keep the form values while the panel redraws
document.addEventListener('input', e => {
  if (!e.target.closest || !e.target.closest('#lvForm')) return;
  form = { date: $('lvDate').value, type: $('lvType').value, days: $('lvDays').value, notes: $('lvNotes').value };
});

/* ---------- 4. My classes: tomorrow, this week, next week. Holidays hide the classes. ---------- */
const addDays = (ymd, n) => { const d = new Date(ymd + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const DAYS = ['SUNDAY', 'MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY'];
// Today before 18:00, Tomorrow from 18:00. A tap holds until the next switch (18:00 or midnight).
const istHour = () => Number(new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', hour12: false }).format(new Date())) % 24;
// 06:00–18:00 shows Today; 18:00–06:00 shows Tomorrow (after midnight, that "tomorrow" is the new today)
const period = () => { const h = istHour(), t = todayStr(); return h >= 18 ? t + 'E' : h < 6 ? addDays(t, -1) + 'E' : t + 'D'; };
const autoView = () => istHour() >= 18 ? 'tomorrow' : 'today';
let clManual = get('clManual');
const clViewNow = () => (clManual && clManual.p === period()) ? clManual.v : autoView();
const dow = ymd => new Date(ymd + 'T12:00:00Z').getUTCDay();
function slotTime(label) {   // "1:30–2:15" -> "13:30"
  const m = /(\d{1,2}):(\d{2})/.exec(label || ''); if (!m) return label || '';
  let h = Number(m[1]); if (h < 8) h += 12;
  return String(h).padStart(2, '0') + ':' + m[2];
}
function dayBlock(ymd, title) {
  const tt = data && data.timetable, hol = (data && Array.isArray(data.holidays) ? data.holidays : []).filter(h => h.date === ymd);
  const list = (tt && tt.days && tt.days[DAYS[dow(ymd)]]) || [];
  const head = `<div class="cl-day"><b>${esc(title)}</b> <span>${nice(ymd)}</span></div>`;
  if (hol.length) return head + `<p class="cl-hol">Holiday: ${esc(hol.map(h => h.title).join(', '))}</p>`;
  if (!list.length && dow(ymd) === 1) {   // Monday is the P-Day: no classes
    const ev = eventsOn(ymd);
    return head + (ev.length ? '<p class="lv-note">P-Day. Other work:</p>' + ev.map(evRow).join('') : '<p class="cl-off">Off Day</p>');
  }
  if (!list.length) return head + '<p class="lv-note">No classes.</p>';
  return head + list.map(c => `<div class="cl-row"><b>${esc(slotTime(c.label))}</b><span class="cl-cls">${esc(c.cls)}</span><span class="cl-room">${c.room ? 'Room ' + esc(c.room) : ''}</span></div>`).join('');
}
const wd = ymd => ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][dow(ymd)];

/* ---------- 5. College events: Meeting, Exam Work, Other. Next 3 days. ---------- */
const EV_TYPES = { meeting: 'Meeting', exam: 'Exam Work', other: 'Other' };
const EV_COL = { meeting: '#c7b6f0', exam: '#ffb3a8', other: '#cfe0fb' };
const evRows = () => ((data && data.data && data.data.Events) || []).filter(r => EV_TYPES[r.panel]);
const eventsOn = ymd => evRows().filter(r => String(r.date).slice(0, 10) === ymd).sort((a, b) => String(a.start || '').localeCompare(String(b.start || '')));
const hhmm = v => { const m = /(\d{1,2}):(\d{2})/.exec(String(v || '')); return m ? m[1].padStart(2, '0') + ':' + m[2] : ''; };
const evRow = r => `<div class="ev-row"><b>${esc(hhmm(r.start) || 'All day')}</b><span class="ev-ty" style="--lc:${EV_COL[r.panel]}">${esc(EV_TYPES[r.panel])}</span>
  <span class="ev-tx">${esc(r.title)}${r.place ? `<small>${esc(r.place)}</small>` : ''}</span>
  <button type="button" data-evdel="${esc(r.id)}" class="${evSure === String(r.id) ? 'sure' : ''}">${evSure === String(r.id) ? 'Delete?' : '✕'}</button></div>`;
let evSure = null, evForm = { date: '', start: '', panel: 'meeting', title: '', place: '' }, evSaving = false;
function renderEvents() {
  const box = $('evBox'); if (!box) return;
  if (!key() || badKey) { box.innerHTML = '<p class="lv-note">Type the secret key in the Leaves panel first.</p>'; return; }
  const t = todayStr();
  if (!evForm.date) evForm.date = t;
  const days = [0, 1, 2].map(i => addDays(t, i));
  box.innerHTML = days.map((d, i) => {
    const list = eventsOn(d);
    return `<div class="cl-day"><b>${i === 0 ? 'Today (' + wd(d) + ')' : i === 1 ? 'Tomorrow (' + wd(d) + ')' : new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', { weekday: 'long', timeZone: 'UTC' })}</b> <span>${nice(d)}</span></div>` +
      (list.length ? list.map(evRow).join('') : '<p class="lv-note">Nothing scheduled.</p>');
  }).join('') + `
    <details class="fold" id="evAdd"${evForm.open ? ' open' : ''}><summary><span class="f-more">Add an event</span><span class="f-less">Close</span></summary>
    <form id="evForm" class="lv-form">
      <label>Date<input id="evDate" type="date" value="${esc(evForm.date)}" required></label>
      <label>Time (optional)<input id="evStart" type="time" value="${esc(evForm.start)}"></label>
      <label>Type<select id="evType">${Object.entries(EV_TYPES).map(([k, v]) => `<option value="${k}"${evForm.panel === k ? ' selected' : ''}>${v}</option>`).join('')}</select></label>
      <label>Place (optional)<input id="evPlace" type="text" maxlength="60" value="${esc(evForm.place)}"></label>
      <label class="wide">What<input id="evTitle" type="text" maxlength="100" required value="${esc(evForm.title)}"></label>
      <button class="text-btn wide" type="submit"${evSaving ? ' disabled' : ''}>${evSaving ? 'Saving…' : 'Save'}</button>
    </form></details>`;
}
const readEvForm = () => ({ open: true, date: $('evDate').value, start: $('evStart').value, panel: $('evType').value, title: $('evTitle').value, place: $('evPlace').value });
document.addEventListener('input', e => { if (e.target.closest && e.target.closest('#evForm')) evForm = readEvForm(); });
document.addEventListener('toggle', e => { if (e.target.id === 'evAdd') evForm.open = e.target.open; }, true);
document.addEventListener('submit', async e => {
  if (e.target.id !== 'evForm') return;
  e.preventDefault();
  evForm = readEvForm(); if (!evForm.date || !evForm.title.trim()) return;
  evSaving = true; renderEvents();
  try {
    await call({ action: 'save', tab: 'Events', row: { panel: evForm.panel, date: evForm.date, start: evForm.start, title: evForm.title.trim(), place: evForm.place.trim() } });
    evForm = { date: '', start: '', panel: evForm.panel, title: '', place: '', open: false };
    evSaving = false; await reload();
  } catch (err) { evSaving = false; state = 'err'; errMsg = 'Could not save the event. Check the internet connection.'; renderEvents(); renderLeaves(); }
});
document.addEventListener('click', async e => {
  const b = e.target.closest('[data-evdel]'); if (!b) return;
  const id = b.dataset.evdel;
  if (evSure !== id) { evSure = id; renderEvents(); setTimeout(() => { if (evSure === id) { evSure = null; renderEvents(); } }, 5000); return; }
  evSure = null;
  try { await call({ action: 'delete', tab: 'Events', id }); await reload(); } catch (err) { renderEvents(); }
});

function nextHoliday() {
  const h = data && data.holidays;
  if (!Array.isArray(h)) return `<p class="lv-err">Could not read the holiday calendar.${h && h.error ? ' ' + esc(h.error) : ''}</p>`;
  const t = todayStr(), n = h.filter(x => x.date >= t).sort((a, b) => a.date.localeCompare(b.date))[0];
  return n ? `<p class="lv-note">Next college holiday: <b>${esc(n.title)}</b>, ${nice(n.date)}</p>` : '<p class="lv-note">No college holiday in the next 120 days.</p>';
}
function renderClasses() {
  const box = $('clBox'); if (!box) return;
  if (!key() || badKey) { box.innerHTML = '<p class="lv-note">Type the secret key in the Leaves panel first.</p>'; return; }
  const tt = data && data.timetable;
  if (!tt) { box.innerHTML = `<p class="lv-note">${state === 'loading' ? 'Loading…' : 'No timetable yet. Install the new Apps Script (release 7), then tap Refresh.'}</p>`; return; }
  if (tt.error) { box.innerHTML = `<p class="lv-err">Could not read the timetable sheet.</p><p class="lv-note">${esc(tt.error)}</p>`; return; }
  const today = todayStr();
  const clView = clViewNow();
  const body = clView === 'today' ? dayBlock(today, 'Today (' + wd(today) + ')') : dayBlock(addDays(today, 1), 'Tomorrow (' + wd(addDays(today, 1)) + ')');
  box.innerHTML = `<div class="seg cl-seg">${[['today', 'Today'], ['tomorrow', 'Tomorrow']].map(([k, v]) => `<button type="button" data-clv="${k}" class="${clView === k ? 'on' : ''}">${v}</button>`).join('')}</div>
    ${body}${nextHoliday()}<p class="lv-note">From the tab “${esc(tt.tab)}”.</p>`;
}
document.addEventListener('click', e => { const b = e.target.closest('[data-clv]'); if (b) { clManual = { v: b.dataset.clv, p: period() }; set('clManual', clManual); renderClasses(); } });

renderLeaves(); renderClasses(); renderEvents();
setInterval(() => { renderClasses(); if (!document.activeElement.closest('#evForm')) renderEvents(); }, 60000);   // switches to Tomorrow at 18:00 and back to Today at midnight
reload();
setInterval(() => { if (!document.hidden && state !== 'saving' && !document.activeElement.closest('#lvForm')) reload(); }, 10 * 60000);
document.addEventListener('visibilitychange', () => { if (!document.hidden && data && Date.now() - data.at > 10 * 60000) reload(); });
/* ---------- 6. header: temperature, humidity, air quality (first place in the Weather panel) ---------- */
const AQI = [[50, 'Good', '#6cc070'], [100, 'Moderate', '#ffd23f'], [150, 'Poor', '#f28c28'], [200, 'Unhealthy', '#e63b2e'], [300, 'Very poor', '#8e6bd8'], [1e9, 'Hazardous', '#7a1f1f']];
async function headerWx() {
  const pl = (get('places') || [])[0] || { name: 'Kolkata', lat: 22.5626, lon: 88.363 };
  try {
    const [w, a] = await Promise.all([
      fetch(`https://api.open-meteo.com/v1/forecast?latitude=${pl.lat}&longitude=${pl.lon}&current=temperature_2m,relative_humidity_2m&timezone=auto`).then(r => r.json()),
      fetch(`https://air-quality-api.open-meteo.com/v1/air-quality?latitude=${pl.lat}&longitude=${pl.lon}&current=us_aqi&timezone=auto`).then(r => r.json())]);
    const v = { name: pl.name, t: w.current.temperature_2m, h: w.current.relative_humidity_2m, aqi: a.current.us_aqi, at: Date.now() };
    set('hdrwx', v); drawHeaderWx(v);
  } catch (e) { drawHeaderWx(get('hdrwx')); }
}
function drawHeaderWx(v) {
  const box = $('hdrWx'); if (!box || !v) return;
  const q = AQI.find(x => v.aqi <= x[0]) || AQI[0];
  box.innerHTML = `<span class="hw-place">${esc(v.name)}</span><span class="hw-t">${Math.round(v.t)}°</span>
    <span class="hw-h">💧 ${Math.round(v.h)}%</span><span class="hw-aqi" style="--aq:${q[2]}">AQI ${Math.round(v.aqi)} · ${q[1]}</span>`;
}
drawHeaderWx(get('hdrwx')); headerWx();
setInterval(() => { if (!document.hidden) headerWx(); }, 30 * 60000);

window.mdBoard = { reload: () => { headerWx(); return reload(); } };
})();
