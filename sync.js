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
  const { initializeFirestore, persistentLocalCache, persistentMultipleTabManager, collection, doc, setDoc, deleteDoc, onSnapshot, writeBatch } = await import(`${CDN}/firebase-firestore.js`);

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
    if (!user) { S.remote = null; window.VUA.setUser(null); return; }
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
    unsub = onSnapshot(col, { includeMetadataChanges: true }, (snap) => {
      S.replaceAll(snap.docs.map((d) => ({ ...d.data(), id: d.id, _synced: true })));
      window.VUA.setSync(snap.metadata.hasPendingWrites || snap.metadata.fromCache ? 'off' : 'on');
    }, (err) => { console.error(err); window.VUA.setSync('off', 'Lỗi đồng bộ'); });
    window.VUA.setUser({ name: user.displayName, email: user.email });
  });
}

function clean(t) { const o = { ...t }; delete o._synced; return JSON.parse(JSON.stringify(o)); }
