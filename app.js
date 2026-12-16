'use strict';
/* Việc của tôi · VỪA — app quản lý việc cá nhân.
   Dữ liệu: Store (lưu trên máy; khi đăng nhập thì sync.js đồng bộ Firebase). */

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
const MAX_FILE = 650 * 1024; // giới hạn 1 file khi lưu trong Firestore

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
function dueText(e, time) {
  const td = todayStr();
  let s = e === td ? 'Hôm nay' : e === addDays(td, 1) ? 'Mai ' + ddmm(e) : ddmm(e);
  if (time) s += ', ' + time;
  return s;
}

/* ---------- lưu trữ ---------- */
const Store = {
  key: 'vua-tasks-v1',
  tasks: [],
  listeners: [],
  remote: null, // sync.js gắn vào khi đã đăng nhập Firebase
  load() { try { this.tasks = JSON.parse(localStorage.getItem(this.key)) || []; } catch { this.tasks = []; } this.tasks.forEach(normalize); },
  save() { localStorage.setItem(this.key, JSON.stringify(this.tasks)); this.listeners.forEach((f) => f()); },
  upsert(t) { normalize(t); t.updatedAt = Date.now(); const i = this.tasks.findIndex((x) => x.id === t.id); if (i >= 0) this.tasks[i] = t; else this.tasks.push(t); this.save(); this.remote?.upsert(t); },
  remove(id) { this.tasks = this.tasks.filter((x) => x.id !== id); this.save(); this.remote?.remove(id); },
  replaceAll(list) { list.forEach(normalize); this.tasks = list; this.save(); },
  get(id) { return this.tasks.find((x) => x.id === id); },
};
// Việc nhỏ cũ chỉ có text/done: bổ sung trường mới
function normalize(t) {
  t.subs = (t.subs || []).map((s) => ({ due: '', time: '', level: t.level ?? 2, note: '', files: [], ...s }));
  return t;
}
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

/* File đính kèm: sync.js thay bằng Firestore; chưa đăng nhập thì lưu trên máy */
const Files = {
  async put(meta, data) { localStorage.setItem('vua-file-' + meta.id, data); },
  async get(id) { return localStorage.getItem('vua-file-' + id); },
  async del(id) { localStorage.removeItem('vua-file-' + id); },
};

