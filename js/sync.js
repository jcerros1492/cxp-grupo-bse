// Sincronización con Google Sheets y funcionamiento sin internet.
//
// - Lo último recibido de la hoja se guarda en el navegador (IndexedDB).
// - Cada cambio se aplica de inmediato en pantalla y queda en una cola de pendientes.
// - Cuando hay internet, la cola se envía al servicio de Google, que la valida y
//   devuelve lo que cambiaron los demás. Si no hay internet, se reintenta luego.

import { API_URL, URLS_ANTERIORES, SEGUNDOS_SINCRONIZAR } from './config.js';

const L = window.Logica;

// ---------------------------------------------------------------- IndexedDB mínimo

function abrirDB() {
  return new Promise((ok, mal) => {
    const req = indexedDB.open('cuentas-por-pagar', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('kv');
    req.onsuccess = () => ok(req.result);
    req.onerror = () => mal(req.error);
  });
}
async function idb(modo, fn) {
  const db = await abrirDB();
  return new Promise((ok, mal) => {
    const tx = db.transaction('kv', modo);
    const r = fn(tx.objectStore('kv'));
    tx.oncomplete = () => ok(r?.result);
    tx.onerror = () => mal(tx.error);
  });
}
const idbGet = (k) => idb('readonly', (s) => s.get(k));
const idbSet = (k, v) => idb('readwrite', (s) => s.put(v, k));
const idbDel = (k) => idb('readwrite', (s) => s.delete(k));

// ---------------------------------------------------------------- Estado

export const estado = {
  sesion: null,        // { token, usuario, nombre, rol, url, debeCambiar }
  servidor: L.vacio(), // copia de lo que hay en la hoja
  pendientes: [],      // cambios hechos aquí que aún no llegan a la hoja
  desde: 0,
  epoca: '',
  hoja: '',
  ultimoSync: null,
  red: navigator.onLine ? 'ok' : 'offline', // ok | sync | offline | error
  error: '',
  ocupado: false,     // 1.33.1: la hoja está ocupada y se está reintentando
  cargado: false,
};

let vista = null;
const oyentes = new Set();
const avisadores = new Set();
export const suscribir = (fn) => oyentes.add(fn);
export const alAvisar = (fn) => avisadores.add(fn);
const notificar = () => oyentes.forEach((fn) => fn());
const avisar = (msg, tipo) => avisadores.forEach((fn) => fn(msg, tipo));

/** Datos que se muestran: lo de la hoja más los cambios pendientes de enviar. */
export function datos() {
  if (!vista) recomputar();
  return vista;
}

function recomputar() {
  const d = JSON.parse(JSON.stringify(estado.servidor));
  L.prepararIndices(d);
  const ctx = { usuario: estado.sesion, ahora: Date.now() };
  for (const op of estado.pendientes) L.aplicarOp(d, op, ctx);
  // 1.30.0: facturas anuladas (anotación doc:anulada:<id>) se sacan de la vista: no cuentan en ningún lado.
  const anuladas = {};
  for (const k of Object.keys(d.config || {})) {
    if (!k.startsWith('doc:anulada:')) continue;
    const id = k.slice(12);
    let v = null;
    try { v = JSON.parse(d.config[k].valor || 'null'); } catch { v = null; }
    if (v && d.facturas[id]) { anuladas[id] = { ...d.facturas[id], anulada: v }; delete d.facturas[id]; }
  }
  Object.defineProperty(d, 'anuladas', { value: anuladas, enumerable: false, configurable: true, writable: true });
  vista = d;
}

// Cada pestaña o ventana recuerda su propio usuario (sessionStorage no se comparte entre pestañas).
// Antes, al recargarse una pestaña tomaba el último usuario que había entrado en cualquier otra.
const CLAVE_PESTANA = 'cxp-usuario-pestana';
function recordarPestana() {
  try { sessionStorage.setItem(CLAVE_PESTANA, estado.sesion?.usuario || ''); } catch { /* sin almacenamiento */ }
}

let tGuardar;
function guardarLocal() {
  recordarPestana();
  clearTimeout(tGuardar);
  tGuardar = setTimeout(() => {
    const { sesion, servidor, pendientes, desde, epoca, hoja, ultimoSync } = estado;
    idbSet('estado', { sesion, servidor, pendientes, desde, epoca, hoja, ultimoSync }).catch((e) => console.error(e));
  }, 200);
}

export async function iniciar() {
  try {
    const g = await idbGet('estado');
    if (g) Object.assign(estado, g);
    let propio = null;
    try { propio = sessionStorage.getItem(CLAVE_PESTANA); } catch { /* sin almacenamiento */ }
    if (propio === null) {
      // 1.29.0: ventana o pestaña nueva (o la aplicación del celular recién abierta): siempre se elige usuario
      // y se escribe el PIN. Los datos guardados y los accesos de cada persona se conservan.
      estado.sesion = null;
    } else if (propio !== (estado.sesion?.usuario || '')) {
      const s = propio ? sesionesGuardadas()[propio] : null;
      estado.sesion = s && !s.debeCambiar ? { ...s } : null; // sin sesión guardada: vuelve a la pantalla de usuarios
    }
    recordarPestana();
    setTimeout(limpiarCopias, 15000);
  } catch (e) {
    console.error('No se pudo leer la copia local', e);
  }
  estado.cargado = true;
  recomputar();
  notificar();
  window.addEventListener('online', () => { estado.red = 'ok'; notificar(); sincronizar(); });
  window.addEventListener('offline', () => { estado.red = 'offline'; notificar(); });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') sincronizar(); });
  setInterval(() => { if (document.visibilityState === 'visible') sincronizar(); }, SEGUNDOS_SINCRONIZAR * 1000);
  if (estado.sesion) sincronizar(); else refrescarInicio();
}

// ---------------------------------------------------------------- Cambios

const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
export const nuevoId = uid;

/**
 * Aplica un cambio aquí mismo y lo deja en cola para enviarlo a la hoja.
 * Devuelve { error } si no es válido, o { avisos } si se aplicó.
 */
export function ejecutar(op) {
  op.opId = uid();
  op.hechoPor = estado.sesion?.usuario || '';
  const r = L.aplicarOp(datos(), op, { usuario: estado.sesion, ahora: Date.now() });
  if (!r.ok) return { error: r.error };
  estado.pendientes.push(op);
  guardarLocal();
  notificar();
  // 1.42.0: si en ese momento solo se estaba preguntando «¿hay algo nuevo?», se suelta esa consulta y sale primero el cambio.
  if (consulta) { consulta.soltada = true; consulta.abort(); }
  programarSync(400);
  return { avisos: r.avisos || [] };
}

let consulta = null; // consulta automática en camino (sin cambios por guardar)
let tSync;
function programarSync(ms) {
  clearTimeout(tSync);
  tSync = setTimeout(sincronizar, ms);
}

// ---------------------------------------------------------------- Servicio de Google

// Conexión de esta computadora: dirección del servicio y su contraseña.
// Se guarda solo en este navegador; no está en el código publicado en GitHub.
const CLAVE_CONEXION = 'cxp-conexion';

export function conexion() {
  try {
    const c = JSON.parse(localStorage.getItem(CLAVE_CONEXION) || 'null');
    if (c?.url && c?.clave && URLS_ANTERIORES.includes(String(c.url).trim())) {
      c.url = API_URL; // el servicio se mudó: se usa la dirección nueva con la misma contraseña
      try { localStorage.setItem(CLAVE_CONEXION, JSON.stringify(c)); } catch { /* */ }
    }
    if (c?.url && c?.clave) return c;
  } catch { /* sin almacenamiento */ }
  return null;
}

/** Prueba la dirección y la contraseña del servicio; si funcionan, las guarda en esta computadora. */
export async function configurarConexion(url, clave) {
  const c = { url: String(url || API_URL).trim(), clave: String(clave || '').trim() };
  if (!/^(https:\/\/script\.google(usercontent)?\.com\/|http:\/\/localhost[:/])/.test(c.url)) throw new Error('La dirección debe ser la del servicio de Google (https://script.google.com/macros/s/…/exec)');
  if (!c.clave) throw new Error('Falta la contraseña del servicio');
  const r = await api({ accion: 'ping' }, c);
  if (!r.ok) throw new Error(r.error || 'No se pudo conectar');
  const anterior = conexion();
  c.modoPruebas = !!r.modoPruebas;
  // Los scripts más nuevos responden con estos datos; el script 1.4 solo con { ok }.
  c.pinNativo = 'modoPruebas' in r;
  c.gestionUsuarios = Array.isArray(r.usuarios);
  localStorage.setItem(CLAVE_CONEXION, JSON.stringify(c));
  guardarUsuarios(r.usuarios);
  if (anterior && anterior.url !== c.url) await borrarTodo();
  notificar();
}

// ---------------------------------------------------------------- Usuarios conocidos

const CLAVE_USUARIOS = 'cxp-usuarios';

function guardarUsuarios(lista) {
  if (!Array.isArray(lista)) return;
  try { localStorage.setItem(CLAVE_USUARIOS, JSON.stringify(lista)); } catch { /* sin almacenamiento */ }
}

/** Personas registradas en la hoja (la última lista recibida en este dispositivo). */
export function usuariosConocidos() {
  try { return JSON.parse(localStorage.getItem(CLAVE_USUARIOS) || 'null'); } catch { return null; }
}

export const modoPruebasServidor = () => !!conexion()?.modoPruebas;
export const gestionUsuarios = () => !!conexion()?.gestionUsuarios;

/**
 * El script 1.4 pide contraseñas de al menos 8 caracteres. Para usar un PIN de 4 números
 * sin cambiar el script, el PIN se envía con un formato fijo más largo.
 */
function claveDesdePin(pin) {
  const x = String(pin || '');
  if (conexion()?.pinNativo || !/^\d{4}$/.test(x)) return x;
  return 'pin:' + x + ':cxp-bse';
}

// ---------------------------------------------------------------- Entrada directa (sin PIN)
//
// Cada persona entra tocando su nombre. Con el script 1.4, que exige contraseña, la
// aplicación usa una clave interna por usuario: la primera vez entra con la clave
// temporal «acceso» (escrita en la hoja) y la reemplaza sola por la interna.

export const CLAVE_INICIAL = 'acceso';
const claveInterna = (usuario) => 'cxp:' + usuario + ':acceso-directo';

/** Entra como `usuario`: usa la sesión guardada en este dispositivo o inicia una nueva. */
export async function entrarDirecto(usuario) {
  if (entrarGuardado(usuario)) return;
  if (!navigator.onLine) throw new Error('La primera vez que una persona entra en este dispositivo se necesita internet');
  const intentos = [claveInterna(usuario), CLAVE_INICIAL];
  let r;
  for (const c of intentos) {
    r = await api({ accion: 'login', usuario, contrasena: c, equipo: nombreEquipo() });
    if (r.ok || /desactivado/i.test(r.error || '')) break;
  }
  if (!r.ok) {
    throw new Error(/desactivado/i.test(r.error || '') ? r.error
      : `No se pudo entrar como ${usuario}. En la hoja de Google, pestaña Usuarios, escriba «${CLAVE_INICIAL}» en la columna contrasenaTemporal de esa persona.`);
  }
  estado.sesion = { token: r.token, ...r.usuario };
  estado.hoja = r.hoja || estado.hoja;
  if (r.usuario.debeCambiar) {
    const c = await api({ accion: 'cambiarContrasena', token: r.token, actual: CLAVE_INICIAL, nueva: claveInterna(usuario) });
    if (!c.ok) throw new Error(c.error || 'No se pudo preparar el acceso');
    estado.sesion.debeCambiar = false;
  }
  guardarSesionUsuario(estado.sesion);
  guardarLocal();
  notificar();
  await sincronizar();
}

// ---------------------------------------------------------------- Sesiones guardadas en este dispositivo

// 1.20.4: clave nueva. Las sesiones guardadas antes podían haber quedado trocadas entre usuarios;
// se descartan una vez (al tocar el nombre se entra de nuevo solo, sin PIN).
const CLAVE_SESIONES = 'cxp-sesiones-2';
try { localStorage.removeItem('cxp-sesiones'); } catch { /* sin almacenamiento */ }
function sesionesGuardadas() {
  try {
    const g = JSON.parse(localStorage.getItem(CLAVE_SESIONES) || '{}');
    for (const k of Object.keys(g)) if (g[k]?.usuario !== k) delete g[k]; // nunca una sesión guardada bajo otro nombre
    return g;
  } catch { return {}; }
}
const token0 = (s) => s?.token || '';
function olvidarSesionToken(token) {
  if (!token) return;
  const g = sesionesGuardadas();
  for (const k of Object.keys(g)) if (g[k]?.token === token) delete g[k];
  try { localStorage.setItem(CLAVE_SESIONES, JSON.stringify(g)); } catch { /* sin almacenamiento */ }
}
function guardarSesionUsuario(s) {
  if (!s?.usuario) return;
  const g = sesionesGuardadas();
  g[s.usuario] = s;
  try { localStorage.setItem(CLAVE_SESIONES, JSON.stringify(g)); } catch { /* sin almacenamiento */ }
}
function olvidarSesionUsuario(usuario) {
  const g = sesionesGuardadas();
  delete g[usuario];
  try { localStorage.setItem(CLAVE_SESIONES, JSON.stringify(g)); } catch { /* sin almacenamiento */ }
}

/** Entrar tocando el nombre si esa persona ya entró antes en este dispositivo. */
export function entrarGuardado(usuario) {
  const s = sesionesGuardadas()[usuario];
  if (!s || s.debeCambiar) return false;
  // 1.25.2: ya no se bloquea la entrada. Cada cambio pendiente lleva quién lo hizo (hechoPor) y solo se
  // envía con la sesión de esa persona: los de otra persona esperan en este dispositivo hasta que ella entre.
  // Antes, con la sesión por pestaña, una pestaña nueva (sin sesión) con cambios pendientes no dejaba entrar a nadie.
  estado.sesion = { ...s };
  guardarLocal();
  notificar();
  sincronizar();
  return true;
}

/** Vuelve a la pantalla de usuarios sin borrar los datos de este dispositivo. */
export function cambiarUsuario() {
  // Los cambios pendientes no se pierden: se envían solos con el acceso de quien los hizo (1.25.3).
  estado.sesion = null;
  guardarLocal();
  notificar();
}

function actualizarModo(valor) {
  const c = conexion();
  if (!c || valor === undefined || !!valor === !!c.modoPruebas) return;
  c.modoPruebas = !!valor;
  localStorage.setItem(CLAVE_CONEXION, JSON.stringify(c));
}

/** Refresca la lista de personas y el modo de pruebas (para la pantalla de inicio). */
export async function refrescarInicio() {
  if (!conexion() || !navigator.onLine) return;
  try {
    const r = await api({ accion: 'ping' });
    if (r.ok) {
      const c = conexion();
      if (c) {
        Object.assign(c, { modoPruebas: !!r.modoPruebas, pinNativo: 'modoPruebas' in r, gestionUsuarios: Array.isArray(r.usuarios) });
        localStorage.setItem(CLAVE_CONEXION, JSON.stringify(c));
      }
      guardarUsuarios(r.usuarios);
      notificar();
    }
  } catch { /* sin conexión: se usa lo guardado */ }
}

/** Sube un comprobante (PDF o imagen) a la carpeta de Drive del servicio. Necesita internet. */
export async function subirArchivo({ nombre, tipo, base64 }) {
  if (!navigator.onLine) throw new Error('Para adjuntar comprobantes se necesita internet');
  const r = await api({ accion: 'subirArchivo', token: estado.sesion?.token, nombre, tipo, base64 });
  if (!r.ok) throw new Error(/desconocida/i.test(r.error || '') ? 'Falta agregar el bloque de adjuntos en Apps Script (versión 1.18)' : (r.error || 'No se pudo subir el archivo'));
  return r;
}

/** Trae un comprobante para verlo (no se guarda en el dispositivo). */
/** Facturas recibidas por correo (1.21): recibidasLista | recibidasSubir | recibidasCambiar. Necesita internet. */
export async function recibidas(accion, datos = {}) {
  if (!navigator.onLine) throw new Error('Para ver las facturas recibidas se necesita internet');
  const r = await api({ accion, token: estado.sesion?.token, ...datos });
  if (!r.ok) throw new Error(/desconocida/i.test(r.error || '') ? 'Falta instalar «Recibidas» en Apps Script (versión 1.21)' : (r.error || 'No se pudo completar'));
  return r;
}

// ---------------------------------------------------------------- Copia rápida de comprobantes (1.31.0)
// El original siempre queda en Google Drive. Cada dispositivo guarda una copia de los PDF que abrió, subió o
// precargó para mostrarlos al instante; se borra sola a los 30 días sin usarse (y como máximo 300 archivos).
const DIAS_COPIA = 30, MAX_COPIAS = 300, PREF_ARCH = 'arch:';
const enCamino = new Map();
const idbClaves = () => idb('readonly', (s) => s.getAllKeys());
export async function guardarArchivoLocal(id, a) {
  if (!id || !a?.base64) return;
  try { await idbSet(PREF_ARCH + id, { nombre: a.nombre, tipo: a.tipo, base64: a.base64, t: Date.now() }); } catch { /* sin espacio: se trae de Google */ }
}
async function copiaLocal(id) {
  try {
    const c = await idbGet(PREF_ARCH + id);
    if (!c?.base64) return null;
    if (Date.now() - (c.t || 0) > 864e5) idbSet(PREF_ARCH + id, { ...c, t: Date.now() }).catch(() => {});
    return c;
  } catch { return null; }
}
export const tieneCopia = async (id) => !!(await copiaLocal(id));
export async function limpiarCopias() {
  try {
    const claves = (await idbClaves()).filter((k) => String(k).startsWith(PREF_ARCH));
    const datos = [];
    for (const k of claves) { const c = await idbGet(k); datos.push({ k, t: c?.t || 0 }); }
    datos.sort((a, b) => b.t - a.t);
    const limite = Date.now() - DIAS_COPIA * 864e5;
    for (const [i, x] of datos.entries()) if (x.t < limite || i >= MAX_COPIAS) await idbDel(x.k);
  } catch { /* nada */ }
}
export async function leerArchivo(id) {
  const c = await copiaLocal(id);
  if (c) return { ok: true, id, nombre: c.nombre, tipo: c.tipo, base64: c.base64, local: true };
  if (enCamino.has(id)) return enCamino.get(id);
  const p = (async () => {
    if (!navigator.onLine) throw new Error('Para ver comprobantes se necesita internet');
    const r = await api({ accion: 'leerArchivo', token: estado.sesion?.token, id });
    if (!r.ok) throw new Error(r.error || 'No se pudo abrir el comprobante');
    guardarArchivoLocal(id, r);
    return r;
  })();
  enCamino.set(id, p);
  try { return await p; } finally { enCamino.delete(id); }
}
/** Trae en segundo plano, de a uno, los comprobantes que todavía no están en el dispositivo. */
let precargando = false;
export async function precargarArchivos(ids) {
  if (precargando || !navigator.onLine || !estado.sesion?.token) return;
  precargando = true;
  try {
    for (const id of [...new Set(ids.filter(Boolean))]) {
      if (!navigator.onLine || !estado.sesion?.token) break;
      if (await copiaLocal(id)) continue;
      // 1.40.0: no competir con lo que se está guardando: espera (hasta 1 min) a que no haya cambios pendientes ni sincronización.
      for (let t = 0; (sincronizando || estado.pendientes.length) && t < 30; t++) await new Promise((r) => setTimeout(r, 2000));
      if (sincronizando || estado.pendientes.length) break;
      try { await leerArchivo(id); } catch { /* se intenta al abrirlo */ }
    }
  } finally { precargando = false; }
}

/** Administración de usuarios (solo administradores). */
export async function adminUsuarios(datos) {
  const r = await api({ accion: 'adminUsuarios', token: estado.sesion.token, ...datos });
  if (!r.ok) throw new Error(r.error || 'No se pudo completar');
  guardarUsuarios(r.usuarios);
  notificar();
  return r;
}

/** Confirma que quien quiere cambiar la conexión conoce la contraseña del servicio. */
export const verificarClaveServicio = (clave) => conexion()?.clave === String(clave || '').trim();

/** 1.33.1: la hoja estaba ocupada (otro proceso, casi siempre el lector de correos, tenía el bloqueo). */
const esOcupado = (t) => /bloqueo|lock timeout|lock wait|tiempo de espera para la solicitud/i.test(String(t || ''));
const MSG_OCUPADO = 'El servicio está ocupado (probablemente el lector de correos está subiendo facturas). No se perdió nada: se vuelve a intentar solo en un momento.';
const ESPERAS_OCUPADO = [5000, 15000];
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));

