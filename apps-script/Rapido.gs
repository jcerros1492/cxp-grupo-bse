// =====================================================================================
// Cuentas por Pagar · Grupo BSE · SINCRONIZACIÓN RÁPIDA (versión 1.42.2)
//
// ARCHIVO NUEVO del proyecto de Apps Script (botón «+» junto a «Archivos» → «Secuencia de
// comandos», nombre: Rapido). Pegue aquí todo este contenido.
//
// Además, en Código.gs, dentro de la función doPost, cambie UNA línea:
//        res = manejar_(p);      →      res = rapido_(p);
//
// Antes de implementar, ejecute la función «probarRapido»: no cambia nada, solo revisa.
// Para volver a como estaba: devuelva esa línea a  res = manejar_(p);  e implemente otra versión.
//
// Qué hace:
//  · Si no hay nada nuevo, contesta sin abrir la hoja y sin hacer fila.
//  · Todo lo que abre la hoja hace fila (1.42.2): nunca hay dos consultas con la hoja abierta a la vez.
//  · Los PDF se leen y se suben fuera de la fila.
//  · Si hay algo nuevo, lee solo las pestañas que cambiaron.
//  · Los cambios se siguen guardando en fila, uno por uno, con las mismas reglas de siempre.
//  · Lo que no reconoce se lo pasa a manejar_, que sigue funcionando igual.
// =====================================================================================

var RAPIDO_SESION_SEG = 300;   // cada 5 minutos se vuelve a revisar el usuario en la hoja
var RAPIDO_SELLO_SEG = 600;    // cada 10 minutos se vuelve a leer la hoja aunque no haya cambios
var RAPIDO_BITACORA = 2000;    // filas recientes de la bitácora que se revisan para no repetir un cambio

function rapido_(p) {
  var clave = String(CLAVE_SERVICIO || '').trim();
  if (!clave || String((p && p.servicio) || '') !== clave) return manejar_(p);
  var a = p.accion;
  if (a === 'sync' && p.token) return rapidoSync_(p);
  if ((a === 'leerArchivo' || a === 'subirArchivo') && typeof adjuntos_ === 'function') {
    var u = rapidoSesion_(p.token);
    return (u && adjuntos_(p, u)) || manejar_(p);
  }
  if (a === 'recibidasLista' && typeof recibidas_ === 'function') {
    var v = rapidoSesion_(p.token);
    return (v && rapidoEnFila_(function () { return recibidas_(p, v); })) || manejar_(p);
  }
  // Estas acciones cambian usuarios, sesiones o todos los datos: se olvida lo recordado antes y después.
  if (a === 'importar' || a === 'salir' || a === 'cambiarContrasena' || a === 'adminUsuarios') {
    rapidoOlvidar_(p.token);
    try { return manejar_(p); } finally { rapidoOlvidar_(p.token); }
  }
  return manejar_(p);
}

// ---------------------------------------------------------------- Lo que se recuerda entre consultas

function rapidoCache_() { return CacheService.getScriptCache(); }
function rapidoLeer_(k) { try { return JSON.parse(rapidoCache_().get(k) || 'null'); } catch (e) { return null; } }
function rapidoPoner_(k, v, seg) { try { rapidoCache_().put(k, JSON.stringify(v), seg); return true; } catch (e) { return false; } }
function rapidoQuitar_(k) { rapidoCache_().remove(k); }
function rapidoGeneracion_() { return String(rapidoCache_().get('cxp:gen') || '0'); }
function rapidoOlvidar_(token) {
  rapidoQuitar_('cxp:sello');
  if (token) rapidoQuitar_('cxp:ses:' + token);
  rapidoCache_().put('cxp:gen', Utilities.getUuid(), 21600); // las demás sesiones también se vuelven a revisar
}

/** Usuario de la sesión, o null si hay que pasar por el camino de siempre (sesión vencida, inactivo, PIN pendiente…). */
function rapidoSesion_(token) {
  if (!token) return null;
  var gen = rapidoGeneracion_(), k = 'cxp:ses:' + token, c = rapidoLeer_(k);
  if (c && c.gen === gen) return c.u;
  return rapidoEnFila_(function () {
    var c2 = rapidoLeer_(k); // mientras esperaba el turno, otra consulta del mismo equipo pudo haberla revisado ya
    return c2 && c2.gen === gen ? c2.u : rapidoBuscarSesion_(token, gen, k);
  });
}

/** Espera el turno, hace el trabajo y lo suelta. Lo de adentro no debe pedir otro turno. */
function rapidoEnFila_(trabajo) {
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try { return trabajo(); } finally { lock.releaseLock(); }
}