/* ---------- quy tắc việc ---------- */
// Việc quá hạn chưa xong: tự lùi sang hôm nay (ngày hiệu lực), giữ hạn gốc để biết trễ mấy ngày.
function effDate(t) { if (!t.due) return ''; const td = todayStr(); return (!t.done && t.due < td) ? td : t.due; }
function lateDays(t) { if (!t.due || t.done) return 0; const n = diffDays(todayStr(), t.due); return n > 0 ? n : 0; }
const open = () => Store.tasks.filter((t) => !t.done);
const openSubs = (t) => (t.subs || []).filter((s) => !s.done);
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
// Danh sách mục có hạn: việc lớn + việc nhỏ (việc nhỏ mang theo việc cha)
function datedItems() {
  const out = [];
  for (const t of open()) {
    if (t.due) out.push({ kind: 'task', t, due: t.due, time: t.time, level: t.level, done: false, group: t.group });
    for (const s of openSubs(t)) if (s.due) out.push({ kind: 'sub', t, s, due: s.due, time: s.time, level: s.level, done: false, group: t.group });
  }
  return out;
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

/* ---------- thời tiết (Open-Meteo, miễn phí, không cần khoá) ---------- */
const HANOI = { lat: 21.0285, lon: 105.8542, name: 'Hà Nội' };
const weather = { data: null };
function wxText(code) {
  if (code === 0) return ['sun', 'Trời quang'];
  if (code <= 2) return ['cloudsun', 'Ít mây'];
  if (code === 3) return ['cloud', 'Nhiều mây'];
  if (code === 45 || code === 48) return ['fog', 'Sương mù'];
  if (code >= 51 && code <= 57) return ['rain', 'Mưa phùn'];
  if ((code >= 61 && code <= 67) || (code >= 80 && code <= 82)) return ['rain', 'Mưa'];
  if (code >= 71 && code <= 77) return ['cloud', 'Tuyết'];
  if (code >= 95) return ['storm', 'Dông'];
  return ['cloud', ''];
}
const WX_ICON = {
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  cloudsun: '<path d="M8 3v1.5M3.5 8H2M4.6 4.6l1 1M12.4 4.6l-1 1"/><path d="M5.5 10.5A3.5 3.5 0 0 1 12 7.5"/><path d="M8 20h9a4 4 0 0 0 .5-8 5.5 5.5 0 0 0-10.3 1.7A3.2 3.2 0 0 0 8 20z"/>',
  cloud: '<path d="M7 19h10a4.5 4.5 0 0 0 .6-9 6 6 0 0 0-11.4 2A3.5 3.5 0 0 0 7 19z"/>',
  fog: '<path d="M4 10h16M4 14h16M6 18h12M7 6h10"/>',
  rain: '<path d="M7 15h10a4.5 4.5 0 0 0 .6-9 6 6 0 0 0-11.4 2A3.5 3.5 0 0 0 7 15z"/><path d="M8 18l-1 3M12 18l-1 3M16 18l-1 3"/>',
  storm: '<path d="M7 15h10a4.5 4.5 0 0 0 .6-9 6 6 0 0 0-11.4 2A3.5 3.5 0 0 0 7 15z"/><path d="M12 15l-2 4h3l-2 4"/>',
};
async function loadWeather() {
  try {
    const c = JSON.parse(localStorage.getItem('vua-wx') || 'null');
    if (c && Date.now() - c.at < 30 * 60000) { weather.data = c; render(); return; }
  } catch {}
  const pos = await new Promise((res) => {
    if (!navigator.geolocation) return res(HANOI);
    navigator.geolocation.getCurrentPosition(
      (p) => res({ lat: p.coords.latitude, lon: p.coords.longitude, name: '' }),
      () => res(HANOI), { timeout: 8000, maximumAge: 3600000 });
  });
  try {
    const u = `https://api.open-meteo.com/v1/forecast?latitude=${pos.lat.toFixed(3)}&longitude=${pos.lon.toFixed(3)}&current=temperature_2m,weather_code&daily=temperature_2m_max,temperature_2m_min&forecast_days=1&timezone=auto`;
    const j = await (await fetch(u)).json();
    weather.data = { at: Date.now(), name: pos.name, temp: Math.round(j.current.temperature_2m), code: j.current.weather_code, max: Math.round(j.daily.temperature_2m_max[0]), min: Math.round(j.daily.temperature_2m_min[0]) };
    localStorage.setItem('vua-wx', JSON.stringify(weather.data));
    render();
  } catch (e) { console.warn('Không lấy được thời tiết', e); }
}
function weatherHtml() {
  const w = weather.data; if (!w) return '';
  const [ic, txt] = wxText(w.code);
  return `<div class="wx" title="${esc(txt)}${w.name ? ' · ' + esc(w.name) : ''}">
    <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${WX_ICON[ic]}</svg>
    <div><b>${w.temp}°</b><span>${esc(txt)} · ${w.min}–${w.max}°</span></div></div>`;
}

/* ---------- giao diện ---------- */
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const $ = (sel, el = document) => el.querySelector(sel);
const view = $('#view');
const state = { tab: 'home', month: (() => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1); })(), sel: null, expanded: new Set(), showDone: false };
const CHECK = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12l5 5 9-10"/></svg>';
const HOUSE = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="M3 11l9-7 9 7v9H3z"/></svg>';
const CLIP = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M21 11l-8.5 8.5a5 5 0 0 1-7-7L14 4a3.5 3.5 0 0 1 5 5l-8.5 8.5a2 2 0 0 1-3-3L15 7"/></svg>';
const NOTE = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M5 4h14v16H5zM8 9h8M8 13h8M8 17h5"/></svg>';
const BELL = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 16V11a6 6 0 0 1 12 0v5l2 2H4zM10 20a2 2 0 0 0 4 0"/></svg>';
const LUNAR = window.VUA_LUNAR;
// màu chữ theo nhãn (xám nhạt quá thì đậm hơn cho dễ đọc)
const txtColor = (lv) => (lv ?? 2) === 3 ? '#7A7A79' : LEVELS[lv ?? 2].num;
const pill = (lv) => `<span class="pill" style="background:${LEVELS[lv].bg};color:${LEVELS[lv].fg}">${LEVELS[lv].label}</span>`;