/** Llama al servicio; si la hoja está ocupada, espera y reintenta sola antes de dar error. */
async function api(payload, c = conexion(), ctrl, espera) {
  for (let intento = 0; ; intento++) {
    let r, err = null;
    try { r = await api1(payload, c, ctrl, espera); } catch (e) { err = e; }
    const ocupado = err ? esOcupado(err.message) : r && r.ok === false && esOcupado(r.error);
    if (!ocupado) { if (estado.ocupado) { estado.ocupado = false; notificar(); } if (err) throw err; return r; }
    if (intento >= ESPERAS_OCUPADO.length) {
      estado.ocupado = false;
      notificar();
      if (err) throw new Error(MSG_OCUPADO);
      return { ...r, error: MSG_OCUPADO };
    }
    estado.ocupado = true;
    notificar();
    await dormir(ESPERAS_OCUPADO[intento]);
  }
}

async function api1(payload, c, ctrl = new AbortController(), espera = 120000) {
  if (!c) throw new Error('Esta computadora no tiene configurada la conexión con Google Sheets');
  payload = { ...payload, servicio: c.clave };
  const url = c.url;
  const t = setTimeout(() => ctrl.abort(), espera);
  try {
    // Sin encabezados personalizados: así el navegador no hace una consulta previa (CORS).
    const resp = await fetch(url, { method: 'POST', body: JSON.stringify(payload), signal: ctrl.signal, redirect: 'follow' });
    if (!resp.ok) throw pasajero('El servicio respondió ' + resp.status);
    const texto = await resp.text();
    let r;
    try { r = JSON.parse(texto); } catch { throw pasajero('Google no respondió bien'); }
    // Si cambiaron la contraseña del servicio, esta computadora debe configurarse de nuevo.
    const guardada = conexion();
    if (r.servicio === false && guardada && guardada.clave === c.clave) {
      localStorage.removeItem(CLAVE_CONEXION);
      notificar();
    }
    return r;
  } finally {
    clearTimeout(t);
  }
}

