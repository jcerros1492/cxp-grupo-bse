// Simulación local de Google Sheets + Apps Script para probar la aplicación sin Google.
// Ejecuta el mismo Codigo.gs y Logica.gs que se pegan en Apps Script.
//
//   [MODO_PRUEBAS=1] node tests/hoja-simulada.mjs [puerto] [hoja-inicial.xlsx]
//   POST /           → doPost (igual que la aplicación web de Apps Script)
//   GET  /claves     → usuarios y contraseñas temporales creados por configurarInicio() (solo pruebas)
//   GET  /hoja/<Pestaña> → contenido de una pestaña

import http from 'node:http';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { randomUUID, createHash } from 'node:crypto';

const raiz = new URL('..', import.meta.url).pathname;

class Rango {
  constructor(hoja, r, c, nr, nc) { Object.assign(this, { hoja, r, c, nr, nc }); }
  getValues() {
    const out = [];
    for (let i = 0; i < this.nr; i++) {
      const fila = this.hoja.datos[this.r - 1 + i] || [];
      const v = [];
      for (let j = 0; j < this.nc; j++) v.push(fila[this.c - 1 + j] ?? '');
      out.push(v);
    }
    return out;
  }
  setValues(vals) {
    if (vals.length !== this.nr || vals.some((f) => f.length !== this.nc)) throw new Error('Dimensiones incorrectas en setValues');
    vals.forEach((f, i) => {
      const fila = (this.hoja.datos[this.r - 1 + i] ||= []);
      f.forEach((v, j) => { fila[this.c - 1 + j] = v instanceof Date ? v : v; });
    });
    return this;
  }
  setValue(v) { return this.setValues([[v]]); }
  clearContent() { this.setValues(Array.from({ length: this.nr }, () => Array(this.nc).fill(''))); return this; }
  setNumberFormat() { return this; }
  setNumberFormats() { return this; }
  setFontWeight() { return this; }
}

class Hoja {
  constructor(nombre) { this.nombre = nombre; this.datos = []; }
  getName() { return this.nombre; }
  getLastRow() {
    for (let i = this.datos.length - 1; i >= 0; i--) if ((this.datos[i] || []).some((v) => v !== '' && v != null)) return i + 1;
    return 0;
  }
  getLastColumn() { return Math.max(0, ...this.datos.map((f) => (f || []).length)); }
  getRange(r, c, nr = 1, nc = 1) { return new Rango(this, r, c, nr, nc); }
  setFrozenRows() {}
}

const libro = {
  hojas: [new Hoja('Hoja 1')],
  getSheetByName(n) { return this.hojas.find((h) => h.nombre === n) || null; },
  insertSheet(n) { const h = new Hoja(n); this.hojas.push(h); return h; },
  getSheets() { return this.hojas; },
  deleteSheet(h) { this.hojas = this.hojas.filter((x) => x !== h); },
  getUrl() { return 'https://docs.google.com/spreadsheets/d/SIMULADA/edit'; },
  getSpreadsheetTimeZone() { return 'America/Costa_Rica'; },
};

// Medidor (1.42.0): cuánto se lee y escribe en la hoja en cada solicitud. GET /medidor lo entrega y lo pone en cero.
const uso = { lecturas: 0, celdas: 0, escrituras: 0, abrir: 0, turnos: 0, sinTurno: 0 };
let conTurno = false;
const _get = Rango.prototype.getValues, _set = Rango.prototype.setValues;
Rango.prototype.getValues = function () { uso.lecturas++; uso.celdas += this.nr * this.nc; return _get.call(this); };
Rango.prototype.setValues = function (v) { uso.escrituras++; return _set.call(this, v); };
const cacheSim = new Map();
const cacheScript = {
  get(k) { const c = cacheSim.get(k); if (!c || c.hasta < Date.now()) { cacheSim.delete(k); return null; } return c.v; },
  put(k, v, seg = 600) { if (typeof v !== 'string' || k.length > 250 || v.length > 1e5) throw new Error('Argumento no válido'); cacheSim.set(k, { v, hasta: Date.now() + seg * 1000 }); },
  remove(k) { cacheSim.delete(k); },
};