const cloud = { on: false, user: null, sync: 'off', msg: '', push: '' };
window.VUA = {
  Store, Files, localFiles: Files,
  startCloud() { cloud.on = true; render(); },
  setUser(u) { cloud.user = u; render(); },
  setPush(st) { cloud.push = st; render(); },
  setSync(st, msg = '') { cloud.sync = st; cloud.msg = msg; const el = document.querySelector('.sync'); if (el) { el.className = 'sync ' + st; el.querySelector('b').textContent = syncText(); } },
};
const PUSH_TXT = { off: 'Bật nhắc việc trên máy này', on: 'Nhắc việc: đang bật', denied: 'Nhắc việc bị chặn. Mở cài đặt trang để cho phép thông báo.', unsupported: 'Trình duyệt này không nhận được nhắc việc. Dùng Chrome.', busy: 'Đang bật nhắc việc…' };
const pushHtml = () => !cloud.push ? '' : cloud.push === 'off'
  ? `<button class="push-btn" data-act="pushOn">${BELL} ${PUSH_TXT.off}</button>`
  : `<div class="push-note ${cloud.push}">${BELL} ${PUSH_TXT[cloud.push]}${cloud.push === 'on' ? ' · <button class="link-btn" style="padding:0;min-height:0;font-size:11px" data-act="pushTest">Gửi thử</button>' : ''}</div>`;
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
  // màu nhóm cho từng ngày trong tháng (việc lớn, việc nhỏ, lần lặp lại sắp tới)
  const first = ymd(new Date(y, m, 1)), last = ymd(new Date(y, m + 1, 0));
  const marks = {};
  const add = (d, g) => { if (d >= first && d <= last) (marks[d] ||= new Set()).add(g); };
  for (const it of datedItems()) add(effDate(it), it.group);
  for (const t of open()) {
    if (!t.repeat || !t.due) continue;
    let n = addInterval(t.due, t.repeat), guard = 0;
    while (n <= last && guard++ < 400) { if (n > effDate(t)) add(n, t.group); n = addInterval(n, t.repeat); }
  }
  return marks;
}

function statsHtml() {
  const live = open();
  const lateN = datedItems().filter((it) => lateDays(it) > 0).length;
  const subN = live.reduce((n, t) => n + openSubs(t).length, 0);
  const cell = (label, color, n, sub, act) => `<button class="gstat" ${act ? `data-tab="${act}"` : 'disabled'}>
      <i style="background:${color}"></i><b>${n}</b><span>${label}</span><small>${sub} việc nhỏ</small></button>`;
  return `<section class="gstats" aria-label="Việc đang xử lý">
    ${cell('Tổng', '#1E1A17', live.length, subN, '')}
    ${GROUPS.map((g) => { const ts = live.filter((t) => t.group === g.id); return cell(g.name, g.color, ts.length, ts.reduce((n, t) => n + openSubs(t).length, 0), g.id); }).join('')}
  </section>
  ${lateN ? `<p class="late-note">${lateN} việc trễ hạn, đã tự lùi sang hôm nay</p>` : ''}`;
}