/**
 * 1.42.1: a veces Google deja pegada una consulta. En vez de esperarla 2 minutos se suelta y se vuelve a pedir;
 * cada intento seguido espera un poco más. Repetir un guardado no lo duplica: cada cambio lleva su código único (opId).
 */
const ESPERA_CONSULTA = [15000, 30000, 60000];
const ESPERA_GUARDAR = [45000, 60000, 90000];
const ESPERA_COMPLETA = [60000, 90000, 120000];
const FALLOS_AVISO = 3; // intentos seguidos sin respuesta antes de mostrar «No se pudo sincronizar»
let fallos = 0;
const esperaDe = (lista) => lista[Math.min(fallos, lista.length - 1)];
const pasajero = (msg) => Object.assign(new Error(msg), { pasajero: true });
/** Sin respuesta, conexión cortada o página de error de Google: vale la pena intentar de nuevo. */
const esPasajero = (e) => !!e && (e.pasajero || e.name === 'AbortError' || e.name === 'TypeError');

let sincronizando = false;

/**
 * 1.25.3: cambios pendientes de otra persona que quedaron en este dispositivo (por ejemplo, hechos sin señal):
 * se envían de una vez con la sesión guardada de esa persona, sin esperar a que vuelva a entrar.
 * Quedan registrados a nombre de quien los hizo.
 */