const propiedades = {};
// Google Drive simulado en memoria (para los comprobantes adjuntos)
const archivosDrive = new Map();
const carpetasDrive = new Map();
function carpetaSim(nombre) {
  return { getName: () => nombre, getUrl: () => 'https://drive.google.com/sim/' + nombre,
    createFile(blob) {
      const id = 'f' + randomUUID().slice(0, 8);
      const a = { id, blob, carpeta: nombre, desc: '' };
      archivosDrive.set(id, a);
      return { getId: () => id, setDescription: (t) => { a.desc = t; } };
    } };
}
const iterador = (lista) => { let i = 0; return { hasNext: () => i < lista.length, next: () => lista[i++] }; };
const drive = {
  getFoldersByName: (n) => iterador(carpetasDrive.has(n) ? [carpetasDrive.get(n)] : []),
  createFolder: (n) => { const c = carpetaSim(n); carpetasDrive.set(n, c); return c; },
  getFileById: (id) => {
    const a = archivosDrive.get(id);
    if (!a) throw new Error('No existe');
    return { getName: () => a.blob.nombre, getParents: () => iterador([carpetasDrive.get(a.carpeta)]),
      getBlob: () => ({ getContentType: () => a.blob.tipo, getBytes: () => a.blob.bytes }) };
  },
};
const contexto = vm.createContext({
  SpreadsheetApp: { getActive: () => { uso.abrir++; if (!conTurno) uso.sinTurno++; return libro; }, flush() {} },
  CacheService: { getScriptCache: () => cacheScript },
  LockService: { getScriptLock: () => ({ waitLock() { if (conTurno) throw new Error('Turno pedido dos veces'); conTurno = true; uso.turnos++; }, releaseLock() { conTurno = false; } }) },
  PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => propiedades[k] ?? null, setProperty: (k, v) => { propiedades[k] = v; } }) },
  ContentService: {
    MimeType: { JSON: 'json' },
    createTextOutput: (t) => ({ texto: t, setMimeType() { return this; } }),
  },
  Utilities: {
    getUuid: () => randomUUID(),
    DigestAlgorithm: { SHA_256: 'sha256' },
    Charset: { UTF_8: 'utf8' },
    computeDigest: (alg, texto) => [...createHash(alg).update(texto, 'utf8').digest()].map((b) => (b > 127 ? b - 256 : b)),
    formatDate: (d) => d.toISOString().slice(0, 10),
    base64Decode: (t) => [...Buffer.from(t, 'base64')],
    base64Encode: (b) => Buffer.from(b.map((x) => x & 255)).toString('base64'),
    newBlob: (bytes, tipo, nombre) => ({ bytes, tipo, nombre }),
  },
  Logger: { log: (m) => console.log('[Apps Script]', m) },
  DriveApp: drive,
  console,
});
vm.runInContext(readFileSync(process.env.LOGICA_JS || raiz + 'js/logica.js', 'utf8'), contexto, { filename: 'Logica.gs' });
const CLAVE_PRUEBA = 'Prueba-Servicio-2026';
propiedades.CLAVE_SERVICIO = CLAVE_PRUEBA;
let codigoGs = readFileSync(process.env.CODIGO_GS || raiz + 'apps-script/Codigo.gs', 'utf8');
if (process.env.ADJUNTOS === '1') {
  const linea = "if (p.accion === 'quienSoy') return { ok: true, usuario: publico_(usuario), hoja: libro.getUrl() };";
  if (!codigoGs.includes(linea)) throw new Error('No se encontró la línea de quienSoy en Codigo.gs');
  codigoGs = codigoGs.replace(linea, linea + '\n    var extra = adjuntos_(p, usuario); if (extra) return extra;') + '\n' + readFileSync(process.env.ADJUNTOS_GS || raiz + 'apps-script/Adjuntos.gs', 'utf8');
}
if (process.env.RECIBIDAS === '1') {
  // Las dos líneas de la guía de instalación (1.21) y el archivo nuevo Recibidas.gs
  const ping = "if (p.accion === 'ping') return { ok: true };";
  const extra = 'var extra = adjuntos_(p, usuario); if (extra) return extra;';
  if (!codigoGs.includes(ping) || !codigoGs.includes(extra)) throw new Error('Faltan las líneas de ping / adjuntos en Codigo.gs');
  codigoGs = codigoGs.replace(ping, ping + "\n    if (p.accion === 'recibirFacturas') return recibirFacturas_(libro, p);")
    .replace(extra, extra + '\n    var rec = recibidas_(p, usuario); if (rec) return rec;')
    + '\n' + readFileSync(raiz + 'apps-script/Recibidas.gs', 'utf8');
}
if (process.env.RAPIDO === '1') {
  const linea = 'res = manejar_(p);';
  if (codigoGs.split(linea).length !== 2) throw new Error('No se encontró una sola línea «' + linea + '»');
  codigoGs = codigoGs.replace(linea, 'res = rapido_(p);') + '\n' + readFileSync(raiz + 'apps-script/Rapido.gs', 'utf8');
}
vm.runInContext(codigoGs.replace("'ESCRIBA-AQUI-SU-CONTRASEÑA';", `'${CLAVE_PRUEBA}';`).replace('var MODO_PRUEBAS = true;', `var MODO_PRUEBAS = ${process.env.MODO_PRUEBAS === '1'};`), contexto, { filename: 'Codigo.gs' });
// Con un .xlsx como segundo argumento, la hoja simulada arranca con ese contenido
// (como si se hubiera subido a Drive y abierto con Google Sheets).
if (process.argv[3]) {
  const { createRequire } = await import('node:module');
  const XLSX = createRequire(import.meta.url)(raiz + 'js/vendor/xlsx.full.min.js');
  const wb = XLSX.read(readFileSync(process.argv[3]), { type: 'buffer' });
  libro.hojas = wb.SheetNames.map((n) => {
    const h = new Hoja(n);
    h.datos = XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1, raw: true, defval: '' });
    return h;
  });
}
vm.runInContext('configurarInicio()', contexto);