function rapidoBuscarSesion_(token, gen, k) {
  var libro = SpreadsheetApp.getActive();
  var ses = rapidoTabla_(libro, 'Sesiones', ['token', 'usuario']);
  var usu = rapidoTabla_(libro, 'Usuarios', ['usuario', 'nombre', 'rol', 'activo', 'contrasenaTemporal', 'hash']);
  if (!ses || !usu) return null;
  var nombre = '';
  for (var i = 0; i < ses.filas.length; i++) {
    if (String(ses.filas[i][ses.col.token]) === String(token)) { nombre = String(ses.filas[i][ses.col.usuario]).trim().toLowerCase(); break; }
  }
  if (!nombre) return null;
  for (var j = 0; j < usu.filas.length; j++) {
    var f = usu.filas[j], act = String(f[usu.col.activo]).toUpperCase();
    if (String(f[usu.col.usuario]).trim().toLowerCase() !== nombre) continue;
    if (!(act === 'TRUE' || act === 'SI' || act === 'SÍ')) return null;
    if (String(f[usu.col.contrasenaTemporal]).trim() || !String(f[usu.col.hash]).trim()) return null; // PIN pendiente: lo decide manejar_
    var u = { usuario: nombre, nombre: String(f[usu.col.nombre]), rol: String(f[usu.col.rol] || 'aplica').toLowerCase(), debeCambiar: false };
    rapidoPoner_(k, { gen: gen, u: u }, RAPIDO_SESION_SEG);
    return u;
  }
  return null;
}

/** Pestaña con sus columnas ubicadas por el título; null si no existe o le falta alguna. */
function rapidoTabla_(libro, nombre, columnas) {
  var sh = libro.getSheetByName(nombre);
  if (!sh || sh.getLastRow() < 2) return null;
  var todo = sh.getRange(1, 1, sh.getLastRow(), sh.getLastColumn()).getValues(), col = {};
  todo[0].forEach(function (t, i) { col[String(t).trim()] = i; });
  for (var i = 0; i < columnas.length; i++) if (!(columnas[i] in col)) return null;
  return { sh: sh, filas: todo.slice(1), col: col };
}

// ---------------------------------------------------------------- Sincronización

function rapidoSync_(p) {
  var u = rapidoSesion_(p.token);
  if (!u) return rapidoDeSiempre_(p);
  var ops = (p.ops || []).filter(function (op) { return op && op.opId; });
  var desde = Number(p.desde) || 0;

  // 1) ¿Hay algo nuevo? Se contesta sin abrir la hoja. «ahora» repite lo que mandó el equipo: así no se salta nada.
  if (!ops.length && desde) {
    var s0 = rapidoLeer_('cxp:sello');
    if (s0 && s0.epoca === String(p.epoca || '') && !rapidoCambiadas_(s0, desde).length) return rapidoRespuesta_(u, desde, s0.epoca, false, [], {});
  }

  // 2) Hay cambios por guardar o por entregar: en fila, uno por uno.
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  var escribiendo = false;
  try {
    var libro = SpreadsheetApp.getActive(), sello = rapidoLeer_('cxp:sello');
    // Siempre mayor que la última hora entregada, aunque los relojes de Google difieran un poco.
    var ahora = Math.max(Date.now(), ((sello && sello.ult) || 0) + 1);
    if (typeof instalarAnotar_ === 'function') instalarAnotar_();
    var completo = !desde || !sello || sello.epoca !== String(p.epoca || '');
    var tablas = ops.length || completo ? Logica.TABLAS : rapidoCambiadas_(sello, desde);
    var alm = rapidoCargar_(libro, tablas), d = alm.datos;
    var resultados = [], cambiados = {}, bitacora = [];
    if (ops.length) {
      Logica.prepararIndices(d);
      var hechas = rapidoHechas_(libro, ops);
      ops.forEach(function (op) {
        if (hechas[op.opId]) { resultados.push({ opId: op.opId, ok: true, repetida: true }); return; }
        var r = Logica.aplicarOp(d, op, { usuario: u, ahora: ahora });
        if (r.ok) r.cambios.forEach(function (c) { (cambiados[c[0]] = cambiados[c[0]] || {})[c[1]] = true; });
        resultados.push({ opId: op.opId, ok: r.ok, error: r.error || '', avisos: r.avisos || [] });
        bitacora.push([op.opId, new Date(ahora), u.nombre, op.tipo, r.ok ? 'ok' : 'rechazada', r.ok ? (r.avisos || []).join(' · ') : r.error]);
        hechas[op.opId] = true;
      });
      if (bitacora.length) {
        escribiendo = true;
        Object.keys(cambiados).forEach(function (t) { rapidoGuardar_(libro, alm, t, Object.keys(cambiados[t])); });
        var shB = libro.getSheetByName('Bitacora');
        shB.getRange(shB.getLastRow() + 1, 1, bitacora.length, 6).setValues(bitacora);
        SpreadsheetApp.flush(); // que quede escrito antes de darle el turno al siguiente
      }
    }
    var epoca = sello && !ops.length && !completo ? sello.epoca : String(Logica.cfg(d, 'epoca') || '');
    completo = !desde || String(p.epoca || '') !== epoca;
    // Sello: cuándo cambió por última vez cada pestaña. Se pone con el turno todavía tomado.
    if (!sello || sello.epoca !== epoca) {
      sello = { epoca: epoca, t: {}, leido: ahora };
      Logica.TABLAS.forEach(function (t) { sello.t[t] = ahora; });
    }
    Object.keys(cambiados).forEach(function (t) { sello.t[t] = ahora; });
    sello.ult = ahora;
    var resta = RAPIDO_SELLO_SEG - Math.round((ahora - sello.leido) / 1000);
    if (resta < 1 || !rapidoPoner_('cxp:sello', sello, resta)) rapidoQuitar_('cxp:sello');
    escribiendo = false;
    return rapidoRespuesta_(u, ahora, epoca, completo, resultados, rapidoExportar_(d, tablas, completo ? -1 : desde));
  } finally {
    if (escribiendo) rapidoQuitar_('cxp:sello'); // algo falló a medias: la próxima consulta lee la hoja completa
    lock.releaseLock();
  }
}

