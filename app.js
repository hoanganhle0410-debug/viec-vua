'use strict';
/* Việc của tôi · VỪA — app quản lý việc cá nhân.
   Dữ liệu: Store (bản đầu lưu trên máy; sau nối Firebase để đồng bộ). */

const GROUPS = [
  { id: 'giadinh',  name: 'Gia đình',  color: '#B43E1B' },
  { id: 'congviec', name: 'Công việc', color: '#C8922A' },
  { id: 'canhan',   name: 'Cá nhân',   color: '#556740' },
  { id: 'khac',     name: 'Khác',      color: '#828281' },
];
const LEVELS = [
  { name: 'Làm ngay', label: 'LÀM NGAY', bg: '#B43E1B', fg: '#FFFFFF', num: '#B43E1B' },
  { name: 'Làm sớm',  label: 'LÀM SỚM',  bg: '#C8922A', fg: '#533A29', num: '#A8781C' },
  { name: 'Nên làm',  label: 'NÊN LÀM',  bg: '#395C99', fg: '#FFFFFF', num: '#395C99' },
  { name: 'Suy nghĩ', label: 'SUY NGHĨ', bg: '#A9A9A9', fg: '#000000', num: '#A9A9A9' },
];
const MONTHS = ['Một','Hai','Ba','Tư','Năm','Sáu','Bảy','Tám','Chín','Mười','Mười Một','Mười Hai'];
const DOW = ['Chủ nhật','Thứ Hai','Thứ Ba','Thứ Tư','Thứ Năm','Thứ Sáu','Thứ Bảy'];
const groupOf = (id) => GROUPS.find((g) => g.id === id) || GROUPS[3];

