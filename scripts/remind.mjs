// Máy chủ nhỏ gửi nhắc việc. Chạy mỗi 5 phút trên GitHub Actions.
// Cần khoá Firebase (service account JSON) trong secret FIREBASE_SA.
// Kho công khai: log ai cũng xem được, nên KHÔNG in tên việc ra log.
import { initializeApp, cert } from 'firebase-admin/app';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { getMessaging } from 'firebase-admin/messaging';

// ---- Cài đặt nhắc ----
const BEFORE_MIN = Number(process.env.REMIND_BEFORE_MIN ?? 15); // nhắc trước giờ hẹn (phút)
const MORNING_HOUR = Number(process.env.MORNING_HOUR ?? 7);     // giờ gửi tóm tắt buổi sáng, -1 = tắt
const TZ_OFFSET_MIN = 7 * 60;                                     // giờ Việt Nam (UTC+7)
const LATE_LIMIT_MIN = 60; // quá giờ nhắc hơn 1 tiếng mà chưa gửi (máy chủ trễ) thì bỏ qua

const GROUPS = { giadinh: 'Gia đình', congviec: 'Công việc', canhan: 'Cá nhân', khac: 'Khác' };
const LEVEL_TXT = ['LÀM NGAY', 'LÀM SỚM', 'NÊN LÀM', 'SUY NGHĨ'];

let db, fcm;

const toMin = (date, time) => Date.parse(`${date}T${time}:00Z`) / 60000 - TZ_OFFSET_MIN; // phút UTC

const groupName = (g) => GROUPS[g] || g || '';

async function main() {
  const users = await db.collection('users').listDocuments();
  let sent = 0;
  for (const u of users) sent += await forUser(u);
  console.log(`Xong. Người dùng: ${users.length}, đã gửi: ${sent}`);
  if (process.env.SEND_TEST === 'true' && !sent) { console.error('Gửi thử thất bại: chưa có máy nào bật nhắc.'); process.exit(1); }
}

async function forUser(uref) {
  const devs = await uref.collection('devices').get();
  console.log(`Số máy đã bật nhắc: ${devs.size}`);
  if (devs.empty) return 0;
  const tokens = devs.docs.map((d) => ({ ref: d.ref, token: d.data().token })).filter((x) => x.token);
  const metaRef = uref.collection('meta').doc('remind');
  const meta = (await metaRef.get()).data() || {};
  const done = meta.sent || {};
  const tasks = (await uref.collection('tasks').get()).docs.map((d) => ({ id: d.id, ...d.data() })).filter((t) => !t.done);

  const { msgs, newSent } = plan(tasks, meta, Date.now());
  if (process.env.SEND_TEST === 'true') msgs.unshift({ title: 'VỪA · Gửi thử', body: `Nhắc việc đã chạy. Đang có ${tasks.length} việc chưa xong.`, tag: 'test' });
  return await deliver(tokens, msgs, metaRef, meta, done, newSent);
}

// Phần tính toán (không đụng mạng) — tách riêng để test được.
export function plan(tasks, meta, nowMs) {
  const done = meta.sent || {};
  const vnNow = new Date(nowMs + TZ_OFFSET_MIN * 60000);
  const today = vnNow.toISOString().slice(0, 10);
  const nowMin = nowMs / 60000;
  // các mục có hạn: việc lớn + việc con chưa xong
  const items = [];
  for (const t of tasks) {
    if (t.due) items.push({ key: t.id, title: t.title, due: t.due, time: t.time, level: t.level ?? 2, group: t.group });
    for (const s of t.subs || []) if (!s.done && s.due) items.push({ key: `${t.id}/${s.id}`, title: s.text, parent: t.title, due: s.due, time: s.time, level: s.level ?? 2, group: t.group });
  }

  const msgs = [];
  const newSent = {};
  // 1) Nhắc theo giờ hẹn
  for (const it of items) {
    if (!it.time) continue;
    const fire = toMin(it.due, it.time) - BEFORE_MIN;
    const k = `${it.key}@${it.due}T${it.time}`;
    if (done[k] || fire > nowMin || nowMin - fire > LATE_LIMIT_MIN) continue;
    const left = Math.round(fire + BEFORE_MIN - nowMin);
    const head = left > 0 ? `${it.time} · còn ${left} phút` : `${it.time} · đã tới giờ`;
    msgs.push({ title: it.title, body: `${head} · ${groupName(it.group)}${it.parent ? ` · thuộc "${it.parent}"` : ''}`, tag: k });
    newSent[k] = Date.now();
  }
  // 2) Tóm tắt buổi sáng: việc hôm nay + việc trễ (đã lùi sang hôm nay)
  const hourVN = vnNow.getUTCHours();
  if (MORNING_HOUR >= 0 && hourVN >= MORNING_HOUR && hourVN < 12 && meta.morning !== today) {
    const todays = items.filter((it) => it.due <= today);
    const late = todays.filter((it) => it.due < today).length;
    if (todays.length) {
      todays.sort((a, b) => a.level - b.level || (a.time || '99').localeCompare(b.time || '99'));
      const top = todays.slice(0, 3).map((it) => `• ${it.time ? it.time + ' ' : ''}${it.title} (${LEVEL_TXT[it.level] || ''})`).join('\n');
      msgs.push({
        title: `Hôm nay: ${todays.length} việc${late ? `, ${late} việc trễ` : ''}`,
        body: top + (todays.length > 3 ? `\n… và ${todays.length - 3} việc nữa` : ''),
        tag: `morning-${today}`,
      });
    }
    meta.morning = today;
  }
  return { msgs, newSent };
}

async function deliver(tokens, msgs, metaRef, meta, done, newSent) {
  let ok = 0;
  for (const m of msgs) {
    for (const d of tokens) {
      try {
        await fcm.send({ token: d.token, data: m, webpush: { headers: { Urgency: 'high', TTL: '3600' } } });
        ok++;
      } catch (e) {
        const code = e.errorInfo?.code || e.code;
        if (code === 'messaging/registration-token-not-registered') {
          await d.ref.delete(); // máy đã gỡ app / tắt thông báo
          console.log('Xoá 1 mã máy hết hạn');
        } else console.log('Lỗi gửi:', code);
      }
    }
  }
  // ghi lại đã gửi; dọn mục cũ hơn 7 ngày
  const keep = {};
  const weekAgo = Date.now() - 7 * 864e5;
  for (const [k, v] of Object.entries({ ...done, ...newSent })) if (v > weekAgo) keep[k] = v;
  await metaRef.set({ sent: keep, morning: meta.morning || null, at: FieldValue.serverTimestamp() });
  return ok;
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split('/').pop())) {
  if (!process.env.FIREBASE_SA) { console.log('Chưa có secret FIREBASE_SA, bỏ qua.'); process.exit(0); }
  initializeApp({ credential: cert(JSON.parse(process.env.FIREBASE_SA)) });
  db = getFirestore(); fcm = getMessaging();
  main().catch((e) => { console.error('Lỗi:', e.message); process.exit(1); });
}