function renderHome() {
  const now = new Date(), td = todayStr();
  const y = state.month.getFullYear(), m = state.month.getMonth();
  const marks = monthMarks(y, m);
  const lead = (new Date(y, m, 1).getDay() + 6) % 7; // T2 đầu tuần
  const nDays = new Date(y, m + 1, 0).getDate();
  let cells = ''; const hols = [];
  for (let i = 0; i < lead; i++) cells += '<span class="day blank"></span>';
  for (let d = 1; d <= nDays; d++) {
    const s = ymd(new Date(y, m, d));
    const cls = ['day', s === td ? 'today' : '', s < td ? 'past' : '', s === state.sel ? 'sel' : ''].join(' ');
    const ms = [...(marks[s] || [])].slice(0, 3).map((g) => `<i style="background:${groupOf(g).color}"></i>`).join('');
    const lu = LUNAR.lunar(y, m + 1, d), hol = LUNAR.holiday(y, m + 1, d, lu);
    const luTxt = lu.d === 1 || d === 1 ? `${lu.d}/${lu.m}${lu.leap ? 'N' : ''}` : lu.d;
    if (hol) hols.push({ d, ...hol });
    cells += `<button class="${cls}${hol ? ' hol' + (hol.official ? ' off' : '') : ''}" data-day="${s}" aria-label="Ngày ${d}, âm lịch ${lu.d} tháng ${lu.m}${hol ? ', ' + hol.name : ''}${marks[s] ? ', có việc' : ''}"><span class="lu${lu.d === 1 ? ' first' : ''}">${luTxt}</span><span class="n">${d}</span>${hol ? `<span class="hl">${hol.short}</span>` : ''}<span class="marks">${ms}</span></button>`;
  }
  const holHtml = hols.length ? `<div class="hol-legend">${hols.map((h) => `<span><i class="${h.official ? 'off' : ''}"></i>${h.d}/${m + 1} ${esc(h.name)}${h.official ? ' · nghỉ lễ' : ''}</span>`).join('')}</div>` : '';

  let list, title;
  const items = datedItems();
  if (state.sel) { title = `Ngày ${ddmm(state.sel)}`; list = items.filter((it) => effDate(it) === state.sel).sort(byDate); }
  else { title = 'Sắp tới'; list = items.sort(byDate).slice(0, 3); }

  view.innerHTML = `
    <header class="head home-head">
      <div class="kick-row"><span class="kicker">${DOW[now.getDay()]} · ${pad(now.getDate())}.${pad(now.getMonth() + 1)}.${now.getFullYear()}</span>${weatherHtml()}</div>
      <div class="title-row">
        <h1 class="h1 nowrap">Tháng ${MONTHS[m]}${y !== now.getFullYear() ? ' ' + y : ''}</h1>
        <div class="cal-nav">
          <button class="icon-btn" data-act="prev" aria-label="Tháng trước"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M15 6l-6 6 6 6"/></svg></button>
          <button class="icon-btn" data-act="next" aria-label="Tháng sau"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg></button>
        </div>
      </div>
    </header>
    ${cloud.user ? `<div class="sync ${cloud.sync}"><i></i><b style="font-weight:400">${syncText()}</b> · ${esc(cloud.user.email)} · <button class="link-btn" style="padding:0;min-height:0;font-size:11px" data-act="logout">Đăng xuất</button></div>${pushHtml()}` : ''}
    <div class="dow"><span>T2</span><span>T3</span><span>T4</span><span>T5</span><span>T6</span><span>T7</span><span>CN</span></div>
    <div class="grid">${cells}</div>
    ${holHtml}
    ${statsHtml()}
    <div class="sec-head">
      <h2 class="h2">${title}</h2>
      ${state.sel ? '<button class="link-btn" data-act="clearSel">Bỏ chọn ngày</button>' : ''}
    </div>
    <div>${list.length ? list.map(upRow).join('') : `<p class="empty">${state.sel ? 'Ngày này chưa có việc.' : 'Chưa có việc nào có hạn. Bấm + để thêm.'}</p>`}</div>`;
}

