/*
 * Photo storage for Soapmaker.
 *
 * Photos live in the browser's IndexedDB (much roomier than localStorage), each linked to a
 * recipe by its photoKey. Images are resized on the way in so they stay small:
 *   full  – longest side 1600 px, JPEG
 *   thumb – longest side 480 px, JPEG
 *
 * Record: { id, key, full: Blob, thumb: Blob, caption, stage, print, takenAt, addedAt, w, h, bytes }
 */
(function (root) {
  "use strict";
  const DB_NAME = "soapmaker", STORE = "photos", VERSION = 1;
  const FULL_MAX = 1600, THUMB_MAX = 480;
  let dbPromise = null;

  const available = typeof indexedDB !== "undefined";

  function open() {
    if (!available) return Promise.reject(new Error("Photo storage isn't available in this browser."));
    if (!dbPromise) {
      dbPromise = new Promise((resolve, reject) => {
        const req = indexedDB.open(DB_NAME, VERSION);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(STORE)) {
            const os = db.createObjectStore(STORE, { keyPath: "id" });
            os.createIndex("key", "key", { unique: false });
          }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => { dbPromise = null; reject(req.error); };
        req.onblocked = () => reject(new Error("Photo storage is busy in another tab. Close other Soapmaker tabs and try again."));
      });
    }
    return dbPromise;
  }

  function tx(mode, fn) {
    return open().then(db => new Promise((resolve, reject) => {
      const t = db.transaction(STORE, mode);
      const os = t.objectStore(STORE);
      let result;
      Promise.resolve(fn(os, r => { result = r; })).catch(reject);
      t.oncomplete = () => resolve(result);
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error || new Error("Storage error (the browser may be out of space)."));
    }));
  }

  const reqP = req => new Promise((res, rej) => { req.onsuccess = () => res(req.result); req.onerror = () => rej(req.error); });

  function list(key) {
    return tx("readonly", (os, done) => reqP(os.index("key").getAll(key)).then(rows => {
      rows.sort((a, b) => (a.takenAt || 0) - (b.takenAt || 0) || (a.addedAt || 0) - (b.addedAt || 0));
      done(rows);
    }));
  }
  function all() { return tx("readonly", (os, done) => reqP(os.getAll()).then(done)); }
  function counts() {
    return all().then(rows => {
      const m = {};
      for (const r of rows) {
        const c = m[r.key] || (m[r.key] = { n: 0, first: null });
        c.n++;
        if (!c.first || (r.takenAt || 0) < (c.first.takenAt || 0)) c.first = r;
      }
      return m;
    });
  }
  function put(rec) { return tx("readwrite", os => reqP(os.put(rec))); }
  function update(id, fields) {
    return tx("readwrite", os => reqP(os.get(id)).then(rec => { if (rec) return reqP(os.put(Object.assign(rec, fields))); }));
  }
  function remove(id) { return tx("readwrite", os => reqP(os.delete(id))); }
  function removeKey(key) {
    return tx("readwrite", os => reqP(os.index("key").getAllKeys(key)).then(ids => Promise.all(ids.map(id => reqP(os.delete(id))))));
  }
  // Copy every photo of one recipe to another key (used when duplicating a recipe).
  function copyKey(fromKey, toKey) {
    return list(fromKey).then(rows => Promise.all(rows.map(r => put(Object.assign({}, r, { id: newId(), key: toKey })))));
  }

  function newId() { return "ph-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 8); }

  function loadImage(file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => resolve({ img, url });
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error(`“${file.name}” couldn't be read as an image. iPhone HEIC photos open in Safari; in other browsers, pick a JPEG or PNG.`)); };
      img.src = url;
    });
  }

  function scaleTo(img, max, quality) {
    const w0 = img.naturalWidth, h0 = img.naturalHeight;
    const s = Math.min(1, max / Math.max(w0, h0));
    const w = Math.max(1, Math.round(w0 * s)), h = Math.max(1, Math.round(h0 * s));
    const canvas = document.createElement("canvas");
    canvas.width = w; canvas.height = h;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, w, h); // flatten transparent PNGs onto white for JPEG
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(img, 0, 0, w, h);
    return new Promise((resolve, reject) => canvas.toBlob(b => b ? resolve({ blob: b, w, h }) : reject(new Error("Couldn't process that image.")), "image/jpeg", quality));
  }

  // Resize a picked file and store it under the recipe's photoKey.
  async function addFile(key, file) {
    const { img, url } = await loadImage(file);
    try {
      const full = await scaleTo(img, FULL_MAX, 0.85);
      const thumb = await scaleTo(img, THUMB_MAX, 0.8);
      const rec = {
        id: newId(), key, full: full.blob, thumb: thumb.blob, caption: "", stage: "",
        takenAt: file.lastModified || Date.now(), addedAt: Date.now(), w: full.w, h: full.h, bytes: full.blob.size + thumb.blob.size
      };
      await put(rec);
      return rec;
    } finally { URL.revokeObjectURL(url); }
  }

  // Ask the browser not to clear our storage when space is low (granted silently by some browsers).
  function persist() {
    try { if (navigator.storage && navigator.storage.persist) return navigator.storage.persist(); } catch (e) { /* ignore */ }
    return Promise.resolve(false);
  }

  // Backups: blobs <-> data URLs
  const blobToDataURL = blob => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => rej(r.error); r.readAsDataURL(blob); });
  const dataURLToBlob = url => fetch(url).then(r => r.blob());

  async function exportKeys(keys) {
    const rows = await all();
    const want = keys ? new Set(keys) : null;
    const out = [];
    for (const r of rows) {
      if (want && !want.has(r.key)) continue;
      out.push({ id: r.id, key: r.key, caption: r.caption, stage: r.stage, print: r.print, takenAt: r.takenAt, addedAt: r.addedAt, w: r.w, h: r.h,
        full: await blobToDataURL(r.full), thumb: await blobToDataURL(r.thumb) });
    }
    return out;
  }
  async function importAll(items) {
    let n = 0;
    for (const p of items || []) {
      if (!p || !p.id || !p.key || !p.full) continue;
      const full = await dataURLToBlob(p.full);
      const thumb = p.thumb ? await dataURLToBlob(p.thumb) : full;
      await put({ id: p.id, key: p.key, full, thumb, caption: p.caption || "", stage: p.stage || "", print: p.print, takenAt: p.takenAt || Date.now(),
        addedAt: p.addedAt || Date.now(), w: p.w, h: p.h, bytes: full.size + thumb.size });
      n++;
    }
    return n;
  }

  root.SoapPhotos = { available, list, all, counts, update, remove, removeKey, copyKey, addFile, persist, exportKeys, importAll, newKey: () => "pk-" + newId().slice(3) };
})(window);
