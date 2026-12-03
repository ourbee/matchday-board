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

/* ---------- 1b. fit the board to the screen, and resize panels (release 11) ----------
   The board is a grid: portrait 2 columns x 3 rows, landscape 3 columns x 2 rows.
   Each panel is 1..columns wide and 1..rows high. Drag the corner handle ◢ to change it. Sizes are saved. */
const DEF_SIZE = {};   // release 14: every panel starts 1 column x 1 row (6 panels = 2x3 portrait, 3x2 landscape)
const UNITS = 12;   // release 13: rows are 12 small steps, so a panel can be a little taller or shorter
let sizes = get('sizes2');
if (!sizes) {   // convert the release 11 sizes (3 rows portrait, 2 rows landscape) to 12 steps
  const old = get('sizes') || {}; sizes = {};
  Object.keys(old).forEach(k => { sizes[k] = {}; Object.entries(old[k]).forEach(([id, v]) => { sizes[k][id] = [v[0], v[1] * (k === 'L' ? 6 : 4)]; }); });
  set('sizes2', sizes);
}
const fitMode = () => innerWidth >= 600;
const gridCols = () => innerWidth > innerHeight && innerWidth >= 1000 ? 3 : 2;
const gridRows = () => UNITS;
const perOld = () => gridCols() === 3 ? 6 : 4;
const sizeKey = () => gridCols() === 3 ? 'L' : 'P';
function sizeOf(id) { const d = DEF_SIZE[id] || [1, 1], s = (sizes[sizeKey()] || {})[id] || [d[0], d[1] * perOld()]; return [Math.min(s[0], gridCols()), Math.min(s[1], gridRows())]; }
function layout() {
  const fit = fitMode();
  document.body.classList.toggle('fit', fit);
  board.querySelectorAll('[data-panel]').forEach(w => {
    if (!w.querySelector('.rs')) w.insertAdjacentHTML('beforeend', '<span class="rs" aria-hidden="true">◢</span>');
    const [c, r] = sizeOf(w.dataset.panel);
    w.style.gridColumn = fit ? `span ${c}` : ''; w.style.gridRow = fit ? `span ${r}` : '';
  });
  if (!fit) { board.style.gridAutoRows = ''; board.style.gridTemplateColumns = ''; return; }
  const gap = parseFloat(getComputedStyle(board).rowGap) || 10, rows = gridRows();
  board.style.gridTemplateColumns = `repeat(${gridCols()}, minmax(0, 1fr))`;
  board.style.gridAutoRows = `${Math.max(20, (board.clientHeight - gap * (rows - 1)) / rows)}px`;
}
addEventListener('resize', layout);
addEventListener('orientationchange', () => setTimeout(layout, 300));
let rz = null;
board.addEventListener('pointerdown', e => {
  const h = e.target.closest('.rs'); if (!h || !fitMode()) return;
  const w = h.closest('[data-panel]'); e.preventDefault(); e.stopPropagation();
  const r = w.getBoundingClientRect(), [c0, r0] = sizeOf(w.dataset.panel);
  rz = { w, id: e.pointerId, left: r.left, top: r.top, cw: (r.width + 10) / c0, rh: (r.height + 10) / r0, c: c0, r: r0 };
  w.classList.add('resizing');
  try { h.setPointerCapture(e.pointerId); } catch (err) {}
}, true);
board.addEventListener('pointermove', e => {
  if (!rz || e.pointerId !== rz.id) return;
  const c = Math.max(1, Math.min(gridCols(), Math.round((e.clientX - rz.left) / rz.cw)));
  const r = Math.max(1, Math.min(gridRows(), Math.round((e.clientY - rz.top) / rz.rh)));
  if (c !== rz.c || r !== rz.r) { rz.c = c; rz.r = r; rz.w.style.gridColumn = `span ${c}`; rz.w.style.gridRow = `span ${r}`; }
});
function endResize() {
  if (!rz) return;
  const k = sizeKey(); sizes[k] = sizes[k] || {}; sizes[k][rz.w.dataset.panel] = [rz.c, rz.r]; set('sizes2', sizes);
  rz.w.classList.remove('resizing'); rz = null; layout();
}
board.addEventListener('pointerup', endResize);
board.addEventListener('pointercancel', endResize);
layout(); requestAnimationFrame(layout);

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
    data = { data: j.data, calendar: j.calendar, timetable: j.timetable, holidays: j.holidays, films: j.films, tasks: j.tasks, at: Date.now() }; set('data', data); state = 'ok'; errMsg = '';
  } catch (e) {
    state = 'err';
    badKey = String(e.message) === 'bad key';
    errMsg = 'No connection to the Google Sheet. The board shows the last saved data.';
  }
  if (state === 'ok') badKey = false;
  renderLeaves(); renderClasses(); renderEvents(); renderFilms(); renderPay(); renderTasks();
}