function upRow(it) {
  const e = effDate(it), td = todayStr(), late = lateDays(it);
  const num = parse(e).getDate();
  const lab = e === td ? 'Hôm nay' : (it.time || DOW[parse(e).getDay()].replace('Thứ ', 'T').replace('Chủ nhật', 'CN'));
  const title = it.kind === 'sub' ? it.s.text : it.t.title;
  let sub = groupOf(it.group).name;
  if (it.kind === 'sub') sub += ` · việc nhỏ của “${esc(it.t.title)}”`;
  else if (it.t.subs?.length) sub += ` · ${it.t.subs.filter((s) => s.done).length}/${it.t.subs.length} việc nhỏ`;
  if (late) sub += ` · <b>trễ ${late} ngày, đã lùi lịch</b>`;
  const act = it.kind === 'sub' ? `data-opensub="${it.t.id}:${it.s.id}"` : `data-open="${it.t.id}"`;
  return `<button class="up" ${act}>
    <span class="date ${e === td && (late || it.level === 0) ? 'late' : ''}"><b>${num}</b><span>${esc(lab)}</span></span>
    <span class="txt"><span class="t">${esc(title)}</span><span class="s">${sub}</span></span>
    <span class="dot" style="background:${LEVELS[it.level].bg}" role="img" aria-label="${LEVELS[it.level].name}"></span>
  </button>`;
}

