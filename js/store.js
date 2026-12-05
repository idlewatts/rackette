// Browser storage (IndexedDB, falling back to memory) and share-link encoding.
const mem = { builds: new Map(), images: new Map(), meta: new Map(), models: new Map() };
let dbp = null, ok = true;

function open() {
  if (dbp) return dbp;
  dbp = new Promise((res, rej) => {
    try {
      const r = indexedDB.open('minilab', 2); // storage name from before the rename: kept so saved racks stay
      r.onupgradeneeded = () => {
        const d = r.result, has = n => d.objectStoreNames.contains(n);
        if (!has('builds')) d.createObjectStore('builds', { keyPath: 'id' });
        for (const n of ['images', 'meta', 'models']) if (!has(n)) d.createObjectStore(n);
      };
      r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
    } catch (e) { rej(e); }
  }).catch(() => { ok = false; return null; });
  return dbp;
}
async function run(store, mode, fn) {
  const d = await open();
  if (!d) { const r = fn(null, mem[store]); return r && typeof r === 'object' && 'result' in r ? structuredClone(r.result) : undefined; }
  return new Promise((res, rej) => {
    const t = d.transaction(store, mode), req = fn(t.objectStore(store));
    t.oncomplete = () => res(req && 'result' in req ? req.result : undefined);
    t.onerror = () => rej(t.error);
  });
}

export const persistent = () => ok;
export const listBuilds = () => run('builds', 'readonly', (s, m) => (s ? s.getAll() : { result: [...m.values()] }));
export const putBuild = b => run('builds', 'readwrite', (s, m) => (s ? s.put(structuredClone(b)) : m.set(b.id, structuredClone(b))));
export const delBuild = id => run('builds', 'readwrite', (s, m) => (s ? s.delete(id) : m.delete(id)));
export const getImage = id => run('images', 'readonly', (s, m) => (s ? s.get(id) : { result: m.get(id) }));
export const putImage = (id, data) => run('images', 'readwrite', (s, m) => (s ? s.put(data, id) : m.set(id, data)));
export const delImage = id => run('images', 'readwrite', (s, m) => (s ? s.delete(id) : m.delete(id)));
export const imageKeys = () => run('images', 'readonly', (s, m) => (s ? s.getAllKeys() : { result: [...m.keys()] }));
export const getModel = id => run('models', 'readonly', (s, m) => (s ? s.get(id) : { result: m.get(id) }));
export const putModel = (id, data) => run('models', 'readwrite', (s, m) => (s ? s.put(data, id) : m.set(id, data)));
export const delModel = id => run('models', 'readwrite', (s, m) => (s ? s.delete(id) : m.delete(id)));
export const modelKeys = () => run('models', 'readonly', (s, m) => (s ? s.getAllKeys() : { result: [...m.keys()] }));
export const getMeta = k => run('meta', 'readonly', (s, m) => (s ? s.get(k) : { result: m.get(k) }));
export const setMeta = (k, v) => run('meta', 'readwrite', (s, m) => (s ? s.put(v, k) : m.set(k, v)));

const b64 = u8 => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode(...u8.subarray(i, i + 0x8000)); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
const unb64 = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));

export async function encode(obj) {
  const bytes = new TextEncoder().encode(JSON.stringify(obj));
  const out = await new Response(new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer();
  return b64(new Uint8Array(out));
}
export async function decode(s) {
  const out = await new Response(new Blob([unb64(s)]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text();
  return JSON.parse(out);
}

// Shrink a photo to at most 1280 px and re-encode it so builds stay light.
export async function readPhoto(file) {
  const bmp = await createImageBitmap(file);
  const s = Math.min(1, 1280 / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas'); c.width = Math.round(bmp.width * s); c.height = Math.round(bmp.height * s);
  const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close?.();
  return c.toDataURL('image/jpeg', 0.86);
}