/* ---------- 2b. setup code (release 15). A Home Screen app on the iPad does NOT share storage with Safari.
   "Copy my setup" makes one text code with the key and the settings; the other app pastes it. ---------- */
const SETUP_KEYS = ['key', 'favs', 'comps', 'opts', 'order', 'places', 'sizes2', 'days'];
let setupMsg = '';
function makeSetup() {
  const o = {}; SETUP_KEYS.forEach(k => { try { const v = localStorage.getItem('md_' + k); if (v != null) o[k] = v; } catch (e) {} });
  return 'MDB1.' + btoa(unescape(encodeURIComponent(JSON.stringify(o))));
}
function useSetup(code) {
  const o = JSON.parse(decodeURIComponent(escape(atob(code.trim().replace(/^MDB1\./, '')))));
  Object.keys(o).forEach(k => { if (SETUP_KEYS.includes(k)) localStorage.setItem('md_' + k, o[k]); });
  ['data', 'lastOk', 'fired'].forEach(k => localStorage.removeItem('md_' + k));
  location.reload();
}

/* ---------- 3. Leaves panel: EL, CL, comp offs. Half days allowed. ---------- */
const TYPES = { EL: 'EL', CL: 'CL', COMP_USED: 'Comp off taken', COMP_EARNED: 'Comp off earned', EL_BAL: 'EL balance (office figure)' };
const COLOURS = { EL: '#cfe0fb', CL: '#ffd9b0', COMP_USED: '#b8e0b0', COMP_EARNED: '#e6f5c8', EL_BAL: '#e3e3f7' };
const todayStr = () => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date());   // YYYY-MM-DD
function serviceYearStart(d) {   // the service year starts on 27 September
  const y = Number(d.slice(0, 4)), start = `${y}-09-27`;
  return d >= start ? start : `${y - 1}-09-27`;
}
const nice = d => { const t = new Date(d + 'T12:00:00'); return isNaN(t) ? esc(d) : t.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: '2-digit' }); };
const num = v => { const n = Number(v); return isFinite(n) ? n : 0; };
const fmtDays = n => (Math.round(n * 10) / 10).toString();
let lvOpen = false;
document.addEventListener('toggle', e => { if (e.target.id === 'lvMore') lvOpen = e.target.open; }, true);
let sureId = null, form = { date: '', type: 'CL', days: '1', notes: '' };