async function enviarAjenos() {
  const actual = estado.sesion?.usuario || '';
  const quienes = [...new Set(estado.pendientes.map((op) => op.hechoPor).filter((u) => u && u !== actual))];
  let algo = false;
  for (const u of quienes) {
    const s = sesionesGuardadas()[u];
    if (!s?.token || s.debeCambiar) continue;
    const ops = estado.pendientes.filter((op) => op.hechoPor === u).slice(0, 100);
    if (!ops.length) continue;
    try {
      // Solo se envían los cambios; lo nuevo de la hoja llega en la sincronización normal.
      const r = await api({ accion: 'sync', token: s.token, desde: Date.now() + 864e5, epoca: estado.epoca, ops }, undefined, undefined, ESPERA_GUARDAR[0]);
      if (!r.ok) { if (r.auth === false) olvidarSesionToken(s.token); continue; }
      const procesadas = new Set((r.resultados || []).map((x) => x.opId));
      for (const x of r.resultados || []) if (!x.ok) avisar(`No se guardó un cambio de ${s.nombre || u}: ${x.error}`, 'error');
      estado.pendientes = estado.pendientes.filter((op) => !procesadas.has(op.opId));
      algo = algo || procesadas.size > 0;
    } catch { /* sin conexión: se intenta en la próxima vuelta */ }
  }
  if (algo) { guardarLocal(); recomputar(); notificar(); }
  return algo;
}