/** El camino de siempre. Si llevaba cambios, se olvida el sello para que los demás equipos los reciban. */
function rapidoDeSiempre_(p) {
  try { return manejar_(p); } finally { if ((p.ops || []).length) rapidoQuitar_('cxp:sello'); }
}

function rapidoCambiadas_(sello, desde) {
  return Logica.TABLAS.filter(function (t) { return !(Number(sello.t[t]) <= desde); });
}

function rapidoRespuesta_(u, ahora, epoca, completo, resultados, delta) {
  return { ok: true, rapido: true, ahora: ahora, epoca: epoca, completo: completo, usuario: u, resultados: resultados, delta: delta };
}

// ---------------------------------------------------------------- Lectura y escritura de la hoja

function rapidoCargar_(libro, tablas) {
  var datos = Logica.vacio(), filas = {}, zona = null;
  tablas.forEach(function (tabla) {
    var esq = ESQUEMA[tabla], clave = Logica.CLAVES[tabla], sh = libro.getSheetByName(esq.hoja);
    filas[tabla] = {};
    if (!sh) throw new Error('Falta la pestaña ' + esq.hoja);
    var n = sh.getLastRow() - 1;
    if (n < 1) return;
    var valores = sh.getRange(2, 1, n, esq.cols.length).getValues();
    for (var i = 0; i < valores.length; i++) {
      var obj = {};
      for (var j = 0; j < esq.cols.length; j++) {
        var v = valores[i][j], tipo = esq.cols[j][1];
        if (tipo === 'n') v = v === '' || v === null ? 0 : Number(v);
        else if (tipo === 'b') v = v === true || String(v).toUpperCase() === 'TRUE';
        else if (v instanceof Date) { zona = zona || libro.getSpreadsheetTimeZone() || 'America/Costa_Rica'; v = Utilities.formatDate(v, zona, 'yyyy-MM-dd'); }
        else v = v === null || v === undefined ? '' : String(v);
        obj[esq.cols[j][0]] = v;
      }
      if (obj[clave] === '') continue;
      datos[tabla][obj[clave]] = obj;
      filas[tabla][obj[clave]] = i + 2;
    }
  });
  return { datos: datos, filas: filas };
}

function rapidoGuardar_(libro, alm, tabla, claves) {
  var esq = ESQUEMA[tabla], sh = libro.getSheetByName(esq.hoja), sig = sh.getLastRow() + 1, lista = [];
  var formato = esq.cols.map(function (c) { return c[1] === 't' ? '@' : c[1] === 'n' ? (c[0] === 'v' ? '0' : '#,##0.00') : 'General'; });
  claves.forEach(function (k) {
    var obj = alm.datos[tabla][k];
    if (!obj) return;
    var r = alm.filas[tabla][k];
    if (!r) { r = sig++; alm.filas[tabla][k] = r; }
    lista.push({ r: r, v: esq.cols.map(function (c) {
      var v = obj[c[0]];
      if (c[1] === 'n') return Number(v) || 0;
      if (c[1] === 'b') return !!v;
      return v === null || v === undefined ? '' : String(v);
    }) });
  });
  lista.sort(function (a, b) { return a.r - b.r; });
  // Las filas seguidas se escriben de una sola vez.
  for (var i = 0; i < lista.length;) {
    var j = i + 1;
    while (j < lista.length && lista[j].r === lista[j - 1].r + 1) j++;
    var grupo = lista.slice(i, j);
    sh.getRange(grupo[0].r, 1, grupo.length, esq.cols.length)
      .setNumberFormats(grupo.map(function () { return formato; }))
      .setValues(grupo.map(function (x) { return x.v; }));
    i = j;
  }
}

