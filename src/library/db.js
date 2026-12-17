// WavePlay — IndexedDB wrapper with an in-memory fallback when storage is blocked.

const DB_NAME = "waveplay";
const DB_VERSION = 1;
export const STORES = ["tracks", "playlists", "history", "positions", "urls", "meta"];

let dbPromise = null;
let memoryMode = false;
const memory = new Map();

function openDb() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") { reject(new Error("IndexedDB unavailable")); return; }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains("tracks")) {
        const s = db.createObjectStore("tracks", { keyPath: "id" });
        s.createIndex("addedAt", "addedAt");
        s.createIndex("title", "title");
      }
      if (!db.objectStoreNames.contains("playlists")) db.createObjectStore("playlists", { keyPath: "id" });
      if (!db.objectStoreNames.contains("history")) {
        const h = db.createObjectStore("history", { keyPath: "id" });
        h.createIndex("at", "at");
      }
      if (!db.objectStoreNames.contains("positions")) db.createObjectStore("positions", { keyPath: "key" });
      if (!db.objectStoreNames.contains("urls")) {
        const u = db.createObjectStore("urls", { keyPath: "url" });
        u.createIndex("at", "at");
      }
      if (!db.objectStoreNames.contains("meta")) db.createObjectStore("meta", { keyPath: "key" });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error("IndexedDB open failed"));
    req.onblocked = () => reject(new Error("IndexedDB blocked"));
  }).catch((err) => {
    memoryMode = true;
    console.warn("[WavePlay] falling back to memory storage:", err.message);
    return null;
  });
  return dbPromise;
}

export const isMemoryMode = () => memoryMode;

function tx(store, mode) {
  return openDb().then((db) => (db ? db.transaction(store, mode).objectStore(store) : null));
}

function wrap(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

const memStore = (name) => {
  if (!memory.has(name)) memory.set(name, new Map());
  return memory.get(name);
};

export async function put(store, value, keyPath = "id") {
  if (memoryMode) { memStore(store).set(value[keyPath], value); return value; }
  try {
    const os = await tx(store, "readwrite");
    if (!os) { memStore(store).set(value[keyPath], value); return value; }
    await wrap(os.put(value));
    return value;
  } catch (err) {
    if (err && /quota/i.test(err.name + err.message)) throw new Error("QUOTA");
    throw err;
  }
}

export async function get(store, key) {
  if (memoryMode) return memStore(store).get(key) || null;
  const os = await tx(store, "readonly");
  if (!os) return memStore(store).get(key) || null;
  return (await wrap(os.get(key))) || null;
}

export async function del(store, key) {
  if (memoryMode) { memStore(store).delete(key); return; }
  const os = await tx(store, "readwrite");
  if (!os) { memStore(store).delete(key); return; }
  await wrap(os.delete(key));
}

export async function getAll(store) {
  if (memoryMode) return Array.from(memStore(store).values());
  const os = await tx(store, "readonly");
  if (!os) return Array.from(memStore(store).values());
  return (await wrap(os.getAll())) || [];
}

export async function clear(store) {
  if (memoryMode) { memStore(store).clear(); return; }
  const os = await tx(store, "readwrite");
  if (!os) { memStore(store).clear(); return; }
  await wrap(os.clear());
}

export async function count(store) {
  if (memoryMode) return memStore(store).size;
  const os = await tx(store, "readonly");
  if (!os) return memStore(store).size;
  return (await wrap(os.count())) || 0;
}

export async function setMeta(key, value) { return put("meta", { key, value }, "key"); }
export async function getMeta(key, fallback = null) {
  const row = await get("meta", key);
  return row ? row.value : fallback;
}

export async function storageEstimate() {
  try {
    if (navigator.storage && navigator.storage.estimate) {
      const est = await navigator.storage.estimate();
      return { usage: est.usage || 0, quota: est.quota || 0 };
    }
  } catch { /* ignore */ }
  return { usage: 0, quota: 0 };
}

export async function requestPersistence() {
  try {
    if (navigator.storage && navigator.storage.persist) return await navigator.storage.persist();
  } catch { /* ignore */ }
  return false;
}

export async function deleteDatabase() {
  try {
    if (dbPromise) {
      const db = await dbPromise;
      if (db) db.close();
    }
    dbPromise = null;
    await new Promise((resolve) => {
      const req = indexedDB.deleteDatabase(DB_NAME);
      req.onsuccess = req.onerror = req.onblocked = () => resolve();
    });
  } catch { /* ignore */ }
  memory.clear();
}