/** Cambios de la persona que está usando la aplicación que todavía no llegan a Google. */
export const pendientesPropios = () => estado.pendientes.filter((op) => !op.hechoPor || op.hechoPor === estado.sesion?.usuario).length;

export async function sincronizar() {
  if (sincronizando) return;
  if (!estado.sesion || estado.sesion.debeCambiar) {
    // Pantalla de usuarios: igual se envían los cambios que quedaron pendientes en este dispositivo.
    if (navigator.onLine && estado.pendientes.length) { sincronizando = true; try { await enviarAjenos(); } finally { sincronizando = false; } }
    return;
  }
  if (!navigator.onLine) { estado.red = 'offline'; notificar(); return; }
  sincronizando = true;
  estado.red = 'sync';
  notificar();
  await enviarAjenos();
  // Solo los cambios de este usuario (si otra pestaña dejó cambios de otra persona, los envía esa persona).
  const enviadas = estado.pendientes.filter((op) => !op.hechoPor || op.hechoPor === estado.sesion.usuario).slice(0, 100);
  // La respuesta puede llegar cuando ya se cambió de usuario: solo se toma la sesión si sigue siendo la misma.
  const token = estado.sesion.token;
  const misma = () => !!estado.sesion && estado.sesion.token === token;
  const ctrl = new AbortController();
  if (!enviadas.length && estado.desde) consulta = ctrl;
  try {
    const r = await api({ accion: 'sync', token, desde: estado.desde, epoca: estado.epoca, ops: enviadas }, undefined, ctrl,
      esperaDe(!estado.desde ? ESPERA_COMPLETA : enviadas.length ? ESPERA_GUARDAR : ESPERA_CONSULTA));
    fallos = 0;
    if (ctrl.soltada) return; // llegó justo al soltarla: la respuesta se descarta y se pide de nuevo con el cambio
    if (!r.ok) {
      if (r.auth === false) {
        olvidarSesionToken(token);
        if (misma()) { await borrarTodo(); avisar(r.error, 'error'); }
        return;
      }
      if (r.debeCambiar) { if (misma()) { estado.sesion.debeCambiar = true; guardarLocal(); } return; }
      throw new Error(r.error || 'Error del servicio');
    }
    recibir(r, misma());
    estado.red = 'ok';
    estado.error = '';
    if (estado.pendientes.some((op) => !op.hechoPor || op.hechoPor === estado.sesion?.usuario)) programarSync(100);
  } catch (e) {
    if (ctrl.soltada) return;
    if (navigator.onLine && esPasajero(e) && ++fallos < FALLOS_AVISO) { programarSync(e.name === 'AbortError' ? 300 : 3000); return; } // otro intento sin molestar
    estado.red = navigator.onLine ? 'error' : 'offline';
    estado.error = e.name === 'AbortError' ? 'El servicio tardó demasiado en responder' : e.message;
    if (e.message === MSG_OCUPADO) programarSync(60000); // la hoja sigue ocupada: otro intento en un minuto
  } finally {
    sincronizando = false;
    if (consulta === ctrl) consulta = null;
    if (ctrl.soltada) programarSync(50);
    if (estado.sesion && !misma()) programarSync(100); // se cambió de usuario mientras tanto: sincronizar ya con el nuevo
    notificar();
  }
}

