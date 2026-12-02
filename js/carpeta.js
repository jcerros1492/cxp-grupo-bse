// 1.39.0: carpeta de la computadora donde se guardan solos los archivos para el sistema contable.
// Usa el acceso a carpetas de Chrome/Edge en computadora (File System Access API). La carpeta elegida
// se recuerda en este navegador (IndexedDB); otros dispositivos siguen descargando como siempre.

const BD = 'cxp-carpeta', ALMACEN = 'h', CLAVE = 'contable';

export const soportado = () => typeof window !== 'undefined' && 'showDirectoryPicker' in window && !/iPhone|iPad|Android/i.test(navigator.userAgent);

function bd() {
  return new Promise((ok, mal) => {
    const r = indexedDB.open(BD, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(ALMACEN);
    r.onsuccess = () => ok(r.result);
    r.onerror = () => mal(r.error);
  });
}
async function leer() {
  try {
    const db = await bd();
    return await new Promise((ok) => { const q = db.transaction(ALMACEN).objectStore(ALMACEN).get(CLAVE); q.onsuccess = () => ok(q.result || null); q.onerror = () => ok(null); });
  } catch { return null; }
}
async function escribir(v) {
  const db = await bd();
  await new Promise((ok, mal) => { const t = db.transaction(ALMACEN, 'readwrite'); v == null ? t.objectStore(ALMACEN).delete(CLAVE) : t.objectStore(ALMACEN).put(v, CLAVE); t.oncomplete = ok; t.onerror = () => mal(t.error); });
}

let cache; // { handle, subcarpetas }
export async function carpeta() {
  if (cache === undefined) cache = await leer();
  return cache;
}
export async function elegir() {
  const handle = await window.showDirectoryPicker({ id: 'cxp-contable', mode: 'readwrite', startIn: 'documents' });
  // Pedir el permiso de edición de una vez (Chrome muestra «¿Permitir editar…?»).
  try { if ((await handle.queryPermission({ mode: 'readwrite' })) !== 'granted') await handle.requestPermission({ mode: 'readwrite' }); } catch { /* se pide al guardar */ }
  const actual = await carpeta();
  cache = { handle, subcarpetas: actual ? actual.subcarpetas !== false : true };
  await escribir(cache);
  return cache;
}
export async function quitar() { cache = null; await escribir(null); }
export async function ponerSubcarpetas(si) {
  const c = await carpeta();
  if (!c) return;
  cache = { ...c, subcarpetas: !!si };
  await escribir(cache);
}

/** 'granted' | 'prompt' | 'denied'. Con pedir=true (requiere un clic del usuario) muestra el aviso de Chrome. */
export async function permiso(pedir = false) {
  const c = await carpeta();
  if (!c?.handle) return 'denied';
  const op = { mode: 'readwrite' };
  try {
    let p = await c.handle.queryPermission(op);
    if (p !== 'granted' && pedir) p = await c.handle.requestPermission(op);
    return p;
  } catch { return 'denied'; }
}

async function existe(dir, nombre) {
  try { await dir.getFileHandle(nombre); return true; } catch { return false; }
}

/**
 * Guarda los archivos en la carpeta (y en subcarpetas si así está configurado).
 * archivos: [{ nombre, sub: ['Nosavar', '2026-12'], blob }]. Nunca tapa un archivo que ya existe: agrega (2), (3)…
 * Devuelve [{ ruta }].
 */
export async function guardar(archivos) {
  const c = await carpeta();
  if (!c?.handle) throw new Error('No hay carpeta elegida');
  const hechos = [];
  for (const a of archivos) {
    let dir = c.handle;
    const sub = c.subcarpetas !== false ? (a.sub || []) : [];
    for (const s of sub) dir = await dir.getDirectoryHandle(s, { create: true });
    let nombre = a.nombre;
    const punto = nombre.lastIndexOf('.'), base = punto > 0 ? nombre.slice(0, punto) : nombre, ext = punto > 0 ? nombre.slice(punto) : '';
    for (let n = 2; await existe(dir, nombre); n++) nombre = `${base} (${n})${ext}`;
    const fh = await dir.getFileHandle(nombre, { create: true });
    const w = await fh.createWritable();
    await w.write(a.blob);
    await w.close();
    hechos.push({ ruta: [c.handle.name, ...sub, nombre].join('\\') });
  }
  return hechos;
}