function renderLeaves() {
  const box = $('lvBox'); if (!box) return;
  if (!key() || badKey) {
    box.innerHTML = `${badKey ? '<p class="lv-err">The secret key is wrong. Type it again.</p>' : ''}<p class="intro">This panel reads your Google Sheet "Matchday Board Data". Type the secret key one time on this device.</p>
      <form id="keyForm" class="lv-form"><label class="wide">Secret key<input id="keyIn" type="password" autocomplete="off" autocapitalize="off" spellcheck="false"></label>
      <button class="text-btn wide" type="submit">Save the key</button></form>
      <p class="lv-note">The key stays only on this device. It is not in the app files.</p>
      <form id="setupIn" class="lv-form"><label class="wide">Or paste a setup code (from “Copy my setup” on another device or in Safari)<input id="setupCode" type="text" autocomplete="off" autocapitalize="off" spellcheck="false"></label>
      <button class="text-btn wide" type="submit">Use the setup code</button></form>`;
    return;
  }
  const rows = ((data && data.data && data.data.Leaves) || []).slice().sort((a, b) => String(b.date).localeCompare(String(a.date)));
  const sy = serviceYearStart(todayStr());
  const jan1 = todayStr().slice(0, 4) + '-01-01';   // CL is counted per calendar year
  const inYear = rows.filter(r => String(r.date) >= (jan1 < sy ? jan1 : sy));
  const sum = (list, t) => list.filter(r => r.type === t).reduce((s, r) => s + num(r.days), 0);
  const clTaken = sum(rows.filter(r => String(r.date) >= jan1), 'CL'), elTaken = sum(rows.filter(r => String(r.date) >= sy), 'EL');
  const comp = sum(rows, 'COMP_EARNED') - sum(rows, 'COMP_USED');
  const syEnd = `${Number(sy.slice(0, 4)) + 1}-09-26`;
  // EL left: 15 a year (service years 2019..2025), 30 a year after; credited on 27 Sep; unused EL carries over; upper limit 300.
  // An "EL balance (office figure)" row sets the balance on its date; later credits and later EL are counted from there.
  const bal = rows.filter(r => r.type === 'EL_BAL').sort((a, b) => String(b.date).localeCompare(String(a.date)))[0];
  let elLeft = bal ? num(bal.days) : 0, from = bal ? String(bal.date) : '2019-09-27';
  const elRows = rows.filter(r => r.type === 'EL');
  for (let y = 2019; `${y}-09-27` <= todayStr(); y++) {
    const st = `${y}-09-27`, en = `${y + 1}-09-27`;
    if (bal ? st > from : true) elLeft = Math.min(300, elLeft + (y < 2026 ? 15 : 30));
    elLeft -= elRows.filter(r => String(r.date) >= st && String(r.date) < en && (!bal || String(r.date) > from)).reduce((t, r) => t + num(r.days), 0);
  }
  if (!form.date) form.date = todayStr();
  box.innerHTML = `
    ${state === 'err' ? `<p class="lv-err">${esc(errMsg)}</p>` : ''}
    <div class="lv-sum">
      <div style="--lc:${COLOURS.CL}"><span>CL left</span><b>${fmtDays(14 - clTaken)}</b></div>
      <div style="--lc:${COLOURS.EL}"><span>EL left</span><b>${fmtDays(elLeft)}</b></div>
      <div style="--lc:${COLOURS.COMP_USED}"><span>Comp off</span><b>${fmtDays(comp)}</b></div>
    </div>
    <details class="fold" id="lvMore"${lvOpen ? ' open' : ''}><summary><span class="f-more">More</span><span class="f-less">Less</span></summary>
    <p class="lv-note">Service year: ${nice(sy)} to ${nice(syEnd)}. EL taken this year: ${fmtDays(elTaken)}. CL: 14 a calendar year. EL: 15 a year until Sep 2026, then 30; unused EL carries over (limit 300). To match the office record, add “EL balance (office figure)”.</p>
    <h3 class="sec-h">Add a leave</h3>
    <form id="lvForm" class="lv-form">
      <label>Date<input id="lvDate" type="date" value="${esc(form.date)}" required></label>
      <label>Type<select id="lvType">${Object.entries(TYPES).map(([k, v]) => `<option value="${k}"${form.type === k ? ' selected' : ''}>${v}</option>`).join('')}</select></label>
      <label>Days<input id="lvDays" type="number" inputmode="decimal" min="0" max="300" step="0.5" value="${esc(form.days)}" required></label>
      <label>Note (optional)<input id="lvNotes" type="text" value="${esc(form.notes)}" maxlength="80"></label>
      <button class="text-btn wide" type="submit"${state === 'saving' ? ' disabled' : ''}>${state === 'saving' ? 'Saving…' : 'Save'}</button>
    </form>
    <h3 class="sec-h">Recent leaves</h3>
    <div class="lv-list">${inYear.length ? inYear.map(r => `<div class="lv-row"><b>${nice(r.date)}</b><span class="ty" style="--lc:${COLOURS[r.type] || '#eee'}">${esc(TYPES[r.type] || r.type)}</span>
      <span>${fmtDays(num(r.days))} day${num(r.days) === 1 ? '' : 's'}${r.notes ? ' · ' + esc(r.notes) : ''}</span>
      <button type="button" data-del="${esc(r.id)}" class="${sureId === String(r.id) ? 'sure' : ''}">${sureId === String(r.id) ? 'Delete?' : '✕'}</button></div>`).join('') : '<p class="lv-note">No leave in this service year.</p>'}</div>
    <p class="lv-note">${state === 'loading' ? 'Loading…' : data && data.at ? 'Updated ' + new Date(data.at).toLocaleTimeString('en-IN', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hour12: false }) : ''}
      · <button type="button" class="link-btn" id="keyForget">Change the secret key</button>
      · <button type="button" class="link-btn" id="setupCopy">Copy my setup</button></p>${setupMsg ? `<p class="lv-note"><b>${esc(setupMsg)}</b></p>` : ''}</details>`;
}

