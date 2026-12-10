// Configuration web du projet déjà utilisé par les comptes.
const firebaseConfig = {
  apiKey: "AIzaSyA1ZbLM6whPsKCzfnNzo8tVgEkTHHU-kSY",
  authDomain: "perso-4fdd3.firebaseapp.com",
  databaseURL: "https://perso-4fdd3-default-rtdb.europe-west1.firebasedatabase.app",
  projectId: "perso-4fdd3",
  storageBucket: "perso-4fdd3.firebasestorage.app",
  messagingSenderId: "197036607768",
  appId: "1:197036607768:web:a07e4d9dd03300c736f66d"
};

const localKey = 'comptes-jason-aurore-local-v1';
const branches = new Set([
  'factures', 'depenses', 'salaires', 'libellesFactures', 'libellesDepenses', 'budgetMensuel'
]);

function checkSegment(key) {
  if (!key || /[.#$\[\]/\u0000-\u001f\u007f]/.test(key) ||
      ['__proto__', 'prototype', 'constructor'].includes(key)) {
    throw new Error('Clé de donnée invalide.');
  }
}

function ref(db, path = '') {
  if (path !== '') {
    const parts = path.split('/');
    parts.forEach(checkSegment);
    if (!branches.has(parts[0])) throw new Error('Rubrique inconnue.');
  }
  return { path, key: path.split('/').pop() || null };
}

function checkValue(value) {
  if (value === null || typeof value === 'string' || typeof value === 'boolean' || Number.isFinite(value)) return;
  if (typeof value !== 'object' || (!Array.isArray(value) && Object.getPrototypeOf(value) !== Object.prototype)) {
    throw new Error('Valeur impossible à enregistrer.');
  }
  for (const [key, child] of Object.entries(value)) {
    checkSegment(key);
    checkValue(child);
  }
}

// Les règlements groupés modifient plusieurs branches en une seule écriture.
// Chaque entrée doit cibler une donnée précise et jamais une rubrique entière.
function targetedPatch(base, changes) {
  if (!changes || Array.isArray(changes) || typeof changes !== 'object') throw new Error('Modification invalide.');
  const result = {};
  for (const [key, value] of Object.entries(changes)) {
    if (!key) throw new Error('Chemin de donnée vide.');
    const path = base ? base + '/' + key : key;
    ref(null, path);
    if (!path.includes('/')) throw new Error('Le remplacement d’une rubrique entière est bloqué.');
    checkValue(value);
    result[path] = value;
  }
  const paths = Object.keys(result);
  for (const path of paths) {
    const parts = path.split('/');
    for (let i = 1; i < parts.length; i++) {
      if (Object.hasOwn(result, parts.slice(0, i).join('/'))) throw new Error('Chemins de modification en conflit.');
    }
  }
  return result;
}

const clone = value => value == null ? null : JSON.parse(JSON.stringify(value));

function readPath(root, path) {
  let node = root;
  for (const part of path.split('/')) {
    if (!node || !Object.hasOwn(node, part)) return null;
    node = node[part];
  }
  return node;
}

function applyLocalPatch(root, changes) {
  for (const [path, value] of Object.entries(changes)) {
    const parts = path.split('/');
    const key = parts.pop();
    let node = root;
    for (const part of parts) {
      if (!node[part] || typeof node[part] !== 'object') {
        if (value === null) { node = null; break; }
        node[part] = {};
      }
      node = node[part];
    }
    if (!node) continue;
    if (value === null) delete node[key];
    else node[key] = clone(value);
  }
}

function localStore(isCurrent, onStatus) {
  let memoryOnly = false;
  let storageIssue = '';
  let data = {};
  let user = { uid: 'local' };
  let closed = false;
  const auth = { get currentUser() { return user; } };
  const subscriptions = new Set();
  const authObservers = new Set();
  const active = () => !closed && isCurrent();

  function readBackup() {
    if (memoryOnly) return clone(data);
    const raw = localStorage.getItem(localKey);
    const parsed = raw === null ? {} : JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('Sauvegarde locale illisible.');
    return parsed;
  }

  try {
    data = readBackup();
  } catch (error) {
    if (error.name === 'SecurityError') memoryOnly = true;
    else storageIssue = 'La sauvegarde locale est illisible. Les écritures sont bloquées pour la protéger.';
  }

  function publish(listener) {
    if (!active() || !user) return;
    if (storageIssue) {
      listener.error?.(new Error(storageIssue));
      return;
    }
    const value = clone(readPath(data, listener.path));
    listener.next({ val: () => value });
  }

  function refresh(event) {
    if (!active() || memoryOnly || (event.key !== localKey && event.key !== null)) return;
    try {
      data = readBackup();
      storageIssue = '';
    } catch {
      storageIssue = 'La sauvegarde locale est illisible. Les écritures sont bloquées pour la protéger.';
      onStatus(storageIssue, true);
    }
    subscriptions.forEach(publish);
  }
  window.addEventListener('storage', refresh);

  async function write(changes) {
    function commit() {
      if (!active() || !user) throw new Error('La session locale est fermée.');
      if (storageIssue) throw new Error(storageIssue);
      const next = readBackup();
      applyLocalPatch(next, changes);
      // En cas de quota dépassé, garder la version précédente et signaler l'échec.
      if (!memoryOnly) localStorage.setItem(localKey, JSON.stringify(next));
      data = next;
      const paths = Object.keys(changes);
      for (const listener of subscriptions) {
        if (paths.some(path => path === listener.path || path.startsWith(listener.path + '/') ||
            listener.path.startsWith(path + '/'))) publish(listener);
      }
    }
    if (!memoryOnly && navigator.locks) return navigator.locks.request(localKey, commit);
    commit();
  }
  return {
    db: {}, auth, ref,
    get memoryOnly() { return memoryOnly; },
    get storageIssue() { return storageIssue; },
    exportLocal() {
      if (storageIssue) throw new Error(storageIssue);
      return readBackup();
    },
    update: async (target, changes) => write(targetedPatch(target.path, changes)),
    set: async (target, value) => write(targetedPatch('', { [target.path]: value })),
    remove: async target => write(targetedPatch('', { [target.path]: null })),
    push: async (target, value) => {
      if (!target.path) throw new Error('Choisis une rubrique.');
      const id = 'local_' + (globalThis.crypto?.randomUUID?.() || Date.now().toString(36) + Math.random().toString(36).slice(2));
      await write(targetedPatch(target.path, { [id]: value }));
      return ref(null, target.path + '/' + id);
    },
    onValue(target, next, error) {
      const listener = { path: target.path, next, error };
      subscriptions.add(listener);
      publish(listener);
      return () => subscriptions.delete(listener);
    },
    onAuthStateChanged(_auth, next) {
      authObservers.add(next);
      queueMicrotask(() => { if (active() && authObservers.has(next)) next(user); });
      return () => authObservers.delete(next);
    },
    async signInWithEmailAndPassword() { throw new Error('Ouvre la connexion Firebase pour utiliser ton compte.'); },
    async signOut() {
      user = null;
      authObservers.forEach(next => next(null));
    },
    dispose() {
      closed = true;
      window.removeEventListener('storage', refresh);
      subscriptions.clear();
      authObservers.clear();
    }
  };
}

async function cloudStore(isCurrent, onStatus) {
  const [apps, database, authentication] = await Promise.all([
    import('https://www.gstatic.com/firebasejs/10.7.0/firebase-app.js'),
    import('https://www.gstatic.com/firebasejs/10.7.0/firebase-database.js'),
    import('https://www.gstatic.com/firebasejs/10.7.0/firebase-auth.js')
  ]);
  if (!isCurrent()) throw new Error('Session fermée.');
  const app = apps.getApps().some(item => item.name === '[DEFAULT]') ? apps.getApp() : apps.initializeApp(firebaseConfig);
  const db = database.getDatabase(app);
  const auth = authentication.getAuth(app);
  const offlineMessage = 'Firebase est hors ligne. Réessaie quand la connexion sera rétablie.';
  let closed = false;
  let connected = false;
  let pending = 0;
  let writeError = '';
  const active = () => !closed && isCurrent();
  const subscriptions = new Set();

  function showState() {
    if (!active() || !auth.currentUser) return;
    if (pending) {
      onStatus(connected ? 'Enregistrement sur Firebase en cours…' :
        'Connexion interrompue. Garde cette page ouverte pour terminer l’enregistrement.');
    } else if (writeError) {
      onStatus(writeError, true);
    } else {
      onStatus(connected ? 'Connecté à Firebase.' : 'Connexion à Firebase en attente.');
    }
  }
  const stopConnection = database.onValue(database.ref(db, '.info/connected'), snapshot => {
    connected = snapshot.val() === true;
    if (connected && writeError === offlineMessage) writeError = '';
    showState();
  });

  function beforeUnload(event) {
    if (pending) { event.preventDefault(); event.returnValue = ''; }
  }
  async function commit(changes) {
    if (!active() || !auth.currentUser) throw new Error('Connecte-toi avant d’enregistrer.');
    if (!connected) {
      writeError = offlineMessage;
      showState();
      throw new Error(writeError);
    }
    const uid = auth.currentUser.uid;
    pending++;
    if (pending === 1) window.addEventListener('beforeunload', beforeUnload);
    writeError = '';
    showState();
    try {
      await database.update(database.ref(db), changes);
    } catch (error) {
      if (auth.currentUser?.uid === uid) writeError = 'Firebase n’a pas confirmé l’enregistrement. Vérifie ta connexion et tes droits.';
      throw error;
    } finally {
      pending--;
      if (!pending) window.removeEventListener('beforeunload', beforeUnload);
      showState();
    }
  }

  return {
    db, auth, ref, memoryOnly: false, storageIssue: '',
    update: async (target, changes) => commit(targetedPatch(target.path, changes)),
    set: async (target, value) => commit(targetedPatch('', { [target.path]: value })),
    remove: async target => commit(targetedPatch('', { [target.path]: null })),
    push: async (target, value) => {
      if (!target.path) throw new Error('Choisis une rubrique.');
      // push() sans valeur réserve uniquement un identifiant côté client.
      const id = database.push(database.ref(db, target.path)).key;
      await commit(targetedPatch(target.path, { [id]: value }));
      return ref(db, target.path + '/' + id);
    },
    onValue(target, next, error) {
      if (!target.path || !auth.currentUser) throw new Error('Session ou rubrique inaccessible.');
      const uid = auth.currentUser.uid;
      const sameSession = () => active() && auth.currentUser?.uid === uid;
      const stop = database.onValue(database.ref(db, target.path), snapshot => {
        if (sameSession()) next(snapshot);
      }, reason => {
        if (!sameSession()) return;
        onStatus('Lecture Firebase impossible pour « ' + target.path + ' ». Vérifie les droits du compte.', true);
        error?.(reason);
      });
      subscriptions.add(stop);
      return () => { if (subscriptions.delete(stop)) stop(); };
    },
    onAuthStateChanged(_auth, next) {
      let previousUid = null;
      const stop = authentication.onAuthStateChanged(auth, user => {
        if (!active()) return;
        const uid = user?.uid || null;
        if (previousUid && uid && previousUid !== uid) next(null);
        if (uid !== previousUid) writeError = '';
        previousUid = uid;
        next(user);
        showState();
      });
      subscriptions.add(stop);
      return () => { if (subscriptions.delete(stop)) stop(); };
    },
    signInWithEmailAndPassword: authentication.signInWithEmailAndPassword,
    async signOut() {
      if (pending) {
        const message = 'Un enregistrement est en cours. Attends sa confirmation avant de quitter le compte.';
        onStatus(message, true);
        throw new Error(message);
      }
      return authentication.signOut(auth);
    },
    dispose() {
      closed = true;
      stopConnection();
      subscriptions.forEach(stop => stop());
      subscriptions.clear();
      if (!pending) window.removeEventListener('beforeunload', beforeUnload);
    }
  };
}

export async function createAccountsStore({ local = false, isCurrent = () => true, onStatus = () => {} } = {}) {
  return local ? localStore(isCurrent, onStatus) : cloudStore(isCurrent, onStatus);
}
