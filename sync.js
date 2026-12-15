// Đồng bộ với Firebase: đăng nhập Google, lưu việc ở Firestore (users/{uid}/tasks).
// Chưa có cấu hình thì app chỉ lưu trên máy.
import { FIREBASE_CONFIG } from './firebase-config.js';

const V = '13.5.1';
const CDN = `https://www.gstatic.com/firebasejs/${V}`;

if (FIREBASE_CONFIG) start().catch((e) => { console.error(e); window.VUA.setSync('off', 'Lỗi đồng bộ'); });

async function start() {
  window.VUA.startCloud();
  const { initializeApp } = await import(`${CDN}/firebase-app.js`);
  const { getAuth, GoogleAuthProvider, signInWithPopup, signInWithRedirect, onAuthStateChanged, signOut } = await import(`${CDN}/firebase-auth.js`);
  const { initializeFirestore, persistentLocalCache, persistentMultipleTabManager, collection, doc, setDoc, getDoc, deleteDoc, onSnapshot, writeBatch } = await import(`${CDN}/firebase-firestore.js`);

  const app = initializeApp(FIREBASE_CONFIG);
  const auth = getAuth(app);
  // lưu đệm trên máy: mất mạng vẫn thêm/sửa được, có mạng lại tự gửi lên
  const db = initializeFirestore(app, { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) });
  const S = window.VUA.Store;
  let unsub = null;

  window.VUA.login = async () => {
    const p = new GoogleAuthProvider();
    try { await signInWithPopup(auth, p); } catch (e) {
      if (String(e.code).includes('popup')) await signInWithRedirect(auth, p); else throw e;
    }
  };
  window.VUA.logout = () => signOut(auth);

  onAuthStateChanged(auth, async (user) => {
    if (unsub) { unsub(); unsub = null; }
    if (!user) { S.remote = null; window.VUA.Files = window.VUA.localFiles; window.VUA.setUser(null); return; }
    const col = collection(db, 'users', user.uid, 'tasks');

    // lần đầu đăng nhập: đẩy việc đang lưu trên máy lên
    const local = S.tasks.filter((t) => !t._synced);
    if (local.length) {
      const b = writeBatch(db);
      local.forEach((t) => b.set(doc(col, t.id), clean(t)));
      await b.commit().catch(console.error);
    }

    S.remote = {
      upsert: (t) => setDoc(doc(col, t.id), clean(t)).catch(console.error),
      remove: (id) => deleteDoc(doc(col, id)).catch(console.error),
    };
    // file đính kèm: mỗi file 1 tài liệu riêng (users/{uid}/files/{id}), tối đa ~650KB
    const fcol = collection(db, 'users', user.uid, 'files');
    const localF = window.VUA.localFiles;
    window.VUA.Files = {
      async put(meta, data) { await setDoc(doc(fcol, meta.id), { ...meta, data, at: Date.now() }); },
      async get(id) { try { const d = await getDoc(doc(fcol, id)); return d.exists() ? d.data().data : await localF.get(id); } catch (e) { console.error(e); return localF.get(id); } },
      async del(id) { await deleteDoc(doc(fcol, id)).catch(console.error); },
    };
    unsub = onSnapshot(col, { includeMetadataChanges: true }, (snap) => {
      S.replaceAll(snap.docs.map((d) => ({ ...d.data(), id: d.id, _synced: true })));
      window.VUA.setSync(snap.metadata.hasPendingWrites || snap.metadata.fromCache ? 'off' : 'on');
    }, (err) => { console.error(err); window.VUA.setSync('off', 'Lỗi đồng bộ'); });
    window.VUA.setUser({ name: user.displayName, email: user.email });
    setupPush(app, db, user).catch((e) => { console.error(e); window.VUA.setPush('unsupported'); });
  });
}

// Nhắc việc: xin quyền thông báo, lấy mã máy (FCM token), lưu ở users/{uid}/devices/{token}.
// Máy chủ nhỏ (GitHub Actions) đọc mã này để gửi nhắc.
async function setupPush(app, db, user) {
  const { getMessaging, getToken, isSupported } = await import(`${CDN}/firebase-messaging.js`);
  const { doc, setDoc } = await import(`${CDN}/firebase-firestore.js`);
  if (!('serviceWorker' in navigator) || !('Notification' in window) || !(await isSupported())) { window.VUA.setPush('unsupported'); return; }
  const msg = getMessaging(app);
  const save = async () => {
    const reg = await navigator.serviceWorker.ready;
    const token = await getToken(msg, { serviceWorkerRegistration: reg });
    if (!token) throw new Error('Không lấy được mã máy');
    await setDoc(doc(db, 'users', user.uid, 'devices', token.slice(-40)), {
      token, ua: navigator.userAgent.slice(0, 200), at: Date.now(),
    });
    return token;
  };
  window.VUA.pushOn = async () => {
    window.VUA.setPush('busy');
    const p = await Notification.requestPermission();
    if (p !== 'granted') { window.VUA.setPush(p === 'denied' ? 'denied' : 'off'); return; }
    await save();
    window.VUA.setPush('on');
  };
  window.VUA.pushTest = async () => {
    const reg = await navigator.serviceWorker.ready;
    reg.showNotification('VỪA · Gửi thử', { body: 'Thông báo hiện được trên máy này.', icon: 'icons/icon-192.png', badge: 'icons/icon-192.png', tag: 'test' });
  };
  const perm = Notification.permission;
  if (perm === 'granted') { await save().catch(console.error); window.VUA.setPush('on'); }
  else window.VUA.setPush(perm === 'denied' ? 'denied' : 'off');
}

function clean(t) { const o = { ...t }; delete o._synced; return JSON.parse(JSON.stringify(o)); }