document.addEventListener('submit', async e => {
  if (e.target.id === 'keyForm') {
    e.preventDefault();
    const k = $('keyIn').value.trim(); if (!k) return;
    try { localStorage.setItem('md_key', k); } catch (err) {}
    badKey = false; reload();
  } else if (e.target.id === 'setupIn') {
    e.preventDefault();
    try { useSetup($('setupCode').value); } catch (err) { alert('This setup code is not correct. Copy it again.'); }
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
  if (e.target.id === 'setupCopy') {
    const code = makeSetup();
    try { await navigator.clipboard.writeText(code); setupMsg = 'Copied. Open the other app, and paste the code in the Leaves panel. WARNING: the code holds your secret key. Do not send it to other persons.'; }
    catch (err) { setupMsg = 'Could not copy. Select and copy this code: ' + code; }
    renderLeaves();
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
  const n = hol.length ? 0 : list.length;
  const head = `<div class="cl-day"><b>${esc(title)}</b> <span>${nice(ymd)}</span>${n ? ` <span class="cl-n">· ${n} class${n === 1 ? '' : 'es'}</span>` : ''}</div>`;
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
  window.mdSetHTML(box, `<div class="seg cl-seg">${[['today', 'Today'], ['tomorrow', 'Tomorrow']].map(([k, v]) => `<button type="button" data-clv="${k}" class="${clView === k ? 'on' : ''}">${v}</button>`).join('')}</div>
    ${body}${nextHoliday()}`);
}
document.addEventListener('click', e => { const b = e.target.closest('[data-clv]'); if (b) { clManual = { v: b.dataset.clv, p: period() }; set('clManual', clManual); renderClasses(); } });

/* ---------- 7. Films to watch: the Letterboxd watchlist. 5 films show; the rest are in a fold. ▲ ▼ change the order (saved in the Sheet). ---------- */
let flOpen = false, flSaveT = null, flOrder = null, flMsg = '';
document.addEventListener('toggle', e => { if (e.target.id === 'flMore') flOpen = e.target.open; }, true);
function filmList() {
  const f = data && data.films;
  if (!f || f.error || !Array.isArray(f.list)) return null;
  const bySlug = {}; f.list.forEach(x => { bySlug[x.s] = x; });
  const order = (flOrder || f.order || []).filter(s => bySlug[s]);            // films that left the watchlist (watched) drop out
  const seen = new Set(order);
  return order.map(s => bySlug[s]).concat(f.list.filter(x => !seen.has(x.s))); // new films go to the end
}
function renderFilms() {
  const box = $('flBox'); if (!box) return;
  if (!key()) { box.innerHTML = '<p class="lv-note">Type the secret key in the Leaves panel first.</p>'; return; }
  const f = data && data.films, list = filmList();
  if (!list) { box.innerHTML = `<p class="lv-note">${f && f.error ? '<span class="lv-err">Could not read the Letterboxd watchlist.</span> ' : ''}${f ? '' : 'The script must be updated (release 16).'}</p>`; return; }
  if (!list.length) { box.innerHTML = '<p class="lv-note">The watchlist is empty, or it is not public.</p>'; return; }
  const row = (x, i) => `<div class="fl-row"><b>${i + 1}</b><a href="https://letterboxd.com/film/${encodeURIComponent(x.s)}/" target="_blank" rel="noopener">${esc(x.n)}</a>
    <span class="fl-btns"><button type="button" data-flmv="${i}" data-d="-1" aria-label="Move up"${i ? '' : ' disabled'}>▲</button><button type="button" data-flmv="${i}" data-d="1" aria-label="Move down"${i < list.length - 1 ? '' : ' disabled'}>▼</button>${i >= 5 ? `<button type="button" data-flmv="${i}" data-d="top" aria-label="Move to the top">Top</button>` : ''}</span></div>`;
  box.innerHTML = `<div class="fl-list">${list.slice(0, 5).map(row).join('')}</div>
    ${list.length > 5 ? `<details class="fold" id="flMore"${flOpen ? ' open' : ''}><summary><span class="f-more">More (${list.length - 5})</span><span class="f-less">Less</span></summary>
    <div class="fl-list">${list.slice(5).map((x, i) => row(x, i + 5)).join('')}</div></details>` : ''}
    ${flMsg ? `<p class="lv-note">${esc(flMsg)}</p>` : ''}`;
}
document.addEventListener('click', e => {
  const b = e.target.closest('[data-flmv]'); if (!b) return;
  const list = filmList(); if (!list) return;
  const i = Number(b.dataset.flmv), d = b.dataset.d, [x] = list.splice(i, 1);
  list.splice(d === 'top' ? 0 : Math.max(0, Math.min(list.length, i + Number(d))), 0, x);
  flOrder = list.map(y => y.s); flMsg = ''; renderFilms();
  clearTimeout(flSaveT);
  flSaveT = setTimeout(async () => {
    try { await call({ action: 'setting', name: 'filmOrder', value: JSON.stringify(flOrder) }); if (data && data.films) { data.films.order = flOrder; set('data', data); } }
    catch (err) { flMsg = 'Could not save the order. Check the internet connection.'; renderFilms(); }
  }, 1500);
});

/* ---------- 8. Payments: rent, wages, bills, premiums. The next 3 payments show; the rest is in a fold. ---------- */
const REPEAT = { M1: 'Every month', M3: 'Every 3 months', M6: 'Every 6 months', Y1: 'Every year', ONCE: 'One time' };
const PAY_DAYS = 7;
let pyOpen = false, pySure = null, pyForm = { name: '', amount: '', start: '', repeat: 'M1' }, pyBusy = false, pyMsg = '';
document.addEventListener('toggle', e => { if (e.target.id === 'pyMore') pyOpen = e.target.open; }, true);
function addMonths(ymd, n, day) {   // keeps the due day; a short month uses its last day
  const y = Number(ymd.slice(0, 4)), m = Number(ymd.slice(5, 7)) - 1 + n, Y = y + Math.floor(m / 12), M = ((m % 12) + 12) % 12;
  const last = new Date(Date.UTC(Y, M + 1, 0)).getUTCDate();
  return `${Y}-${String(M + 1).padStart(2, '0')}-${String(Math.min(day, last)).padStart(2, '0')}`;
}
function prevPaid(p) {   // the paid date one step back (for "Undo paid")
  const start = String(p.start || '').slice(0, 10), paid = String(p.paid || '').slice(0, 10), step = { M1: 1, M3: 3, M6: 6, Y1: 12 }[p.repeat];
  if (!paid || !step || paid <= start) return '';
  const day = Number(start.slice(8, 10)); let prev = '', d = start;
  for (let i = 1; d < paid && i < 2000; i++) { prev = d; d = addMonths(start, step * i, day); }
  return prev;
}
function nextDue(p) {   // the first due date after the last paid one; null = nothing more to pay
  const start = String(p.start || '').slice(0, 10); if (!/^\d{4}-\d{2}-\d{2}$/.test(start)) return null;
  const paid = String(p.paid || '').slice(0, 10), step = { M1: 1, M3: 3, M6: 6, Y1: 12 }[p.repeat];
  if (!step) return paid >= start ? null : start;
  const day = Number(start.slice(8, 10));
  let d = start;
  for (let i = 1; d <= paid && i < 2000; i++) d = addMonths(start, step * i, day);
  return d;
}
const daysTo = d => Math.round((new Date(d + 'T12:00:00Z') - new Date(todayStr() + 'T12:00:00Z')) / 86400000);
const money = v => v === '' || v == null || !isFinite(Number(v)) ? '' : '₹' + Number(v).toLocaleString('en-IN');
function renderPay() {
  const box = $('pyBox'); if (!box) return;
  if (!key()) { box.innerHTML = '<p class="lv-note">Type the secret key in the Leaves panel first.</p>'; return; }
  const raw = data && data.data && data.data.Payments;
  if (!raw) { box.innerHTML = '<p class="lv-note">The script must be updated (release 16).</p>'; return; }
  const list = raw.map(p => ({ p, d: nextDue(p) })).filter(x => x.d).sort((a, b) => a.d.localeCompare(b.d));
  const soon = list.filter((x, i) => i < 3 || daysTo(x.d) < 0);   // release 17: the next 3 payments, and every late one
  const when = n => n < 0 ? `<span class="py-late">${-n} day${n === -1 ? '' : 's'} late</span>` : n === 0 ? '<span class="py-late">Today</span>' : n === 1 ? 'Tomorrow' : `in ${n} days`;
  const row = (x, full) => `<div class="py-row${daysTo(x.d) < 0 ? ' late' : ''}"><b>${nice(x.d)}</b><span class="py-n">${esc(x.p.name)}${x.p.amount !== '' ? ' · ' + money(x.p.amount) : ''}<small>${full ? esc(REPEAT[x.p.repeat] || '') + (x.p.paid ? ' · last paid for ' + nice(String(x.p.paid).slice(0, 10)) : '') : when(daysTo(x.d))}</small></span>
    ${full ? `<span class="py-acts">${x.p.paid ? `<button type="button" class="py-undo" data-pyundo="${esc(x.p.id)}"${pyBusy ? ' disabled' : ''}>Undo paid</button>` : ''}<button type="button" class="py-del${pySure === String(x.p.id) ? ' sure' : ''}" data-pydel="${esc(x.p.id)}">${pySure === String(x.p.id) ? 'Delete?' : '✕'}</button></span>` : `<button type="button" class="py-paid" data-paid="${esc(x.p.id)}"${pyBusy ? ' disabled' : ''}>Mark as paid</button>`}</div>`;
  if (!pyForm.start) pyForm.start = todayStr();
  box.innerHTML = `${pyMsg ? `<p class="lv-err">${esc(pyMsg)}</p>` : ''}
    ${soon.length ? soon.map(x => row(x, false)).join('') : '<p class="lv-note">No payments yet.</p>'}
    <details class="fold" id="pyMore"${pyOpen ? ' open' : ''}><summary><span class="f-more">More</span><span class="f-less">Less</span></summary>
    <h3 class="sec-h">All payments</h3>${list.map(x => row(x, true)).join('') || '<p class="lv-note">No payments yet.</p>'}
    <h3 class="sec-h">Add a payment</h3>
    <form id="pyForm" class="lv-form">
      <label class="wide">Name<input id="pyName" type="text" maxlength="60" value="${esc(pyForm.name)}" required></label>
      <label>First due date<input id="pyStart" type="date" value="${esc(pyForm.start)}" required></label>
      <label>Repeat<select id="pyRepeat">${Object.entries(REPEAT).map(([k, v]) => `<option value="${k}"${pyForm.repeat === k ? ' selected' : ''}>${v}</option>`).join('')}</select></label>
      <label class="wide">Amount in ₹ (optional; leave empty if it changes)<input id="pyAmount" type="number" inputmode="decimal" min="0" value="${esc(pyForm.amount)}"></label>
      <button class="text-btn wide" type="submit"${pyBusy ? ' disabled' : ''}>${pyBusy ? 'Saving…' : 'Save'}</button>
    </form></details>`;
}
async function pySave(row) {
  pyBusy = true; pyMsg = ''; renderPay();
  try { await call({ action: 'save', tab: 'Payments', row }); await reload(); }
  catch (err) { pyMsg = 'Could not save. Check the internet connection and try again.'; }
  pyBusy = false; renderPay();
}
document.addEventListener('submit', e => {
  if (e.target.id !== 'pyForm') return;
  e.preventDefault();
  pyForm = { name: $('pyName').value.trim(), start: $('pyStart').value, repeat: $('pyRepeat').value, amount: $('pyAmount').value };
  if (!pyForm.name || !pyForm.start) return;
  const row = { name: pyForm.name, start: pyForm.start, repeat: pyForm.repeat, amount: pyForm.amount === '' ? '' : Number(pyForm.amount), paid: '' };
  pyForm = { name: '', amount: '', start: '', repeat: pyForm.repeat };
  pySave(row);
});
document.addEventListener('click', async e => {
  const pb = e.target.closest('[data-paid]');
  if (pb) {
    const p = ((data && data.data && data.data.Payments) || []).find(x => String(x.id) === pb.dataset.paid); if (!p) return;
    return pySave(Object.assign({}, p, { paid: nextDue(p) }));
  }
  const un = e.target.closest('[data-pyundo]');
  if (un) {
    const p = ((data && data.data && data.data.Payments) || []).find(x => String(x.id) === un.dataset.pyundo); if (!p) return;
    return pySave(Object.assign({}, p, { paid: prevPaid(p) }));
  }
  const del = e.target.closest('[data-pydel]');
  if (del) {
    const id = del.dataset.pydel;
    if (pySure !== id) { pySure = id; renderPay(); setTimeout(() => { if (pySure === id) { pySure = null; renderPay(); } }, 5000); return; }
    pySure = null; pyBusy = true; renderPay();
    try { await call({ action: 'delete', tab: 'Payments', id }); await reload(); } catch (err) { pyMsg = 'Could not delete. Check the internet connection.'; }
    pyBusy = false; renderPay();
  }
});

/* ---------- 8b. Tasks (release 20): Google Tasks. Late and dated tasks first. Tap ✓ two times to mark a task as done. ---------- */
let tkOpen = false, tkSure = null, tkBusy = false, tkMsg = '', tkForm = { title: '', due: '' };
document.addEventListener('toggle', e => { if (e.target.id === 'tkMore') tkOpen = e.target.open; }, true);
function renderTasks() {
  const box = $('tkBox'); if (!box) return;
  if (!key()) { box.innerHTML = '<p class="lv-note">Type the secret key in the Leaves panel first.</p>'; return; }
  const tk = data && data.tasks;
  if (!tk) { box.innerHTML = '<p class="lv-note">The script must be updated (release 20).</p>'; return; }
  if (tk.error) { box.innerHTML = `<p class="lv-err">Could not read Google Tasks.</p><p class="lv-note">${esc(String(tk.error).slice(0, 120))}</p>`; return; }
  const list = tk.slice().sort((a, b) => (a.due || '9999').localeCompare(b.due || '9999') || a.title.localeCompare(b.title));
  const t0 = todayStr();
  const row = t => `<div class="tk-row"><span class="tk-x">${esc(t.title)}${t.due ? `<small class="${t.due < t0 ? 'py-late' : ''}">${t.due < t0 ? `${-daysTo(t.due)} days late` : t.due === t0 ? 'Today' : nice(t.due)}</small>` : ''}</span>
    <button type="button" class="tk-done${tkSure === t.id ? ' sure' : ''}" data-tkdone="${esc(t.id)}" data-tklist="${esc(t.list)}"${tkBusy ? ' disabled' : ''}>${tkSure === t.id ? 'Done?' : '✓'}</button></div>`;
  if (!tkForm.due) tkForm.due = '';
  box.innerHTML = `${tkMsg ? `<p class="lv-err">${esc(tkMsg)}</p>` : ''}
    ${list.length ? list.slice(0, 6).map(row).join('') : '<p class="lv-note">No open tasks. Well done!</p>'}
    <details class="fold" id="tkMore"${tkOpen ? ' open' : ''}><summary><span class="f-more">More${list.length > 6 ? ` (${list.length - 6})` : ''}</span><span class="f-less">Less</span></summary>
    ${list.slice(6).map(row).join('')}
    <h3 class="sec-h">Add a task</h3>
    <form id="tkForm" class="lv-form">
      <label class="wide">Task<input id="tkTitle" type="text" maxlength="200" value="${esc(tkForm.title)}" required></label>
      <label class="wide">Deadline (optional)<input id="tkDue" type="date" value="${esc(tkForm.due)}"></label>
      <button class="text-btn wide" type="submit"${tkBusy ? ' disabled' : ''}>${tkBusy ? 'Saving…' : 'Save'}</button>
    </form>
    <p class="lv-note">The tasks come from Google Tasks. Add or change them in the Google Tasks app or in Google Calendar too.</p></details>`;
}
async function tkRun(body, failMsg) {
  tkBusy = true; tkMsg = ''; renderTasks();
  try { await call(body); await reload(); } catch (err) { tkMsg = failMsg; }
  tkBusy = false; renderTasks();
}
document.addEventListener('submit', e => {
  if (e.target.id !== 'tkForm') return;
  e.preventDefault();
  const title = $('tkTitle').value.trim(), due = $('tkDue').value; if (!title) return;
  tkForm = { title: '', due: '' };
  tkRun({ action: 'taskAdd', title, due }, 'Could not save. Check the internet connection and try again.');
});
document.addEventListener('click', e => {
  const b = e.target.closest('[data-tkdone]'); if (!b) return;
  const id = b.dataset.tkdone;
  if (tkSure !== id) { tkSure = id; renderTasks(); setTimeout(() => { if (tkSure === id) { tkSure = null; renderTasks(); } }, 5000); return; }
  tkSure = null;
  tkRun({ action: 'taskDone', list: b.dataset.tklist, id }, 'Could not mark the task as done. Check the internet connection.');
});

/* ---------- 9. Today view (release 19): all dated items of today and tomorrow, in time order. The header icon switches views. ---------- */
let todayOn = get('view') === 'today';
const ymdIST = d => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(d);
const hmIST = d => new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hour12: false }).format(d);
function itemsOn(ymd, isToday) {
  const out = [];   // {t: 'HH:MM' or '' for all day, k: kind, x: text, s: small text}
  const hol = (data && Array.isArray(data.holidays) ? data.holidays : []).filter(h => h.date === ymd);
  hol.forEach(h => out.push({ t: '', k: 'Holiday', c: 'var(--c-sun)', x: h.title }));
  const tt = data && data.timetable, cls = (tt && tt.days && tt.days[DAYS[dow(ymd)]]) || [];
  if (!hol.length) cls.forEach(c => out.push({ t: slotTime(c.label), k: 'Class', c: '#f5a8c8', x: c.cls, s: c.room ? 'Room ' + c.room : '' }));
  if (!hol.length && !cls.length && dow(ymd) === 1 && tt) out.push({ t: '', k: 'P-Day', c: '#f5a8c8', x: 'No classes' });
  eventsOn(ymd).forEach(r => out.push({ t: hhmm(r.start), k: EV_TYPES[r.panel], c: EV_COL[r.panel], x: r.title, s: r.place }));
  ((data && Array.isArray(data.calendar)) ? data.calendar : []).filter(ev => String(ev.start).slice(0, 10) === ymd)
    .forEach(ev => out.push({ t: ev.allDay ? '' : hhmm(String(ev.start).slice(11)), k: 'Calendar', c: '#cfe0fb', x: ev.title, s: ev.place }));
  ((data && data.data && data.data.Payments) || []).forEach(p => {
    const d = nextDue(p); if (!d) return;
    if (d === ymd || (isToday && d < ymd)) out.push({ t: '', k: 'Payment', c: '#7fd1c7', x: p.name + (p.amount !== '' && p.amount != null ? ' · ' + money(p.amount) : ''), s: d < ymd ? `${-daysTo(d)} days late` : 'Due' });
  });
  ((data && Array.isArray(data.tasks)) ? data.tasks : []).filter(t => t.due && (t.due === ymd || (isToday && t.due < ymd)))
    .forEach(t => out.push({ t: '', k: 'Task', c: '#ffb3a7', x: t.title, s: t.due < ymd ? `${-daysTo(t.due)} days late` : '' }));
  (window.mdUpcoming || []).filter(e => ymdIST(new Date(e.date)) === ymd)
    .forEach(e => out.push({ t: hmIST(new Date(e.date)), k: 'Football', c: '#8fd18a', x: `${e.home.name} v ${e.away.name}`, s: e.comp }));
  return out.sort((a, b) => (a.t || '').localeCompare(b.t || ''));
}
function renderToday() {
  const v = $('todayView'), btn = $('todayBtn'); if (!v) return;
  document.body.classList.toggle('today-on', todayOn);
  v.hidden = !todayOn; board.hidden = todayOn;
  if (btn) { btn.setAttribute('aria-pressed', todayOn); btn.title = todayOn ? 'Back to the dashboard' : 'Today view'; $('todayBtnTx').textContent = btn.title; }
  if (!todayOn) return;
  const t = todayStr(), tm = ymdIST(new Date(Date.now() + 86400000)), nowHM = hmIST(new Date());
  const day = (ymd, title, isToday) => {
    const list = itemsOn(ymd, isToday);
    return `<div class="td-day"><h2 class="td-h">${title} <span>${nice(ymd)}</span></h2>${list.length ? list.map(i =>
      `<div class="td-row${isToday && i.t && i.t < nowHM ? ' past' : ''}"><b>${esc(i.t || 'All day')}</b><span class="td-k" style="--lc:${i.c}">${esc(i.k)}</span><span class="td-x">${esc(i.x)}${i.s ? `<small>${esc(i.s)}</small>` : ''}</span></div>`).join('')
      : '<p class="lv-note">Nothing on this day.</p>'}</div>`;
  };
  window.mdSetHTML(v, (key() ? '' : '<p class="lv-note">Type the secret key in the Leaves panel to see classes, events and payments.</p>')
    + `<div class="td-cols">${day(t, `Today (${wd(t)})`, true)}${day(tm, `Tomorrow (${wd(tm)})`, false)}</div>`);
}
document.addEventListener('click', e => {
  if (!e.target.closest('#todayBtn')) return;
  todayOn = !todayOn; set('view', todayOn ? 'today' : 'board'); renderToday(); if (!todayOn) layout();
});
document.addEventListener('md:football', () => { if (todayOn) renderToday(); });
const _rl = renderLeaves; renderLeaves = function () { _rl(); renderToday(); };

renderLeaves(); renderClasses(); renderEvents(); renderFilms(); renderPay(); renderTasks();
setInterval(() => { renderToday(); renderClasses(); if (!document.activeElement.closest('#evForm')) renderEvents(); }, 60000);   // switches to Tomorrow at 18:00 and back to Today at midnight
reload();
// release 11: the Sheet data updates once a day at about 18:00 (and when you tap Refresh or save)
const stale = () => !data || !data.at || data.at < window.mdLast6pm();
setInterval(() => { if (!document.hidden && state !== 'saving' && state !== 'loading' && !document.activeElement.closest('form') && stale()) reload(); }, 60000);
document.addEventListener('visibilitychange', () => { if (!document.hidden && stale()) reload(); });
/* ---------- 6. header: temperature, humidity, air quality (first place in the Weather panel) ---------- */
const AQI = [[50, 'Good', '#6cc070'], [100, 'Moderate', '#ffd23f'], [150, 'Poor', '#f28c28'], [200, 'Unhealthy', '#e63b2e'], [300, 'Very poor', '#8e6bd8'], [1e9, 'Hazardous', '#7a1f1f']];
async function headerWx() {
  const pl = (get('places') || [])[0] || { name: 'Kolkata', lat: 22.5626, lon: 88.363 };
  try {
    const [w, a] = await Promise.all([
      fetch(`https://api.open-meteo.com/v1/forecast?latitude=${pl.lat}&longitude=${pl.lon}&current=temperature_2m,apparent_temperature,relative_humidity_2m&timezone=auto`).then(r => r.json()),
      fetch(`https://air-quality-api.open-meteo.com/v1/air-quality?latitude=${pl.lat}&longitude=${pl.lon}&current=us_aqi&timezone=auto`).then(r => r.json())]);
    const v = { name: pl.name, t: w.current.temperature_2m, f: w.current.apparent_temperature, h: w.current.relative_humidity_2m, aqi: a.current.us_aqi, at: Date.now() };
    set('hdrwx', v); drawHeaderWx(v);
  } catch (e) { drawHeaderWx(get('hdrwx')); }
}
function drawHeaderWx(v) {
  const box = $('hdrWx'); if (!box || !v) return;
  const q = AQI.find(x => v.aqi <= x[0]) || AQI[0];
  box.innerHTML = `<span class="hw-place">${esc(v.name)}</span><span class="hw-t">${Math.round(v.t)}°${v.f != null ? `<sup class="hw-f" title="Feels like">(${Math.round(v.f)}°)</sup>` : ''}</span>
    <span class="hw-h">💧${Math.round(v.h)}%</span><span class="hw-aqi" style="--aq:${q[2]}" title="${q[1]}">AQI ${Math.round(v.aqi)}</span>`;
}
const HW_MS = 3 * 60 * 60000 - 5 * 60000;   // header weather: every 3 hours
const hwOld = () => { const v = get('hdrwx'); return !v || !v.at || v.at < window.mdLast6pm() || v.name !== ((get('places') || [])[0] || { name: 'Kolkata' }).name; };
drawHeaderWx(get('hdrwx')); if (hwOld()) headerWx();
setInterval(() => { if (!document.hidden && hwOld()) headerWx(); }, 60000);

window.mdBoard = { reload: () => { headerWx(); return reload(); }, headerWx, layout };
})();