function renderGroup(gid) {
  const g = groupOf(gid);
  const all = Store.tasks.filter((t) => t.group === gid);
  const live = all.filter((t) => !t.done).sort(sortTasks);
  const done = all.filter((t) => t.done).sort((a, b) => b.doneAt - a.doneAt);
  const cnt = LEVELS.map((_, i) => live.filter((t) => t.level === i).length);
  const lateN = live.filter((t) => lateDays(t) > 0).length + live.reduce((n, t) => n + openSubs(t).filter((s) => lateDays(s) > 0).length, 0);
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

function subRow(t, s) {
  const late = lateDays(s), e = effDate(s);
  const bits = [];
  if (e && !s.done) bits.push(dueText(e, s.time));
  if (late) bits.push(`trễ ${late} ngày`);
  return `<li class="${s.done ? 'is-done' : ''}">
    <input type="checkbox" style="accent-color:${LEVELS[s.level ?? 2].bg}" data-sub="${t.id}:${s.id}" ${s.done ? 'checked' : ''} aria-label="Xong: ${esc(s.text)}">
    <button class="sub-body" data-opensub="${t.id}:${s.id}">
      <span class="${s.done ? 'done' : ''}" style="${s.done ? '' : 'color:' + txtColor(s.level)}">${esc(s.text)}</span>
      ${bits.length || s.note || s.files?.length ? `<small style="${late ? 'color:var(--red)' : ''}">${bits.join(' · ')}${s.note ? ' ' + NOTE : ''}${s.files?.length ? ' ' + CLIP + s.files.length : ''}</small>` : ''}
    </button>
    ${s.done ? '' : pill(s.level)}
  </li>`;
}

function taskRow(t) {
  const L = LEVELS[t.level], late = lateDays(t), e = effDate(t);
  const parts = [];
  if (t.done) parts.push('Đã xong');
  else parts.push(e ? dueText(e, t.time) : 'Chưa đặt hạn');
  if (late) parts.push(`trễ ${late} ngày`);
  if (t.repeat) parts.push(REPEAT_TXT[t.repeat]);
  if (t.subs?.length) parts.push(`${t.subs.filter((s) => s.done).length}/${t.subs.length}`);
  const isOpen = state.expanded.has(t.id);
  const subs = [...(t.subs || [])].sort((a, b) => (a.done - b.done) || (a.level - b.level) || ((effDate(a) || '9') < (effDate(b) || '9') ? -1 : 1));
  return `<div class="task ${t.done ? 'done' : ''}">
    <div class="task-row">
      <button class="check" style="color:${L.bg}" data-check="${t.id}" aria-label="${t.done ? 'Bỏ đánh dấu xong' : 'Đánh dấu xong'}: ${esc(t.title)}">${CHECK}</button>
      <button class="task-body" data-open="${t.id}">
        <span class="t" style="${t.done ? '' : 'color:' + txtColor(t.level)}">${esc(t.title)}</span>
        <span class="s" style="${late ? 'color:var(--red)' : ''}">${parts.join(' · ')}</span>
      </button>
      <button class="icon-btn" style="width:32px;height:32px" data-expand="${t.id}" aria-label="${isOpen ? 'Thu gọn' : 'Xem'} việc nhỏ" aria-expanded="${isOpen}"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="${isOpen ? 'M6 15l6-6 6 6' : 'M6 9l6 6 6-6'}"/></svg></button>
      ${pill(t.level)}
    </div>
    ${isOpen ? `<ul class="subs">${subs.map((s) => subRow(t, s)).join('')}
      ${t.done ? '' : `<li><button class="link-btn" data-newsub="${t.id}">+ Thêm việc nhỏ</button></li>`}</ul>` : ''}
  </div>`;
}

/* ---------- sự kiện ---------- */
document.addEventListener('click', (ev) => {
  if (ev.target.closest('dialog')) return;
  const el = ev.target.closest('[data-tab],[data-day],[data-act],[data-open],[data-opensub],[data-newsub],[data-check],[data-expand]');
  if (!el) return;
  const d = el.dataset;
  if (d.tab) { state.tab = d.tab; state.sel = null; render(); window.scrollTo(0, 0); }
  else if (d.day) { state.sel = state.sel === d.day ? null : d.day; render(); }
  else if (d.act === 'prev' || d.act === 'next') { state.month = new Date(state.month.getFullYear(), state.month.getMonth() + (d.act === 'next' ? 1 : -1), 1); state.sel = null; render(); }
  else if (d.act === 'clearSel') { state.sel = null; render(); }
  else if (d.act === 'toggleDone') { state.showDone = !state.showDone; render(); }
  else if (d.act === 'login') window.VUA.login?.().catch((e) => toast('Đăng nhập lỗi: ' + (e.code || e.message)));
  else if (d.act === 'logout') window.VUA.logout?.();
  else if (d.act === 'pushOn') window.VUA.pushOn?.().catch((e) => { console.error(e); toast('Chưa bật được nhắc: ' + (e.code || e.message)); });
  else if (d.act === 'pushTest') window.VUA.pushTest?.();
  else if (d.open) openEditor(Store.get(d.open));
  else if (d.opensub) { const [tid, sid] = d.opensub.split(':'); const t = Store.get(tid); openSubEditor(t, t.subs.find((s) => s.id === sid), 'store'); }
  else if (d.newsub) openSubEditor(Store.get(d.newsub), null, 'store');
  else if (d.check) { const t = Store.get(d.check); if (t.done) { t.done = false; Store.upsert(t); } else complete(t); }
  else if (d.expand) { state.expanded.has(d.expand) ? state.expanded.delete(d.expand) : state.expanded.add(d.expand); render(); }
});
document.addEventListener('change', (ev) => {
  const sub = ev.target.dataset?.sub; if (!sub || ev.target.closest('dialog')) return;
  const [tid, sid] = sub.split(':'); const t = Store.get(tid);
  const s = t.subs.find((x) => x.id === sid); s.done = ev.target.checked; Store.upsert(t);
});
$('#fab').addEventListener('click', () => openEditor(null));

/* ---------- chọn chip ---------- */
function chipRow(el, items, cur, key) {
  el.innerHTML = items.map((it, i) => {
    const val = key === 'group' ? it.id : i;
    const color = key === 'group' ? it.color : it.bg;
    return `<button type="button" class="chip" data-${key}="${val}" aria-pressed="${val === cur}"><span class="sq" style="background:${color}"></span>${it.name}</button>`;
  }).join('');
}

/* ---------- form việc lớn ---------- */
const dlg = $('#editor'), form = $('#editForm');
let draft = null;
function drawSubs() {
  $('#subsEdit').innerHTML = draft.subs.map((s) => `<li>
    <button type="button" class="sub-edit-btn" data-editsub="${s.id}">
      <span>${esc(s.text)}</span>
      <small>${s.due ? dueText(s.due, s.time) : 'Chưa đặt hạn'}${s.note ? ' ' + NOTE : ''}${s.files?.length ? ' ' + CLIP + s.files.length : ''}</small>
    </button>${pill(s.level)}</li>`).join('');
}
function openEditor(t) {
  const isNew = !t;
  draft = t ? JSON.parse(JSON.stringify(t)) : {
    id: uid(), title: '', group: state.tab === 'home' ? 'congviec' : state.tab, level: 1,
    due: state.sel || (state.tab === 'home' ? todayStr() : ''), time: '', repeat: '', subs: [], note: '', done: false, createdAt: Date.now(),
  };
  normalize(draft);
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
  draft.subs.push({ id: uid(), text: v, done: false, due: '', time: '', level: draft.level, note: '', files: [] }); inp.value = ''; drawSubs(); inp.focus();
}
dlg.addEventListener('click', (ev) => {
  if (ev.target === dlg || ev.target.closest('[data-close]')) { dlg.close(); return; }
  const g = ev.target.closest('[data-group]'); if (g) { draft.group = g.dataset.group; chipRow($('#groupChips'), GROUPS, draft.group, 'group'); }
  const l = ev.target.closest('[data-level]'); if (l) { draft.level = Number(l.dataset.level); chipRow($('#levelChips'), LEVELS, draft.level, 'level'); }
  const es = ev.target.closest('[data-editsub]'); if (es) openSubEditor(draft, draft.subs.find((s) => s.id === es.dataset.editsub), 'draft');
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

/* ---------- form việc nhỏ ---------- */
const sdlg = $('#subEditor'), sform = $('#subForm');
let sctx = null; // { parent, sub, mode: 'store' | 'draft', isNew }
function openSubEditor(parent, sub, mode) {
  const isNew = !sub;
  const s = sub ? JSON.parse(JSON.stringify(sub)) : { id: uid(), text: '', done: false, due: '', time: '', level: parent.level ?? 2, note: '', files: [] };
  sctx = { parent, sub: s, mode, isNew };
  $('#subTitle').textContent = isNew ? 'Việc nhỏ mới' : 'Sửa việc nhỏ';
  $('#subParent').textContent = parent.title ? `Thuộc: ${parent.title}` : '';
  sform.text.value = s.text; sform.due.value = s.due; sform.time.value = s.time; sform.note.value = s.note || '';
  chipRow($('#subLevelChips'), LEVELS, s.level, 'slevel');
  drawFiles();
  $('#subDeleteBtn').hidden = isNew;
  sdlg.showModal();
  if (isNew) setTimeout(() => sform.text.focus(), 50);
}
function drawFiles() {
  const fs = sctx.sub.files || [];
  $('#fileList').innerHTML = fs.map((f) => `<li>
    <button type="button" class="file-btn" data-viewfile="${f.id}">${f.type.startsWith('image/') ? '<span class="thumb" data-thumb="' + f.id + '"></span>' : CLIP}<span>${esc(f.name)}</span><small>${Math.max(1, Math.round(f.size / 1024))}KB</small></button>
    <button type="button" class="icon-btn" style="width:36px;height:36px" data-delfile="${f.id}" aria-label="Xoá file ${esc(f.name)}"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button></li>`).join('');
  fs.filter((f) => f.type.startsWith('image/')).forEach(async (f) => {
    const data = await window.VUA.Files.get(f.id); const el = document.querySelector(`[data-thumb="${f.id}"]`);
    if (data && el) el.style.backgroundImage = `url("${data}")`;
  });
}
sdlg.addEventListener('click', async (ev) => {
  if (ev.target === sdlg || ev.target.closest('[data-sclose]')) { sdlg.close(); return; }
  const l = ev.target.closest('[data-slevel]'); if (l) { sctx.sub.level = Number(l.dataset.slevel); chipRow($('#subLevelChips'), LEVELS, sctx.sub.level, 'slevel'); }
  const df = ev.target.closest('[data-delfile]'); if (df) { sctx.sub.files = sctx.sub.files.filter((f) => f.id !== df.dataset.delfile); sctx.removed = [...(sctx.removed || []), df.dataset.delfile]; drawFiles(); }
  const vf = ev.target.closest('[data-viewfile]'); if (vf) {
    const f = sctx.sub.files.find((x) => x.id === vf.dataset.viewfile); const data = await window.VUA.Files.get(f.id);
    if (!data) { toast('Chưa tải được file, thử lại sau'); return; }
    const a = document.createElement('a'); a.href = data; a.download = f.name; a.target = '_blank';
    if (f.type.startsWith('image/') || f.type === 'application/pdf') { const w = window.open(); if (w) { w.document.title = f.name; w.document.body.style.margin = '0'; w.document.body.innerHTML = f.type === 'application/pdf' ? `<iframe src="${data}" style="border:0;width:100vw;height:100vh"></iframe>` : `<img src="${data}" style="max-width:100%">`; return; } }
    a.click();
  }
});
$('#fileInput').addEventListener('change', async (ev) => {
  for (const file of ev.target.files) {
    try {
      let data, type = file.type || 'application/octet-stream', size = file.size;
      if (type.startsWith('image/')) { data = await shrinkImage(file); type = 'image/jpeg'; size = Math.round(data.length * 0.75); }
      else { if (file.size > MAX_FILE) { toast(`"${file.name}" lớn hơn 650KB, chưa lưu được`); continue; } data = await readAsDataURL(file); }
      const meta = { id: uid(), name: file.name, type, size };
      toast('Đang lưu file…');
      await window.VUA.Files.put(meta, data);
      sctx.sub.files = [...(sctx.sub.files || []), meta];
      drawFiles(); toast('Đã thêm file');
    } catch (e) { console.error(e); toast('Không lưu được file'); }
  }
  ev.target.value = '';
});
function readAsDataURL(f) { return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(f); }); }
async function shrinkImage(file) {
  const url = await readAsDataURL(file);
  const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
  let max = 1400, q = 0.75, out;
  for (let k = 0; k < 6; k++) {
    const sc = Math.min(1, max / Math.max(img.width, img.height));
    const c = document.createElement('canvas'); c.width = Math.round(img.width * sc); c.height = Math.round(img.height * sc);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    out = c.toDataURL('image/jpeg', q);
    if (out.length * 0.75 <= MAX_FILE) return out;
    max *= 0.8; q -= 0.08;
  }
  return out;
}
sform.addEventListener('submit', (ev) => {
  ev.preventDefault();
  const s = sctx.sub;
  s.text = sform.text.value.trim(); if (!s.text) { sform.text.focus(); return; }
  s.due = sform.due.value; s.time = sform.time.value; s.note = sform.note.value.trim();
  saveSub(s); sdlg.close();
});
$('#subDeleteBtn').addEventListener('click', () => {
  const { parent, sub } = sctx;
  parent.subs = parent.subs.filter((x) => x.id !== sub.id);
  (sub.files || []).forEach((f) => window.VUA.Files.del(f.id));
  if (sctx.mode === 'store') Store.upsert(parent); else drawSubs();
  sdlg.close();
});
function saveSub(s) {
  const p = sctx.parent; const i = p.subs.findIndex((x) => x.id === s.id);
  if (i >= 0) p.subs[i] = s; else p.subs.push(s);
  (sctx.removed || []).forEach((id) => window.VUA.Files.del(id));
  if (sctx.mode === 'store') { Store.upsert(p); state.expanded.add(p.id); render(); } else drawSubs();
}

/* ---------- thông báo nhỏ ---------- */
let toastTimer;
function toast(msg, undo) {
  document.querySelector('.toast')?.remove(); clearTimeout(toastTimer);
  const el = document.createElement('div'); el.className = 'toast'; el.setAttribute('role', 'status');
  el.innerHTML = `<span>${esc(msg)}</span>${undo ? '<button type="button">Hoàn tác</button>' : ''}`;
  if (undo) el.querySelector('button').onclick = () => { undo(); el.remove(); };
  (document.querySelector('dialog[open]') || document.body).appendChild(el); toastTimer = setTimeout(() => el.remove(), 5000);
}

/* ---------- khởi động ---------- */
Store.load();
Store.listeners.push(render);
render();
loadWeather();
// qua nửa đêm thì vẽ lại để việc trễ tự lùi sang ngày mới
let lastDay = todayStr();
setInterval(() => { if (todayStr() !== lastDay) { lastDay = todayStr(); render(); } }, 60000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) { render(); loadWeather(); } });
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