function recibir(r, mismaSesion = true) {
  const procesadas = new Set((r.resultados || []).map((x) => x.opId));
  const mensajes = [];
  for (const x of r.resultados || []) {
    if (!x.ok) {
      const pista = /tipo de movimiento inv/i.test(x.error || '') ? ' · Para guardar notas de crédito falta agregar una línea en Apps Script (versión 1.14).'
        : /desconocida: unirProveedores/i.test(x.error || '') ? ' · Para unir códigos de proveedor falta actualizar el bloque de adjuntos en Apps Script (versión 1.20).'
        : /anotación no permitida/i.test(x.error || '') ? ' · Falta actualizar el bloque de adjuntos en Apps Script.' : '';
      mensajes.push(['No se guardó un cambio: ' + x.error + pista, 'error']);
    }
    else if (x.avisos?.length) mensajes.push([x.avisos.join(' · '), 'aviso']);
  }
  estado.pendientes = estado.pendientes.filter((op) => !procesadas.has(op.opId));
  if (r.completo) estado.servidor = L.vacio();
  for (const t of L.TABLAS) {
    const clave = L.CLAVES[t];
    for (const e of r.delta?.[t] || []) estado.servidor[t][e[clave]] = e;
  }
  estado.desde = r.ahora;
  estado.epoca = r.epoca || '';
  estado.ultimoSync = Date.now();
  if (r.usuario && mismaSesion) {
    if (r.usuario.usuario === estado.sesion.usuario) Object.assign(estado.sesion, r.usuario);
    else {
      // La sesión guardada estaba trocada (el acceso era de otra persona): se olvida y se vuelve a elegir usuario.
      olvidarSesionToken(token0(estado.sesion));
      olvidarSesionUsuario(estado.sesion.usuario);
      estado.sesion = null;
      mensajes.push(['Se reinició el acceso de este usuario. Toque su nombre para entrar de nuevo.', 'aviso']);
    }
  }
  if (r.usuarios) guardarUsuarios(r.usuarios);
  actualizarModo(r.modoPruebas);
  // 1.42.0: sin novedades no hace falta recalcular todos los datos.
  if (r.completo || procesadas.size || L.TABLAS.some((t) => r.delta?.[t]?.length)) recomputar();
  guardarLocal();
  mensajes.forEach(([m, t]) => avisar(m, t));
}