/* ---------- ngày tháng ---------- */
const pad = (n) => String(n).padStart(2, '0');
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parse = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const todayStr = () => ymd(new Date());
const addDays = (s, n) => { const d = parse(s); d.setDate(d.getDate() + n); return ymd(d); };
const diffDays = (a, b) => Math.round((parse(a) - parse(b)) / 86400000);
const ddmm = (s) => { const d = parse(s); return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}`; };
function addInterval(s, rep) {
  const d = parse(s);
  if (rep === 'daily') d.setDate(d.getDate() + 1);
  else if (rep === 'weekly') d.setDate(d.getDate() + 7);
  else if (rep === 'monthly') { const day = d.getDate(); d.setDate(1); d.setMonth(d.getMonth() + 1); d.setDate(Math.min(day, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate())); }
  else if (rep === 'yearly') d.setFullYear(d.getFullYear() + 1);
  return ymd(d);
}
const REPEAT_TXT = { daily: 'lặp mỗi ngày', weekly: 'lặp mỗi tuần', monthly: 'lặp hằng tháng', yearly: 'lặp hằng năm' };

/* ---------- lưu trữ ---------- */
const Store = {
  key: 'vua-tasks-v1',
  tasks: [],
  listeners: [],
  remote: null, // sync.js gắn vào khi đã đăng nhập Firebase
  load() { try { this.tasks = JSON.parse(localStorage.getItem(this.key)) || []; } catch { this.tasks = []; } },
  save() { localStorage.setItem(this.key, JSON.stringify(this.tasks)); this.listeners.forEach((f) => f()); },
  upsert(t) { t.updatedAt = Date.now(); const i = this.tasks.findIndex((x) => x.id === t.id); if (i >= 0) this.tasks[i] = t; else this.tasks.push(t); this.save(); this.remote?.upsert(t); },
  remove(id) { this.tasks = this.tasks.filter((x) => x.id !== id); this.save(); this.remote?.remove(id); },
  replaceAll(list) { this.tasks = list; this.save(); },
  get(id) { return this.tasks.find((x) => x.id === id); },
};
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

/* ---------- quy tắc việc ---------- */
// Việc quá hạn chưa xong: tự lùi sang hôm nay (ngày hiệu lực), giữ hạn gốc để biết trễ mấy ngày.
function effDate(t) { if (!t.due) return ''; const td = todayStr(); return (!t.done && t.due < td) ? td : t.due; }
function lateDays(t) { if (!t.due || t.done) return 0; const n = diffDays(todayStr(), t.due); return n > 0 ? n : 0; }
const open = () => Store.tasks.filter((t) => !t.done);
function sortTasks(a, b) {
  if (a.level !== b.level) return a.level - b.level;
  const ea = effDate(a) || '9999', eb = effDate(b) || '9999';
  if (ea !== eb) return ea < eb ? -1 : 1;
  return (a.time || '99') < (b.time || '99') ? -1 : 1;
}
function byDate(a, b) {
  const ea = effDate(a), eb = effDate(b);
  if (ea !== eb) return ea < eb ? -1 : 1;
  if ((a.time || '99') !== (b.time || '99')) return (a.time || '99') < (b.time || '99') ? -1 : 1;
  return a.level - b.level;
}

function complete(t) {
  const before = JSON.parse(JSON.stringify(t));
  if (t.repeat && t.due) {
    let n = addInterval(t.due, t.repeat);
    while (n <= todayStr()) n = addInterval(n, t.repeat);
    t.due = n; t.subs = (t.subs || []).map((s) => ({ ...s, done: false }));
    Store.upsert(t);
    toast(`Đã xong. Lần sau: ${ddmm(n)}`, () => Store.upsert(before));
  } else {
    t.done = true; t.doneAt = Date.now();
    Store.upsert(t);
    toast('Đã xong', () => Store.upsert(before));
  }
}

/* ---------- giao diện ---------- */
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const $ = (sel, el = document) => el.querySelector(sel);
const view = $('#view');
const state = { tab: 'home', month: (() => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1); })(), sel: null, expanded: new Set(), showDone: false };
const CHECK = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12l5 5 9-10"/></svg>';
const HOUSE = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="M3 11l9-7 9 7v9H3z"/></svg>';

const cloud = { on: false, user: null, sync: 'off', msg: '' };
window.VUA = {
  Store,
  startCloud() { cloud.on = true; render(); },
  setUser(u) { cloud.user = u; render(); },
  setSync(st, msg = '') { cloud.sync = st; cloud.msg = msg; const el = document.querySelector('.sync'); if (el) { el.className = 'sync ' + st; el.querySelector('b').textContent = syncText(); } },
};
const syncText = () => cloud.msg || (cloud.sync === 'on' ? 'Đã đồng bộ' : 'Đang chờ mạng, đã lưu trên máy');

function render() {
  const locked = cloud.on && !cloud.user;
  $('#tabs').hidden = locked; $('#fab').hidden = locked;
  if (locked) { renderLogin(); return; }
  renderTabs();
  if (state.tab === 'home') renderHome(); else renderGroup(state.tab);
}

function renderLogin() {
  view.innerHTML = `<div class="login">
    <img src="icons/icon-192.png" alt="Logo VỪA">
    <h1 class="h1">Việc của tôi</h1>
    <p>Đăng nhập Google để xem việc trên cả điện thoại và máy tính.</p>
    <button class="primary-btn" data-act="login">Đăng nhập bằng Google</button>
  </div>`;
}

function renderTabs() {
  const counts = Object.fromEntries(GROUPS.map((g) => [g.id, open().filter((t) => t.group === g.id).length]));
  $('#tabs').innerHTML =
    `<button class="tab ${state.tab === 'home' ? 'on' : ''}" data-tab="home" aria-current="${state.tab === 'home'}">${HOUSE}Trang chủ</button>` +
    GROUPS.map((g) => `<button class="tab ${state.tab === g.id ? 'on' : ''}" data-tab="${g.id}" aria-current="${state.tab === g.id}">
      <span class="c"><span class="sq" style="background:${g.color}"></span>${counts[g.id]}</span>${g.name}</button>`).join('');
}

function monthMarks(y, m) {
  // màu nhóm cho từng ngày trong tháng (gồm cả lần lặp lại sắp tới)
  const first = ymd(new Date(y, m, 1)), last = ymd(new Date(y, m + 1, 0));
  const marks = {};
  const add = (d, g) => { (marks[d] ||= new Set()).add(g); };
  for (const t of open()) {
    if (!t.due) continue;
    let d = effDate(t);
    if (d >= first && d <= last) add(d, t.group);
    if (t.repeat) {
      let n = addInterval(t.due, t.repeat), guard = 0;
      while (n <= last && guard++ < 400) { if (n >= first && n > d) add(n, t.group); n = addInterval(n, t.repeat); }
    }
  }
  return marks;
}

function renderHome() {
  const now = new Date(), td = todayStr();
  const y = state.month.getFullYear(), m = state.month.getMonth();
  const marks = monthMarks(y, m);
  const lead = (new Date(y, m, 1).getDay() + 6) % 7; // T2 đầu tuần
  const nDays = new Date(y, m + 1, 0).getDate();
  let cells = '';
  for (let i = 0; i < lead; i++) cells += '<span class="day blank"></span>';
  for (let d = 1; d <= nDays; d++) {
    const s = ymd(new Date(y, m, d));
    const cls = ['day', s === td ? 'today' : '', s < td ? 'past' : '', s === state.sel ? 'sel' : ''].join(' ');
    const ms = [...(marks[s] || [])].slice(0, 3).map((g) => `<i style="background:${groupOf(g).color}"></i>`).join('');
    cells += `<button class="${cls}" data-day="${s}" aria-label="Ngày ${d}${marks[s] ? ', có việc' : ''}"><span class="n">${d}</span><span class="marks">${ms}</span></button>`;
  }

  let list, title;
  if (state.sel) {
    title = `Ngày ${ddmm(state.sel)}`;
    list = open().filter((t) => effDate(t) === state.sel).sort(byDate);
  } else {
    title = 'Sắp tới';
    list = open().filter((t) => t.due).sort(byDate).slice(0, 3);
  }

  view.innerHTML = `
    <header class="head">
      <div style="display:flex;flex-direction:column;gap:2px">
        <span class="kicker">${DOW[now.getDay()]} · ${pad(now.getDate())}.${pad(now.getMonth() + 1)}.${now.getFullYear()}</span>
        <h1 class="h1">Tháng ${MONTHS[m]}${y !== now.getFullYear() ? ' ' + y : ''}</h1>
      </div>
      <div class="cal-nav">
        <button class="icon-btn" data-act="prev" aria-label="Tháng trước"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M15 6l-6 6 6 6"/></svg></button>
        <button class="icon-btn" data-act="next" aria-label="Tháng sau"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg></button>
      </div>
    </header>
    ${cloud.user ? `<div class="sync ${cloud.sync}"><i></i><b style="font-weight:400">${syncText()}</b> · ${esc(cloud.user.email)} · <button class="link-btn" style="padding:0;min-height:0;font-size:11px" data-act="logout">Đăng xuất</button></div>` : ''}
    <div class="dow"><span>T2</span><span>T3</span><span>T4</span><span>T5</span><span>T6</span><span>T7</span><span>CN</span></div>
    <div class="grid">${cells}</div>
    <div class="sec-head">
      <h2 class="h2">${title}</h2>
      ${state.sel ? '<button class="link-btn" data-act="clearSel">Bỏ chọn ngày</button>' : ''}
    </div>
    <div>${list.length ? list.map(upRow).join('') : `<p class="empty">${state.sel ? 'Ngày này chưa có việc.' : 'Chưa có việc nào có hạn. Bấm + để thêm.'}</p>`}</div>`;
}

function upRow(t) {
  const e = effDate(t), td = todayStr(), late = lateDays(t);
  const num = parse(e).getDate();
  const lab = e === td ? 'Hôm nay' : (t.time || DOW[parse(e).getDay()].replace('Thứ ', 'T').replace('Chủ nhật', 'CN'));
  const subs = t.subs?.length ? ` · ${t.subs.filter((s) => s.done).length}/${t.subs.length} việc nhỏ` : '';
  const extra = late ? ` · <b>trễ ${late} ngày, đã lùi lịch</b>` : '';
  return `<button class="up" data-open="${t.id}">
    <span class="date ${e === td && (late || t.level === 0) ? 'late' : ''}"><b>${num}</b><span>${esc(lab)}</span></span>
    <span class="txt"><span class="t">${esc(t.title)}</span><span class="s">${groupOf(t.group).name}${subs}${extra}</span></span>
    <span class="dot" style="background:${LEVELS[t.level].bg}" role="img" aria-label="${LEVELS[t.level].name}"></span>
  </button>`;
}

function renderGroup(gid) {
  const g = groupOf(gid);
  const all = Store.tasks.filter((t) => t.group === gid);
  const live = all.filter((t) => !t.done).sort(sortTasks);
  const done = all.filter((t) => t.done).sort((a, b) => b.doneAt - a.doneAt);
  const cnt = LEVELS.map((_, i) => live.filter((t) => t.level === i).length);
  const lateN = live.filter((t) => lateDays(t) > 0).length;
  view.innerHTML = `
    <header class="head">
      <div style="display:flex;flex-direction:column;gap:2px">
        <span class="kicker"><span class="sq" style="background:${g.color}"></span>Nhóm</span>
        <h1 class="h1">${g.name}</h1>
      </div>
      <span class="big-count">${live.length}</span>
    </header>
    <section class="stats" aria-label="Thống kê">
      ${LEVELS.map((l, i) => `<div class="stat"><i style="background:${l.num}"></i><b style="color:${l.num}">${cnt[i]}</b><span>${l.name}</span></div>`).join('')}
      <div class="stat late"><i></i><b style="color:var(--red)">${lateN}</b><span>Trễ hạn</span></div>
    </section>
    <div>${live.length ? live.map(taskRow).join('') : '<p class="empty">Nhóm này chưa có việc. Bấm + để thêm.</p>'}</div>
    ${done.length ? `<button class="link-btn more" data-act="toggleDone">${state.showDone ? 'Ẩn' : 'Xem'} việc đã xong (${done.length})</button>
      ${state.showDone ? done.slice(0, 50).map(taskRow).join('') : ''}` : ''}`;
}

function taskRow(t) {
  const L = LEVELS[t.level], late = lateDays(t), e = effDate(t), td = todayStr();
  const parts = [];
  if (t.done) parts.push('Đã xong');
  else if (e) parts.push(e === td ? 'Hôm nay' : e === addDays(td, 1) ? 'Mai ' + ddmm(e) : ddmm(e));
  else parts.push('Chưa đặt hạn');
  if (t.time && !t.done) parts[0] += ', ' + t.time;
  if (late) parts.push(`trễ ${late} ngày`);
  if (t.repeat) parts.push(REPEAT_TXT[t.repeat]);
  if (t.subs?.length) parts.push(`${t.subs.filter((s) => s.done).length}/${t.subs.length}`);
  const open = state.expanded.has(t.id) && t.subs?.length;
  return `<div class="task ${t.done ? 'done' : ''}">
    <div class="task-row">
      <button class="check" style="color:${L.bg}" data-check="${t.id}" aria-label="${t.done ? 'Bỏ đánh dấu xong' : 'Đánh dấu xong'}: ${esc(t.title)}">${CHECK}</button>
      <button class="task-body" data-open="${t.id}">
        <span class="t">${esc(t.title)}</span>
        <span class="s" style="${late ? 'color:var(--red)' : ''}">${parts.join(' · ')}</span>
      </button>
      ${t.subs?.length ? `<button class="icon-btn" style="width:32px;height:32px" data-expand="${t.id}" aria-label="${open ? 'Thu gọn' : 'Xem'} việc nhỏ" aria-expanded="${!!open}"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="${open ? 'M6 15l6-6 6 6' : 'M6 9l6 6 6-6'}"/></svg></button>` : ''}
      <span class="pill" style="background:${L.bg};color:${L.fg}">${L.label}</span>
    </div>
    ${open ? `<ul class="subs">${t.subs.map((s) => `<li><label><input type="checkbox" data-sub="${t.id}:${s.id}" ${s.done ? 'checked' : ''}><span class="${s.done ? 'done' : ''}">${esc(s.text)}</span></label></li>`).join('')}</ul>` : ''}
  </div>`;
}

/* ---------- sự kiện ---------- */
document.addEventListener('click', (ev) => {
  const el = ev.target.closest('[data-tab],[data-day],[data-act],[data-open],[data-check],[data-expand]');
  if (!el) return;
  const d = el.dataset;
  if (d.tab) { state.tab = d.tab; state.sel = null; render(); window.scrollTo(0, 0); }
  else if (d.day) { state.sel = state.sel === d.day ? null : d.day; render(); }
  else if (d.act === 'prev' || d.act === 'next') { state.month = new Date(state.month.getFullYear(), state.month.getMonth() + (d.act === 'next' ? 1 : -1), 1); state.sel = null; render(); }
  else if (d.act === 'login') window.VUA.login?.().catch((e) => toast('Đăng nhập lỗi: ' + (e.code || e.message)));
  else if (d.act === 'logout') window.VUA.logout?.();
  else if (d.act === 'clearSel') { state.sel = null; render(); }
  else if (d.act === 'toggleDone') { state.showDone = !state.showDone; render(); }
  else if (d.open) openEditor(Store.get(d.open));
  else if (d.check) { const t = Store.get(d.check); if (t.done) { t.done = false; Store.upsert(t); } else complete(t); }
  else if (d.expand) { state.expanded.has(d.expand) ? state.expanded.delete(d.expand) : state.expanded.add(d.expand); render(); }
});
document.addEventListener('change', (ev) => {
  const sub = ev.target.dataset?.sub; if (!sub) return;
  const [tid, sid] = sub.split(':'); const t = Store.get(tid);
  const s = t.subs.find((x) => x.id === sid); s.done = ev.target.checked; Store.upsert(t);
});
$('#fab').addEventListener('click', () => openEditor(null));

/* ---------- form thêm / sửa ---------- */
const dlg = $('#editor'), form = $('#editForm');
let draft = null;
function chipRow(el, items, cur, key) {
  el.innerHTML = items.map((it, i) => {
    const val = key === 'group' ? it.id : i;
    const color = key === 'group' ? it.color : it.bg;
    return `<button type="button" class="chip" data-${key}="${val}" aria-pressed="${val === cur}"><span class="sq" style="background:${color}"></span>${it.name}</button>`;
  }).join('');
}
function drawSubs() {
  $('#subsEdit').innerHTML = draft.subs.map((s) => `<li><span>${esc(s.text)}</span><button type="button" class="icon-btn" style="width:36px;height:36px" data-delsub="${s.id}" aria-label="Xoá việc nhỏ ${esc(s.text)}"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button></li>`).join('');
}
function openEditor(t) {
  const isNew = !t;
  draft = t ? JSON.parse(JSON.stringify(t)) : {
    id: uid(), title: '', group: state.tab === 'home' ? 'congviec' : state.tab, level: 1,
    due: state.sel || (state.tab === 'home' ? todayStr() : ''), time: '', repeat: '', subs: [], note: '', done: false, createdAt: Date.now(),
  };
  $('#editTitle').textContent = isNew ? 'Việc mới' : 'Sửa việc';
  form.title.value = draft.title; form.due.value = draft.due; form.time.value = draft.time;
  form.repeat.value = draft.repeat; form.note.value = draft.note || '';
  chipRow($('#groupChips'), GROUPS, draft.group, 'group');
  chipRow($('#levelChips'), LEVELS, draft.level, 'level');
  drawSubs();
  $('#deleteBtn').hidden = isNew;
  dlg.showModal();
  if (isNew) setTimeout(() => form.title.focus(), 50);
}
function addSub() {
  const inp = $('#newSub'); const v = inp.value.trim(); if (!v) return;
  draft.subs.push({ id: uid(), text: v, done: false }); inp.value = ''; drawSubs(); inp.focus();
}
dlg.addEventListener('click', (ev) => {
  if (ev.target === dlg || ev.target.closest('[data-close]')) { dlg.close(); return; }
  const g = ev.target.closest('[data-group]'); if (g) { draft.group = g.dataset.group; chipRow($('#groupChips'), GROUPS, draft.group, 'group'); }
  const l = ev.target.closest('[data-level]'); if (l) { draft.level = Number(l.dataset.level); chipRow($('#levelChips'), LEVELS, draft.level, 'level'); }
  const ds = ev.target.closest('[data-delsub]'); if (ds) { draft.subs = draft.subs.filter((s) => s.id !== ds.dataset.delsub); drawSubs(); }
});
$('#addSubBtn').addEventListener('click', addSub);
$('#newSub').addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); addSub(); } });
form.addEventListener('submit', (ev) => {
  ev.preventDefault();
  if ($('#newSub').value.trim()) addSub();
  draft.title = form.title.value.trim(); if (!draft.title) { form.title.focus(); return; }
  draft.due = form.due.value; draft.time = form.time.value; draft.repeat = draft.due ? form.repeat.value : '';
  draft.note = form.note.value.trim();
  Store.upsert(draft); dlg.close();
});
$('#deleteBtn').addEventListener('click', () => {
  const before = Store.get(draft.id); Store.remove(draft.id); dlg.close();
  toast('Đã xoá việc', () => Store.upsert(before));
});

/* ---------- thông báo nhỏ ---------- */
let toastTimer;
function toast(msg, undo) {
  document.querySelector('.toast')?.remove(); clearTimeout(toastTimer);
  const el = document.createElement('div'); el.className = 'toast'; el.setAttribute('role', 'status');
  el.innerHTML = `<span>${esc(msg)}</span>${undo ? '<button type="button">Hoàn tác</button>' : ''}`;
  if (undo) el.querySelector('button').onclick = () => { undo(); el.remove(); };
  document.body.appendChild(el); toastTimer = setTimeout(() => el.remove(), 5000);
}

/* ---------- khởi động ---------- */
Store.load();
Store.listeners.push(render);
render();
// qua nửa đêm thì vẽ lại để việc trễ tự lùi sang ngày mới
let lastDay = todayStr();
setInterval(() => { if (todayStr() !== lastDay) { lastDay = todayStr(); render(); } }, 60000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) render(); });
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
