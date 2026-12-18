/* Phone and laptop sync: Google sign-in + Cloud Firestore (free Spark plan).
   Each task is one document at users/{uid}/tasks/{taskId}. */
const V = '13.5.1', CDN = `https://www.gstatic.com/firebasejs/${V}/`;
const { initializeApp } = await import(CDN + 'firebase-app.js');
const { getAuth, GoogleAuthProvider, signInWithPopup, signInWithRedirect, getRedirectResult, onAuthStateChanged, signOut } = await import(CDN + 'firebase-auth.js');
const { initializeFirestore, persistentLocalCache, persistentMultipleTabManager, collection, doc, onSnapshot, writeBatch, getDocs } = await import(CDN + 'firebase-firestore.js');

const firebaseConfig = {
  apiKey: 'AIzaSyDbZYW01X78RpeOafZMFL-BIQY0Z9pp95c',
  authDomain: 'my-tasks-1060c.firebaseapp.com',
  projectId: 'my-tasks-1060c',
  storageBucket: 'my-tasks-1060c.firebasestorage.app',
  messagingSenderId: '1091006252046',
  appId: '1:1091006252046:web:6f73e9c8c6447f7e25a85f'
};

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
let db;
try { db = initializeFirestore(app, { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) }); }
catch { db = initializeFirestore(app, {}); }

const App = window.App;
const FIELDS = ['id', 'title', 'list', 'quad', 'created', 'due', 'note', 'done', 'dropped', 'doneAt', 'order'];
const clean = t => Object.fromEntries(FIELDS.map(k => [k, t[k] ?? null]));
const ser = t => JSON.stringify(clean(t));
let synced = new Map(), unsub = null, user = null;

async function writeAll(ops) {
  for (let i = 0; i < ops.length; i += 400) {
    const b = writeBatch(db);
    for (const [kind, t] of ops.slice(i, i + 400)) {
      const ref = doc(db, 'users', user.uid, 'tasks', kind === 'del' ? t : t.id);
      kind === 'del' ? b.delete(ref) : b.set(ref, clean(t));
    }
    await b.commit();
  }
}

function pushChanges(tasks) {
  if (!user || !tasks) return;
  const ops = [], now = new Map();
  for (const t of tasks) {
    const s = ser(t); now.set(t.id, s);
    if (synced.get(t.id) !== s) ops.push(['set', t]);
  }
  for (const id of synced.keys()) if (!now.has(id)) ops.push(['del', id]);
  synced = now;
  if (ops.length) writeAll(ops).catch(err => App.toast('Sync failed: ' + (err.code || err.message)));
}

onAuthStateChanged(auth, async u => {
  unsub?.(); unsub = null; user = u; App.hooks.afterCommit = null;
  if (!u) { App.setSync({ on: false, label: 'Sign in with Google to keep both in step' }); return; }
  App.setSync({ on: false, signedIn: true, label: `Signed in as ${u.email} · connecting…` });
  try {
    try { if (App.tasks?.length) localStorage.setItem('mytasks.presync.' + Date.now(), JSON.stringify(App.tasks)); } catch {}
    const col = collection(db, 'users', u.uid, 'tasks');
    const cloud = (await getDocs(col)).docs.map(d => d.data());
    const ids = new Set(cloud.map(t => t.id)), names = new Set(cloud.map(t => t.list + '|' + t.title.toLowerCase()));
    const local = (App.tasks || []).filter(t => !ids.has(t.id) && !names.has(t.list + '|' + t.title.toLowerCase()));
    synced = new Map(cloud.map(t => [t.id, ser(t)]));
    if (local.length) {
      await writeAll(local.map(t => ['set', t]));
      App.toast(cloud.length ? `Added ${local.length} tasks from this device to your synced lists` : `Uploaded ${local.length} tasks. Sign in on your other device to see them.`);
    }
    unsub = onSnapshot(col, snap => {
      const arr = snap.docs.map(d => d.data());
      synced = new Map(arr.map(t => [t.id, ser(t)]));
      App.replace(arr);
      App.setSync({ on: true, signedIn: true, label: `Signed in as ${u.email} · ${arr.length} tasks synced` });
    }, err => fail(u, err));
    App.hooks.afterCommit = pushChanges;
  } catch (err) { fail(u, err); }
});
function fail(u, err) {
  const why = /permission/.test(err.code || err.message) ? 'Firestore rules are not published yet' : (err.code || err.message);
  App.hooks.afterCommit = null;
  App.setSync({ on: false, signedIn: true, error: true, label: `Signed in as ${u.email} · NOT syncing: ${why}` });
  App.toast('Sync is not working: ' + why + '. Your tasks on this device are safe.');
}

getRedirectResult(auth).catch(err => App.toast('Sign-in failed: ' + (err.code || err.message)));

App.hooks.syncClick = async () => {
  if (user) { await signOut(auth); App.toast('Signed out. Your tasks stay on this device.'); return; }
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  try { await signInWithPopup(auth, provider); }
  catch (err) {
    if (/popup-blocked|operation-not-supported|cancelled-popup/.test(err.code || '')) return signInWithRedirect(auth, provider);
    if (!/popup-closed-by-user/.test(err.code || '')) App.toast('Sign-in failed: ' + (err.code || err.message));
  }
};