// ---------------------------------------------------------------- Sesión

function nombreEquipo() {
  const ua = navigator.userAgent;
  const so = /Windows/.test(ua) ? 'Windows' : /Mac/.test(ua) ? 'Mac' : /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iPhone/iPad' : 'Otro';
  const nav = /Edg\//.test(ua) ? 'Edge' : /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : 'Navegador';
  return nav + ' en ' + so;
}

export async function iniciarSesion(usuario, contrasena) {
  // Se prueba el PIN (ya convertido) y, si no coincide, tal cual: así funciona también el PIN
  // temporal escrito en la hoja, aunque Google lo haya guardado sin el cero inicial.
  const raw = String(contrasena || '');
  const candidatos = [...new Set([claveDesdePin(raw), raw, /^\d+$/.test(raw) ? String(Number(raw)) : raw])];
  let r;
  for (const c of candidatos) {
    r = await api({ accion: 'login', usuario: usuario.trim(), contrasena: c, equipo: nombreEquipo() });
    if (r.ok || /desactivado|intentos/i.test(r.error || '')) break;
  }
  if (!r.ok) throw new Error(/incorrect/i.test(r.error || '') ? 'PIN incorrecto' : (r.error || 'No se pudo iniciar sesión'));
  if (estado.sesion?.usuario && estado.sesion.usuario !== r.usuario.usuario) estado.pendientes = [];
  estado.sesion = { token: r.token, ...r.usuario };
  estado.hoja = r.hoja || '';
  guardarSesionUsuario(estado.sesion);
  guardarLocal();
  notificar();
  await sincronizar();
}