/** Cambios ya guardados (para no repetirlos). Mira lo reciente; si un cambio es más viejo que eso, mira toda la bitácora. */
function rapidoHechas_(libro, ops) {
  var sh = libro.getSheetByName('Bitacora'), hechas = {}, n = sh.getLastRow() - 1;
  if (n < 1) return hechas;
  var cuantas = Math.min(n, RAPIDO_BITACORA), vals = sh.getRange(n + 2 - cuantas, 1, cuantas, 2).getValues();
  if (cuantas < n) {
    // El código de cada cambio empieza con la hora en que se hizo (8 caracteres en base 36).
    var viejo = Math.min.apply(null, ops.map(function (op) { return parseInt(String(op.opId).slice(0, 8), 36) || 0; }));
    var primera = vals[0][1] instanceof Date ? vals[0][1].getTime() : Infinity;
    if (!(primera < viejo - 864e5)) vals = sh.getRange(2, 1, n, 1).getValues();
  }
  vals.forEach(function (f) { hechas[String(f[0])] = true; });
  return hechas;
}

function rapidoExportar_(d, tablas, desde) {
  var out = {};
  tablas.forEach(function (t) {
    out[t] = Object.keys(d[t]).map(function (k) { return d[t][k]; }).filter(function (e) { return desde < 0 || Number(e.v) >= desde; });
  });
  return out;
}

// ---------------------------------------------------------------- Revisión (no cambia nada)

/** Ejecutar desde el editor antes de implementar: dice si todo está en su lugar. */
function probarRapido() {
  var faltan = [], libro = SpreadsheetApp.getActive();
  if (typeof manejar_ !== 'function') faltan.push('la función manejar_ en Código.gs');
  if (typeof ESQUEMA === 'undefined') faltan.push('ESQUEMA en Código.gs');
  if (typeof CLAVE_SERVICIO === 'undefined' || !String(CLAVE_SERVICIO).trim()) faltan.push('la contraseña del servicio (CLAVE_SERVICIO) en Código.gs');
  if (typeof Logica === 'undefined') faltan.push('las reglas (Logica)');
  else ['TABLAS', 'CLAVES', 'vacio', 'cfg', 'prepararIndices', 'aplicarOp'].forEach(function (x) { if (!Logica[x]) faltan.push('Logica.' + x); });
  if (typeof adjuntos_ !== 'function') faltan.push('el bloque de adjuntos');
  if (typeof recibidas_ !== 'function') faltan.push('el archivo Recibidas');
  if (!faltan.length) {
    Logica.TABLAS.forEach(function (t) {
      var sh = ESQUEMA[t] && libro.getSheetByName(ESQUEMA[t].hoja);
      if (!sh) { faltan.push('la pestaña de ' + t); return; }
      var tit = sh.getRange(1, 1, 1, ESQUEMA[t].cols.length).getValues()[0];
      ESQUEMA[t].cols.forEach(function (c, i) { if (String(tit[i]).trim() !== c[0]) faltan.push('en la pestaña ' + ESQUEMA[t].hoja + ', la columna ' + (i + 1) + ' debería llamarse ' + c[0]); });
    });
    if (!rapidoTabla_(libro, 'Sesiones', ['token', 'usuario'])) faltan.push('columnas de la pestaña Sesiones');
    if (!rapidoTabla_(libro, 'Usuarios', ['usuario', 'nombre', 'rol', 'activo', 'contrasenaTemporal', 'hash'])) faltan.push('columnas de la pestaña Usuarios');
    var b = libro.getSheetByName('Bitacora');
    if (!b || String(b.getRange(1, 1).getValues()[0][0]).trim() !== 'opId') faltan.push('la pestaña Bitacora');
  }
  if (!/rapido_\s*\(/.test(String(doPost))) faltan.push('cambiar la línea en doPost (Código.gs):  res = rapido_(p);');
  if (faltan.length) { Logger.log('TODAVÍA NO IMPLEMENTE. Falta revisar:\n - ' + faltan.join('\n - ')); return false; }
  Logger.log('TODO BIEN: ya puede implementar la versión nueva.');
  return true;
}
