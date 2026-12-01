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
    data = { data: j.data, calendar: j.calendar, at: Date.now() }; set('data', data); state = 'ok'; errMsg = '';
  } catch (e) {
    state = 'err';
    badKey = String(e.message) === 'bad key';
    errMsg = 'No connection to the Google Sheet. The board shows the last saved data.';
  }
  if (state === 'ok') badKey = false;
  renderLeaves();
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

renderLeaves();
reload();
setInterval(() => { if (!document.hidden && state !== 'saving' && !document.activeElement.closest('#lvForm')) reload(); }, 10 * 60000);
document.addEventListener('visibilitychange', () => { if (!document.hidden && data && Date.now() - data.at > 10 * 60000) reload(); });
window.mdBoard = { reload };
})();