export async function cambiarContrasena(actual, nueva) {
  const r = await api({ accion: 'cambiarContrasena', token: estado.sesion.token, actual: claveDesdePin(actual), nueva: claveDesdePin(nueva) });
  if (!r.ok) throw new Error(/contraseña actual/i.test(r.error || '') ? 'El PIN actual no es correcto' : (r.error || 'No se pudo cambiar el PIN'));
  Object.assign(estado.sesion, r.usuario, { debeCambiar: false });
  guardarSesionUsuario(estado.sesion);
  guardarLocal();
  notificar();
  sincronizar();
}

export async function cerrarSesion() {
  const token = estado.sesion?.token;
  olvidarSesionUsuario(estado.sesion?.usuario);
  if (token && navigator.onLine) api({ accion: 'salir', token }).catch(() => {});
  await borrarTodo();
}

export async function borrarTodo() {
  Object.assign(estado, { sesion: null, servidor: L.vacio(), pendientes: [], desde: 0, epoca: '', hoja: '', ultimoSync: null });
  recomputar();
  await idbDel('estado').catch(() => {});
  notificar();
}

/** Envía el Excel ya convertido a la hoja (reemplaza facturas y movimientos). */
export async function importar(paquete) {
  if (!navigator.onLine) throw new Error('Se necesita internet para cargar el Excel');
  const r = await api({ accion: 'importar', token: estado.sesion.token, desde: 0, epoca: '', ops: [], datos: paquete });
  if (!r.ok) throw new Error(r.error || 'No se pudo cargar');
  estado.pendientes = [];
  recibir(r);
  notificar();
}