const puerto = Number(process.argv[2] || 8766);
let cola = Promise.resolve();
let colgar = { n: 0, despues: false };

http.createServer((req, res) => {
  const cors = { 'Access-Control-Allow-Origin': '*', 'Content-Type': 'application/json' };
  if (req.method === 'GET' && req.url === '/medidor') {
    res.writeHead(200, cors).end(JSON.stringify(uso));
    for (const k of Object.keys(uso)) uso[k] = 0;
    return;
  }
  // 1.42.1: /colgar/2 = las próximas 2 sincronizaciones no contestan nunca; /colgar-despues/1 = se guarda, pero no contesta.
  const mc = /^\/colgar(-despues)?\/(\d+)$/.exec(req.url);
  if (req.method === 'GET' && mc) { colgar = { n: Number(mc[2]), despues: !!mc[1] }; res.writeHead(200, cors).end('{}'); return; }
  if (req.method === 'GET' && req.url === '/probar') {
    res.writeHead(200, cors).end(JSON.stringify(vm.runInContext('probarRapido()', contexto)));
    return;
  }
  if (req.method === 'GET' && req.url === '/servicio') {
    res.writeHead(200, cors).end(JSON.stringify(propiedades.CLAVE_SERVICIO));
    return;
  }
  if (req.method === 'GET' && req.url === '/claves') {
    const filas = libro.getSheetByName('Usuarios').datos.slice(1);
    res.writeHead(200, cors).end(JSON.stringify(filas));
    return;
  }
  if (req.method === 'GET' && req.url.startsWith('/hoja/')) {
    const h = libro.getSheetByName(decodeURIComponent(req.url.slice(6)));
    res.writeHead(h ? 200 : 404, cors).end(JSON.stringify(h ? h.datos : null));
    return;
  }
  if (req.method !== 'POST') { res.writeHead(200, cors).end(JSON.stringify({ ok: true })); return; }
  let cuerpo = '';
  req.on('data', (c) => { cuerpo += c; });
  req.on('end', () => {
    const pegada = colgar.n > 0 && cuerpo.includes('"accion":"sync"') && colgar.n-- > 0;
    if (pegada && !colgar.despues) return;
    // Las solicitudes se atienden de una en una, como el bloqueo de Apps Script.
    cola = cola.then(async () => {
      await new Promise((r) => setTimeout(r, Number(process.env.DEMORA) || 150));
      const salida = contexto.doPost({ postData: { contents: cuerpo } });
      if (!pegada) res.writeHead(200, cors).end(salida.texto);
    });
  });
}).listen(puerto, () => console.log('Hoja simulada en http://localhost:' + puerto));
