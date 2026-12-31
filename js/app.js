// Pantallas y eventos de la aplicación.
import * as S from './store.js';
import * as Sync from './sync.js';
import { VERSION, USUARIOS, API_URL, PINES } from './config.js';
import { importarExcel } from './importer.js';
import { crearPdfReporte, crearPdfEstadoCuenta, crearPdfResumen } from './reporte-pdf.js';
import { crearAvisoPago } from './aviso-pdf.js';
import { CAMPOS as CAMPOS_IMP, leerFilas, filaEncabezado, sugerirMapeo, prepararFacturas, detectarGTI, CEDULAS_SOCIEDAD, nombreClave, numeroDocumento, cedulasConocidas, nombreLegible, buscarPorNombre } from './importar-facturas.js';
import { archivoContable, lineaContable } from './contable.js';
import { construirArchivo } from './banco.js';
import * as BCT from './bct.js';
import * as Carpeta from './carpeta.js';
import {
  money, fmtNum, parseNum, parseMonto, formatearMontoEscrito, fechaHora, fmtFecha, hoyISO, esc, errorIBAN, fmtIBAN, sumarDias, round2, MONEDAS,
} from './util.js';

const $app = document.getElementById('app');
const $nav = document.getElementById('nav');
const $user = document.getElementById('usuario');
const $dialog = document.getElementById('dialogo');

// Estado temporal de pantallas (no se guarda)
const ui = {
  login: '',
  prog: { soc: '', mon: '', q: '', tramo: '', prov: '', orden: 'venc', sel: new Map(), fecha: '', verProgramado: true },
  fact: { soc: '', mon: '', est: 'saldo', q: '', tramo: '', prov: '', orden: 'venc', limite: 150, sel: new Set() },
  canc: { soc: '', mon: '', q: '', limite: 100 },
  prov: { q: '', filtro: '', abierto: null },
  rep: { tipo: 'cxp', soc: '', prov: '', mon: 'CRC', desde: '', hasta: '' },
  ec: { prov: '', soc: '', mon: 'CRC', alcance: 'saldo', desde: '', hasta: '' },
  provDrop: null,
  forma: {},      // Por aplicar: 'banco' | 'manual' por proveedor de cada lote
  adj: {},        // archivos elegidos para adjuntar, antes de subirlos
  apVer: { soc: '', mon: '' }, // Por aplicar: filtro
  apSel: new Set(),            // Por aplicar: pagos marcados (id de la programación)
  apAbierto: {},  // Aplicados recientemente: lotes desplegados
};

// ---------------------------------------------------------------- Navegación

const RUTAS = {
  programar: { titulo: 'Programar pagos', vista: vistaProgramar },
  aplicar: { titulo: 'Por aplicar', vista: vistaAplicar },
  recibidas: { titulo: 'Recibidas', vista: vistaRecibidas },
  facturas: { titulo: 'Facturas', vista: vistaFacturas },
  canceladas: { titulo: 'Canceladas', vista: vistaCanceladas },
  proveedores: { titulo: 'Proveedores', vista: vistaProveedores },
  tablero: { titulo: 'Tablero', vista: vistaTablero },
  reportes: { titulo: 'Reportes', vista: vistaReportes },
  config: { titulo: 'Configuración', vista: vistaConfig },
};

function menuPara(usuario) {
  if (usuario?.rol === 'aprueba') return ['tablero', 'programar', 'facturas', 'canceladas', 'reportes'];
  return ['tablero', 'aplicar', 'recibidas', 'facturas', 'canceladas', 'proveedores', 'reportes', 'config']; // Programar pagos: solo Norman
}

function rutaActual() {
  const r = location.hash.replace(/^#\/?/, '').split('?')[0];
  if (RUTAS[r]) return r;
  return 'tablero';
}

const COLORES_USUARIO = ['u-1', 'u-2', 'u-3', 'u-4', 'u-5', 'u-6'];
function colorUsuario(usuario) {
  const lista = (Sync.usuariosConocidos() || USUARIOS).map((x) => x.usuario);
  let i = lista.indexOf(usuario);
  if (i < 0) i = [...String(usuario)].reduce((a, c) => a + c.charCodeAt(0), 0);
  return COLORES_USUARIO[i % COLORES_USUARIO.length];
}

const ROLES = { admin: 'Administra y aplica', aplica: 'Aplica pagos', aprueba: 'Aprueba pagos' };

function indicadorRed() {
  return indicadorConexion();
}

function indicadorConexion() {
  const e = Sync.estado, n = e.pendientes.filter((op) => !op.hechoPor || op.hechoPor === e.sesion?.usuario).length;
  const pend = n ? ` · ${n} ${n === 1 ? 'cambio por enviar' : 'cambios por enviar'}` : '';
  if (e.red === 'offline') return `<span class="red off" title="Los cambios se guardan aquí y se envían al volver la conexión">Sin internet${pend}</span>`;
  if (e.ocupado) return `<span class="red sync" title="Otro proceso (el lector de correos) está escribiendo en la hoja">El servicio está ocupado, reintentando…${pend}</span>`;
  if (e.red === 'sync') return `<span class="red sync">Sincronizando…${pend}</span>`;
  if (e.red === 'error') return `<button class="red err" data-act="sync-ahora" title="${esc(e.error)}">No se pudo sincronizar${pend} · reintentar</button>`;
  return `<button class="red ok" data-act="sync-ahora" title="Sincronizar ahora">Sincronizado${e.ultimoSync ? ' ' + fechaHora(e.ultimoSync) : ''}${pend}</button>`;
}

function render() {
  const u = S.usuarioActual();
  let ruta = rutaActual();
  if (S.usuarioActual() && !menuPara(S.usuarioActual()).includes(ruta) && ruta !== 'tablero') ruta = 'tablero';
  const foco = guardarFoco();
  $nav.innerHTML = u ? menuPara(u).map((r) => {
    const n = r === 'aplicar' ? S.programacionesPendientes().filter((p) => !S.factura(p.facturaId)?.revision).length + porRevisar().length : r === 'recibidas' ? nPorPasar() : 0;
    return `<a href="#/${r}" class="${r === ruta ? 'activo' : ''}" ${r === ruta ? 'aria-current="page"' : ''}>${RUTAS[r].titulo}${n ? ` <span class="burbuja">${n}</span>` : ''}</a>`;
  }).join('') : '';
  $user.innerHTML = u
    ? `${indicadorRed()}<button class="usuario-info" data-act="cambiar-usuario" title="Cambiar de usuario"><span class="avatar ${colorUsuario(u.usuario)}" aria-hidden="true">${esc(u.nombre.split(' ').map((p) => p[0]).join('').slice(0, 2))}</span><span><strong>${esc(u.nombre)}</strong><small>${esc(ROLES[u.rol] || u.rol)}</small></span></button><button class="btn-salir" data-act="salir-usuario" title="Salir de la aplicación"><span aria-hidden="true">⎋</span> Salir</button>`
    : '';
  document.title = `${RUTAS[ruta].titulo} · Cuentas por Pagar`;

  if (!Sync.estado.cargado) { $app.innerHTML = '<p class="vacio">Cargando…</p>'; return; }
  if (!u) { $app.innerHTML = vistaLogin(); if (PINUI.usuario) document.querySelector('.pin-real')?.focus({ preventScroll: true }); return; }
  if (u.debeCambiar) { $nav.innerHTML = ''; $app.innerHTML = vistaLogin(); return; }
  if (!S.hayDatos() && ruta !== 'config') { $app.innerHTML = Sync.estado.desde ? vistaBienvenida() : vistaCargando(); return; }
  const html = RUTAS[ruta].vista();
  if (ruta === rutaDibujada && $app.firstChild) {
    // Misma pantalla: solo se cambia lo que cambió. El campo donde se escribe no se toca,
    // así el teclado del celular no se reinicia con cada búsqueda.
    const t = document.createElement('template');
    t.innerHTML = html;
    etiquetarTablas(t.content);
    const ediciones = capturarEdiciones();
    parchar($app, t.content);
    restaurarEdiciones(ediciones);
  } else {
    $app.innerHTML = html;
  }
  rutaDibujada = ruta;
  despuesDeRender(ruta);
  restaurarFoco(foco);
}
let rutaDibujada = null;

/** Actualiza `viejo` para que quede igual a `nuevo`, sin reemplazar el elemento que tiene el foco. */
function parchar(viejo, nuevo) {
  const activo = document.activeElement;
  const sel = activo && activo !== document.body && viejo.contains(activo) ? selectorDe(activo) : null;
  const a = [...viejo.childNodes], b = [...nuevo.childNodes];
  const ia = sel ? a.findIndex((x) => x.contains(activo)) : -1;
  const jb = ia < 0 ? -1 : b.findIndex((y) => y.nodeType === 1 && y.tagName === a[ia].tagName && (y.matches(sel) || y.querySelector(sel)));
  if (jb < 0) { viejo.replaceChildren(...b); return; }
  const x = a[ia], y = b[jb];
  a.forEach((n) => { if (n !== x) n.remove(); });
  x.before(...b.slice(0, jb));
  x.after(...b.slice(jb + 1));
  copiarAtributos(x, y, x === activo);
  if (x !== activo) parchar(x, y);
}
/** Selector único de un campo: por id, por data-in (+data-v / data-k / data-lote) o por formulario + nombre. */
function selectorDe(el) {
  if (el.id) return '#' + CSS.escape(el.id);
  const f = el.form;
  if (el.name && f?.dataset.form) return `form[data-form="${CSS.escape(f.dataset.form)}"]${f.dataset.v != null ? `[data-v="${CSS.escape(f.dataset.v)}"]` : ''} [name="${CSS.escape(el.name)}"]`;
  if (el.dataset.in) {
    return `[data-in="${CSS.escape(el.dataset.in)}"]` + ['v', 'k', 'lote'].map((a) => el.dataset[a] != null ? `[data-${a}="${CSS.escape(el.dataset[a])}"]` : '').join('');
  }
  return null;
}

/**
 * Lo escrito y aún no guardado (el valor ya no es el que vino de los datos). Al redibujar por una
 * sincronización se vuelve a poner, para que no se borre. Si el dato guardado cambió, gana el nuevo.
 */
function capturarEdiciones() {
  const out = [];
  for (const el of $app.querySelectorAll('input, select, textarea')) {
    if (el.type === 'file' || el.type === 'hidden') continue;
    const sucio = el.type === 'checkbox' || el.type === 'radio' ? el.checked !== el.defaultChecked
      : el.tagName === 'SELECT' ? [...el.options].some((o) => o.selected !== o.defaultSelected)
      : el.value !== el.defaultValue;
    if (!sucio) continue;
    const sel = selectorDe(el);
    if (sel) out.push({ sel, valor: el.value, checked: el.checked, base: el.tagName === 'SELECT' ? null : el.defaultValue });
  }
  return out;
}
/** Después de guardar: el formulario muestra lo guardado (con su formato), no lo que se escribió. */
function limpiarEdiciones(selForm) {
  const f = $app.querySelector(selForm);
  if (!f) return;
  for (const el of f.querySelectorAll('input, select, textarea')) {
    if (el.type === 'checkbox' || el.type === 'radio') el.checked = el.defaultChecked;
    else if (el.tagName !== 'SELECT' && el.type !== 'file') el.value = el.defaultValue;
  }
  f.querySelectorAll('[data-in="iban"]').forEach(validarCampoIBAN);
}
function restaurarEdiciones(lista) {
  for (const x of lista) {
    let el;
    try { el = $app.querySelector(x.sel); } catch { continue; }
    if (!el || el === document.activeElement) continue;
    if (x.base != null && el.defaultValue !== x.base) continue; // el dato cambió mientras tanto
    if (el.type === 'checkbox' || el.type === 'radio') el.checked = x.checked; else el.value = x.valor;
  }
}
function copiarAtributos(x, y, esActivo) {
  for (const { name } of [...x.attributes]) if (!y.hasAttribute(name)) x.removeAttribute(name);
  for (const { name, value } of [...y.attributes]) {
    if (esActivo && name === 'value') continue;
    if (x.getAttribute(name) !== value) x.setAttribute(name, value);
  }
}

/** Al llegar cambios de otra persona se redibuja la pantalla: se conserva el campo donde se escribe. */
function guardarFoco() {
  const el = document.activeElement;
  if (!el || !$app.contains(el) || !el.matches('input, select, textarea')) return null;
  const sel = selectorDe(el);
  let ini = null, fin = null;
  try { ini = el.selectionStart; fin = el.selectionEnd; } catch { /* campo sin selección */ }
  return { sel, valor: el.value, ini, fin };
}
function restaurarFoco(f) {
  if (!f?.sel) return;
  const el = $app.querySelector(f.sel);
  if (!el) return;
  if (el.type !== 'checkbox' && el.value !== f.valor) el.value = f.valor;
  el.focus();
  try { if (f.ini != null) el.setSelectionRange(f.ini, f.fin); } catch { /* campo sin selección */ }
}

const nLineas = (l) => { try { return JSON.parse(l.detalle || '[]').length; } catch { return ''; } };

window.addEventListener('hashchange', () => { render(); window.scrollTo(0, 0); });
S.suscribir(render);

// ---------------------------------------------------------------- Piezas comunes

const chip = (act, valor, actual, texto) =>
  `<button type="button" class="chip ${valor === actual ? 'on' : ''}" data-act="${act}" data-v="${esc(valor)}" aria-pressed="${valor === actual}">${texto}</button>`;

function chipsSociedad(act, actual) {
  return chip(act, '', actual, 'Todas') + Object.keys(S.sociedades()).map((s) => chip(act, s, actual, esc(S.nombreSociedad(s)))).join('');
}

function etiquetaDias(f) {
  const d = S.diasVencida(f);
  if (d == null) return '';
  const est = f.venceEstimado ? ' <span class="est" title="Vencimiento estimado: fecha de factura + 30 días">EST</span>' : '';
  if (d > 0) return `<span class="dias venc${d > 90 ? ' v90' : d > 60 ? ' v60' : d > 30 ? ' v30' : ''}">vencida ${d} d</span>${est}`;
  if (d === 0) return `<span class="dias hoy">vence hoy</span>${est}`;
  return `<span class="dias">en ${-d} d</span>${est}`;
}

/** Antigüedad según los días vencidos (desde la fecha de vencimiento). */
const TRAMOS = [['', 'Todas'], ['por', 'Por vencer'], ['30', '1–30 días'], ['60', '31–60'], ['90', '61–90'], ['mas', 'Más de 90']];
function tramoDe(f) {
  const d = S.diasVencida(f);
  if (d == null || d <= 0) return 'por';
  return d <= 30 ? '30' : d <= 60 ? '60' : d <= 90 ? '90' : 'mas';
}
/** Fila de filtros nueva: antigüedad (con cantidades), proveedor y orden. `base` = lista sin filtrar por antigüedad ni proveedor. */
function filtrosAntiguedad(pref, F, base, ordenes) {
  const porTramo = {}, porProv = new Map();
  for (const f of base) {
    if (!F.prov || String(f.codigo) === String(F.prov)) { const t = tramoDe(f); porTramo[t] = (porTramo[t] || 0) + 1; }
    if (!F.tramo || tramoDe(f) === F.tramo) porProv.set(String(f.codigo), (porProv.get(String(f.codigo)) || 0) + 1);
  }
  const total = Object.values(porTramo).reduce((a, b) => a + b, 0);
  const provs = [...porProv.keys()].map((c) => ({ c, n: S.proveedor(c).nombre })).sort((a, b) => a.n.localeCompare(b.n));
  if (F.prov && !porProv.has(String(F.prov))) provs.unshift({ c: String(F.prov), n: S.proveedor(F.prov).nombre });
  return `<div class="fila-antig"><span class="lbl-filtro">Antigüedad</span><div class="fila-chips" role="group" aria-label="Antigüedad">
      ${TRAMOS.map(([v, n]) => chip(pref + '-tramo', v, F.tramo, `${n} <i>${v ? porTramo[v] || 0 : total}</i>`)).join('')}</div></div>
    <div class="fila-busqueda fila-prov">
      <div class="sel-prov">${dropProveedor(pref, F.prov ? String(F.prov) : '', provs.map((x) => ({ codigo: x.c, nombre: x.n + (porProv.has(x.c) ? ` (${porProv.get(x.c)})` : '') })), 'Todos los proveedores')}</div>
      <label class="sel-orden">Ordenar <select data-in="${pref}-orden">${ordenes.map(([v, n]) => `<option value="${v}" ${F.orden === v ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
    </div>`;
}
/** Vencimiento para ordenar: sin fecha va al final. */
const venceOrden = (f) => f.fechaVence || '9999-12-31';

function etiquetaEstado(e) {
  const cls = { Pendiente: 'pend', Programada: 'prog', Abonada: 'abon', Cancelada: 'canc', 'Revisión': 'rev' }[e] || '';
  return `<span class="estado ${cls}">${e}</span>`;
}

/** Resumen de una lista: en computadora una línea gris; en el celular, recuadro con los montos en azul. */
const resumenLista = (texto, t, conPunto = true) => {
  const m = [t.CRC ? money(t.CRC, 'CRC') : '', t.USD ? money(t.USD, 'USD') : ''].filter(Boolean);
  return `<div class="resumen-lista ${conPunto ? '' : 'sin-punto'}"><span class="rl-n">${texto}</span><span class="rl-m">${m.length ? m.map((x) => `<b>${x}</b>`).join('<i> · </i>') : '—'}</span></div>`;
};
const totalesTxt = (t) => [t.CRC ? money(t.CRC, 'CRC') : '', t.USD ? money(t.USD, 'USD') : ''].filter(Boolean).join(' · ') || '—';

// ---------------------------------------------------------------- Inicio

const PIN = 'type="password" inputmode="numeric" pattern="[0-9]{4}" maxlength="4" autocomplete="off"';
const iniciales = (n) => esc(n.split(' ').map((p) => p[0]).join('').slice(0, 2));

/** Pantalla de inicio: las personas que usan la aplicación. */
function vistaLogin() {
  const lista = (Sync.usuariosConocidos() || USUARIOS).filter((x) => x.activo !== false);
  const elegido = lista.find((x) => x.usuario === ui.login);
  if (elegido) return vistaClave(elegido);
  const conPin = lista.find((x) => x.usuario === PINUI.usuario);
  const av = ui.avisoSalida;
  return `<section class="centro inicio ${conPin ? 'con-pin' : ''}">
    ${av && !conPin ? `<div class="aviso-salida ${av.ok ? '' : 'pend'}" role="status">✓ ${esc(av.texto)}${av.sub ? `<small>${esc(av.sub)}</small>` : ''}</div>` : ''}
    <img class="logo-inicio" src="img/logo.png" alt="Beneficiadora Santa Eduviges">
    <h1>¿Quién está usando la aplicación?</h1>
    <p class="sub">Toque su nombre y escriba su PIN.</p>
    <div class="usuarios">${lista.map((u) => `
      <button class="tarjeta-usuario ${conPin?.usuario === u.usuario ? 'on' : ''}" data-act="elegir" data-v="${esc(u.usuario)}">
        <span class="avatar grande ${colorUsuario(u.usuario)}" aria-hidden="true">${iniciales(u.nombre)}</span>
        <strong>${esc(u.nombre)}</strong>
      </button>`).join('')}</div>
    ${conPin ? panelPin(conPin) : ''}
  </section>`;
}

/** PIN fijo de entrada (3 números): casillas + teclado (en el celular no se abre el teclado del sistema). */
const PINUI = { usuario: '', valor: '', error: false };
function panelPin(u) {
  const v = PINUI.valor;
  return `<div class="panel-pin">
    <span class="avatar grande pin-avatar ${colorUsuario(u.usuario)}" aria-hidden="true">${iniciales(u.nombre)}</span>
    <strong>${esc(u.nombre)}</strong>
    <span class="sub">${PINUI.error ? '<span class="malo">PIN incorrecto. Intente de nuevo.</span>' : 'Escriba su PIN de 3 números'}</span>
    <label class="pin-cajas ${PINUI.error ? 'error' : ''}"><span class="vh">PIN de ${esc(u.nombre)}</span>
      <input class="pin-real" type="text" inputmode="none" autocomplete="off" maxlength="3" data-in="pin" value="${esc(v)}">
      ${[0, 1, 2].map((i) => `<span class="pin-caja ${i < v.length ? 'llena' : ''} ${i === v.length ? 'actual' : ''}">${i < v.length ? '•' : ''}</span>`).join('')}
    </label>
    <div class="pin-teclado">${[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => `<button type="button" data-act="pin-tecla" data-v="${n}">${n}</button>`).join('')}
      <button type="button" class="suave" data-act="pin-tecla" data-v="borrar">Borrar</button><button type="button" data-act="pin-tecla" data-v="0">0</button><button type="button" class="suave" data-act="pin-tecla" data-v="atras" aria-label="Borrar el último número">⌫</button></div>
    <button class="btn-link" data-act="elegir" data-v="">← Elegir otro usuario</button>
  </div>`;
}
/** Mientras se escribe, solo se actualizan las casillas (la pantalla de inicio no se redibuja, así no se pierde el foco). */
function pintarPin() {
  const inp = document.querySelector('.pin-real');
  if (!inp) { render(); return; }
  if (inp.value !== PINUI.valor) inp.value = PINUI.valor;
  const cajas = inp.closest('.pin-cajas');
  cajas.classList.toggle('error', PINUI.error);
  cajas.querySelectorAll('.pin-caja').forEach((c, i) => {
    c.classList.toggle('llena', i < PINUI.valor.length);
    c.classList.toggle('actual', i === PINUI.valor.length);
    c.textContent = i < PINUI.valor.length ? '•' : '';
  });
  const sub = inp.closest('.panel-pin').querySelector('.sub');
  if (sub && !PINUI.error) sub.textContent = 'Escriba su PIN de 3 números';
  if (document.activeElement !== inp) inp.focus({ preventScroll: true });
}
function ponerPin(valor) {
  PINUI.valor = String(valor).replace(/\D/g, '').slice(0, 3);
  if (PINUI.valor) PINUI.error = false;
  if (PINUI.valor.length < 3) { pintarPin(); return; }
  const u = PINUI.usuario;
  if (PINES[u] && PINUI.valor === PINES[u]) {
    Object.assign(PINUI, { usuario: '', valor: '', error: false });
    if (!Sync.conexion()) { ui.login = u; render(); return; }
    render();
    entrarComo(u);
  } else {
    Object.assign(PINUI, { valor: '', error: true });
    render();
    setTimeout(() => document.querySelector('.pin-real')?.focus({ preventScroll: true }), 0);
  }
}

/** Solo la primera vez en un dispositivo: la contraseña del servicio. */
function vistaClave(u) {
  return `<section class="centro">
    <span class="avatar grande ${colorUsuario(u.usuario)}" aria-hidden="true">${iniciales(u.nombre)}</span>
    <h1>${esc(u.nombre)}</h1>
    <p class="sub">Primera vez en este dispositivo: escriba la contraseña del servicio. Solo se pide una vez; después se entra tocando el nombre.</p>
    <form class="form-login" data-form="login">
      <input type="hidden" name="usuario" value="${esc(u.usuario)}">
      ${API_URL ? '' : '<label>Dirección del servicio <input name="url" type="url" required placeholder="https://script.google.com/macros/s/…/exec" autocomplete="off"></label>'}
      <label>Contraseña del servicio <input name="servicio" type="password" required autocomplete="off" autofocus>
        <span class="ayuda">La tiene Jonathan.</span></label>
      <button class="btn primario grande" type="submit">Entrar</button>
    </form>
    <p class="nota"><button class="btn-link" data-act="elegir" data-v="">← Elegir otro usuario</button></p>
  </section>`;
}

function formConexion(url = '') {
  return `<form class="form-login" data-form="conexion">
      <label>Dirección del servicio <input name="url" type="url" required value="${esc(url)}" placeholder="https://script.google.com/macros/s/…/exec" autocomplete="off"></label>
      <label>Contraseña del servicio <input name="clave" type="password" required autocomplete="off"></label>
      <button class="btn primario" type="submit">Guardar conexión</button>
    </form>`;
}

/** La conexión solo se muestra después de escribir la contraseña del servicio. */
function dialogoConexion(desbloqueada = false) {
  const c = Sync.conexion();
  const cuerpo = !desbloqueada && c
    ? `<form class="form-login" data-form="ver-conexion">
        <label>Contraseña del servicio <input name="clave" type="password" required autocomplete="off" autofocus></label>
        <button class="btn primario" type="submit">Ver conexión</button>
      </form>`
    : `${c ? `<p class="sub">Dirección actual:</p><p class="mono caja-url">${esc(c.url)}</p>
        <p class="sub">Para cambiarla, escriba la nueva dirección y la contraseña del servicio.</p>` : ''}
      ${formConexion(c?.url || API_URL)}`;
  abrirDialogo(`
    <header class="dlg-cab"><div><h2>Conexión con Google Sheets</h2>
      <p class="sub">Dirección del servicio y contraseña del servicio de este dispositivo.</p></div>
      <button class="btn-cerrar" data-act="cerrar" aria-label="Cerrar">×</button></header>
    <div class="dlg-cuerpo">${cuerpo}</div>`);
}

function vistaCargando() {
  const e = Sync.estado;
  const error = e.red === 'error' || e.red === 'offline';
  return `<section class="centro">
    <div class="cargando" aria-hidden="true"></div>
    <h1>${error ? 'No se pudieron traer los datos' : 'Cargando datos de Google Sheets…'}</h1>
    <p class="sub">${error ? (e.red === 'offline' ? 'Este dispositivo no tiene internet. La primera carga necesita conexión.' : esc(e.error)) : 'La primera vez en este dispositivo tarda unos segundos.'}</p>
    ${error ? '<button class="btn" data-act="sync-ahora">Reintentar</button>' : ''}
  </section>`;
}

function vistaBienvenida() {
  return `<section class="centro">
    <h1>La hoja de Google no tiene facturas</h1>
    <p class="sub">${S.esAdmin() ? 'Puede cargar el Excel de cuentas por pagar desde Configuración.' : 'Un administrador debe cargar los datos. Cuando lo haga, aparecerán aquí solos.'}</p>
    ${S.esAdmin() ? '<a class="btn primario" href="#/config">Ir a Configuración</a>' : '<button class="btn" data-act="sync-ahora">Revisar ahora</button>'}
  </section>`;
}

// ---------------------------------------------------------------- Programar pagos (Norman)

function facturasParaProgramar() {
  const { soc, mon, q } = ui.prog;
  const texto = q.trim().toLowerCase();
  return S.conSaldo().filter((f) => {
    if (soc && f.sociedad !== soc) return false;
    if (mon && f.moneda !== mon) return false;
    if (texto) {
      const p = S.proveedor(f.codigo);
      if (!(`${p.nombre} ${p.alias} ${f.documento}`.toLowerCase().includes(texto))) return false;
    }
    return true;
  });
}

function vistaProgramar() {
  const P = ui.prog;
  if (!P.fecha) P.fecha = hoyISO();
  const base = facturasParaProgramar();
  const lista = base.filter((f) => (!P.tramo || tramoDe(f) === P.tramo) && (!P.prov || String(f.codigo) === String(P.prov)));
  const grupos = new Map();
  for (const f of lista) {
    const k = f.codigo + '|' + f.sociedad + '|' + f.moneda;
    if (!grupos.has(k)) grupos.set(k, []);
    grupos.get(k).push(f);
  }
  const porNombre = (a, b) => S.proveedor(a[0].codigo).nombre.localeCompare(S.proveedor(b[0].codigo).nombre);
  const ordenados = [...grupos.values()]
    .map((fs) => fs.sort((a, b) => venceOrden(a).localeCompare(venceOrden(b))))
    .sort(P.orden === 'nombre' ? porNombre
      : P.orden === 'monto' ? (a, b) => (a[0].moneda === b[0].moneda ? 0 : a[0].moneda === 'CRC' ? -1 : 1) || (S.totales(b)[b[0].moneda] - S.totales(a)[a[0].moneda]) || porNombre(a, b)
      : (a, b) => venceOrden(a[0]).localeCompare(venceOrden(b[0])) || porNombre(a, b));

  const programado = S.programacionesPendientes()
    .map((p) => ({ p, f: S.factura(p.facturaId) })).filter((x) => x.f)
    .sort((a, b) => a.p.fechaPago.localeCompare(b.p.fechaPago));

  return `
  <div class="titulo-vista">
    <div>
      <h1>Programar pagos</h1>
      <p class="sub">Marque las facturas, escriba cuánto pagar de cada una (si es menos del saldo, queda como abono) y elija la fecha.</p>
    </div>
  </div>
  ${totalesProgramado('Ya enviado a pagar, pendiente de aplicar')}

  <div class="filtros">
    <div class="fila-chips" role="group" aria-label="Sociedad">${chipsSociedad('p-soc', P.soc)}</div>
    <div class="fila-chips" role="group" aria-label="Moneda">${chip('p-mon', '', P.mon, 'Ambas monedas')}${chip('p-mon', 'CRC', P.mon, 'Colones')}${chip('p-mon', 'USD', P.mon, 'Dólares')}</div>
    <div class="fila-busqueda">
      <label class="buscar"><span class="vh">Buscar</span><input type="search" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" enterkeyhint="search" placeholder="Buscar proveedor o número de factura" value="${esc(P.q)}" data-in="p-q"></label>
    </div>
    ${filtrosAntiguedad('p', P, base, [['venc', 'Más vencidas primero'], ['nombre', 'Proveedor A–Z'], ['monto', 'Monto mayor primero']])}
  </div>

  ${resumenLista(`${lista.length} facturas con saldo`, S.totales(lista))}

  <div class="grupos">
    ${ordenados.length ? ordenados.map(grupoProveedor).join('') : '<p class="vacio">No hay facturas con saldo para estos filtros.</p>'}
  </div>

  ${programado.length ? `
  <section class="bloque">
    <h2>Ya programado <span class="sub-inline">${programado.length} facturas, esperando que Jonathan o Daniel las apliquen</span></h2>
    <div class="tabla-scroll"><table class="tabla">
      <thead><tr><th>Pagar el</th><th>Sociedad</th><th>Proveedor</th><th>Factura</th><th class="num">A pagar</th><th>Programó</th><th></th></tr></thead>
      <tbody>${programado.map(({ p, f }) => `<tr>
        <td>${fmtFecha(p.fechaPago)}</td><td>${esc(S.nombreSociedad(f.sociedad))}</td>
        <td>${esc(S.proveedor(f.codigo).nombre)}</td><td>${esc(f.documento)}${p.monto < S.saldo(f) - 0.004 ? ' <span class="tag-abono">abono</span>' : ''}</td>
        <td class="num">${money(p.monto, f.moneda)}</td><td>${esc(p.por)}</td>
        <td><button class="btn chico" data-act="p-quitar" data-v="${p.id}">Quitar</button></td></tr>`).join('')}</tbody>
    </table></div>
  </section>` : ''}

  <div class="barra-envio" id="barra-envio">
    <div class="barra-interior">
      <div id="resumen-sel" class="resumen-sel"></div>
      <label class="fecha-envio">Fecha de pago <input type="date" value="${P.fecha}" data-in="p-fecha"></label>
      <button class="btn primario" data-act="p-enviar" id="btn-enviar">Enviar a pagar</button>
    </div>
  </div>`;
}

function grupoProveedor(fs) {
  const f0 = fs[0];
  const prov = S.proveedor(f0.codigo);
  const t = S.totales(fs);
  return `<section class="grupo">
    <header class="grupo-cab">
      <div><h3>${esc(prov.nombre)}${prov[f0.moneda === 'USD' ? 'ibanUSD' : 'ibanCRC'] ? '' : ' <span class="tag-sin" title="Antes de pagar por banco hay que agregar su cuenta IBAN">sin IBAN</span>'}</h3><span class="sub">${esc(S.nombreSociedad(f0.sociedad))} · ${MONEDAS[f0.moneda].nombre} · ${fs.length} ${fs.length === 1 ? 'factura' : 'facturas'}</span></div>
      <div class="grupo-tot">${money(t[f0.moneda], f0.moneda)}
        <button class="btn chico" data-act="p-todas" data-v="${fs.map((f) => f.id).join(',')}">Marcar todas</button></div>
    </header>
    <div class="filas-fact">${fs.map(filaProgramar).join('')}</div>
  </section>`;
}

function filaProgramar(f) {
  const prog = S.programacionDe(f);
  const s = S.saldo(f);
  const sel = ui.prog.sel.has(f.id);
  if (prog) {
    return `<div class="fila-fact programada">
      <span class="ck"><input type="checkbox" disabled aria-label="Factura ${esc(f.documento)} ya programada"></span>
      <span class="doc">Fact. ${esc(f.documento)}</span>
      <span class="venc">${f.fechaVence ? fmtFecha(f.fechaVence) : ''} ${etiquetaDias(f)}</span>
      <span class="saldo">${money(s, f.moneda)}</span>
      <span class="apagar"><span class="estado prog">Programada ${money(prog.monto, f.moneda)} · ${fmtFecha(prog.fechaPago)}</span>
        ${f.revision ? `<button class="btn-revision on" data-act="p-revisar" data-v="${f.id}" title="${esc(f.observaciones || 'Pidió revisar')}">En revisión · quitar</button>`
          : `<button class="btn-revision" data-act="p-revisar" data-v="${f.id}">Pedir revisión</button>`}</span>
    </div>`;
  }
  return `<div class="fila-fact ${sel ? 'marcada' : ''}" data-fila="${f.id}">
    <label class="ck"><input type="checkbox" data-in="p-sel" data-v="${f.id}" ${sel ? 'checked' : ''}><span class="vh">Pagar factura ${esc(f.documento)}</span></label>
    <span class="doc">Fact. ${esc(f.documento)}${S.movimientosDe(f).length ? ` <span class="tag-abono" title="Ya tiene abonos">abonada</span>` : ''}
      ${f.revision
        ? `<button class="btn-revision on" data-act="p-revisar" data-v="${f.id}" title="${esc(f.observaciones || 'Pidió revisar')}">En revisión · quitar</button>`
        : `<button class="btn-revision" data-act="p-revisar" data-v="${f.id}">Pedir revisión</button>`}</span>
    <span class="venc">${f.fechaVence ? fmtFecha(f.fechaVence) : ''} ${etiquetaDias(f)}</span>
    <span class="saldo">${money(s, f.moneda)}</span>
    <span class="apagar">${sel ? `<label><span class="vh">Monto a pagar de la factura ${esc(f.documento)}</span>
      <span class="input-moneda"><span>${MONEDAS[f.moneda].simbolo}</span><input type="text" inputmode="decimal" data-monto value="${esc(ui.prog.sel.get(f.id))}" data-in="p-monto" data-v="${f.id}"></span></label>
      <span class="tipo-pago" id="tipo-${f.id}"></span>` : ''}</span>
  </div>`;
}

/** Actualiza la barra inferior sin redibujar la pantalla (para no perder el foco al escribir). */
function actualizarBarra() {
  const $res = document.getElementById('resumen-sel');
  if (!$res) return;
  const tot = { CRC: 0, USD: 0 };
  let n = 0, errores = 0;
  for (const [id, txt] of ui.prog.sel) {
    const f = S.factura(id);
    if (!f) continue;
    n++;
    const m = parseMonto(txt), s = S.saldo(f);
    const $tipo = document.getElementById('tipo-' + id);
    const $in = document.querySelector(`[data-in="p-monto"][data-v="${id}"]`);
    let tipo = '', malo = false;
    if (!(m > 0)) { tipo = 'Escriba el monto'; malo = true; }
    else if (m > s + 0.004) { tipo = 'Mayor que el saldo'; malo = true; }
    else if (m < s - 0.004) tipo = `Abono · quedan ${money(s - m, f.moneda)}`;
    else tipo = 'Total';
    if ($tipo) { $tipo.textContent = tipo; $tipo.className = 'tipo-pago ' + (malo ? 'malo' : tipo === 'Total' ? 'total' : 'abono'); }
    if ($in) $in.classList.toggle('malo', malo);
    if (malo) errores++; else tot[f.moneda] = round2(tot[f.moneda] + m);
  }
  $res.innerHTML = n
    ? `<strong>${n} ${n === 1 ? 'factura marcada' : 'facturas marcadas'}</strong><span>${totalesTxt(tot)}</span>${errores ? `<span class="malo">${errores} con monto por corregir</span>` : ''}`
    : '<span class="sub">Marque las facturas que se van a pagar</span>';
  document.getElementById('btn-enviar').disabled = !n || errores > 0;
  document.getElementById('barra-envio').classList.toggle('activa', n > 0);
}

// ---------------------------------------------------------------- Por aplicar (Jonathan y Daniel)

const porRevisar = () => S.conSaldo().filter((f) => f.revision);

function seccionRevisar() {
  const lista = porRevisar().sort((a, b) => (a.fechaVence || '').localeCompare(b.fechaVence || ''));
  if (!lista.length) return '';
  return `<section class="lote revisar">
    <header class="lote-cab">
      <div><span class="eyebrow">Pedido por Norman</span><h2>Facturas para revisar</h2>
        <span class="sub">${lista.length} ${lista.length === 1 ? 'factura' : 'facturas'} · verifique que el registro esté bien y que no se haya pagado antes. Si todo está bien, márquela como revisada y pasa a pagarse aquí en «Por aplicar».</span></div>
    </header>
    <div class="tabla-scroll"><table class="tabla">
      <thead><tr><th>Sociedad</th><th>Proveedor</th><th>Factura</th><th class="num">Saldo</th><th class="num">A pagar</th><th>Qué revisar</th><th></th></tr></thead>
      <tbody>${lista.map((f) => {
        const p = S.programacionDe(f);
        return `<tr>
        <td>${esc(S.nombreSociedad(f.sociedad))}</td><td>${esc(S.proveedor(f.codigo).nombre)}</td>
        <td><a href="#/aplicar" data-act="f-abrir" data-v="${f.id}">${esc(f.documento)}</a></td>
        <td class="num">${money(S.saldo(f), f.moneda)}</td>
        <td class="num">${p ? `${money(p.monto, f.moneda)}<div class="sub">${fmtFecha(p.fechaPago)}</div>` : '<span class="sub">sin programar</span>'}</td>
        <td>${esc(f.observaciones) || '<span class="sub">—</span>'}</td>
        <td class="acciones-rev"><button class="btn chico primario" data-act="revisado" data-v="${f.id}">✓ Revisado</button>
          ${p ? `<button class="btn chico" data-act="rev-devolver" data-v="${f.id}">Devolver a Norman</button>` : ''}</td></tr>`;
      }).join('')}</tbody>
    </table></div>
  </section>`;
}

function dialogoPedirRevision(id) {
  const f = S.factura(id);
  const prog = S.programacionDe(f);
  const s = S.saldo(f);
  const marcado = ui.prog.sel.get(f.id);
  abrirDialogo(`
    <header class="dlg-cab"><div><h2>Pedir revisión · Factura ${esc(f.documento)}</h2>
      <p class="sub">${esc(S.proveedor(f.codigo).nombre)} · ${esc(S.nombreSociedad(f.sociedad))} · saldo ${money(s, f.moneda)}</p></div>
      <button class="btn-cerrar" data-act="cerrar" aria-label="Cerrar">×</button></header>
    <form class="dlg-cuerpo form-grid" data-form="pedir-revision" data-v="${f.id}">
      ${prog ? `<p class="ancho sub">Ya está programada por ${money(prog.monto, f.moneda)} para el ${fmtFecha(prog.fechaPago)}. No se paga hasta que la revisen.</p>`
        : `<label>Monto a pagar <input type="text" name="monto" inputmode="decimal" data-monto value="${esc(marcado || fmtNum(s))}" required></label>
      <label>Fecha de pago <input type="date" name="fecha" value="${ui.prog.fecha || hoyISO()}" required></label>`}
      <label class="ancho">¿Qué hay que revisar? <span class="sub-inline">opcional</span> <input name="nota" value="${esc(f.observaciones)}" placeholder="Ej. ¿ya se pagó? confirmar el monto"></label>
      <p class="ancho sub">Jonathan, Fernando y Daniel la verán en «Por aplicar». Cuando la marquen como revisada, queda lista para pagar.</p>
      <div class="ancho"><button class="btn primario" type="submit">Pedir revisión</button></div>
    </form>`);
}

function dialogoDevolverRevision(id) {
  const f = S.factura(id);
  abrirDialogo(`
    <header class="dlg-cab"><div><h2>Devolver a Norman · Factura ${esc(f.documento)}</h2>
      <p class="sub">${esc(S.proveedor(f.codigo).nombre)} · ${esc(S.nombreSociedad(f.sociedad))}</p></div>
      <button class="btn-cerrar" data-act="cerrar" aria-label="Cerrar">×</button></header>
    <form class="dlg-cuerpo form-grid" data-form="devolver-revision" data-v="${f.id}">
      <label class="ancho">¿Qué encontró? <input name="motivo" required placeholder="Ej. ya estaba pagada, el monto no coincide"></label>
      <p class="ancho sub">El pago sale de «Por aplicar» y no se paga. Norman ve el motivo en las observaciones de la factura.</p>
      <div class="ancho"><button class="btn primario" type="submit">Devolver</button></div>
    </form>`);
}

function vistaAplicar() {
  const lotes = S.lotesPendientes();
  const A = ui.apVer, visibles = lotes.filter((l) => (!A.soc || l.sociedad === A.soc) && (!A.mon || l.moneda === A.mon));
  // Se quitan las marcas de lo que ya no se puede enviar (aplicado, devuelto, enviado, pasado a Manual u oculto por el filtro).
  const sirven = new Set(visibles.flatMap((l) => { const x = partesLote(l); return x.banco.flatMap((ln) => ln.items.map(({ p }) => p.id)); }));
  for (const id of [...ui.apSel]) if (!sirven.has(id)) ui.apSel.delete(id);
  const todosAplicados = S.lotesAplicados();
  const faltan = todosAplicados.filter((l) => !S.contaDe(l));
  const filtro = ui.apFiltro || 'faltan';
  const lista = filtro === 'faltan' ? faltan : filtro === 'registrados' ? todosAplicados.filter((l) => S.contaDe(l)) : todosAplicados;
  const limite = ui.apLimite || 15;
  const hechos = filtro === 'faltan' ? lista : lista.slice(0, limite);
  // Precarga en segundo plano los comprobantes de estos pagos (para que «Compartir» salga rápido).
  clearTimeout(ui.tPrecarga);
  ui.tPrecarga = setTimeout(() => {
    const ids = [];
    for (const l of hechos.slice(0, 8)) {
      ids.push(S.adjLote(l.id)?.id);
      try { for (const y of JSON.parse(l.detalle || '[]')) ids.push(S.docLinea(l.id, y.codigo)?.archivo?.id); } catch { /* sin detalle */ }
    }
    // 1.40.0: en computadora, también los PDF de las facturas por aplicar (máximo 10, de uno en uno).
    if (esComputadora()) {
      const pdfs = [];
      for (const l of lotes) for (const ln of l.lineas || []) for (const x of ln.items || []) {
        const id = S.pdfFactura(x.f?.id)?.id;
        if (id && !pdfs.includes(id)) pdfs.push(id);
      }
      ids.push(...pdfs.slice(0, 10));
    }
    Sync.precargarArchivos(ids);
  }, 1500);
  return `
  <div class="titulo-vista">
    <div>
      <h1>Por aplicar</h1>
      <p class="sub">Lo que Norman programó, agrupado por sociedad, moneda y fecha. Cada grupo genera un archivo para el banco.</p>
    </div>
  </div>
  ${totalesProgramado('Total por aplicar')}
  ${seccionRevisar()}
  ${lotes.length ? filtroAplicar(lotes, visibles) : ''}
  ${lotes.length ? visibles.map(tarjetaLote).join('') || '<p class="vacio">No hay pagos por aplicar de esa sociedad y moneda.</p>' : `<p class="vacio grande">No hay pagos programados pendientes. Cuando Norman programe pagos, aparecerán aquí.</p>`}

  ${todosAplicados.length ? `<section class="bloque aplicados">
    <h2>Aplicados recientemente</h2>
    <p class="sub">Toque un pago para adjuntar los comprobantes y compartir el aviso de pago con cada proveedor.</p>
    ${faltan.length ? `<div class="ap-conta-aviso">⚠ <b>${faltan.length} ${faltan.length === 1 ? 'pago aplicado falta' : 'pagos aplicados faltan'} en el sistema contable</b> · ${['CRC', 'USD'].map((m) => { const t = round2(faltan.filter((l) => l.moneda === m).reduce((a, l) => a + Number(l.total || 0), 0)); return t ? money(t, m) : ''; }).filter(Boolean).join(' · ')}</div>` : ''}
    <div class="chips ap-filtros">
      <button class="chip ${filtro === 'faltan' ? 'on' : ''}" data-act="ap-filtro" data-v="faltan">Faltan en contabilidad <span class="n">${faltan.length}</span></button>
      <button class="chip ${filtro === 'registrados' ? 'on' : ''}" data-act="ap-filtro" data-v="registrados">Ya registrados</button>
      <button class="chip ${filtro === 'todos' ? 'on' : ''}" data-act="ap-filtro" data-v="todos">Todos</button>
    </div>
    ${hechos.length ? hechos.map(tarjetaAplicado).join('') : `<p class="vacio">${filtro === 'faltan' ? '✓ Todo lo aplicado ya está registrado en el sistema contable.' : 'No hay pagos aplicados.'}</p>`}
    ${filtro !== 'faltan' && lista.length > hechos.length ? `<button class="btn" data-act="ap-mas">Ver más (${lista.length - hechos.length} más)</button>` : ''}
  </section>` : ''}
  ${barraMarcados()}`;
}

// ---------------------------------------------------------------- Por aplicar: filtro y pagos marcados (1.41.0)

/** Días que hace que pasó la fecha (0 si es hoy o futura). */
const diasPasados = (iso) => Math.max(0, Math.round((Date.parse(hoyISO() + 'T12:00:00') - Date.parse(iso + 'T12:00:00')) / 864e5) || 0);
/** Fecha que lleva el .txt: la del grupo, o la de hoy si la del grupo ya pasó. */
const fechaTxt = (l) => (l.fecha < hoyISO() ? hoyISO() : l.fecha);
const marcados = () => (ui.apSel.size ? S.porEnviar().filter(({ p }) => ui.apSel.has(p.id)) : []);

function filtroAplicar(lotes, visibles) {
  const A = ui.apVer, tot = ['CRC', 'USD'].map((m) => { const t = round2(visibles.filter((l) => l.moneda === m).reduce((a, l) => a + partesLote(l).pendientes.concat(partesLote(l).enviadas.map((x) => x.ln)).reduce((b, x) => b + x.total, 0), 0)); return t ? money(t, m) : ''; }).filter(Boolean).join(' · ');
  return `<div class="filtros ap-ver">
    <div class="fila-chips" role="group" aria-label="Sociedad"><span class="lbl">Sociedad</span>${chip('av-soc', '', A.soc, 'Todas')}${sociedadesOrdenadas().map((k) => chip('av-soc', k, A.soc, esc(S.nombreSociedad(k)))).join('')}</div>
    <div class="fila-chips" role="group" aria-label="Moneda"><span class="lbl">Moneda</span>${chip('av-mon', '', A.mon, 'Ambas')}${chip('av-mon', 'CRC', A.mon, 'Colones')}${chip('av-mon', 'USD', A.mon, 'Dólares')}
      ${A.soc || A.mon ? `<span class="sub">${visibles.length} de ${lotes.length} grupos${tot ? ' · <b>' + tot + '</b>' : ''}</span>` : ''}</div>
  </div>`;
}

function barraMarcados() {
  const M = marcados();
  if (!M.length) return '';
  const { f } = M[0], total = round2(M.reduce((t, x) => t + x.p.monto, 0)), nProv = new Set(M.map((x) => x.f.codigo)).size;
  return `<div class="barra-envio barra-varias"><div class="barra-interior">
    <div class="resumen-sel"><b>${M.length} ${M.length === 1 ? 'factura marcada' : 'facturas marcadas'}</b> · ${nProv} ${nProv === 1 ? 'proveedor' : 'proveedores'} · ${esc(S.nombreSociedad(f.sociedad))} · ${MONEDAS[f.moneda].nombre} · <b>${money(total, f.moneda)}</b></div>
    <button class="btn" data-act="ap-sel-quitar">Quitar marcas</button>
    <button class="btn primario" data-act="ap-sel-txt">Generar .txt con fecha de hoy (${fmtFecha(hoyISO())})</button>
  </div></div>`;
}

function dialogoMarcados() {
  const l = S.loteMarcados([...ui.apSel], hoyISO());
  if (l.error) { avisar(l.error, 'error'); render(); return; }
  const nFact = l.lineas.reduce((t, x) => t + x.items.length, 0), conBCT = S.esBeneficiadora(l.sociedad);
  abrirDialogo(`<header class="dlg-cab"><div><h2>Generar archivo del banco</h2>
      <p class="sub">${esc(S.nombreSociedad(l.sociedad))} · ${MONEDAS[l.moneda].nombre} · ${nFact} ${nFact === 1 ? 'factura' : 'facturas'} · ${l.lineas.length} ${l.lineas.length === 1 ? 'proveedor' : 'proveedores'}</p></div>
      <button class="btn-cerrar" data-act="cerrar" aria-label="Cerrar">×</button></header>
    <form class="dlg-cuerpo ap-marcados" data-form="ap-marcados">
      <div class="am-cab">
        <label>Fecha del pago (va en el .txt) <input type="date" name="fecha" value="${hoyISO()}" min="${hoyISO()}" required></label>
        ${conBCT ? `<div class="am-banco"><span class="lbl">Banco</span><span class="seg" role="radiogroup" aria-label="Banco"><label><input type="radio" name="bancoArchivo" value="BCR" checked data-in="am"> BCR</label><label><input type="radio" name="bancoArchivo" value="BCT" data-in="am"> BCT</label></span></div>` : ''}
        <label class="am-bcr">Consecutivo <input type="text" name="consecutivo" inputmode="numeric" maxlength="3" value="${S.siguienteConsecutivo(l.sociedad)}">
          <span class="sub">Último usado: ${S.bancoSoc(l.sociedad).ultimo ? c3(S.bancoSoc(l.sociedad).ultimo) : '—'}</span></label>
      </div>
      ${l.lineas.map((ln) => `<div class="am-prov" data-cod="${esc(ln.codigo)}">
        <div class="am-prov-cab"><b>${esc(ln.prov.nombre)}</b><b class="am-tot">${money(ln.total, l.moneda)}</b></div>
        <div class="sub">${ln.items.map(({ p, f }) => `${esc(f.documento)}: ${money(p.monto, f.moneda)}${p.fechaPago !== hoyISO() ? ` <span class="ap-viejo">${p.fechaPago < hoyISO() ? 'era' : 'es'} del ${fmtFecha(p.fechaPago).slice(0, 5)}</span>` : ''}`).join(' · ')}</div>
        <div class="sub-fila"><span class="sub-campo"><span class="lb">IBAN</span>${ln.iban ? `<span class="mono">${fmtIBAN(ln.iban)}</span>` : '<span class="malo">sin IBAN</span>'}</span>
          <label class="sub-campo"><span class="lb">Intereses / otros</span><input class="mini" type="text" inputmode="decimal" data-monto name="ext_${esc(ln.codigo)}" value="${ln.extra ? fmtNum(ln.extra) : ''}" placeholder="0,00" data-in="am"></label>
          <label class="sub-campo sub-ancho"><span class="lb">Descripción</span><input type="text" name="desc_${esc(ln.codigo)}" value="${esc(ln.descripcion)}" data-auto="${ln.descripcion === ln.sugerida ? 1 : ''}" data-in="am-desc"></label>
          ${conBCT ? `<label class="sub-campo sub-ancho am-bct" hidden><span class="lb">Concepto</span><input type="text" name="conc_${esc(ln.codigo)}" value="${esc(ln.concepto || '')}"></label>` : ''}</div></div>`).join('')}
      <div class="aviso" id="am-prob" hidden></div>
      <pre class="txt" id="am-txt" hidden></pre>
      <div class="acciones-fila am-pie"><b class="am-total">Total <span id="am-total">${money(l.total, l.moneda)}</span></b>
        <button class="btn" type="button" data-act="cerrar">Cancelar</button>
        <button class="btn" type="button" data-act="am-ver">Ver contenido</button>
        <button class="btn primario" type="submit">Descargar archivo para el banco (.txt)</button></div>
    </form>`);
  pintarMarcados();
}

/** Lote de la ventana con lo que hay escrito en este momento. */
function leerMarcados() {
  const form = document.querySelector('form[data-form="ap-marcados"]');
  if (!form) return null;
  const campos = {}, bct = form.bancoArchivo?.value === 'BCT';
  for (const d of form.querySelectorAll('.am-prov')) {
    const c = d.dataset.cod, x = form.elements['ext_' + c].value.trim(), desc = form.elements['desc_' + c], n = x ? parseMonto(x) : 0;
    if (!(n >= 0)) return { form, bct, l: { error: 'Monto de intereses inválido' } };
    campos[c] = { extra: round2(n), descripcion: desc.dataset.auto ? '' : desc.value, concepto: form.elements['conc_' + c]?.value };
  }
  return { form, bct, l: S.loteMarcados([...ui.apSel], form.fecha.value, campos) };
}

/** Actualiza totales, descripciones sugeridas y avisos sin redibujar la ventana. */
function pintarMarcados() {
  const r = leerMarcados();
  if (!r) return;
  const { form, bct, l } = r, prob = l.error ? [l.error] : bct ? problemasBCT(l) : S.problemasLote(l);
  for (const ln of l.lineas || []) {
    form.querySelector(`.am-prov[data-cod="${CSS.escape(String(ln.codigo))}"] .am-tot`).textContent = money(ln.total, l.moneda);
    const d = form.elements['desc_' + ln.codigo];
    if (d.dataset.auto) d.value = ln.sugerida;
  }
  if (!l.error) document.getElementById('am-total').textContent = money(l.total, l.moneda);
  form.querySelectorAll('.am-bct').forEach((x) => { x.hidden = !bct; });
  form.querySelectorAll('.am-bcr').forEach((x) => { x.hidden = bct; });
  const $p = document.getElementById('am-prob');
  $p.hidden = !prob.length;
  $p.innerHTML = prob.length ? `<strong>Para generar el archivo falta:</strong><ul>${prob.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : '';
  form.querySelector('[type=submit]').disabled = prob.length > 0;
  form.querySelector('[data-act="am-ver"]').disabled = prob.length > 0;
  document.getElementById('am-txt').hidden = true;
}

function enviarMarcados() {
  const r = leerMarcados();
  if (!r) return;
  const { form, bct, l } = r;
  if (l.error) { avisar(l.error, 'error'); return; }
  if (!l.fecha || l.fecha < hoyISO()) { avisar('La fecha del pago debe ser hoy o una fecha futura', 'error'); form.fecha.focus(); return; }
  const prob = bct ? problemasBCT(l) : S.problemasLote(l);
  if (prob.length) { avisar(prob.join(' '), 'error'); return; }
  const n = bct ? null : leerConsecutivo(form.consecutivo);
  if (!bct && !n) return;
  const nFact = l.lineas.reduce((t, x) => t + x.items.length, 0);
  try { if (bct) descargarBCT(l, `_${nFact}FACT`); else descargarTxt(l, n); } catch (err) { avisar(err.message, 'error'); return; }
  if (!resultado(S.enviarLineas(l.lineas, { fecha: l.fecha, consecutivo: n, banco: bct ? 'BCT' : 'BCR' }), `Archivo descargado con fecha ${fmtFecha(l.fecha)}${n ? ` (consecutivo ${c3(n)})` : ''} · quedó «Enviado al banco · esperando comprobante»`)) return;
  ui.apSel.clear();
  cerrarDialogo(); render();
}

// 1.36.0: lo que Norman ya programó y todavía no se ha aplicado (incluye lo enviado al banco esperando comprobante),
// en colones y en dólares, con el detalle por sociedad. Sale arriba de «Programar pagos» y de «Por aplicar».
function totalesProgramado(titulo) {
  let nRev = 0;
  const t = { CRC: 0, USD: 0 }, n = { CRC: 0, USD: 0 }, provs = { CRC: new Set(), USD: new Set() }, porSoc = new Map();
  for (const p of S.programacionesPendientes()) {
    const f = S.factura(p.facturaId);
    if (!f || t[f.moneda] == null) continue;
    if (f.revision) nRev++; // pedidas a revisión: también cuentan (siguen programadas)
    t[f.moneda] += p.monto; n[f.moneda]++; provs[f.moneda].add(f.codigo);
    if (!porSoc.has(f.sociedad)) porSoc.set(f.sociedad, { CRC: 0, USD: 0 });
    porSoc.get(f.sociedad)[f.moneda] += p.monto;
  }
  const nTot = n.CRC + n.USD;
  if (!nTot) return '';
  const nProv = new Set([...provs.CRC, ...provs.USD]).size;
  const abierto = !!ui.totProgAbierto;
  const caja = (mon, nombre) => `<div class="tp-caja"><span class="tp-l">${nombre}</span><strong class="tp-v">${t[mon] ? money(round2(t[mon]), mon) : '—'}</strong>
      <span class="tp-s">${n[mon]} ${n[mon] === 1 ? 'factura' : 'facturas'}</span></div>`;
  const socs = sociedadesOrdenadas().filter((k) => porSoc.has(k));
  const m = (v, mon) => (v ? money(round2(v), mon) : '<span class="tenue">—</span>');
  return `<section class="tot-prog">
    <div class="tp-fila">
      <span class="tp-tit">${esc(titulo)}</span>
      ${caja('CRC', 'Colones')}${caja('USD', 'Dólares')}
      <span class="sub">${nTot} ${nTot === 1 ? 'factura' : 'facturas'} · ${nProv} ${nProv === 1 ? 'proveedor' : 'proveedores'}${nRev ? ` · <span class="tp-rev">${nRev} en revisión</span>` : ''}</span>
      <button type="button" class="btn chico tp-btn" data-act="tot-prog" aria-expanded="${abierto}">${abierto ? 'Ocultar ▴' : 'Ver por sociedad ▾'}</button>
    </div>
    ${abierto ? `<div class="tp-tabla-scroll"><table class="tp-tabla"><thead><tr><th>Sociedad</th><th class="num">Colones</th><th class="num">Dólares</th></tr></thead>
      <tbody>${socs.map((k) => `<tr><td><span class="tp-largo">${esc(nombreLegalSociedad(k))}</span><span class="tp-corto">${esc(S.nombreSociedad(k))}</span></td><td class="num">${m(porSoc.get(k).CRC, 'CRC')}</td><td class="num">${m(porSoc.get(k).USD, 'USD')}</td></tr>`).join('')}</tbody>
      <tfoot><tr><td><span class="tp-largo">Total Grupo BSE</span><span class="tp-corto">Total</span></td><td class="num">${m(t.CRC, 'CRC')}</td><td class="num">${m(t.USD, 'USD')}</td></tr></tfoot></table></div>` : ''}
  </section>`;
}

/** Proveedores de un lote pendiente: los que ya se enviaron al banco y los que no. */
/**
 * Divide un lote: lo pendiente y cada archivo ya enviado al banco (un bloque por archivo).
 * Con `grupo`, `enviadas` son solo las líneas de ese archivo.
 */
function partesLote(l, grupo) {
  const pendientes = [], porGrupo = new Map();
  const parte = (ln, items, conExtra) => {
    const facturas = round2(items.reduce((t, x) => t + x.p.monto, 0)), extra = conExtra ? ln.extra : 0;
    return { ...ln, items, facturas, extra, total: round2(facturas + extra), descripcion: ln.descripcion === ln.sugerida ? S.sugerirDescripcion(ln.prov, items, extra) : ln.descripcion };
  };
  // 1.41.0: los archivos nuevos guardan lo que se escribió (descripción, intereses, concepto) junto con el envío.
  const enviada = (ln, items) => {
    const es = items.map((x) => S.envioDe(x.p.id)), e = es.find((x) => x.desc != null);
    if (!e) return items.length === ln.items.length ? ln : parte(ln, items, false);
    const facturas = round2(items.reduce((t, x) => t + x.p.monto, 0)), extra = round2(es.reduce((t, x) => t + (x.extra || 0), 0));
    return { ...ln, enviada: true, items, facturas, extra, total: round2(facturas + extra), descripcion: e.desc, concepto: e.conc || ln.concepto };
  };
  for (const ln of l.lineas) {
    const resto = [], grupos = new Map();
    for (const it of ln.items) {
      const e = S.envioDe(it.p.id);
      if (!e) { resto.push(it); continue; }
      const g = String(e.grupo || 'x');
      if (!grupos.has(g)) grupos.set(g, { e, items: [] });
      grupos.get(g).items.push(it);
    }
    for (const [g, { e, items }] of grupos) {
      if (!porGrupo.has(g)) porGrupo.set(g, { grupo: g, e, lineas: [] });
      porGrupo.get(g).lineas.push(enviada(ln, items));
    }
    if (resto.length) pendientes.push(resto.length === ln.items.length ? ln : parte(ln, resto, true));
  }
  const envios = [...porGrupo.values()].sort((a, b) => String(a.e.fecha).localeCompare(String(b.e.fecha)));
  const elegidos = grupo ? envios.filter((x) => x.grupo === grupo) : envios;
  const enviadas = elegidos.flatMap((x) => x.lineas.map((ln) => ({ ln, e: x.e })));
  const forma = (ln) => ui.forma[l.clave + '|' + ln.codigo] || 'banco';
  return { envios, enviadas, pendientes, banco: pendientes.filter((ln) => forma(ln) === 'banco'), forma };
}

function tarjetaLote(l) {
  const { envios, pendientes, banco, forma } = partesLote(l);
  const nFact = l.lineas.reduce((s, x) => s + x.items.length, 0);
  const id = encodeURIComponent(l.clave);
  const suma = (lns) => round2(lns.reduce((t, x) => t + x.total, 0));
  const subBanco = { ...l, lineas: banco, total: suma(banco) };
  const viejo = pendientes.length ? diasPasados(l.fecha) : 0, M = marcados(), bloqueado = M.length > 0 && (M[0].f.sociedad !== l.sociedad || M[0].f.moneda !== l.moneda);
  const conBCT = S.esBeneficiadora(l.sociedad), bct = bancoDe(l) === 'BCT';
  const problemas = banco.length ? (bct ? problemasBCT(subBanco) : S.problemasLote(subBanco)) : [];
  const facts = (ln, conCk) => ln.items.map(({ p, f }) => `<div>${conCk ? `<label class="ap-ck"><input type="checkbox" data-in="ap-sel" data-v="${p.id}" ${ui.apSel.has(p.id) ? 'checked' : ''} ${bloqueado ? 'disabled' : ''} aria-label="Marcar la factura ${esc(f.documento)}"> ` : ''}${esc(f.documento)}: ${money(p.monto, f.moneda)}${p.monto < S.saldo(f) - 0.004 ? ' <span class="tag-abono">abono</span>' : ''}${conCk ? '</label>' : ''}
      ${`<button class="btn-link" data-act="a-devolver" data-v="${p.id}" title="Devolver a Norman">devolver</button>`}</div>`).join('');
  return `<section class="lote">
    <header class="lote-cab">
      <div>
        <span class="eyebrow">Pagar el ${fmtFecha(l.fecha)}</span>${viejo > 0 ? ` <span class="ap-viejo">hace ${viejo} ${viejo === 1 ? 'día' : 'días'}</span>` : ''}
        <h2>${esc(S.nombreSociedad(l.sociedad))} · ${MONEDAS[l.moneda].nombre}</h2>
        <span class="sub">${l.lineas.length} ${l.lineas.length === 1 ? 'proveedor' : 'proveedores'} · ${nFact} ${nFact === 1 ? 'factura' : 'facturas'} · debita ${l.cuentaDebito ? `<span class="mono">${fmtIBAN(l.cuentaDebito)}</span>` : '<em>cuenta sin configurar</em>'}</span>
      </div>
      <div class="lote-total">${money(round2(suma(pendientes) + envios.reduce((t, x) => t + suma(x.lineas), 0)), l.moneda)}</div>
    </header>
    ${pendientes.length && bloqueado ? `<p class="ap-bloq">🔒 Aquí no se puede marcar: ya está marcando <b>${esc(S.nombreSociedad(M[0].f.sociedad))} · ${MONEDAS[M[0].f.moneda].nombre}</b>.</p>` : ''}
    ${pendientes.length ? `
    <div class="tabla-scroll"><table class="tabla lote-tabla lote-b">
      <thead><tr><th>Proveedor</th><th>Facturas</th><th class="num">Total</th><th>¿Cómo se paga?</th></tr></thead>
      <tbody>${pendientes.map((ln) => {
        // 1.35.0: dos renglones por proveedor. Arriba lo que se revisa; abajo lo que se escribe (banco) o el registro del pago (manual).
        const k = l.clave + '|' + ln.codigo, ke = encodeURIComponent(k), fm = forma(ln);
        const extra = `<label class="sub-campo"><span class="lb">Intereses / otros</span><input class="mini" type="text" inputmode="decimal" data-monto value="${ln.extra ? fmtNum(ln.extra) : ''}" placeholder="0,00" data-in="a-extra" data-lote="${id}" data-v="${esc(ln.codigo)}" aria-label="Intereses u otros cargos para ${esc(ln.prov.nombre)}"></label>`;
        const abajo = fm === 'manual' ? `${extra}
            <label class="sub-campo"><span class="lb">N° comprobante</span><input type="text" id="mc-${ke}" placeholder="Del banco o SINPE" aria-label="Comprobante del pago manual a ${esc(ln.prov.nombre)}" autocomplete="off"></label>
            <span class="sub-campo"><span class="lb">Fecha</span>${inputFechaComp(`id="mf-${ke}" class="fecha-comp"`, 'Fecha del comprobante')}</span>
            ${campoArchivo('man|' + k, 'PDF (opcional)')}
            <button class="btn primario chico" data-act="a-aplicar-manual" data-v="${ke}">Aplicar</button>`
          : `<span class="sub-campo sub-iban"><span class="lb">IBAN</span>${ln.iban ? `<span class="mono">${fmtIBAN(ln.iban)}</span> ${errorIBAN(ln.iban) ? '<span class="malo">inválido</span>' : ''}` : `<button type="button" class="btn-link agregar-iban malo" data-act="iban-rapido" data-v="${esc(ln.codigo)}" data-mon="${l.moneda}" data-docs="${esc(ln.items.map(({ f }) => f.documento).join(' '))}">Agregar IBAN</button>`}</span>
            ${extra}
            <label class="sub-campo sub-ancho"><span class="lb">Descripción</span><input type="text" value="${esc(ln.descripcion)}" data-in="a-desc" data-lote="${id}" data-v="${esc(ln.codigo)}" aria-label="Descripción para ${esc(ln.prov.nombre)}"></label>
            ${bct ? `<label class="sub-campo sub-ancho"><span class="lb">Concepto</span><input type="text" value="${esc(ln.concepto)}" data-in="a-concepto" data-lote="${id}" data-v="${esc(ln.codigo)}" aria-label="Concepto BCT para ${esc(ln.prov.nombre)}"></label>
              ${BCT.faltaBCT(ln).length ? `<span class="malo chico-txt">Falta ${BCT.faltaBCT(ln).join(', ')} · <button type="button" class="btn-link" data-act="pv-abrir" data-v="${esc(ln.codigo)}">completar</button></span>` : ''}` : ''}`;
        const nSel = ln.items.filter(({ p }) => ui.apSel.has(p.id)).length;
        return `<tr class="fila-prov ${fm === 'manual' ? 'fila-manual' : ''} ${nSel ? 'marcada' : ''}">
        <td data-label="Proveedor">${fm === 'manual' ? `<strong>${esc(ln.prov.nombre)}</strong>` : `<label class="ap-ck"><input type="checkbox" data-in="ap-sel-prov" data-v="${ln.items.map(({ p }) => p.id).join(',')}" ${nSel === ln.items.length ? 'checked' : ''} ${nSel && nSel < ln.items.length ? 'data-parcial' : ''} ${bloqueado ? 'disabled' : ''} aria-label="Marcar ${esc(ln.prov.nombre)}"> <strong>${esc(ln.prov.nombre)}</strong></label>`}</td>
        <td class="facts" data-label="Facturas">${facts(ln, fm !== 'manual')}</td>
        <td class="num" data-label="Total"><strong>${money(ln.total, l.moneda)}</strong></td>
        <td class="forma-celda" data-label="¿Cómo se paga?">
          <span class="seg" role="group" aria-label="Cómo se paga ${esc(ln.prov.nombre)}">
            <button type="button" class="${fm === 'banco' ? 'on' : ''}" data-act="a-forma" data-v="${ke}|banco">Banco (.txt)</button><button type="button" class="${fm === 'manual' ? 'on' : ''}" data-act="a-forma" data-v="${ke}|manual">Manual</button></span>
        </td></tr>
        <tr class="fila-sub ${fm === 'manual' ? 'fila-manual' : ''}"><td colspan="4" data-label=""><div class="sub-fila">${abajo}</div></td></tr>`;
      }).join('')}</tbody>
    </table></div>
    ${problemas.length ? `<div class="aviso"><strong>Antes de generar el archivo:</strong><ul>${problemas.map((p) => `<li>${esc(p)}</li>`).join('')}</ul></div>` : ''}
    <div class="lote-acciones">
      <div class="paso">
        <span class="num-paso">1</span>
        ${conBCT && banco.length ? `<span class="seg seg-banco" role="group" aria-label="Banco del archivo"><button type="button" class="${bct ? '' : 'on'}" data-act="a-banco" data-v="${id}|BCR">BCR</button><button type="button" class="${bct ? 'on' : ''}" data-act="a-banco" data-v="${id}|BCT">BCT</button></span>` : ''}
        <span class="sub paso-txt">${banco.length ? `El archivo lleva <b>${banco.length} ${banco.length === 1 ? 'proveedor' : 'proveedores'}</b> · ${money(subBanco.total, l.moneda)}${banco.length < pendientes.length ? ' (sin los pagos manuales)' : ''}` : 'Todos los pagos pendientes de este grupo son manuales.'}</span>
        ${banco.length && !problemas.length && !bct ? `<label class="consec">Consecutivo del archivo <input type="text" inputmode="numeric" maxlength="3" id="consec-${id}" value="${S.siguienteConsecutivo(l.sociedad)}" aria-describedby="consec-ayuda-${id}"></label>
        <span class="sub consec-ayuda" id="consec-ayuda-${id}">Último usado en ${esc(S.nombreSociedad(l.sociedad))}: ${S.bancoSoc(l.sociedad).ultimo ? c3(S.bancoSoc(l.sociedad).ultimo) : '—'}</span>` : ''}
        <button class="btn" data-act="a-ver-txt" data-v="${id}" ${!banco.length || problemas.length ? 'disabled' : ''}>Ver contenido</button>
        <button class="btn oscuro" data-act="a-txt" data-v="${id}" ${!banco.length || problemas.length ? 'disabled' : ''}>${bct ? 'Descargar archivo para el BCT (.txt)' : 'Descargar archivo para el banco (.txt)'}</button>
        ${viejo > 0 && banco.length ? `<span class="sub ap-fecha-hoy">El archivo sale con la fecha de hoy: <b>${fmtFecha(fechaTxt(l))}</b></span>` : ''}
      </div>
    </div>` : ''}
    ${envios.map(({ grupo, e, lineas }) => {
      const g = esc(grupo), k = `${id}-${g}`;
      return `
    <div class="enviado">
      <div class="enviado-cab"><span class="estado-envio">Enviado al banco · esperando comprobante</span>
        <span class="sub">${e.banco === 'BCT' ? '<b>BCT</b> · ' : e.consecutivo ? `${conBCT ? 'BCR · ' : ''}Consecutivo <b>${c3(e.consecutivo)}</b> · ` : ''}generado por ${esc(e.por || '—')} · ${fechaHora(Date.parse(e.fecha))} · ${lineas.length} ${lineas.length === 1 ? 'proveedor' : 'proveedores'} · ${money(round2(lineas.reduce((t, x) => t + x.total, 0)), l.moneda)}</span></div>
      <ul class="enviado-lista">${lineas.map((ln) => `<li><strong>${esc(ln.prov.nombre)}</strong> <span class="sub">${ln.items.map(({ f }) => esc(f.documento)).join(' · ')}</span> <span class="num">${money(ln.total, l.moneda)}</span></li>`).join('')}</ul>
      <div class="paso aplicar">
        <span class="num-paso">2</span>
        <label>Comprobante general del débito <input type="text" id="comp-${k}" placeholder="Del banco" autocomplete="off"></label>
        <label>Fecha <input type="date" id="fecha-${k}" value="${l.fecha}"></label>
        ${campoArchivo('gen|' + l.clave + '|' + grupo, 'PDF del banco (uso interno)')}
        <button class="btn primario" data-act="a-aplicar" data-v="${id}" data-g="${g}">Aplicar pago</button>
      </div>
      <div class="enviado-otras">
        ${e.banco === 'BCT' ? '' : `<button class="btn-link" data-act="a-txt-rechazo" data-v="${id}" data-g="${g}">El banco rechazó el consecutivo: generar con otro</button> ·`}
        <button class="btn-link" data-act="a-txt-otra" data-v="${id}" data-g="${g}">Descargar el archivo otra vez</button> ·
        <button class="btn-link" data-act="a-volver" data-v="${id}" data-g="${g}">Volver a pendiente (si el banco lo rechazó)</button>
      </div>
    </div>`;
    }).join('')}
  </section>`;
}

/** Proveedores pagados en un lote aplicado, con sus facturas (desde los movimientos). */
function lineasAplicado(l) {
  const porProv = new Map();
  for (const m of Object.values(S.datos().movimientos)) {
    if (m.loteId !== l.id) continue;
    const f = S.factura(m.facturaId);
    if (!f) continue;
    if (!porProv.has(f.codigo)) porProv.set(f.codigo, { codigo: f.codigo, prov: S.proveedor(f.codigo), movs: [], total: 0 });
    const x = porProv.get(f.codigo);
    x.movs.push({ m, f });
    x.total = round2(x.total + m.monto);
  }
  return [...porProv.values()].sort((a, b) => a.prov.nombre.localeCompare(b.prov.nombre));
}

/** 1.38.0: «Falta en contabilidad» + «Ya lo registré», o la marca verde de registrado. */
function marcaConta(l) {
  const c = S.contaDe(l);
  if (!c) return `<span class="ap-conta"><span class="ap-falta">Falta en contabilidad</span><span class="btn chico ap-ya" role="button" tabindex="0" data-act="ap-conta" data-v="${esc(l.id)}">✓ Ya lo registré</span></span>`;
  if (c.anterior) return '<span class="ap-conta"><span class="ap-ok ap-ok-ant" title="Aplicado antes de empezar este control (27/11/2026)">✓ En contabilidad</span></span>';
  const d = new Date(c.fecha);
  const ini = String(c.por || '').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
  return `<span class="ap-conta"><span class="ap-ok" title="Registrado por ${esc(c.por)}">✓ En contabilidad ${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}${ini ? ' · ' + esc(ini) : ''}</span>
    <span class="btn-link ap-deshacer" role="button" tabindex="0" data-act="ap-conta-no" data-v="${esc(l.id)}" title="Volver a «Falta en contabilidad»">deshacer</span></span>`;
}

function tarjetaAplicado(l) {
  const abierto = !!ui.apAbierto[l.id];
  const gen = S.adjLote(l.id);
  const lineas = abierto ? lineasAplicado(l) : [];
  const docs = lineas.map((x) => S.docLinea(l.id, x.codigo));
  const conPdf = abierto ? docs.filter((d) => d.archivo?.id).length : 0;
  return `<div class="aplicado ${abierto ? 'abierto' : ''}">
    <button class="aplicado-cab" data-act="ap-toggle" data-v="${esc(l.id)}" aria-expanded="${abierto}">
      <span>${fmtFecha(l.fecha)}</span><span>${esc(S.nombreSociedad(l.sociedad))} · ${MONEDAS[l.moneda]?.nombre || ''}</span>
      <span class="mono">${esc(l.comprobante)}</span><span class="num">${money(l.total, l.moneda)}</span>
      <span class="sub">${nLineas(l)} ${nLineas(l) === 1 ? 'proveedor' : 'proveedores'} · ${esc(l.aplicadoPor)}</span>${marcaConta(l)}<span aria-hidden="true">${abierto ? '▴' : '▾'}</span></button>
    ${abierto ? `<div class="aplicado-cuerpo">
      <div class="ap-general">📎 <b>Comprobante general del débito</b>
        ${gen?.id ? `<button class="btn-link" data-act="ver-arch" data-v="${esc(gen.id)}">Ver ${esc(gen.nombre)}</button>` : `<label class="adjuntar">Adjuntar PDF<input type="file" accept="application/pdf,image/jpeg,image/png" data-in="ap-gen" data-v="${esc(l.id)}" hidden></label>`}
        <span class="candado">🔒 Solo uso interno · no se comparte</span></div>
      <div class="tabla-scroll"><table class="tabla ap-tabla">
        <thead><tr><th>Proveedor</th><th>Facturas</th><th class="num">Monto</th><th>N° documento del banco</th><th>Comprobante del proveedor</th><th>Aviso de pago</th></tr></thead>
        <tbody>${lineas.map((x, i) => {
          const d = docs[i], v = esc(l.id + '|' + x.codigo);
          return `<tr><td><strong>${esc(x.prov.nombre)}</strong></td><td>${[...new Set(x.movs.map(({ f }) => f.documento))].map(esc).join(' · ')}</td>
          <td class="num">${money(x.total, l.moneda)}</td>
          <td><input type="text" class="mini-doc" value="${esc(d.documento || '')}" placeholder="opcional" data-in="ap-doc" data-v="${v}" aria-label="N° de documento del banco para ${esc(x.prov.nombre)}"></td>
          <td>${d.archivo?.id ? `<button class="btn-link" data-act="ver-arch" data-v="${esc(d.archivo.id)}">✓ ${esc(d.archivo.nombre)}</button>
              <label class="btn-link cambiar">cambiar<input type="file" accept="application/pdf,image/jpeg,image/png" data-in="ap-pdf" data-v="${v}" hidden></label>`
            : `<label class="adjuntar">📎 Adjuntar PDF<input type="file" accept="application/pdf,image/jpeg,image/png" data-in="ap-pdf" data-v="${v}" hidden></label>`}</td>
          <td><button class="btn primario chico" data-act="ap-aviso" data-v="${v}">${puedeCompartirArchivos() ? 'Compartir' : 'Descargar'}</button>
            ${d.archivo?.id ? '' : '<div class="sub mini-nota">sin comprobante: solo la página 1</div>'}</td></tr>`;
        }).join('')}</tbody>
      </table></div>
      <p class="sub">El aviso de pago lleva las facturas pagadas y, si lo adjuntó, el comprobante individual del proveedor. ${conPdf}/${lineas.length} con comprobante individual.</p>
    </div>` : ''}
  </div>`;
}

/** Aviso de pago (PDF) para un proveedor de un lote aplicado. */
async function avisoPago(loteId, codigo) {
  const l = S.datos().lotes[loteId];
  if (!l) throw new Error('No se encontró el pago');
  const x = lineasAplicado(l).find((y) => y.codigo === codigo);
  if (!x) throw new Error('No se encontró el proveedor en ese pago');
  const porFactura = new Map();
  let cargos = 0;
  for (const { m, f } of x.movs) {
    if (m.tipo === 'cargo') { cargos = round2(cargos + m.monto); continue; }
    if (!porFactura.has(f.id)) porFactura.set(f.id, { f, pagado: 0 });
    porFactura.get(f.id).pagado = round2(porFactura.get(f.id).pagado + m.monto);
  }
  const facturas = [...porFactura.values()].map(({ f, pagado }) => {
    // Saldo justo después de este pago (los pagos posteriores no cuentan)
    let saldo = f.monto, visto = false;
    for (const m of S.movimientosDe(f)) {
      if (m.tipo === 'cargo') continue;
      if (visto && m.loteId !== loteId) break;
      saldo = round2(saldo - m.monto);
      if (m.loteId === loteId) visto = true;
    }
    return { documento: f.documento, fechaFactura: fmtFecha(f.fechaFactura), monto: f.monto, pagado, saldo: Math.max(0, saldo), tipo: saldo <= 0.004 ? 'Pago total' : 'Abono' };
  }).sort((a, b) => String(a.documento).localeCompare(String(b.documento), 'es', { numeric: true }));
  const d = S.docLinea(loteId, codigo);
  let adjunto = null;
  if (d.archivo?.id) {
    const r = await Sync.leerArchivo(d.archivo.id);
    adjunto = { bytes: Uint8Array.from(atob(r.base64), (c) => c.charCodeAt(0)), tipo: r.tipo };
  }
  let desc = '';
  try { desc = (JSON.parse(l.detalle || '[]').find((y) => String(y.codigo) === String(codigo)) || {}).descripcion || ''; } catch { /* sin detalle */ }
  const iban = x.prov[l.moneda === 'USD' ? 'ibanUSD' : 'ibanCRC'];
  const ahora = new Date();
  const bytes = await crearAvisoPago({
    sociedad: nombreLegalSociedad(l.sociedad), proveedor: x.prov.nombre, fecha: fmtFecha(l.fecha), comprobante: l.comprobante,
    documento: d.documento || '', simbolo: l.moneda === 'USD' ? '$' : '¢', facturas, cargos, total: x.total,
    cuenta: iban ? fmtIBAN(iban) : '', descripcion: desc, fmtNum, adjunto,
    generado: `${fmtFecha(hoyISO())} ${String(ahora.getHours()).padStart(2, '0')}:${String(ahora.getMinutes()).padStart(2, '0')}`,
  });
  const nombre = `Aviso de pago - ${limpioArchivo(x.prov.nombre).slice(0, 60)} - ${limpioArchivo(l.comprobante)}.pdf`;
  return new File([bytes], nombre, { type: 'application/pdf' });
}

function loteDe(idCodificado) {
  const clave = decodeURIComponent(idCodificado);
  return S.lotesPendientes().find((l) => l.clave === clave);
}

function textoArchivo(l, consecutivo) {
  const soc = S.sociedades()[l.sociedad];
  return construirArchivo({
    cliente: S.bancoSoc(l.sociedad).cedula,
    consecutivo,
    moneda: l.moneda,
    fecha: l.fecha,
    control: S.cfg('controlEncabezado'),
    debito: { iban: l.cuentaDebito, descripcion: soc?.descripcionBanco || ('PROVEE ' + S.nombreSociedad(l.sociedad)).toUpperCase() },
    creditos: l.lineas.map((ln) => ({ iban: ln.iban, monto: ln.total, descripcion: ln.descripcion })),
  });
}

/** Descarga el .txt con ese consecutivo y lo deja anotado como el último usado de la sociedad. */
function descargarTxt(l, consecutivo, sufijo = '') {
  const txt = textoArchivo(l, consecutivo);
  const soc = S.nombreSociedad(l.sociedad).toUpperCase().replace(/[^A-Z0-9]+/g, '');
  descargar(`PROVEEDORES_${soc}_${l.moneda}_${l.fecha.split('-').reverse().join('')}_C${String(consecutivo).padStart(3, '0')}${sufijo}.txt`, txt, 'text/plain');
  if (Number(S.bancoSoc(l.sociedad).ultimo) !== Number(consecutivo)) S.guardarBancoSoc(l.sociedad, { ultimo: Number(consecutivo) });
}
const c3 = (n) => String(n).padStart(3, '0');

// ---------------------------------------------------------------- Banco BCT (1.32.0)
/** Banco elegido para el archivo de un grupo de Por aplicar: BCR (siempre) o BCT (solo Santa Eduviges). */
const bancoDe = (l) => (S.esBeneficiadora(l.sociedad) && (ui.bancoLote || {})[l.clave] === 'BCT' ? 'BCT' : 'BCR');
const lineasBCT = (l) => l.lineas.map((ln) => ({ tipo: ln.tipo, cedula: ln.cedula, nombre: ln.prov.nombre, iban: ln.iban, monto: ln.total, moneda: l.moneda, descripcion: ln.descripcion, correo: ln.correo, concepto: ln.concepto }));
function problemasBCT(l) {
  const out = [];
  for (const ln of l.lineas) {
    const f = BCT.faltaBCT({ iban: ln.iban, cedula: ln.cedula, correo: ln.correo });
    if (f.length) out.push(`${ln.prov.nombre}: falta ${f.join(', ')} para el BCT (Proveedores → abrir el proveedor → «Datos para el banco BCT», o Configuración → «Cargar datos BCT»).`);
  }
  return out;
}
function descargarBCT(l, sufijo = '') {
  const { bytes } = BCT.archivoBCT(lineasBCT(l));
  const soc = S.nombreSociedad(l.sociedad).toUpperCase().replace(/[^A-Z0-9]+/g, '');
  descargar(`BCT_PROVEEDORES_${soc}_${l.moneda}_${l.fecha.split('-').reverse().join('')}${sufijo}.txt`, new Blob([bytes], { type: 'text/plain' }), 'text/plain');
}
/** Selector BCR/BCT y concepto para «Pagar ahora» y «Pagar seleccionadas» (solo Santa Eduviges). */
function selectorBancoDialogo(soc, concepto, sinConcepto = false) {
  if (!S.esBeneficiadora(soc)) return '';
  if (sinConcepto) return `<div class="banco-dlg"><span class="lbl">Banco del archivo</span>
    <span class="seg" role="radiogroup" aria-label="Banco"><label><input type="radio" name="bancoArchivo" value="BCR" checked data-in="banco-dlg"> BCR</label><label><input type="radio" name="bancoArchivo" value="BCT" data-in="banco-dlg"> BCT</label></span>
    <span class="sub solo-bct" hidden style="display:none">Con BCT no se usa el consecutivo.</span></div>`;
  return `<div class="banco-dlg"><span class="lbl">Banco del archivo</span>
    <span class="seg" role="radiogroup" aria-label="Banco"><label><input type="radio" name="bancoArchivo" value="BCR" checked data-in="banco-dlg"> BCR</label><label><input type="radio" name="bancoArchivo" value="BCT" data-in="banco-dlg"> BCT</label></span>
    <label class="solo-bct" hidden>Concepto para el BCT <input type="text" name="concepto" maxlength="80" value="${esc(concepto || '')}"></label>
    <span class="sub solo-bct" hidden>Con BCT no se usa el consecutivo.</span></div>`;
}
function leerConsecutivo(el) {
  const n = Number(String(el?.value || '').trim());
  if (!(Number.isInteger(n) && n >= 1 && n <= 999)) { avisar('El consecutivo del archivo debe ser un número de 1 a 999', 'error'); el?.focus(); return null; }
  return n;
}

function descargar(nombre, contenido, tipo) {
  const blob = contenido instanceof Blob ? contenido : new Blob([contenido], { type: tipo });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = nombre;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}

// ---------------------------------------------------------------- Facturas

function vistaFacturas() {
  const F = ui.fact;
  const texto = F.q.trim().toLowerCase();
  const base = S.listaFacturas().filter((f) => {
    if (F.soc && f.sociedad !== F.soc) return false;
    if (F.mon && f.moneda !== F.mon) return false;
    const e = S.estado(f);
    if (F.est === 'saldo' && e === 'Cancelada') return false;
    if (F.est && F.est !== 'saldo' && e !== F.est) return false;
    if (texto && !(`${S.proveedor(f.codigo).nombre} ${f.documento} ${S.movimientosDe(f).map((m) => m.comprobante).join(' ')}`.toLowerCase().includes(texto))) return false;
    return true;
  });
  let lista = base.filter((f) => (!F.tramo || tramoDe(f) === F.tramo) && (!F.prov || String(f.codigo) === String(F.prov)));
  const conSaldo = (f) => (S.saldo(f) > 0.004 ? 0 : 1);
  const recientes = (a, b) => (b.fechaFactura || '').localeCompare(a.fechaFactura || '');
  lista.sort(F.orden === 'recientes' ? recientes
    : F.orden === 'nombre' ? (a, b) => S.proveedor(a.codigo).nombre.localeCompare(S.proveedor(b.codigo).nombre) || venceOrden(a).localeCompare(venceOrden(b))
    : F.orden === 'monto' ? (a, b) => (a.moneda === b.moneda ? 0 : a.moneda === 'CRC' ? -1 : 1) || S.saldo(b) - S.saldo(a) || b.monto - a.monto
    : (a, b) => conSaldo(a) - conSaldo(b) || venceOrden(a).localeCompare(venceOrden(b)) || recientes(a, b));
  const total = lista.length;
  const t = S.totales(lista);
  lista = lista.slice(0, F.limite);
  const conCk = !S.esNorman();
  for (const id of [...F.sel]) { const f = S.factura(id); if (!f || !marcable(f)) F.sel.delete(id); }
  const marcablesVis = conCk ? lista.filter(marcable) : [];
  const todasMarcadas = marcablesVis.length && marcablesVis.every((f) => F.sel.has(f.id));
  return `
  <div class="titulo-vista">
    <div><h1>Facturas</h1><p class="sub">${S.listaFacturas().length} facturas en total</p></div>
    <div class="acciones">
      ${S.esNorman() ? '' : '<label class="btn">Importar facturas (CSV o Excel)<input type="file" accept=".csv,.txt,.xlsx,.xls" data-in="imp-archivo" hidden></label>'}
      <button class="btn primario" data-act="f-nueva">+ Nueva factura</button>
    </div>
  </div>
  <div class="filtros">
    <div class="fila-chips" role="group" aria-label="Sociedad">${chipsSociedad('f-soc', F.soc)}</div>
    <div class="fila-busqueda">
      <label class="buscar"><span class="vh">Buscar</span><input type="search" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" enterkeyhint="search" placeholder="Proveedor, factura o comprobante" value="${esc(F.q)}" data-in="f-q"></label>
      <label>Estado <select data-in="f-est">
        ${[['saldo', 'Con saldo'], ['', 'Todas'], ['Pendiente', 'Pendiente'], ['Programada', 'Programada'], ['Abonada', 'Abonada'], ['Revisión', 'Revisión'], ['Cancelada', 'Cancelada']]
          .map(([v, n]) => `<option value="${v}" ${F.est === v ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
      <label>Moneda <select data-in="f-mon"><option value="">Ambas</option><option value="CRC" ${F.mon === 'CRC' ? 'selected' : ''}>Colones</option><option value="USD" ${F.mon === 'USD' ? 'selected' : ''}>Dólares</option></select></label>
    </div>
    ${filtrosAntiguedad('f', F, base, [['venc', 'Más vencidas primero'], ['recientes', 'Más recientes primero'], ['nombre', 'Proveedor A–Z'], ['monto', 'Saldo mayor primero']])}
  </div>
  ${resumenLista(`${total} facturas · saldo`, t, false)}
  <div class="tabla-scroll"><table class="tabla clic">
    <thead><tr>${conCk ? `<th class="ck-celda"><label><input type="checkbox" data-in="f-todas" aria-label="Marcar todas las que se ven" ${todasMarcadas ? 'checked' : ''} ${marcablesVis.length ? '' : 'disabled'}></label></th>` : ''}<th>Sociedad</th><th>Proveedor</th><th>Factura</th><th>Fecha</th><th>Vence</th><th class="num">Monto</th><th class="num">Saldo</th><th>Estado</th></tr></thead>
    <tbody>${lista.map((f) => `<tr data-act="f-abrir" data-v="${f.id}" tabindex="0" class="${F.sel.has(f.id) ? 'marcada' : ''}">
      ${conCk ? `<td class="ck-celda" data-act="nada">${marcable(f) ? `<label><input type="checkbox" data-in="f-sel" data-v="${f.id}" ${F.sel.has(f.id) ? 'checked' : ''} aria-label="Marcar la factura ${esc(f.documento)} para pagar"></label>` : ''}</td>` : ''}
      <td>${esc(S.nombreSociedad(f.sociedad))}</td><td>${esc(S.proveedor(f.codigo).nombre)}</td>
      <td><a href="#/facturas" data-act="f-abrir" data-v="${f.id}">${esc(f.documento)}</a></td>
      <td>${fmtFecha(f.fechaFactura)}</td>
      <td class="nowrap">${fmtFecha(f.fechaVence)} ${S.saldo(f) > 0.004 ? etiquetaDias(f) : ''}</td>
      <td class="num">${money(f.monto, f.moneda)}</td><td class="num"><strong>${money(S.saldo(f), f.moneda)}</strong></td>
      <td>${etiquetaEstado(S.estado(f))}</td></tr>`).join('')}</tbody>
  </table></div>
  ${total > lista.length ? `<p class="centro-txt"><button class="btn" data-act="f-mas">Mostrar más (${total - lista.length} restantes)</button></p>` : ''}
  ${conCk && F.sel.size ? barraVarias() : ''}`;
}

/** Factura que se puede marcar para pagar junto con otras: con saldo y sin programar. */
const marcable = (f) => S.saldo(f) > 0.004 && !S.programacionDe(f);
const facturasMarcadas = () => [...ui.fact.sel].map((id) => S.factura(id)).filter(Boolean)
  .sort((a, b) => venceOrden(a).localeCompare(venceOrden(b)) || String(a.documento).localeCompare(String(b.documento), 'es', { numeric: true }));

function barraVarias() {
  const fs = facturasMarcadas();
  if (!fs.length) return '';
  const f0 = fs[0], total = round2(fs.reduce((t, f) => t + S.saldo(f), 0)), nProv = S.codigosDe(fs).length;
  return `<div class="barra-envio barra-varias"><div class="barra-interior">
    <div class="resumen-sel"><b>${fs.length} ${fs.length === 1 ? 'factura marcada' : 'facturas marcadas'}</b> · ${nProv === 1 ? esc(S.proveedor(f0.codigo).nombre) : `<b>${nProv} proveedores</b>`} · ${esc(S.nombreSociedad(f0.sociedad))} · ${MONEDAS[f0.moneda].nombre} · <b>${money(total, f0.moneda)}</b></div>
    <button class="btn" data-act="f-sel-quitar">Quitar marcas</button>
    <button class="btn primario" data-act="f-pagar-varias">Pagar seleccionadas</button>
  </div></div>`;
}

function dialogoPagarVarias() {
  const fs = facturasMarcadas();
  const pr = S.problemaVarias(fs);
  if (pr) { avisar(pr, 'error'); return; }
  const f0 = fs[0], prov = S.proveedor(f0.codigo);
  const lote = S.loteVarias(fs, hoyISO());
  const ln = lote.lineas[0], prob = S.problemasLote(lote), varios = lote.lineas.length > 1;
  const clave = 'varias|' + fs.map((f) => f.id).join(',');
  const lista = lote.lineas.map((l) => `<div class="pv-prov"><div class="pv-prov-cab"><b>${esc(l.prov.nombre)}</b>${varios ? `<span>${money(l.total, f0.moneda)}</span>` : ''}</div>
      ${l.items.map(({ f }) => `<div class="pv-li"><span>Fact. ${esc(f.documento)} <span class="sub">${f.fechaVence ? fmtFecha(f.fechaVence) : ''}</span></span><span>${money(S.saldo(f), f.moneda)}</span></div>`).join('')}</div>`).join('');
  const lineasBanco = varios ? `<div class="pv-lineas"><span class="lbl">Una línea del archivo por proveedor</span>
      ${lote.lineas.map((l) => `<div class="pv-linea"><div><b>${esc(l.prov.nombre)}</b> <span class="mono sub">${l.iban ? fmtIBAN(l.iban) : 'sin IBAN'}</span></div>
        <label>Descripción en el banco <input type="text" name="desc_${esc(l.codigo)}" maxlength="60" value="${esc(l.descripcion)}"></label>
        ${S.esBeneficiadora(f0.sociedad) ? `<label class="solo-bct" hidden style="display:none">Concepto para el BCT <input type="text" name="conc_${esc(l.codigo)}" maxlength="80" value="${esc(l.concepto || '')}"></label>` : ''}</div>`).join('')}</div>` : '';
  abrirDialogo(`<header class="dlg-cab"><div><h2>Pagar ${fs.length} ${fs.length === 1 ? 'factura' : 'facturas'}</h2>
      <p class="sub">${varios ? `${lote.lineas.length} proveedores` : esc(prov.nombre)} · ${esc(S.nombreSociedad(f0.sociedad))} · ${MONEDAS[f0.moneda].nombre}</p></div>
      <button class="btn-cerrar" data-act="cerrar" aria-label="Cerrar">×</button></header>
    <form class="dlg-cuerpo form-grid pagar-ahora" data-form="pagar-varias" data-forma="banco">
      <div class="ancho pv-lista">${lista}
        <div class="pv-tot"><span>Total</span><span>${money(lote.total, f0.moneda)}</span></div></div>
      <div class="ancho"><span class="lbl">¿Cómo se paga?</span>
        <div class="pa-formas">
          <label class="pa-forma"><input type="radio" name="forma" value="banco" checked data-in="pn-forma"><span><b>Banco (.txt)</b>${varios ? 'Un solo archivo, con una transferencia por proveedor.' : 'Una sola transferencia por el total.'} El comprobante se escribe en «Por aplicar» cuando el banco aplique.</span></label>
          <label class="pa-forma ${varios ? 'desactivada' : ''}"><input type="radio" name="forma" value="manual" data-in="pn-forma" ${varios ? 'disabled' : ''}><span><b>Manual</b>${varios ? 'Manual se paga proveedor por proveedor: deje marcadas solo las facturas de uno.' : 'Transferencia hecha a mano. El comprobante se escribe ya.'}</span></label>
        </div></div>
      <div class="ancho solo-banco pn-banco">
        ${selectorBancoDialogo(f0.sociedad, ln.concepto, varios)}
        ${varios ? lineasBanco : `<label>Descripción en el banco <input type="text" name="descripcion" maxlength="60" value="${esc(ln.descripcion)}"></label>`}
        <label>Consecutivo del archivo <input type="text" name="consecutivo" inputmode="numeric" maxlength="3" value="${S.siguienteConsecutivo(f0.sociedad)}">
          <span class="sub">Último usado en ${esc(S.nombreSociedad(f0.sociedad))}: ${S.bancoSoc(f0.sociedad).ultimo ? c3(S.bancoSoc(f0.sociedad).ultimo) : '—'}</span></label>
        ${varios ? '' : `<p class="sub">Cuenta del proveedor: <span class="mono">${ln.iban ? fmtIBAN(ln.iban) : '—'}</span></p>`}
        ${prob.length ? `<div class="aviso"><strong>Para generar el archivo falta:</strong><ul>${prob.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div>` : ''}
        <p class="sub">Al tocar el botón se descarga el .txt y el pago queda «Enviado al banco · esperando comprobante» en Por aplicar.</p>
      </div>
      <label class="solo-manual">N° de comprobante <input type="text" name="comprobante" autocomplete="off"></label>
      <label class="solo-manual">Fecha del comprobante ${inputFechaComp('name="fechaComp"', 'Fecha del comprobante')}</label>
      <div class="ancho solo-manual">${campoArchivo(clave, `Comprobante del banco (PDF o foto) · opcional · uno solo para ${fs.length === 1 ? 'la factura' : 'las ' + fs.length}`)}</div>
      <div class="ancho acciones-fila">
        <button class="btn oscuro solo-banco" type="submit" ${prob.length ? 'disabled' : ''}>Descargar .txt y enviar al banco</button>
        <button class="btn primario solo-manual" type="submit">Aplicar pago ${fs.length === 1 ? '' : 'a las ' + fs.length}</button>
        <button class="btn" type="button" data-act="cerrar">Cancelar</button></div>
    </form>`);
}

function ultimoPago(f) {
  return [...S.movimientosDe(f)].reverse().find((m) => m.tipo !== 'cargo') || null;
}

function vistaCanceladas() {
  const C = ui.canc;
  const texto = C.q.trim().toLowerCase();
  let lista = S.listaFacturas().filter((f) => S.saldo(f) <= 0.004 && f.monto > 0).filter((f) => {
    if (C.soc && f.sociedad !== C.soc) return false;
    if (C.mon && f.moneda !== C.mon) return false;
    if (texto) {
      const pagos = S.movimientosDe(f).map((m) => m.comprobante).join(' ');
      if (!(`${S.proveedor(f.codigo).nombre} ${f.documento} ${pagos}`.toLowerCase().includes(texto))) return false;
    }
    return true;
  }).map((f) => ({ f, pago: ultimoPago(f) }));
  lista.sort((a, b) => String(b.pago?.fecha || '').localeCompare(String(a.pago?.fecha || '')) || String(b.f.fechaFactura || '').localeCompare(String(a.f.fechaFactura || '')));
  const total = lista.length;
  const t = { CRC: 0, USD: 0 };
  for (const x of lista) t[x.f.moneda] = round2(t[x.f.moneda] + x.f.monto);
  lista = lista.slice(0, C.limite);
  return `
  <div class="titulo-vista"><div><h1>Facturas canceladas</h1><p class="sub">Todas las facturas pagadas por completo, incluidas las que venían en el Excel</p></div></div>
  <div class="filtros">
    <div class="fila-chips" role="group" aria-label="Sociedad">${chipsSociedad('c-soc', C.soc)}</div>
    <div class="fila-busqueda">
      <label class="buscar"><span class="vh">Buscar</span><input type="search" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" enterkeyhint="search" placeholder="Proveedor, número de factura o comprobante" value="${esc(C.q)}" data-in="c-q"></label>
      <label>Moneda <select data-in="c-mon"><option value="">Ambas</option><option value="CRC" ${C.mon === 'CRC' ? 'selected' : ''}>Colones</option><option value="USD" ${C.mon === 'USD' ? 'selected' : ''}>Dólares</option></select></label>
    </div>
  </div>
  ${resumenLista(`${total} facturas canceladas`, t)}
  <div class="tabla-scroll"><table class="tabla clic">
    <thead><tr><th>Sociedad</th><th>Proveedor</th><th>Factura</th><th>Fecha factura</th><th class="num">Monto</th><th>Pagada el</th><th>Comprobante</th><th>Documentos</th></tr></thead>
    <tbody>${lista.map(({ f, pago }) => `<tr data-act="f-abrir" data-v="${f.id}" tabindex="0">
      <td>${esc(S.nombreSociedad(f.sociedad))}</td><td>${esc(S.proveedor(f.codigo).nombre)}</td>
      <td><a href="#/canceladas" data-act="f-abrir" data-v="${f.id}">${esc(f.documento)}</a></td>
      <td>${fmtFecha(f.fechaFactura)}</td><td class="num">${money(f.monto, f.moneda)}</td>
      <td>${pago?.fecha ? fmtFecha(pago.fecha) : '<span class="sub">sin fecha</span>'}</td><td>${esc(pago?.comprobante || '')}</td>
      <td class="docs-celda">${chipsDocumentos(f)}</td></tr>`).join('') || '<tr><td colspan="8" class="sub">No hay facturas canceladas con esos filtros.</td></tr>'}</tbody>
  </table></div>
  ${total > lista.length ? `<p class="centro-txt"><button class="btn" data-act="c-mas">Mostrar más (${total - lista.length} restantes)</button></p>` : ''}`;
}

/** Botoncitos para abrir los PDF de una factura: la factura, los comprobantes de pago y las notas de crédito. */
function chipsDocumentos(f) {
  const out = [];
  const pf = S.pdfFactura(f.id);
  out.push(pf?.id ? `<button class="doc-chip" data-act="ver-arch" data-v="${esc(pf.id)}">📄 Factura</button>` : '<span class="doc-chip no">sin PDF de factura</span>');
  const vistos = new Set();
  for (const m of S.movimientosDe(f)) {
    if (m.tipo === 'cargo') continue;
    const a = S.comprobanteDe(m);
    if (!a?.id || vistos.has(a.id)) continue;
    vistos.add(a.id);
    out.push(m.tipo === 'nc' ? `<button class="doc-chip nc" data-act="ver-arch" data-v="${esc(a.id)}">📄 Nota de crédito</button>` : `<button class="doc-chip" data-act="ver-arch" data-v="${esc(a.id)}">📎 Pago</button>`);
  }
  return out.join('');
}

function dialogoFactura(id) {
  const f = S.factura(id);
  const prov = S.proveedor(f.codigo);
  const s = S.saldo(f);
  const tipos = { pago: 'Pago', abono: 'Abono', nc: 'Nota de crédito', cargo: 'Intereses / otros' };
  let acumulado = f.monto;
  abrirDialogo(`
    <header class="dlg-cab">
      <div><h2>Factura ${esc(f.documento)} ${etiquetaEstado(S.estado(f))}</h2>
        <p class="sub">${esc(prov.nombre)} · ${esc(S.nombreSociedad(f.sociedad))} · ${MONEDAS[f.moneda].nombre}</p></div>
      <button class="btn-cerrar" data-act="cerrar" aria-label="Cerrar">×</button>
    </header>
    <div class="dlg-cuerpo">
      <div class="cifras">
        <div><span>Monto</span><strong>${money(f.monto, f.moneda)}</strong></div>
        <div><span>Pagado</span><strong>${money(S.pagado(f), f.moneda)}</strong></div>
        <div><span>Saldo</span><strong>${money(s, f.moneda)}</strong></div>
      </div>
      ${S.pdfFactura(f.id)?.id ? `<div class="acciones-fila"><button class="btn" data-act="ver-arch" data-v="${esc(S.pdfFactura(f.id).id)}">📄 Ver factura (PDF)</button>${S.esNorman() ? '' : `<label class="btn-link subir-pdf">cambiar PDF<input type="file" accept="application/pdf,image/jpeg,image/png" data-in="fact-pdf" data-v="${f.id}" hidden></label>`}</div>`
        : S.esNorman() ? '' : `<div class="acciones-fila"><label class="adjuntar">📎 <span>Adjuntar PDF de la factura</span><input type="file" accept="application/pdf,image/jpeg,image/png" data-in="fact-pdf" data-v="${f.id}" hidden></label></div>`}
      ${s > 0.004 && !S.esNorman() ? `<div class="acciones-fila"><button class="btn btn-norman" data-act="pn-abrir" data-v="${f.id}">✔ Pagar ahora</button>${S.puedeAnular(f) ? `<button class="btn btn-anular" data-act="f-anular" data-v="${f.id}">🗑 Anular factura</button>` : ''}</div>` : ''}
      <form class="form-grid" data-form="f-fechas" data-v="${f.id}">
        <label>Fecha de factura <input type="date" name="fechaFactura" value="${f.fechaFactura || ''}"></label>
        <label>Vencimiento ${f.venceEstimado ? '<span class="est">EST</span>' : ''}<input type="date" name="fechaVence" value="${f.fechaVence || ''}"></label>
        <label class="ancho">Observaciones <input type="text" name="observaciones" value="${esc(f.observaciones)}"></label>
${f.revision ? `        <p class="ancho aviso-pruebas">Norman pidió revisar esta factura. Se marca como revisada en «Por aplicar».</p>
` : ''}        <div class="ancho"><button class="btn" type="submit">Guardar cambios</button></div>
      </form>
      <h3>Movimientos</h3>
      ${S.movimientosDe(f).length ? `<div class="tabla-scroll"><table class="tabla">
        <thead><tr><th>Fecha</th><th>Tipo</th><th>Comprobante</th><th class="num">Monto</th><th class="num">Saldo después</th><th>Registró</th></tr></thead>
        <tbody>${S.movimientosDe(f).map((m) => {
          if (m.tipo !== 'cargo') acumulado = round2(acumulado - m.monto);
          const prog = m.loteId ? S.datos().programaciones[String(m.id).slice(String(m.loteId).length + 1)] : null;
          const tagNorman = S.esAutorizadoNorman(prog) ? ' <span class="tag-norman">Pagar ahora</span>' : '';
          const tipoTxt = String(prog?.nota || '').startsWith(S.NOTA_NC) ? 'Nota de crédito' : (tipos[m.tipo] || m.tipo);
          const arch = S.comprobanteDe(m);
          const subir = !arch && m.tipo !== 'cargo' && !S.esNorman() ? ` <label class="btn-link subir-pdf no-imprimir">📎 adjuntar PDF<input type="file" accept="application/pdf,image/jpeg,image/png" data-in="mov-pdf" data-v="${esc(m.id)}" data-f="${f.id}" hidden></label>` : '';
          return `<tr><td>${fmtFecha(m.fecha) || '<span class="sub">sin fecha</span>'}</td><td>${tipoTxt}${tagNorman}</td><td>${esc(m.comprobante)}${m.tipo === 'nc' && arch ? ` <button class="btn-link ver-arch no-imprimir" data-act="ver-arch" data-v="${esc(arch.id)}">📄 Ver PDF</button>` : linkComprobante(arch)}${subir}</td>
            <td class="num">${money(m.monto, f.moneda)}</td><td class="num">${m.tipo === 'cargo' ? '' : money(acumulado, f.moneda)}</td><td>${esc(m.por)}</td></tr>`;
        }).join('')}</tbody></table></div>` : '<p class="sub">Sin movimientos.</p>'}
      ${s > 0.004 ? `
      <h3>Registrar abono o nota de crédito</h3>
      <form class="form-grid" data-form="f-mov" data-v="${f.id}">
        <label>Tipo <select name="tipo" data-in="fm-tipo"><option value="abono">Abono / pago</option><option value="nc">Nota de crédito</option></select></label>
        <label>Monto <input type="text" name="monto" inputmode="decimal" data-monto value="${fmtNum(s)}" data-in="fm-monto" data-v="${f.id}">
          <span class="pn-resto" id="fm-resto">${textoResto(f, s)}</span></label>
        <label>Fecha <input type="date" name="fecha" value="${hoyISO()}"></label>
        <label>N° comprobante o de nota <input type="text" name="comprobante" required autocomplete="off"></label>
        <div class="ancho">${campoArchivo('mov|' + f.id, 'PDF de la nota de crédito o del comprobante · opcional')}</div>
        <div class="ancho"><button class="btn primario" type="submit">Registrar</button></div>
      </form>` : ''}
    </div>`);  // 1.40.0: empezar a traer el PDF de la factura apenas se abre el detalle (sin esperar al clic en «Ver factura»).
  adelantarPdf(S.pdfFactura(f.id)?.id);
}

/** 1.40.0: trae un PDF en segundo plano (si ya está en el dispositivo o ya viene en camino, no hace nada). */
function adelantarPdf(id) {
  if (!id || !navigator.onLine) return;
  Sync.leerArchivo(id).catch(() => { /* se vuelve a intentar al abrirlo */ });
}
const esComputadora = () => !window.matchMedia?.('(pointer: coarse)').matches;

// ---------------------------------------------------------------- Pago autorizado por Norman

function dialogoPagoNorman(id) {
  const f = S.factura(id);
  const prov = S.proveedor(f.codigo);
  const s = S.saldo(f);
  const ya = S.programacionDe(f);
  const cab = `<header class="dlg-cab">
      <div><h2>Pagar ahora</h2>
        <p class="sub">Factura ${esc(f.documento)} · ${esc(prov.nombre)} · ${esc(S.nombreSociedad(f.sociedad))} · saldo ${money(s, f.moneda)}</p></div>
      <button class="btn-cerrar" data-act="cerrar" aria-label="Cerrar">×</button></header>`;
  if (ya) {
    abrirDialogo(`${cab}<div class="dlg-cuerpo">
      <p class="aviso-pruebas">Esta factura ya está programada por ${esc(ya.por)} por ${money(ya.monto, f.moneda)} para el ${fmtFecha(ya.fechaPago)}${S.envioDe(ya.id) ? ' y ya se envió al banco' : ''}. Aplíquela desde «Por aplicar» para no pagarla dos veces.</p>
      <div class="acciones-fila"><a class="btn primario" href="#/aplicar" data-act="cerrar">Ir a Por aplicar</a></div></div>`);
    return;
  }
  const lote = S.loteDirecto(f, s, hoyISO());
  const prob = S.problemasLote(lote);
  abrirDialogo(`${cab}
    <form class="dlg-cuerpo form-grid pagar-ahora" data-form="pago-norman" data-v="${f.id}" data-forma="banco">
      <div class="ancho"><span class="lbl">¿Cómo se paga?</span>
        <div class="pa-formas">
          <label class="pa-forma"><input type="radio" name="forma" value="banco" checked data-in="pn-forma"><span><b>Banco (.txt)</b>Genera el archivo para el banco. El comprobante se escribe en «Por aplicar» cuando el banco aplique.</span></label>
          <label class="pa-forma"><input type="radio" name="forma" value="manual" data-in="pn-forma"><span><b>Manual</b>Transferencia hecha a mano (por ejemplo, cuando Norman lo pide). El comprobante se escribe ya.</span></label>
        </div></div>
      <label>Monto a pagar <input type="text" name="monto" inputmode="decimal" data-monto value="${fmtNum(s)}" required data-in="pn-monto" data-v="${f.id}">
        <span class="pn-resto" id="pn-resto">${textoResto(f, s)}</span></label>
      <label class="solo-banco">Fecha de pago <input type="date" name="fecha" value="${hoyISO()}"></label>
      <label class="ancho">Nota <span class="sub-inline">opcional</span> <input type="text" name="nota" placeholder="Ej. Norman lo pidió por teléfono"></label>
      <div class="ancho solo-banco pn-banco">
        ${selectorBancoDialogo(f.sociedad, lote.lineas[0].concepto)}
        <label>Descripción en el banco <input type="text" name="descripcion" maxlength="60" value="${esc(lote.lineas[0].descripcion)}"></label>
        <label>Consecutivo del archivo <input type="text" name="consecutivo" inputmode="numeric" maxlength="3" value="${S.siguienteConsecutivo(f.sociedad)}">
          <span class="sub">Último usado en ${esc(S.nombreSociedad(f.sociedad))}: ${S.bancoSoc(f.sociedad).ultimo ? c3(S.bancoSoc(f.sociedad).ultimo) : '—'}</span></label>
        ${prob.length ? `<div class="aviso"><strong>Para generar el archivo falta:</strong><ul>${prob.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div>` : ''}
        <p class="sub">Al tocar el botón se descarga el .txt y el pago queda «Enviado al banco · esperando comprobante» en Por aplicar.</p>
      </div>
      <label class="solo-manual">N° de comprobante <input type="text" name="comprobante" autocomplete="off"></label>
      <label class="solo-manual">Fecha del comprobante ${inputFechaComp('name="fechaComp"', 'Fecha del comprobante')}</label>
      <div class="ancho solo-manual">${campoArchivo('pn|' + f.id, 'Comprobante del banco (PDF o foto) · opcional')}</div>
      <div class="ancho acciones-fila">
        <button class="btn oscuro solo-banco" type="submit" ${prob.length ? 'disabled' : ''}>Descargar .txt y enviar al banco</button>
        <button class="btn primario solo-manual" type="submit">Aplicar pago</button>
        <button class="btn" type="button" data-act="f-abrir" data-v="${f.id}">Volver</button></div>
    </form>`);
}

/** Casilla para elegir un comprobante (PDF o foto). El archivo se guarda en memoria hasta aplicar. */
function campoArchivo(clave, texto) {
  const a = ui.adj[clave];
  return `<label class="adjuntar ${a ? 'listo' : ''}">📎 <span>${a ? `<b>${esc(a.name)}</b> · ${Math.max(1, Math.round(a.size / 1024))} KB` : esc(texto)}</span>
    <input type="file" accept="application/pdf,image/jpeg,image/png" data-in="adj-file" data-k="${esc(clave)}" hidden></label>`;
}

async function archivoBase64(file) {
  if (file.size > 8 * 1024 * 1024) throw new Error('El archivo pesa más de 8 MB');
  return new Promise((ok, mal) => {
    const fr = new FileReader();
    fr.onload = () => ok(String(fr.result).split(',')[1]);
    fr.onerror = () => mal(new Error('No se pudo leer el archivo'));
    fr.readAsDataURL(file);
  });
}

/** Sube un comprobante a Drive y devuelve { id, nombre, tipo }. */
async function subirComprobante(file, nombre) {
  const base64 = await archivoBase64(file);
  const ext = file.type === 'image/png' ? '.png' : file.type === 'image/jpeg' ? '.jpg' : '.pdf';
  const r = await Sync.subirArchivo({ nombre: (nombre || file.name.replace(/\.[^.]+$/, '')) + ext, tipo: file.type || 'application/pdf', base64 });
  Sync.guardarArchivoLocal(r.id, { nombre: r.nombre, tipo: r.tipo || file.type || 'application/pdf', base64 }); // ya está en este dispositivo
  return { id: r.id, nombre: r.nombre, tipo: r.tipo };
}

/** Sube el archivo elegido (si hay) y lo anota. No detiene el pago si falla: se puede adjuntar después. */
async function adjuntarDespues(clave, nombre, anotar) {
  const file = ui.adj[clave];
  if (!file) return;
  delete ui.adj[clave];
  avisar('Subiendo comprobante…');
  try { const a = await subirComprobante(file, nombre); const r = anotar(a); if (r?.error) throw new Error(r.error); avisar('Comprobante adjuntado'); render(); }
  catch (err) { avisar('El pago quedó aplicado, pero no se pudo adjuntar el comprobante: ' + err.message + '. Puede adjuntarlo en «Aplicados recientemente».', 'error'); }
}

/** Muestra un comprobante guardado (se trae del servicio; no queda guardado en el dispositivo). */
async function verComprobante(id) {
  abrirDialogo(`<header class="dlg-cab"><h2>Comprobante</h2><button class="btn-cerrar" data-act="cerrar" aria-label="Cerrar">×</button></header>
    <div class="dlg-cuerpo"><p class="vacio">Abriendo comprobante…</p></div>`);
  try {
    const r = await Sync.leerArchivo(id);
    const bytes = Uint8Array.from(atob(r.base64), (c) => c.charCodeAt(0));
    mostrarArchivo(new File([bytes], r.nombre, { type: r.tipo }), 'Comprobante', r.nombre);
  } catch (err) { cerrarDialogo(); avisar(err.message, 'error'); }
}

/** Enlace «📎 Ver comprobante» (no se imprime). */
function linkComprobante(a) {
  if (!a?.id) return '';
  return ` <button class="btn-link ver-arch no-imprimir" data-act="ver-arch" data-v="${esc(a.id)}" title="${a.individual ? 'Comprobante del proveedor' : 'Comprobante general del débito (uso interno)'}">📎 Ver comprobante</button>`;
}

/** Vista previa de un archivo (PDF o imagen) con Compartir y Descargar. */
function mostrarArchivo(archivo, titulo, sub) {
  if (ui.urlArchivo) URL.revokeObjectURL(ui.urlArchivo);
  const url = ui.urlArchivo = URL.createObjectURL(archivo);
  ui.archivoAbierto = archivo;
  abrirDialogo(`<header class="dlg-cab"><div><h2>${esc(titulo)}</h2><p class="sub">${esc(sub || archivo.name)}</p></div><button class="btn-cerrar" data-act="cerrar" aria-label="Cerrar">×</button></header>
    <div class="dlg-cuerpo ver-comprobante">
      ${archivo.type.startsWith('image/') ? `<img src="${url}" alt="${esc(titulo)}">`
        : verPdfConPaginas() ? '<div class="pdf-paginas" aria-label="Vista del PDF"><p class="vacio">Abriendo el PDF…</p></div>'
        : `<iframe src="${url}" title="${esc(titulo)}"></iframe>`}
      <div class="acciones-fila">
        ${puedeCompartirArchivos() ? '<button class="btn primario" data-act="arch-compartir">Compartir (WhatsApp…)</button>' : ''}
        <button class="btn${puedeCompartirArchivos() ? '' : ' primario'}" data-act="arch-descargar">Descargar</button>
        <a class="btn" href="${url}" target="_blank" rel="noopener">Abrir en otra pestaña</a></div>
    </div>`);
  const cont = $dialog.querySelector('.pdf-paginas');
  if (cont) pintarPdf(archivo, cont, url, titulo);
}

/**
 * En el celular y la tablet el visor del sistema solo muestra la primera hoja del PDF (Safari en iPhone).
 * Ahí se dibujan todas las hojas, una debajo de otra, con PDF.js (se carga solo cuando hace falta).
 */
const verPdfConPaginas = () => matchMedia('(pointer: coarse), (max-width: 900px)').matches;
let cargandoPdfJs = null;
function cargarPdfJs() {
  if (window.pdfjsLib) return Promise.resolve(window.pdfjsLib);
  cargandoPdfJs ??= new Promise((ok, mal) => {
    const sc = document.createElement('script');
    sc.src = 'js/vendor/pdfjs/pdf.min.js';
    sc.onload = () => { window.pdfjsLib.GlobalWorkerOptions.workerSrc = 'js/vendor/pdfjs/pdf.worker.min.js'; ok(window.pdfjsLib); };
    sc.onerror = () => { cargandoPdfJs = null; mal(new Error('No se pudo cargar el visor de PDF')); };
    document.head.append(sc);
  });
  return cargandoPdfJs;
}
async function pintarPdf(archivo, cont, url, titulo) {
  try {
    const pdfjs = await cargarPdfJs();
    const pdf = await pdfjs.getDocument({ data: new Uint8Array(await archivo.arrayBuffer()) }).promise;
    if (!cont.isConnected) return;
    cont.innerHTML = '';
    const ancho = Math.max(280, cont.clientWidth - 2), dpr = Math.min(window.devicePixelRatio || 1, 2);
    for (let i = 1; i <= pdf.numPages; i++) {
      const pag = await pdf.getPage(i);
      const vp = pag.getViewport({ scale: (ancho / pag.getViewport({ scale: 1 }).width) * dpr });
      const cv = document.createElement('canvas');
      cv.width = Math.floor(vp.width); cv.height = Math.floor(vp.height);
      cv.setAttribute('aria-label', `Hoja ${i} de ${pdf.numPages}`);
      const hoja = document.createElement('div');
      hoja.className = 'pdf-hoja';
      hoja.append(cv);
      if (pdf.numPages > 1) { const et = document.createElement('span'); et.className = 'pdf-num'; et.textContent = `Hoja ${i} de ${pdf.numPages}`; hoja.append(et); }
      cont.append(hoja);
      await pag.render({ canvasContext: cv.getContext('2d'), viewport: vp }).promise;
      if (!cont.isConnected) return;
    }
  } catch (e) {
    console.error(e);
    if (cont.isConnected) cont.outerHTML = `<iframe src="${url}" title="${esc(titulo)}"></iframe>`;
  }
}

/** Debajo del monto: si es abono, cuánto queda; si es el saldo completo, que queda cancelada. */
function textoResto(f, monto, nc = false) {
  const s = S.saldo(f);
  if (!(monto > 0)) return '<span class="pn-mal">Escriba el monto.</span>';
  if (monto > s + 0.004) return `<span class="pn-mal">Es mayor que el saldo (${money(s, f.moneda)}).</span>`;
  if (monto >= s - 0.004) return `<span class="pn-ok">${nc ? 'Nota de crédito por el total' : 'Pago total'}: la factura queda cancelada.</span>`;
  return `<span class="pn-abono">${nc ? 'Nota de crédito' : 'Abono'} de ${money(monto, f.moneda)} · queda un saldo de <strong>${money(round2(s - monto), f.moneda)}</strong></span>`;
}
function actualizarRestoMov() {
  const form = document.querySelector('[data-form="f-mov"]');
  const r = document.getElementById('fm-resto');
  if (!form || !r) return;
  r.innerHTML = textoResto(S.factura(form.dataset.v), parseMonto(form.monto.value), form.tipo.value === 'nc');
}

function valoresPagoNorman(form) {
  const d = Object.fromEntries(new FormData(form));
  return { forma: d.forma || 'banco', monto: parseMonto(d.monto), fecha: d.fecha, nota: d.nota, comprobante: d.comprobante, descripcion: d.descripcion };
}

function seccionAutorizados() {
  const lista = S.autorizadosNorman(30);
  if (!lista.length) return '';
  return `<section class="bloque bloque-norman">
    <h2>Pagados con «Pagar ahora» <span class="sub-inline">últimos 30 días</span></h2>
    <p class="sub">Pagos hechos desde la factura, por banco o manual (por ejemplo, cuando Norman lo indica de palabra).</p>
    <div class="tabla-scroll"><table class="tabla">
      <thead><tr><th>Fecha</th><th>Sociedad</th><th>Proveedor</th><th>Factura</th><th class="num">Monto</th><th>Aplicó</th><th>Comprobante</th><th>Nota</th></tr></thead>
      <tbody>${lista.map(({ p, f }) => `<tr data-act="f-abrir" data-v="${f.id}" tabindex="0">
        <td>${fmtFecha(p.fechaPago)}</td><td>${esc(S.nombreSociedad(f.sociedad))}</td><td>${esc(S.proveedor(f.codigo).nombre)}</td>
        <td>${esc(f.documento)}</td><td class="num">${money(p.monto, f.moneda)}</td><td>${esc(p.cerradoPor)}</td>
        <td>${esc(p.comprobante)}</td><td>${esc(p.nota.replace(/^(Autorizado por Norman|Pagar ahora)\s*·?\s*/, ''))}</td></tr>`).join('')}</tbody>
    </table></div>
  </section>`;
}

// ---------------------------------------------------------------- Importar facturas

const letraCol = (i) => { let s = ''; i += 1; while (i > 0) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; };
const firmaEncabezado = (enc) => 'cxp-mapeo:' + enc.map((h) => String(h).trim().toLowerCase()).join('|');

async function cargarArchivoImportar(file) {
  const esTexto = /\.(csv|txt)$/i.test(file.name);
  const contenido = esTexto ? await leerTexto(file) : await file.arrayBuffer();
  const leidas = leerFilas(contenido, window.XLSX, esTexto);
  if (!leidas.length) throw new Error('El archivo no tiene filas de facturas');
  const gti = detectarGTI(leidas);
  const filas = gti ? gti.filas : leidas;
  const inicio = gti ? gti.inicio : filaEncabezado(filas);
  const enc = filas[inicio].map((h) => String(h).trim());
  let guardado = null;
  try { guardado = JSON.parse(localStorage.getItem(firmaEncabezado(enc)) || 'null'); } catch { /* sin almacenamiento */ }
  ui.imp = {
    nombre: file.name, filas, inicio, enc, gti: !!gti, asignados: {},
    mapeo: gti ? gti.mapeo : (guardado?.mapeo || sugerirMapeo(enc)), fijos: guardado?.fijos || { sociedad: '', moneda: '' },
  };
  dialogoImportar();
}

/** Lee un CSV respetando tildes: prueba UTF-8 y, si hay caracteres dañados, Windows-1252 (Excel). */
async function leerTexto(file) {
  const buf = await file.arrayBuffer();
  const utf8 = new TextDecoder('utf-8').decode(buf);
  return utf8.includes('\uFFFD') ? new TextDecoder('windows-1252').decode(buf) : utf8;
}

function dialogoImportar() {
  const I = ui.imp;
  const d = { ...S.datos(), proveedores: Object.fromEntries(S.proveedoresActivos().map((p) => [p.codigo, p])) };
  const res = prepararFacturas(I.filas, I.inicio, I.mapeo, I.fijos, d, { asignados: I.asignados, memoria: memoriaCedulas() });
  I.res = res;
  const opcionesCol = (k, opcional) => `<option value="">${opcional ? '— no viene en el archivo —' : '— elegir columna —'}</option>` +
    I.enc.map((h, i) => `<option value="${i}" ${String(I.mapeo[k]) === String(i) ? 'selected' : ''}>${letraCol(i)} · ${esc(h || '(sin título)')}</option>`).join('');
  const socs = Object.keys(S.sociedades());
  const campo = (c) => {
    const sinCol = I.mapeo[c.k] == null || I.mapeo[c.k] === '';
    let extra = '';
    if (c.k === 'sociedad' && sinCol) extra = `<select data-in="imp-fijo" data-v="sociedad" aria-label="Sociedad para todas las facturas"><option value="">— elegir sociedad —</option>${socs.map((x) => `<option value="${esc(x)}" ${I.fijos.sociedad === x ? 'selected' : ''}>${esc(S.nombreSociedad(x))}</option>`).join('')}</select>`;
    if (c.k === 'moneda' && sinCol) extra = `<select data-in="imp-fijo" data-v="moneda" aria-label="Moneda para todas las facturas"><option value="">— elegir moneda —</option><option value="CRC" ${I.fijos.moneda === 'CRC' ? 'selected' : ''}>Colones</option><option value="USD" ${I.fijos.moneda === 'USD' ? 'selected' : ''}>Dólares</option></select>`;
    return `<label>${esc(c.n)}${c.opcional ? ' <span class="sub-inline">opcional</span>' : ''}
      <select data-in="imp-col" data-v="${c.k}">${opcionesCol(c.k, c.opcional || c.fijo)}</select>
      ${extra ? `<span class="sub">${c.k === 'sociedad' ? 'Para todas las facturas del archivo:' : 'Para todas las facturas del archivo:'}</span>${extra}` : ''}</label>`;
  };
  const r = res.resumen;
  const muestra = res.filas.slice(0, 60);
  const etiqueta = { nueva: '<span class="estado canc">Nueva</span>', existe: '<span class="estado pend">Ya existe</span>', omitida: '<span class="estado">No se agrega</span>', error: '<span class="estado rev">Revisar</span>' };
  abrirDialogo(`
    <header class="dlg-cab"><div><h2>Importar facturas</h2><p class="sub">${esc(I.nombre)} · ${I.filas.length - I.inicio - 1} filas</p></div>
      <button class="btn-cerrar" data-act="cerrar" aria-label="Cerrar">×</button></header>
    <div class="dlg-cuerpo">
      ${I.gti ? `<p class="imp-gti">✓ Reporte de GTI reconocido. Se toma el <strong>TotalComprobante</strong>, la moneda, la fecha de emisión y el número del consecutivo (por ejemplo, 00100001010000107091 → 107091).</p>
      <details class="imp-detalles"><summary>Ver columnas</summary>` : '<h3>1 · ¿Qué columna es cada dato?</h3>'}
      <p class="sub">La aplicación propone las columnas por su título. Corrija las que no correspondan; se recordarán para la próxima vez.</p>
      <div class="form-grid imp-mapeo">${CAMPOS_IMP.map(campo).join('')}</div>
      ${I.gti ? '</details>' : ''}

      ${seccionEmisores(res.emisores)}

      <h3>${I.gti ? '' : '2 · '}Revise las facturas</h3>
      <div class="imp-resumen">
        <span class="estado canc">${r.nuevas} nuevas</span>
        ${r.existentes ? `<span class="estado pend">${r.existentes} ya existen</span>` : ''}
        ${r.omitidas ? `<span class="estado">${r.omitidas} notas de crédito (no se agregan)</span>` : ''}
        ${r.errores ? `<span class="estado rev">${r.errores} con datos por revisar</span>` : ''}
        ${r.proveedoresNuevos.length ? `<span class="estado prog">${r.proveedoresNuevos.length} proveedores nuevos</span>` : ''}
      </div>
      <div class="tabla-scroll"><table class="tabla">
        <thead><tr><th>Fila</th><th>Estado</th><th>Sociedad</th><th>Proveedor</th><th>Factura</th><th>Fecha</th><th>Vence</th><th class="num">Monto</th></tr></thead>
        <tbody>${muestra.map((x) => `<tr>
          <td>${x.n}</td><td>${etiqueta[x.estado]}${x.mensaje ? `<div class="sub">${esc(x.mensaje)}</div>` : ''}</td>
          <td>${esc(x.factura.sociedad ? S.nombreSociedad(x.factura.sociedad) : '')}</td>
          <td>${esc(x.proveedor?.nombre || x.nombreProv || '')}${x.proveedorNuevo ? ' <span class="tag-abono">nuevo</span>' : ''}</td>
          <td>${esc(x.factura.documento)}</td><td>${fmtFecha(x.factura.fechaFactura)}</td><td>${fmtFecha(x.factura.fechaVence)}</td>
          <td class="num">${x.factura.moneda ? money(x.factura.monto, x.factura.moneda) : fmtNum(x.factura.monto || 0)}</td></tr>`).join('')}</tbody>
      </table></div>
      ${res.filas.length > muestra.length ? `<p class="sub">Se muestran las primeras ${muestra.length} de ${res.filas.length} filas.</p>` : ''}

      <div class="acciones-fila imp-acciones">
        <button class="btn primario" data-act="imp-confirmar" ${r.nuevas ? '' : 'disabled'}>Agregar ${r.nuevas} ${r.nuevas === 1 ? 'factura' : 'facturas'}</button>
        <button class="btn" data-act="cerrar">Cancelar</button>
      </div>
      <p class="sub">Solo se agregan las filas «Nueva». Las que ya existen, las notas de crédito y las que hay que revisar se quedan fuera.</p>
    </div>`);
}

/** Cédula → código de proveedor elegido antes en este dispositivo. */
function memoriaCedulas() {
  try { return JSON.parse(localStorage.getItem('cxp-cedulas') || '{}'); } catch { return {}; }
}

function seccionEmisores(emisores) {
  const lista = emisores.filter((e) => e.filas > 0 || e.clave in ui.imp.asignados);
  if (!lista.length) return '';
  const provs = S.proveedoresActivos().sort((a, b) => a.nombre.localeCompare(b.nombre));
  const como = { cedula: 'reconocido por la cédula', nombre: 'reconocido por el nombre', codigo: 'por el código', elegido: 'elegido por usted', nuevo: 'no se encontró: se creará' };
  return `<h3>Proveedores del archivo</h3>
    <p class="sub">El archivo trae la cédula, no su código contable. Confirme cada proveedor o elija el correcto; la aplicación lo recordará.</p>
    <div class="imp-emisores">${lista.map((e) => `
      <div class="imp-emisor ${e.codigo ? '' : 'es-nuevo'}">
        <div><strong>${esc(e.nombre)}</strong><span class="sub">${e.cedula ? `Céd. ${esc(e.cedula)} · ` : ''}${e.filas} ${e.filas === 1 ? 'factura' : 'facturas'} · ${como[e.como]}</span></div>
        <select data-in="imp-prov" data-v="${esc(e.clave)}" aria-label="Proveedor para ${esc(e.nombre)}">
          <option value="" ${e.codigo ? '' : 'selected'}>➕ Crear proveedor nuevo${e.nuevo ? ` (código ${esc(e.nuevo.codigo)})` : ''}</option>
          ${provs.map((p) => `<option value="${esc(p.codigo)}" ${p.codigo === e.codigo ? 'selected' : ''}>${esc(p.codigo)} · ${esc(p.nombre)}</option>`).join('')}
        </select>
        ${e.codigo ? '' : `<div class="imp-ibans">${['CRC', 'USD'].map((mon) => `<label>IBAN ${mon === 'USD' ? 'dólares' : 'colones'} <span class="sub-inline">opcional</span>
          <input class="mono" data-in="imp-iban" data-v="${esc(e.clave)}" data-mon="${mon}" value="${esc(ui.imp.ibans?.[e.clave]?.[mon] || '')}" placeholder="Se puede poner después" autocomplete="off"><span class="ayuda" data-ayuda></span></label>`).join('')}</div>`}
      </div>`).join('')}</div>`;
}

function confirmarImportacion() {
  const I = ui.imp;
  const nuevas = I.res.filas.filter((x) => x.estado === 'nueva');
  if (!nuevas.length) return;
  try {
    if (!I.gti) localStorage.setItem(firmaEncabezado(I.enc), JSON.stringify({ mapeo: I.mapeo, fijos: I.fijos }));
    const mem = memoriaCedulas();
    for (const e of I.res.emisores) if (e.cedula && e.codigo) mem[e.cedula] = e.codigo;
    localStorage.setItem('cxp-cedulas', JSON.stringify(mem));
  } catch { /* sin almacenamiento */ }
  const ibanDe = (p) => { const e = I.res.emisores.find((x) => x.nuevo?.codigo === p.codigo); return (e && I.ibans?.[e.clave]) || {}; };
  const malos = I.res.resumen.proveedoresNuevos.filter((p) => Object.values(ibanDe(p)).some((v) => v.trim() && errorIBAN(v)));
  if (malos.length) { avisar(`Revise la cuenta IBAN de ${malos.map((p) => p.nombre).join(', ')} (o déjela vacía para ponerla después)`, 'error'); return; }
  const errores = [];
  for (const p of I.res.resumen.proveedoresNuevos) {
    const ib = ibanDe(p);
    const r = S.guardarProveedor(p.codigo, { nombre: p.nombre, alias: '', ibanCRC: ib.CRC || '', ibanUSD: ib.USD || '', plazo: 30 }, true);
    if (r.error) errores.push(p.nombre + ': ' + r.error);
  }
  let ok = 0;
  for (const x of nuevas) {
    const r = S.nuevaFactura(x.factura);
    if (r.error) errores.push(`Fila ${x.n}: ${r.error}`); else ok++;
  }
  cerrarDialogo();
  ui.imp = null;
  avisar(`Se agregaron ${ok} facturas` + (errores.length ? ` · ${errores.length} con problemas: ${errores.slice(0, 3).join(' · ')}` : ''), errores.length ? 'error' : 'ok');
}

function dialogoNuevaFactura() {
  const socs = Object.keys(S.sociedades());
  const provs = S.proveedoresActivos().sort((a, b) => a.nombre.localeCompare(b.nombre));
  abrirDialogo(`
    <header class="dlg-cab"><h2>Nueva factura</h2><button class="btn-cerrar" data-act="cerrar" aria-label="Cerrar">×</button></header>
    <form class="dlg-cuerpo form-grid" data-form="f-crear">
      <label class="ancho">Sociedad <select name="sociedad" required>${socs.map((s) => `<option value="${esc(s)}">${esc(S.nombreSociedad(s))}</option>`).join('')}</select></label>
      <label class="ancho">Proveedor <input name="proveedor" list="lista-prov" required placeholder="Escriba para buscar">
        <datalist id="lista-prov">${provs.map((p) => `<option value="${esc(p.nombre)} · ${esc(p.codigo)}"></option>`).join('')}</datalist></label>
      <label>N° de documento <input name="documento" required></label>
      <label>Moneda <select name="moneda"><option value="CRC">Colones</option><option value="USD">Dólares</option></select></label>
      <label>Fecha de factura <input type="date" name="fechaFactura" value="${hoyISO()}" required data-in="nf-fecha"></label>
      <label>Plazo (días) <input type="number" name="plazo" value="30" min="0" data-in="nf-plazo"></label>
      <label>Vencimiento <input type="date" name="fechaVence" value="${sumarDias(hoyISO(), 30)}" id="nf-vence"></label>
      <label>Monto <input type="text" name="monto" inputmode="decimal" data-monto required autocomplete="off"></label>
      <label class="ancho">Observaciones <input name="observaciones"></label>
      <div class="ancho"><button class="btn primario" type="submit">Guardar factura</button></div>
    </form>`);
}

// ---------------------------------------------------------------- Proveedores

function vistaProveedores() {
  const P = ui.prov;
  const texto = P.q.trim().toLowerCase();
  const saldoPorProv = new Map();
  for (const f of S.conSaldo()) {
    const t = saldoPorProv.get(f.codigo) || { CRC: 0, USD: 0, n: 0 };
    t[f.moneda] = round2(t[f.moneda] + S.saldo(f)); t.n++;
    saldoPorProv.set(f.codigo, t);
  }
  const faltan = new Map(S.faltaIban().map((x) => [x.prov.codigo, x.falta]));
  const activos = S.proveedoresActivos();
  const repetidos = S.proveedoresRepetidos();
  const enRepetidos = new Set(repetidos.flatMap((g) => g.codigos));
  if (P.filtro === 'repetidos' && !repetidos.length) P.filtro = '';
  let lista = activos.filter((p) => {
    if (texto && !(`${p.nombre} ${p.alias} ${p.codigo}`.toLowerCase().includes(texto))) return false;
    if (P.filtro === 'sin-iban' && !faltan.has(p.codigo)) return false;
    if (P.filtro === 'con-saldo' && !saldoPorProv.has(p.codigo)) return false;
    if (P.filtro === 'repetidos' && !enRepetidos.has(p.codigo)) return false;
    return true;
  }).sort(P.filtro === 'repetidos' ? (a, b) => a.nombre.localeCompare(b.nombre) || ordenCodigo(a.codigo, b.codigo) : (a, b) => ordenCodigo(a.codigo, b.codigo));
  const conIban = activos.filter((p) => p.ibanCRC || p.ibanUSD).length;
  return `
  <div class="titulo-vista">
    <div><h1>Proveedores</h1><p class="sub">${activos.length} proveedores · ${conIban} con cuenta IBAN · ordenados por código</p></div>
    <div class="acciones"><button class="btn primario" data-act="pv-nuevo">+ Nuevo proveedor</button></div>
  </div>
  ${avisoUnificacion()}
  ${faltan.size && P.filtro !== 'sin-iban' ? avisoFaltaIban(faltan.size) : ''}
  <div class="filtros">
    <div class="fila-busqueda">
      <label class="buscar"><span class="vh">Buscar</span><input type="search" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" enterkeyhint="search" placeholder="Nombre, alias o código" value="${esc(P.q)}" data-in="pv-q"></label>
      <div class="fila-chips">${chip('pv-filtro', '', P.filtro, 'Todos')}${chip('pv-filtro', 'con-saldo', P.filtro, 'Con saldo')}${chip('pv-filtro', 'sin-iban', P.filtro, `Falta IBAN${faltan.size ? ` (${faltan.size})` : ''}`)}${repetidos.length ? chip('pv-filtro', 'repetidos', P.filtro, `Código repetido (${repetidos.length})`) : ''}</div>
    </div>
  </div>
  <div class="tabla-scroll"><table class="tabla clic">
    <thead><tr><th>Código</th><th>Proveedor</th><th>Alias banco</th><th>IBAN colones</th><th>IBAN dólares</th><th class="num">Saldo</th></tr></thead>
    <tbody>${lista.map((p) => {
      const t = saldoPorProv.get(p.codigo);
      return `<tr data-act="pv-abrir" data-v="${esc(p.codigo)}" tabindex="0">
      <td>${esc(p.codigo)}</td><td><a href="#/proveedores" data-act="pv-abrir" data-v="${esc(p.codigo)}">${esc(p.nombre)}</a>${enRepetidos.has(p.codigo) ? ' <span class="tag-sin" title="El mismo proveedor aparece con varios códigos">código repetido</span>' : ''}</td><td>${esc(p.alias)}</td>
      <td class="mono">${p.ibanCRC ? fmtIBAN(p.ibanCRC) : faltan.get(p.codigo)?.includes('CRC') ? '<span class="tag-sin">falta</span>' : '<span class="sub">—</span>'}</td>
      <td class="mono">${p.ibanUSD ? fmtIBAN(p.ibanUSD) : faltan.get(p.codigo)?.includes('USD') ? '<span class="tag-sin">falta</span>' : '<span class="sub">—</span>'}</td>
      <td class="num">${t ? totalesTxt(t) : ''}</td></tr>`;
    }).join('')}</tbody>
  </table></div>`;
}

/** Unificación acordada con Jonathan (código que queda ← códigos repetidos). */
const UNIFICACION = [['1', ['3', '4', '5', '6']], ['89', ['90', '91']], ['266', ['179']], ['8', ['9']], ['190', ['191', '192', '193']], ['268', ['269', '271', '272']]];
/** Lo que falta de esa unificación: solo códigos que existen, no están unidos y tienen el mismo nombre. */
function unificacionPendiente() {
  const P = S.datos().proveedores, nom = (c) => String(P[c]?.nombre || '').normalize('NFD').replace(/[^A-Za-z0-9]/g, '').toUpperCase();
  return UNIFICACION.map(([a, de]) => ({ a, de: de.filter((c) => P[c] && !S.unidoA(c) && nom(c) === nom(a)) }))
    .filter((x) => P[x.a] && !S.unidoA(x.a) && x.de.length);
}
function avisoUnificacion() {
  if (!S.esAdmin()) return '';
  const pend = unificacionPendiente();
  if (!pend.length) return '';
  return `<div class="aviso-iban aviso-unir"><div><b>Unificar ${pend.length} ${pend.length === 1 ? 'proveedor' : 'proveedores'} con código repetido</b>
    <ul>${pend.map((x) => `<li>${esc(S.proveedor(x.a).nombre)}: queda el código <b>${esc(x.a)}</b> (se unen ${x.de.map(esc).join(', ')})</li>`).join('')}</ul>
    <span class="sub">Las facturas pasan al código que queda; no se borra ninguna.</span></div>
    <button class="btn primario chico" data-act="pv-unificar">Unificar ahora</button></div>`;
}

// ---------------------------------------------------------------- Facturas recibidas por correo (1.21)

const REC = { filas: [], inicio: '2026-10-26', ultima: null, cargado: false, cargando: false, error: '', tab: 'credito', sel: new Set(), q: '', cargadoEn: 0, archivos: [], provsPend: null, pasadas: 'todas', pasadasFecha: '', bloques: new Map() };
const TIPO_REC = { FE: 'Factura', TE: 'Tiquete', NC: 'Nota de crédito', ND: 'Nota de débito', FEC: 'Factura de compra' };

async function cargarRecibidas(forzar) {
  const u = S.usuarioActual();
  if (!u || u.rol === 'aprueba' || REC.cargando) return;
  if (!forzar && Date.now() - REC.cargadoEn < 60000) return;
  REC.cargando = true;
  if (rutaActual() === 'recibidas') render();
  try {
    const r = await Sync.recibidas('recibidasLista');
    REC.filas = r.filas || []; REC.inicio = r.inicio || REC.inicio; REC.ultima = r.ultima || null;
    REC.error = ''; REC.cargado = true; REC.cargadoEn = Date.now();
    const vivas = new Set(REC.filas.map((x) => x.clave));
    for (const c of [...REC.sel]) if (!vivas.has(c)) REC.sel.delete(c);
    enlazarPdfFacturas();
  } catch (e) { REC.error = e.message; REC.cargadoEn = Date.now(); }
  finally { REC.cargando = false; render(); }
}
setInterval(() => { if (navigator.onLine && document.visibilityState === 'visible' && Date.now() - REC.cargadoEn > 10 * 60000) cargarRecibidas(); }, 60000);

/** PDF de una factura recibida: el que vino con el XML o el que se subió a mano. */
const pdfDeRecibida = (r) => (r.pdfId ? { id: r.pdfId, nombre: r.pdfNombre || 'Factura.pdf' } : S.pdfRecibida(r.clave)?.id ? S.pdfRecibida(r.clave) : null);

/** El PDF recibido por correo queda también en la factura de cuentas por pagar (para verlo desde «Facturas»). */
function enlazarPdfFacturas() {
  try {
    for (const x of listaRecibidas()) {
      const f = x.factura;
      const pdf = pdfDeRecibida(x.r);
      if (!f || !pdf || x.r.tipo === 'NC' || S.pdfFactura(f.id)?.id) continue;
      S.guardarPdfFactura(f.id, pdf);
    }
  } catch { /* se intenta en la próxima carga */ }
}

/** Datos para relacionar lo recibido con sociedades, proveedores y cuentas por pagar (se arma una vez por pantalla). */
function contextoRecibidas() {
  const socs = Object.values(S.sociedades());
  const socDeCedula = (ced) => {
    const corto = CEDULAS_SOCIEDAD[String(ced || '').replace(/\D/g, '')];
    return corto ? socs.find((s) => nombreClave(s.corto) === nombreClave(corto))?.clave || null : null;
  };
  const cedProv = { ...cedulasConocidas(S.datos()), ...memoriaCedulas() };
  const porNombre = new Map();
  for (const p of S.proveedoresActivos()) if (!porNombre.has(nombreClave(p.nombre))) porNombre.set(nombreClave(p.nombre), p.codigo);
  const idx = new Map();
  for (const f of S.listaFacturas()) {
    const k = f.sociedad + '|' + String(f.documento).replace(/^0+(?=\d)/, '');
    if (!idx.has(k)) idx.set(k, []);
    idx.get(k).push(f);
  }
  return { socDeCedula, cedProv, porNombre, idx, provs: S.proveedoresActivos() };
}

/**
 * 1.42.3: buscar un proveedor por nombre compara contra toda la lista de proveedores. El resultado depende solo del
 * nombre y de esa lista, así que se recuerda mientras los proveedores no cambien (antes se repetía en cada clic).
 */
const nombresRec = { firma: null, de: new Map() };
function proveedorPorNombre(nombre, ctx) {
  if (!ctx.firmaProvs) {
    ctx.firmaProvs = JSON.stringify(ctx.provs.map((p) => [p.codigo, p.nombre, p.alias]));
    if (nombresRec.firma !== ctx.firmaProvs) { nombresRec.firma = ctx.firmaProvs; nombresRec.de.clear(); }
  }
  const k = String(nombre ?? '');
  if (!nombresRec.de.has(k)) nombresRec.de.set(k, buscarPorNombre(nombre, ctx.provs)?.codigo || '');
  return nombresRec.de.get(k);
}

function infoRecibida(r, ctx) {
  const sociedad = ctx.socDeCedula(r.cedulaReceptor);
  let codigo = ctx.cedProv[r.cedulaEmisor] || '', como = codigo ? 'cedula' : '';
  if (codigo && S.unidoA(codigo)) codigo = S.unidoA(codigo);
  if (!codigo) { codigo = ctx.porNombre.get(nombreClave(r.nombreEmisor)) || ctx.porNombre.get(nombreClave(r.nombreComercial)) || ''; como = codigo ? 'nombre' : ''; }
  // El nombre en otro orden (apellidos primero) o con algo de más: «NATALIA VARGAS ESPINOZA» = «VARGAS ESPINOZA NATALIA».
  if (!codigo) { codigo = proveedorPorNombre(r.nombreEmisor, ctx) || proveedorPorNombre(r.nombreComercial, ctx); como = codigo ? 'nombre' : ''; }
  const documento = numeroDocumento(r.consecutivo);
  const cond = r.condicionManual || (r.condicion === '02' ? 'credito' : r.condicion === '01' ? 'contado' : r.tipo === 'TE' ? 'contado' : 'otra');
  const plazo = Number(r.plazoManual || r.plazo) || (codigo ? Number(S.proveedor(codigo).plazo) || 0 : 0);
  const total = round2(Number(r.total) || 0);
  let factura = r.facturaId ? S.factura(r.facturaId) : null;
  if (!factura && sociedad) {
    const cands = ctx.idx.get(sociedad + '|' + documento) || [];
    factura = cands.find((f) => (codigo && String(f.codigo) === String(codigo)) || (f.moneda === (r.moneda === 'USD' ? 'USD' : 'CRC') && Math.abs(f.monto - total) < 0.01)) || null;
  }
  return {
    r, sociedad, codigo, como, documento, cond, plazo, total, factura,
    moneda: r.moneda === 'USD' ? 'USD' : r.moneda === 'CRC' || !r.moneda ? 'CRC' : r.moneda,
    vence: r.fecha ? sumarDias(r.fecha, plazo || 0) : '',
    anterior: !!r.fecha && r.fecha < REC.inicio,
    rechazada: r.hacienda === 'rechazada',
    proveedorNombre: codigo ? S.proveedor(codigo).nombre : nombreLegible(r.nombreEmisor || r.nombreComercial || r.cedulaEmisor),
  };
}

/** Pestaña de cada comprobante; null = no se muestra (respuestas de Hacienda sueltas, mensajes). */
function pestanaRecibida(x) {
  const r = x.r;
  if (r.tipo === 'MH' || r.tipo === 'MR') return null;
  if (r.estado === 'descartada') return 'descartadas';
  if (!x.sociedad) return 'otras'; // a nombre de empresas cuyas cuentas por pagar no se llevan aquí
  if (r.estado === 'cxp' || x.factura) return 'cxp';
  if (r.tipo === 'NC') return 'nc';
  return x.cond === 'credito' ? 'credito' : 'contado';
}

function listaRecibidas() {
  const ctx = contextoRecibidas();
  const todas = REC.filas.map((r) => infoRecibida(r, ctx)).map((x) => ({ ...x, tab: pestanaRecibida(x) })).filter((x) => x.tab);
  todas.sort((a, b) => String(b.r.recibida).localeCompare(String(a.r.recibida)) || String(b.r.fecha).localeCompare(String(a.r.fecha)));
  return todas;
}
/** Búsqueda en Recibidas: proveedor, nombre comercial, cédula, número de factura o sociedad. */
function buscarRecibidas(lista) {
  const norm = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const palabras = norm(REC.q).split(/\s+/).filter(Boolean);
  if (!palabras.length) return lista;
  return lista.filter((x) => {
    const r = x.r;
    const t = norm([x.proveedorNombre, r.nombreEmisor, r.nombreComercial, r.cedulaEmisor, x.documento, r.consecutivo, x.codigo, x.sociedad ? S.nombreSociedad(x.sociedad) : r.nombreReceptor].join(' '));
    return palabras.every((w) => t.includes(w));
  });
}
const seleccionable = (x) => x.tab === 'credito' && x.sociedad && !x.rechazada && x.total > 0 && (x.moneda === 'CRC' || x.moneda === 'USD');
const nPorPasar = () => (REC.cargado ? listaRecibidas().filter((x) => x.tab === 'credito').length : 0);

function etiquetasRecibida(x) {
  const t = [];
  if (x.rechazada) t.push(`<span class="tg rc-rech" title="${esc(x.r.haciendaDetalle || '')}">Rechazada por Hacienda</span>`);
  if (!x.sociedad && x.tab !== 'otras') t.push('<span class="tg rc-gris">no es del grupo</span>');
  if (x.anterior) t.push(`<span class="tg rc-amb">anterior al ${fmtFecha(REC.inicio)} · revisar</span>`);
  if (!x.codigo && x.tab !== 'cxp' && x.tab !== 'otras') t.push('<span class="tg rc-azul">proveedor nuevo</span>');
  if (x.r.condicionManual === 'credito') t.push('<span class="tg rc-amb">venía de contado</span>');
  if (x.tab === 'cxp' && x.factura && x.r.estado !== 'cxp') t.push('<span class="tg rc-verde">ya estaba en CxP</span>');
  return t.join(' ');
}

function vistaRecibidas() {
  if (!REC.cargado && !REC.cargando && !REC.error) setTimeout(() => cargarRecibidas(true), 0);
  const todas = buscarRecibidas(listaRecibidas());
  const tabs = [['credito', 'Crédito'], ['contado', 'Contado'], ['nc', 'Notas de crédito'], ['cxp', 'Ya en cuentas por pagar'], ['descartadas', 'Descartadas'], ['otras', 'Otras empresas']];
  const cuenta = (k) => todas.filter((x) => x.tab === k).length;
  const lista = todas.filter((x) => x.tab === REC.tab && (REC.tab !== 'cxp' || pasaFiltroPasadas(x)));
  const u = REC.ultima;
  const info = REC.error ? `<span class="malo">${esc(REC.error)}</span>`
    : u ? `📥 Última lectura del correo: ${fechaHora(Date.parse(u.fecha))}${u.dia === hoyISO() ? ` · hoy llegaron ${u.nuevasHoy || 0} ${Number(u.nuevasHoy) === 1 ? 'factura nueva' : 'facturas nuevas'}` : ''}`
      : REC.cargado ? '📥 El lector del correo todavía no ha enviado facturas.' : 'Cargando…';
  return `
  <div class="titulo-vista"><div><h1>Facturas recibidas</h1><p class="sub">Llegan solas del correo facturacion@bse.cr. Revise, marque las de crédito y páselas a cuentas por pagar.</p></div>
    <div class="acciones">
      <label class="btn">Subir XML<input type="file" accept=".xml,.pdf,application/xml,text/xml,application/pdf" multiple data-in="rc-subir" hidden></label>
      <label class="btn">Comparar con GTI<input type="file" accept=".csv,.txt,.xlsx,.xls" data-in="rc-gti" hidden></label>
    </div></div>
  <div class="rc-info"><span>${info}</span><button class="btn chico" data-act="rc-actualizar" ${REC.cargando ? 'disabled' : ''}>${REC.cargando ? 'Actualizando…' : 'Actualizar'}</button></div>
  <label class="buscar rc-buscar"><span class="vh">Buscar</span><input type="search" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" enterkeyhint="search" placeholder="Buscar proveedor, cédula o número de factura" value="${esc(REC.q)}" data-in="rc-q"></label>
  <div class="rc-tabs" role="tablist">${tabs.map(([k, n]) => `<button role="tab" class="${REC.tab === k ? 'on' : ''}" aria-selected="${REC.tab === k}" data-act="rc-tab" data-v="${k}">${n} <i>${cuenta(k)}</i></button>`).join('')}</div>
  ${REC.tab === 'cxp' ? chipsPasadas() : ''}
  ${lista.length ? tablaRecibidas(lista) : `<p class="vacio">${REC.cargando && !REC.cargado ? 'Cargando…' : REC.q.trim() ? `Nada coincide con «${esc(REC.q.trim())}» en esta pestaña.` : {
    credito: 'No hay facturas de crédito por revisar.', contado: 'No hay facturas de contado.', nc: 'No hay notas de crédito.',
    cxp: REC.pasadas !== 'todas' ? 'No se pasó ninguna factura a cuentas por pagar en ese periodo.' : 'Todavía no se ha pasado ninguna factura recibida.', descartadas: 'No hay facturas descartadas.', otras: 'No llegaron facturas a nombre de otras empresas.' }[REC.tab]}</p>`}
  ${REC.tab === 'otras' && lista.length ? '<p class="sub rc-nota">Facturas que los proveedores mandaron a facturacion@bse.cr a nombre de empresas que no son Santa Eduviges, La Hilda, Nosavar ni Loma Bonita. Solo se guardan aquí: no van a cuentas por pagar.</p>' : ''}
  ${REC.tab === 'credito' || REC.tab === 'cxp' ? pieRecibidas(lista) : ''}`;
}

function tablaRecibidas(lista) {
  const conSel = REC.tab === 'credito' || REC.tab === 'cxp';
  const marcables = lista.filter((x) => REC.tab === 'cxp' || seleccionable(x));
  const todas = marcables.length && marcables.every((x) => REC.sel.has(x.r.clave));
  return `<div class="tabla-scroll"><table class="tabla rc-tabla">
    <thead><tr>${conSel ? `<th class="rc-ck"><input type="checkbox" data-in="rc-todas" aria-label="Marcar todas" ${todas ? 'checked' : ''} ${marcables.length ? '' : 'disabled'}></th>` : ''}
      <th>Recibida</th><th>Sociedad</th><th>Proveedor</th><th>Factura</th><th>Fecha</th><th>Condición</th><th>Vence</th><th class="num">Monto</th><th></th></tr></thead>
    <tbody>${REC.tab === 'cxp' ? cuerpoBloques(lista, conSel) : lista.map((x) => filaRecibida(x, conSel)).join('')}</tbody></table></div>`;
}

function filaRecibida(x, conSel) {
      const r = x.r, k = esc(r.clave);
      const cond = x.cond === 'credito' ? `<span class="tg rc-verde">Crédito${x.plazo ? ` ${x.plazo} d` : ''}</span>` : x.cond === 'contado' ? '<span class="tg rc-amb">Contado</span>' : `<span class="tg rc-gris">${esc(r.condicion || '—')}</span>`;
      let acc = '';
      if (REC.tab === 'contado') acc = `<button class="btn chico" data-act="rc-credito" data-v="${k}">Es de crédito</button> <button class="btn chico" data-act="rc-descartar" data-v="${k}">No es CxP</button>`;
      else if (REC.tab === 'nc') acc = ncAccion(x);
      else if (REC.tab === 'descartadas') acc = `<button class="btn chico" data-act="rc-recuperar" data-v="${k}">Recuperar</button>`;
      else if (REC.tab === 'credito') acc = `<button class="btn-link" data-act="rc-descartar" data-v="${k}">descartar</button>`;
      return `<tr class="${x.rechazada ? 'rc-fila-rech' : ''} ${REC.sel.has(r.clave) ? 'rc-on' : ''}">
        ${conSel ? `<td class="rc-ck"><input type="checkbox" data-in="rc-sel" data-v="${k}" ${REC.sel.has(r.clave) ? 'checked' : ''} ${REC.tab === 'cxp' || seleccionable(x) ? '' : 'disabled'} aria-label="Marcar factura ${esc(x.documento)}"></td>` : ''}
        <td>${r.recibida ? fmtFecha(r.recibida.slice(0, 10)).slice(0, 5) : ''}</td>
        <td>${x.sociedad ? esc(S.nombreSociedad(x.sociedad)) : `<span class="sub">${esc(r.nombreReceptor || r.cedulaReceptor)}</span>`}</td>
        <td><b>${esc(x.proveedorNombre)}</b>${x.codigo ? ` <span class="sub">· ${esc(x.codigo)}</span>` : ''}<div class="rc-tags">${etiquetasRecibida(x)}</div></td>
        <td class="mono">${esc(x.documento)}${r.tipo !== 'FE' ? `<div class="sub">${esc(TIPO_REC[r.tipo] || r.tipo)}</div>` : ''}</td>
        <td>${fmtFecha(r.fecha)}</td><td>${cond}</td><td>${x.cond === 'credito' ? fmtFecha(x.vence) : '—'}</td>
        <td class="num">${MONEDAS[x.moneda] ? money(x.total, x.moneda) : esc(x.moneda + ' ' + fmtNum(x.total))}</td>
        <td class="rc-acc">${pdfDeRecibida(r) ? `<button class="btn-link" data-act="ver-arch" data-v="${esc(pdfDeRecibida(r).id)}">PDF</button> `
          : `<label class="btn-link subir-pdf" title="Esta factura llegó sin PDF: súbalo a mano">📎 subir PDF<input type="file" accept="application/pdf,image/jpeg,image/png" data-in="rc-pdf" data-k="${k}" hidden></label> `}${acc}</td></tr>`;
}

// ---------------------------------------------------------------- «Ya en cuentas por pagar» por bloques (1.34.0)
// Cada vez que se pasan facturas a cuentas por pagar, la hoja «Recibidas» anota la fecha y quién (columnas cambiado y cambiadoPor).
// Las facturas pasadas en el mismo momento forman un bloque.

/** Fecha local (AAAA-MM-DD) del momento en que se pasó; '' si no se sabe. */
function diaPasada(x) {
  const t = Date.parse(x.r.cambiado || '');
  if (!t || x.r.estado !== 'cxp') return '';
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function pasaFiltroPasadas(x) {
  const f = REC.pasadas;
  if (f === 'todas') return true;
  const dia = diaPasada(x), hoy = hoyISO();
  if (!dia) return false;
  if (f === 'hoy') return dia === hoy;
  if (f === 'ayer') return dia === sumarDias(hoy, -1);
  if (f === 'semana') return dia >= sumarDias(hoy, -6);
  if (f === 'mes') return dia.slice(0, 7) === hoy.slice(0, 7);
  if (f === 'fecha') return !REC.pasadasFecha || dia === REC.pasadasFecha;
  return true;
}

function chipsPasadas() {
  const c = (k, n) => `<button class="chip ${REC.pasadas === k ? 'on' : ''}" data-act="rc-pasadas" data-v="${k}">${n}</button>`;
  return `<div class="chips rc-pasadas"><span class="lbl">Pasadas a CxP:</span>
    ${c('hoy', 'Hoy')}${c('ayer', 'Ayer')}${c('semana', 'Esta semana')}${c('mes', 'Este mes')}
    <label class="chip ${REC.pasadas === 'fecha' ? 'on' : ''} rc-chip-fecha">📅 <input type="date" value="${esc(REC.pasadasFecha)}" max="${hoyISO()}" data-in="rc-pasadas-fecha" aria-label="Elegir fecha"></label>
    ${c('todas', 'Todas')}</div>`;
}

function marcarBloque(i, marcar) {
  const claves = REC.bloques.get(String(i)) || [];
  if (marcar == null) marcar = !claves.every((c) => REC.sel.has(c));
  for (const c of claves) { if (marcar) REC.sel.add(c); else REC.sel.delete(c); }
  render();
}

const DIAS_SEMANA = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
function tituloBloque(iso) {
  const t = Date.parse(iso || '');
  if (!t) return 'Sin fecha de paso';
  const d = new Date(t), dia = diaPasada({ r: { cambiado: iso, estado: 'cxp' } }), hoy = hoyISO();
  const hh = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  const quien = dia === hoy ? 'Hoy' : dia === sumarDias(hoy, -1) ? 'Ayer' : DIAS_SEMANA[d.getDay()];
  return `${quien} ${fmtFecha(dia).slice(0, dia.slice(0, 4) === hoy.slice(0, 4) ? 5 : 10)} · ${hh}`;
}

function cuerpoBloques(lista, conSel) {
  const grupos = new Map();
  for (const x of lista) {
    const k = x.r.estado === 'cxp' && Date.parse(x.r.cambiado || '') ? `${x.r.cambiado}|${x.r.cambiadoPor || ''}` : 'sin';
    if (!grupos.has(k)) grupos.set(k, []);
    grupos.get(k).push(x);
  }
  const orden = [...grupos.keys()].sort((a, b) => (a === 'sin') - (b === 'sin') || b.localeCompare(a));
  REC.bloques = new Map();
  const cols = conSel ? 10 : 9;
  return orden.map((k, i) => {
    const xs = grupos.get(k);
    REC.bloques.set(String(i), xs.map((x) => x.r.clave));
    const t = { CRC: 0, USD: 0 };
    for (const x of xs) if (t[x.moneda] != null) t[x.moneda] = round2(t[x.moneda] + x.total);
    const tot = [t.CRC ? money(t.CRC, 'CRC') : '', t.USD ? money(t.USD, 'USD') : ''].filter(Boolean).join(' · ');
    const [iso, por] = k === 'sin' ? ['', ''] : k.split('|');
    const titulo = k === 'sin' ? 'Ya estaban en cuentas por pagar' : tituloBloque(iso);
    const quien = por ? String(por).split(/\s+/)[0] : '';
    const marcadas = xs.every((x) => REC.sel.has(x.r.clave));
    return `<tr class="rc-bloque"><td colspan="${cols}"><div class="rc-bloque-cab">
        ${conSel ? `<input type="checkbox" data-in="rc-bloque-ck" data-v="${i}" ${marcadas ? 'checked' : ''} aria-label="Marcar el bloque">` : ''}
        <span class="rc-bloque-t">${esc(titulo)}</span>
        <span class="rc-bloque-d">${quien ? esc(quien) + ' · ' : ''}${xs.length} ${xs.length === 1 ? 'factura' : 'facturas'}${tot ? ` · <b>${tot}</b>` : ''}</span>
        <span class="rc-bloque-btns"><button class="btn chico" data-act="rc-bloque-marcar" data-v="${i}">${marcadas ? 'Desmarcar el bloque' : 'Marcar el bloque'}</button>
        <button class="btn primario chico" data-act="rc-bloque-csv" data-v="${i}">Descargar archivo contable</button></span>
      </div></td></tr>${xs.map((x) => filaRecibida(x, conSel)).join('')}`;
  }).join('');
}

function ncAccion(x) {
  const ref = String(x.r.referencia || '');
  const f = refFacturaNC(x);
  if (f) return `<button class="btn chico" data-act="rc-nc" data-v="${esc(x.r.clave)}">Aplicar a la factura ${esc(f.documento)}</button> <button class="btn-link" data-act="rc-descartar" data-v="${esc(x.r.clave)}">descartar</button>`;
  return `<span class="sub">${ref ? `La factura ${esc(numeroDocumento(ref.slice(21, 41)))} no está en CxP` : 'Sin factura de referencia'}</span> <button class="btn-link" data-act="rc-descartar" data-v="${esc(x.r.clave)}">descartar</button>`;
}
function refFacturaNC(x) {
  const ref = String(x.r.referencia || '').replace(/\D/g, '');
  if (ref.length < 41 || !x.sociedad) return null;
  const doc = numeroDocumento(ref.slice(21, 41));
  return S.listaFacturas().find((f) => f.sociedad === x.sociedad && String(f.documento).replace(/^0+(?=\d)/, '') === doc && (!x.codigo || String(f.codigo) === String(x.codigo)) && S.saldo(f) > 0.004) || null;
}

function pieRecibidas(lista) {
  const sel = lista.filter((x) => REC.sel.has(x.r.clave) && (REC.tab === 'cxp' || seleccionable(x)));
  const t = { CRC: 0, USD: 0 };
  for (const x of sel) if (t[x.moneda] != null) t[x.moneda] = round2(t[x.moneda] + x.total);
  const tot = [t.CRC ? money(t.CRC, 'CRC') : '', t.USD ? money(t.USD, 'USD') : ''].filter(Boolean).join(' · ');
  if (REC.tab === 'cxp') {
    return `<div class="rc-pie"><span>${sel.length ? `<b>${sel.length} marcadas</b> · ${tot}` : 'Marque las facturas para descargar otra vez su archivo para el sistema contable.'}</span>
      <button class="btn primario" data-act="rc-csv" ${sel.length ? '' : 'disabled'}>Descargar archivo contable</button></div>`;
  }
  return `<div class="rc-pie"><span>${sel.length ? `<b>${sel.length} ${sel.length === 1 ? 'marcada' : 'marcadas'}</b> · ${tot}` : 'Marque las facturas de crédito que van a cuentas por pagar.'}</span>
    <span class="rc-pie-btns"><button class="btn" data-act="rc-descartar-sel" ${sel.length ? '' : 'disabled'}>Descartar marcadas</button>
    <button class="btn primario" data-act="rc-pasar" ${sel.length ? '' : 'disabled'}>Pasar ${sel.length || ''} a cuentas por pagar</button></span></div>`;
}

/** Cambia el estado en la hoja «Recibidas» y lo refleja aquí. */
async function cambiarRecibidas(claves, cambios, porClave) {
  await Sync.recibidas('recibidasCambiar', { claves, cambios, porClave: porClave || {} });
  const ahora = new Date().toISOString(), por = S.usuarioActual()?.nombre || '';
  for (const r of REC.filas) {
    if (!claves.includes(r.clave)) continue;
    Object.assign(r, cambios, porClave?.[r.clave] || {}, { cambiado: ahora, cambiadoPor: por });
  }
  for (const c of claves) REC.sel.delete(c);
  render();
}

function dialogoCreditoRecibida(clave) {
  const x = listaRecibidas().find((y) => y.r.clave === clave);
  if (!x) return;
  const plazo = x.plazo || 30;
  abrirDialogo(`<header class="dlg-cab"><div><h2>Pasar a crédito</h2><p class="sub">${esc(x.proveedorNombre)} · Factura ${esc(x.documento)} · ${money(x.total, x.moneda)}</p></div><button class="btn-cerrar" data-act="cerrar" aria-label="Cerrar">×</button></header>
    <form class="dlg-cuerpo form-grid" data-form="rc-credito" data-v="${esc(clave)}">
      <label>Plazo (días) <input type="number" name="plazo" min="0" max="365" value="${plazo}" required data-in="rc-plazo" data-fecha="${esc(x.r.fecha)}"></label>
      <p class="sub" id="rc-vence">Vence el <b>${fmtFecha(sumarDias(x.r.fecha, plazo))}</b></p>
      <p class="ancho sub">Pasa a la pestaña «Crédito», ya marcada, con la nota «venía de contado».</p>
      <div class="ancho acciones-fila"><button class="btn primario" type="submit">Pasar a crédito</button><button class="btn" type="button" data-act="cerrar">Cancelar</button></div>
    </form>`);
}

/** Paso 1 al pasar a cuentas por pagar: proveedores que no se reconocieron. */
/** Proveedores con al menos dos palabras del nombre en común (para avisar «¿es el mismo?»). */
function proveedoresParecidos(nombre, excepto = '') {
  const pal = (t) => new Set(String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().split(/[^A-Z0-9]+/).filter((w) => w.length > 2 && !/^(LAS|LOS|DEL|SOCIEDAD|ANONIMA|LIMITADA|LTDA|SRL)$/.test(w)));
  const a = pal(nombre);
  if (a.size < 2) return [];
  return S.proveedoresActivos().filter((p) => String(p.codigo) !== String(excepto) && [...pal(p.nombre)].filter((w) => a.has(w)).length >= 2).slice(0, 3);
}
/** Texto de estado de un código que se escribe: libre o de quién es. */
function estadoCodigo(cod) {
  const c = String(cod || '').trim();
  if (!c) return { ok: false, html: '' };
  if (!/^[A-Za-z0-9-]{1,10}$/.test(c)) return { ok: false, html: '<span class="malo">✗ Use solo números (o letras), sin espacios</span>' };
  const p = S.datos().proveedores[c];
  if (p && S.codigoReutilizable(c)) return { ok: true, html: `<span class="bien">✓ El ${esc(c)} se puede usar: era un repetido de ${esc(p.nombre)} ya unido al ${esc(S.unidoA(c))}, sin facturas</span>` };
  if (p) return { ok: false, html: `<span class="malo">✗ El ${esc(c)} ya es de ${esc(p.nombre)}</span>` };
  return { ok: true, html: `<span class="bien">✓ El código ${esc(c)} está libre</span>` };
}

/** Proveedor con al menos dos palabras del nombre en común (p. ej. los dos apellidos); solo si hay uno. */
function sugerenciaProveedor(nombre, provs) {
  const pal = (t) => new Set(String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().split(/[^A-Z0-9]+/).filter((w) => w.length > 2 && !/^(LAS|LOS|DEL|SOCIEDAD|ANONIMA|LIMITADA|LTDA|SRL)$/.test(w)));
  const a = pal(nombre);
  if (a.size < 2) return null;
  const c = provs.filter((p) => [...pal(p.nombre)].filter((w) => a.has(w)).length >= 2);
  return c.length === 1 ? c[0] : null;
}

function pasarRecibidas() {
  const items = listaRecibidas().filter((x) => REC.sel.has(x.r.clave) && seleccionable(x));
  if (!items.length) return;
  const nuevos = new Map();
  for (const x of items) if (!x.codigo && !nuevos.has(x.r.cedulaEmisor)) nuevos.set(x.r.cedulaEmisor, x);
  if (!nuevos.size) {
    if (!confirm(`¿Pasar ${items.length} ${items.length === 1 ? 'factura' : 'facturas'} a cuentas por pagar?`)) return;
    pasarRecibidasConfirmado(items, {});
    return;
  }
  REC.provsPend = items;
  const provs = S.proveedoresActivos().sort((a, b) => a.nombre.localeCompare(b.nombre));
  abrirDialogo(`<header class="dlg-cab"><div><h2>Proveedores nuevos</h2><p class="sub">${nuevos.size} ${nuevos.size === 1 ? 'proveedor no está' : 'proveedores no están'} en la aplicación. Elija si ya existe con otro nombre o créelo con su código del sistema contable.</p></div><button class="btn-cerrar" data-act="cerrar" aria-label="Cerrar">×</button></header>
    <form class="dlg-cuerpo" data-form="rc-provs">
      <div class="imp-emisores">${[...nuevos.values()].map((x) => {
        const ced = esc(x.r.cedulaEmisor), sug = sugerenciaProveedor(x.r.nombreEmisor, provs);
        return `<div class="rc-nuevo" data-ced="${ced}" data-modo="${sug ? 'existe' : 'nuevo'}">
          <div><strong>${esc(x.r.nombreEmisor)}</strong> <span class="sub">Céd. ${ced}${x.r.nombreComercial ? ' · ' + esc(x.r.nombreComercial) : ''}</span></div>
          <div class="pa-formas rc-modos">
            <label class="pa-forma"><input type="radio" name="m_${ced}" value="existe" data-in="rc-modo" ${sug ? 'checked' : ''}><span><b>Ya existe</b>${sug ? `${esc(sug.codigo)} · ${esc(sug.nombre)} <span class="bien">(parecido)</span>` : 'elegir de la lista'}</span></label>
            <label class="pa-forma"><input type="radio" name="m_${ced}" value="nuevo" data-in="rc-modo" ${sug ? '' : 'checked'}><span><b>Es nuevo</b>crear con su código del sistema contable</span></label>
          </div>
          <label class="solo-existe">Proveedor <select name="p_${ced}"><option value="">— Elija el proveedor —</option>
            ${provs.map((p) => `<option value="${esc(p.codigo)}" ${sug && sug.codigo === p.codigo ? 'selected' : ''}>${esc(p.codigo)} · ${esc(p.nombre)}</option>`).join('')}</select></label>
          <label class="solo-nuevo">Código en el sistema contable <input name="c_${ced}" inputmode="numeric" autocomplete="off" data-in="rc-cod" style="max-width:160px">
            <span class="cod-estado" aria-live="polite"></span></label>
        </div>`;
      }).join('')}</div>
      <div class="acciones-fila" style="margin-top:12px"><button class="btn primario" type="submit">Continuar y pasar ${items.length} ${items.length === 1 ? 'factura' : 'facturas'}</button><button class="btn" type="button" data-act="cerrar">Cancelar</button></div>
    </form>`);
}

async function pasarRecibidasConfirmado(items, elegidos, codigosNuevos = {}) {
  const creados = {}, errores = [], ok = [];
  let sig = Number(S.siguienteCodigoProveedor());
  const mem = memoriaCedulas();
  for (const x of items) {
    const ced = x.r.cedulaEmisor;
    let codigo = x.codigo || creados[ced] || elegidos[ced] || '';
    if (!codigo) {
      codigo = codigosNuevos[ced] || String(sig++);
      const r = S.crearProveedorConCodigo(codigo, { nombre: nombreLegible(x.r.nombreEmisor), alias: '', ibanCRC: '', ibanUSD: '', plazo: x.plazo || 30 });
      if (r.error) { errores.push(`${x.r.nombreEmisor}: ${r.error}`); continue; }
      creados[ced] = codigo;
    }
    if (ced) mem[ced] = codigo;
    const id = Sync.nuevoId();
    const r = S.nuevaFactura({ id, sociedad: x.sociedad, codigo, documento: x.documento, moneda: x.moneda, fechaFactura: x.r.fecha,
      fechaVence: x.vence || x.r.fecha, monto: x.total, observaciones: `Céd. ${ced} · Correo · Clave ${x.r.clave}` });
    if (r.error) { errores.push(`Factura ${x.documento}: ${r.error}`); continue; }
    ok.push({ x, id });
    if (pdfDeRecibida(x.r)) S.guardarPdfFactura(id, pdfDeRecibida(x.r));
  }
  try { localStorage.setItem('cxp-cedulas', JSON.stringify(mem)); } catch { /* sin almacenamiento */ }
  cerrarDialogo();
  if (ok.length) {
    const porClave = Object.fromEntries(ok.map(({ x, id }) => [x.r.clave, { facturaId: id }]));
    try { await cambiarRecibidas(ok.map(({ x }) => x.r.clave), { estado: 'cxp' }, porClave); }
    catch (e) { avisar('Las facturas quedaron en cuentas por pagar, pero no se pudo marcar en «Recibidas»: ' + e.message, 'error'); }
    dialogoArchivosContables(ok.map(({ x }) => x.r), `✓ ${ok.length} ${ok.length === 1 ? 'factura pasó' : 'facturas pasaron'} a cuentas por pagar`, errores, { auto: true });
  } else if (errores.length) avisar(errores.slice(0, 3).join(' · '), 'error');
}

/** Archivos para el sistema contable: uno por sociedad y moneda. */
function dialogoArchivosContables(filas, titulo, errores = [], { auto = false } = {}) {
  const ctx = contextoRecibidas();
  const grupos = new Map();
  for (const r of filas) {
    const soc = ctx.socDeCedula(r.cedulaReceptor) || 'OTRA';
    const k = soc + '|' + r.moneda;
    if (!grupos.has(k)) grupos.set(k, { soc, moneda: r.moneda, filas: [] });
    grupos.get(k).filas.push(r);
  }
  const hoy = new Date(), meses = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'setiembre', 'octubre', 'noviembre', 'diciembre'];
  const sufijo = `${String(hoy.getDate()).padStart(2, '0')}_${meses[hoy.getMonth()]}_${hoy.getFullYear()}`;
  REC.archivos = [...grupos.values()].map((g) => {
    const corto = g.soc === 'OTRA' ? 'OTRA' : S.nombreSociedad(g.soc);
    const mon = g.moneda === 'USD' ? 'DOLARES' : g.moneda === 'CRC' ? 'COLONES' : g.moneda;
    const total = round2(g.filas.reduce((t, r) => t + (Number(r.total) || 0), 0));
    const mes = `${hoy.getFullYear()}-${String(hoy.getMonth() + 1).padStart(2, '0')}`;
    return { nombre: `${limpioArchivo(corto).toUpperCase().replace(/\s+/g, '_')}_${mon}_${sufijo}.csv`, filas: g.filas, total, moneda: g.moneda,
      sub: [limpioArchivo(corto) || 'OTRA', mes] };
  });
  REC.horaArchivos = `${String(hoy.getHours()).padStart(2, '0')}-${String(hoy.getMinutes()).padStart(2, '0')}`;
  abrirDialogo(`<header class="dlg-cab"><div><h2>${esc(titulo)}</h2><p class="sub">Archivos para subir al sistema contable: uno por sociedad y moneda, con el mismo formato del reporte de GTI.</p></div><button class="btn-cerrar" data-act="cerrar" aria-label="Cerrar">×</button></header>
    <div class="dlg-cuerpo">
      ${errores.length ? `<div class="aviso"><strong>No se pasaron ${errores.length}:</strong><ul>${errores.map((e) => `<li>${esc(e)}</li>`).join('')}</ul></div>` : ''}
      ${REC.archivos.map((a, i) => `<div class="rc-arch"><span>📄 <b>${esc(a.nombre)}</b><br><span class="sub">${a.filas.length} ${a.filas.length === 1 ? 'factura' : 'facturas'} · ${MONEDAS[a.moneda] ? money(a.total, a.moneda) : fmtNum(a.total)}</span></span>
        <button class="btn primario chico" data-act="rc-bajar" data-v="${i}">Descargar</button></div>
        <pre class="txt rc-pre">${esc(a.filas.slice(0, 3).map(lineaContable).join('\n'))}${a.filas.length > 3 ? '\n…' : ''}</pre>`).join('')}
      <div id="rc-carpeta" class="rc-carpeta" hidden></div>
      <div class="acciones-fila">${REC.archivos.length > 1 ? '<button class="btn" data-act="rc-bajar-todos">Descargar todos</button>' : ''}<button class="btn" data-act="cerrar">Cerrar</button></div>
      <p class="sub">Decimales con punto, sin espacios en los nombres y 0 donde no hay monto: listo para subir sin arreglarlo. Se puede volver a descargar desde «Ya en cuentas por pagar».</p>
    </div>`);
  prepararCarpetaContable(auto);
}

// ---------------------------------------------------------------- Carpeta para archivos contables (1.39.0, solo Jonathan)
// 1.39.3: desactivado a pedido de Jonathan (Chrome cancelaba la elección de carpeta en su computadora).
// Para guardar en OneDrive se usa la carpeta de descargas de Chrome. El código queda por si se reactiva.
const CARPETA_ACTIVA = false;
const usaCarpeta = () => CARPETA_ACTIVA && S.esAdmin() && Carpeta.soportado();

/** Muestra en el diálogo dónde se guardaron (o el botón para guardarlos) si hay carpeta elegida. */
async function prepararCarpetaContable(auto) {
  if (!usaCarpeta()) return;
  const c = await Carpeta.carpeta();
  const caja = document.getElementById('rc-carpeta');
  if (!caja) return;
  caja.hidden = false;
  if (!c?.handle) {
    caja.innerHTML = `<span class="sub">💡 Puede elegir una carpeta para que estos archivos se guarden solos: <button class="btn-link" data-act="carpeta-elegir">Elegir carpeta</button></span>`;
    return;
  }
  const p = await Carpeta.permiso(false);
  if (auto && p === 'granted') { await guardarEnCarpeta(); return; }
  caja.innerHTML = `<button class="btn primario" data-act="carpeta-guardar">📁 Guardar en «${esc(c.handle.name)}»</button>
    <span class="sub">${auto ? 'Chrome pide permiso para usar la carpeta: toque el botón y luego «Permitir».' : 'Guarda otra vez estos archivos en su carpeta.'}</span>`;
}

async function guardarEnCarpeta() {
  const caja = document.getElementById('rc-carpeta');
  try {
    if (await Carpeta.permiso(true) !== 'granted') { avisar('Chrome no dio permiso para usar la carpeta. Use «Descargar».', 'error'); return; }
    const hora = REC.horaArchivos || '';
    const hechos = await Carpeta.guardar(REC.archivos.map((a) => ({
      nombre: a.nombre.replace(/\.csv$/i, hora ? `_${hora}.csv` : '.csv'), sub: a.sub,
      blob: new Blob([archivoContable(a.filas)], { type: 'text/csv' }),
    })));
    if (caja) caja.innerHTML = `<div class="rc-carpeta-ok">✓ ${hechos.length === 1 ? 'Guardado' : `Guardados ${hechos.length} archivos`} en su carpeta:<ul>${hechos.map((h) => `<li class="mono">${esc(h.ruta)}</li>`).join('')}</ul></div>`;
    avisar(hechos.length === 1 ? 'Archivo guardado en su carpeta' : `${hechos.length} archivos guardados en su carpeta`);
  } catch (err) {
    avisar('No se pudo guardar en la carpeta: ' + err.message + '. Use «Descargar».', 'error');
  }
}

/** 1.39.2: en Configuración, botón para dar el permiso de guardar (y prueba que se puede escribir). */
async function probarPermisoCarpeta() {
  const p = await Carpeta.permiso(false);
  ui.carpetaPermiso = p;
  render();
}

function seccionCarpetaContable() {
  if (!S.esAdmin()) return '';
  if (!Carpeta.soportado()) return `<section class="bloque"><h2>Carpeta para archivos contables</h2><p class="sub">Disponible en Chrome o Edge de computadora. En este dispositivo los archivos se descargan como siempre.</p></section>`;
  const c = ui.carpetaInfo;
  if (c === undefined) { Carpeta.carpeta().then(async (x) => { ui.carpetaInfo = x || null; ui.carpetaPermiso = x ? await Carpeta.permiso(false) : undefined; render(); }); }
  return `<section class="bloque">
    <h2>Carpeta para archivos contables</h2>
    <p class="sub">Cuando pase facturas a cuentas por pagar, los archivos para el sistema contable se guardan solos en esta carpeta (solo en esta computadora). Puede ser una carpeta compartida de la nube.</p>
    ${c?.handle ? `<p>📁 <b>${esc(c.handle.name)}</b></p>
      <label class="check-fila"><input type="checkbox" data-in="carpeta-sub" ${c.subcarpetas !== false ? 'checked' : ''}> Ordenar en subcarpetas por sociedad y mes (por ejemplo <span class="mono">${esc(c.handle.name)}\\Nosavar\\2026-12</span>)</label>
      ${ui.carpetaPermiso === 'granted' ? '<p class="ok-txt">✓ Permiso para guardar: listo.</p>' : `<p><button class="btn primario" data-act="carpeta-permiso">Dar permiso para guardar</button> <span class="sub">Chrome pregunta «¿Guardar cambios…?» o «¿Permitir editar?»: toque Permitir.</span></p>`}
      <div class="acciones-fila"><button class="btn" data-act="carpeta-elegir">Cambiar carpeta</button><button class="btn" data-act="carpeta-quitar">Quitar</button></div>`
    : `<div class="acciones-fila"><button class="btn primario" data-act="carpeta-elegir">Elegir carpeta…</button></div>`}
  </section>`;
}

function bajarArchivoContable(i) {
  const a = REC.archivos[i];
  if (a) descargar(a.nombre, new Blob([archivoContable(a.filas)], { type: 'text/csv' }));
}

async function aplicarNCRecibida(clave) {
  const x = listaRecibidas().find((y) => y.r.clave === clave);
  const f = x && refFacturaNC(x);
  if (!f) return;
  const monto = Math.min(x.total, S.saldo(f));
  if (!confirm(`¿Aplicar la nota de crédito ${x.documento} por ${money(monto, f.moneda)} a la factura ${f.documento} de ${S.proveedor(f.codigo).nombre}?`)) return;
  const r = S.registrarMovimiento(f.id, { tipo: 'nc', monto, fecha: x.r.fecha || hoyISO(), comprobante: x.documento });
  if (!resultado(r, 'Nota de crédito aplicada')) return;
  if (r.movId && pdfDeRecibida(x.r)) S.guardarPdfMov(r.movId, pdfDeRecibida(x.r));
  try { await cambiarRecibidas([clave], { estado: 'cxp' }, { [clave]: { facturaId: f.id } }); } catch (e) { avisar(e.message, 'error'); }
}

/** Subir XML (y sus PDF) a mano: el atraso o lo que no llegó por correo. */
async function subirXmlRecibidas(files) {
  const xmls = files.filter((f) => /\.xml$/i.test(f.name)), pdfs = files.filter((f) => /\.pdf$/i.test(f.name));
  if (!xmls.length) { avisar('Elija archivos .xml de Hacienda (los PDF son opcionales)', 'error'); return; }
  const base = (n) => n.replace(/\.(xml|pdf)$/i, '').replace(/[_-]?xml$/i, '').toLowerCase();
  const usados = new Set(), docs = [];
  for (const f of xmls) {
    const xml = await f.text();
    const clave = (/<(?:[\w.-]+:)?Clave>\s*(\d+)/.exec(xml) || [])[1] || '';
    const cons = (/<(?:[\w.-]+:)?NumeroConsecutivo>\s*(\d+)/.exec(xml) || [])[1] || '';
    const p = pdfs.find((q) => !usados.has(q) && (base(q.name) === base(f.name) || (clave && q.name.includes(clave)) || (cons && q.name.includes(cons))));
    let pdf = null;
    if (p) { usados.add(p); try { pdf = { nombre: p.name, base64: await archivoBase64(p) }; } catch { /* PDF muy grande: va sin PDF */ } }
    docs.push({ xml, pdf });
  }
  const sinPdf = docs.filter((d) => !d.pdf && !/<(?:[\w.-]+:)?MensajeHacienda[\s>]/.test(d.xml)).length;
  const res = { nueva: 0, repetida: 0, respuesta: 0, error: 0, ignorado: 0 };
  try {
    for (let i = 0; i < docs.length; i += 10) {
      avisar(`Subiendo ${Math.min(i + 10, docs.length)} de ${docs.length}…`);
      const r = await Sync.recibidas('recibidasSubir', { documentos: docs.slice(i, i + 10) });
      for (const x of r.resultados || []) res[x.estado] = (res[x.estado] || 0) + 1;
    }
  } catch (e) { avisar('No se pudo subir: ' + e.message, 'error'); return; }
  avisar(`Listo: ${res.nueva} nuevas · ${res.repetida} ya estaban · ${res.respuesta} respuestas de Hacienda${res.error ? ` · ${res.error} no se pudieron leer` : ''}${sinPdf ? ` · ${sinPdf} sin PDF (no venía su PDF en lo que eligió)` : ''}`, res.error || sinPdf ? 'error' : 'ok');
  await cargarRecibidas(true);
}

/** Compara el reporte de GTI con lo recibido y con cuentas por pagar: muestra lo que falta. */
async function compararGTI(file) {
  let g;
  try {
    const esTexto = /\.(csv|txt)$/i.test(file.name);
    const filas = leerFilas(esTexto ? await leerTexto(file) : await file.arrayBuffer(), window.XLSX, esTexto);
    g = detectarGTI(filas);
  } catch (e) { avisar('No se pudo leer el archivo: ' + e.message, 'error'); return; }
  if (!g) { avisar('Ese archivo no parece el reporte de GTI', 'error'); return; }
  if (!REC.cargado) await cargarRecibidas(true);
  const m = g.mapeo, col = (f, k) => (m[k] != null ? f[m[k]] : '');
  const ctx = contextoRecibidas();
  const recibidos = new Set(REC.filas.map((r) => r.consecutivo + '|' + r.cedulaEmisor));
  const faltan = [];
  let n = 0, enCorreo = 0, enCxP = 0;
  for (const f of g.filas.slice(g.inicio + 1)) {
    const cons = String(col(f, 'documento')).replace(/\D/g, '');
    if (!cons) continue;
    n++;
    const ced = String(col(f, 'cedulaEmisor')).replace(/\D/g, '');
    if (recibidos.has(cons + '|' + ced)) { enCorreo++; continue; }
    const soc = ctx.socDeCedula(col(f, 'cedulaReceptor'));
    const doc = numeroDocumento(cons);
    const cod = ctx.cedProv[ced];
    if (soc && (ctx.idx.get(soc + '|' + doc) || []).some((x) => !cod || String(x.codigo) === String(cod))) { enCxP++; continue; }
    faltan.push({ tipo: String(col(f, 'tipoDoc')), fecha: String(col(f, 'fechaFactura')), soc, sociedad: String(col(f, 'sociedad')), prov: String(col(f, 'proveedor')), doc, monto: col(f, 'monto'), moneda: String(col(f, 'moneda')) });
  }
  abrirDialogo(`<header class="dlg-cab"><div><h2>Comparación con GTI</h2><p class="sub">${esc(file.name)} · ${n} comprobantes en el reporte</p></div><button class="btn-cerrar" data-act="cerrar" aria-label="Cerrar">×</button></header>
    <div class="dlg-cuerpo">
      <div class="cifras"><div><span>Llegaron por correo</span><strong>${enCorreo}</strong></div><div><span>Ya estaban en CxP</span><strong>${enCxP}</strong></div><div><span>Faltan</span><strong class="${faltan.length ? 'malo' : 'bien'}">${faltan.length}</strong></div></div>
      ${faltan.length ? `<p><b>Estas no llegaron por correo ni están en cuentas por pagar.</b> Súbalas con «Subir XML» o reenvíe esos correos a cxp.grupobse@gmail.com.</p>
      <div class="tabla-scroll"><table class="tabla"><thead><tr><th>Tipo</th><th>Fecha</th><th>Sociedad</th><th>Proveedor</th><th>Factura</th><th class="num">Monto</th></tr></thead>
        <tbody>${faltan.map((x) => `<tr><td>${esc(x.tipo.replace(/Electr.nica/i, ''))}</td><td>${esc(x.fecha)}</td><td>${esc(x.soc ? S.nombreSociedad(x.soc) : x.sociedad)}</td><td>${esc(nombreLegible(x.prov))}</td><td class="mono">${esc(x.doc)}</td><td class="num">${esc(x.moneda)} ${esc(fmtNum(Number(x.monto) || 0))}</td></tr>`).join('')}</tbody></table></div>`
        : '<p class="bien">✓ Todo lo del reporte de GTI llegó por correo o ya está en cuentas por pagar.</p>'}
      <div class="acciones-fila"><button class="btn" data-act="cerrar">Cerrar</button></div>
    </div>`);
}

// ---------------------------------------------------------------- Fechas de los reportes (se escriben dd/mm/aaaa)

const FILTRO_FECHA = {
  'r-desde': [() => ui.rep, 'desde'], 'r-hasta': [() => ui.rep, 'hasta'],
  'ec-desde': [() => ui.ec, 'desde'], 'ec-hasta': [() => ui.ec, 'hasta'],
};
function ponerFiltroFecha(k, iso) {
  const [obj, campo] = FILTRO_FECHA[k];
  if (obj()[campo] === iso) return;
  obj()[campo] = iso;
  render();
}
/** «15/03/2026» → «2026-03-15»; '' si está incompleta o no existe. */
function isoDeTexto(t) {
  const m = String(t).match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (!m) return '';
  const [, d, mes, a] = m.map(Number);
  const f = new Date(a, mes - 1, d);
  if (a < 2000 || a > 2100 || f.getMonth() !== mes - 1 || f.getDate() !== d) return '';
  return `${m[3]}-${m[2]}-${m[1]}`;
}
/** Fecha del comprobante (pagos manuales): se escribe siempre a mano, dd/mm/aaaa. */
function inputFechaComp(attrs, etiqueta) {
  return `<input type="text" ${attrs} inputmode="numeric" autocomplete="off" placeholder="dd/mm/aaaa" maxlength="10" data-in="fecha-comp" aria-label="${esc(etiqueta)} (día/mes/año)">`;
}
/** Valida la fecha del comprobante: completa, válida y no futura. Devuelve la fecha ISO o '' (y avisa). */
function leerFechaComp(texto) {
  const v = String(texto || '').trim();
  if (!v) { avisar('Escriba la fecha del comprobante (dd/mm/aaaa)', 'error'); return ''; }
  const iso = isoDeTexto(v);
  if (!iso) { avisar('Fecha del comprobante no válida: escríbala como dd/mm/aaaa (ej. 15/03/2026)', 'error'); return ''; }
  if (iso > hoyISO()) { avisar('La fecha del comprobante no puede ser posterior a hoy', 'error'); return ''; }
  return iso;
}
/** Pone las barras mientras se escribe: 15032026 → 15/03/2026. */
function mascaraFecha(t) {
  const n = String(t).replace(/\D/g, '').slice(0, 8);
  return [n.slice(0, 2), n.slice(2, 4), n.slice(4)].filter(Boolean).join('/');
}
function campoFecha(k, iso, etiqueta) {
  return `<label class="campo-fecha">${etiqueta}
    <span class="cf">
      <input type="text" inputmode="numeric" autocomplete="off" placeholder="dd/mm/aaaa" maxlength="10" data-in="fecha-txt" data-k="${k}" value="${fmtFecha(iso)}" aria-label="${esc(etiqueta)} (día/mes/año)">
      ${iso ? `<button type="button" class="cf-btn cf-x" data-act="fecha-borrar" data-v="${k}" aria-label="Borrar ${esc(etiqueta)}">×</button>` : ''}
      <button type="button" class="cf-btn cf-cal" data-act="fecha-cal" data-v="${k}" aria-label="Elegir ${esc(etiqueta)} en el calendario"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="5" width="17" height="15" rx="2"/><path d="M3.5 10h17M8 3v4M16 3v4"/></svg></button>
      <input type="date" class="cf-nativo" tabindex="-1" aria-hidden="true" data-in="fecha-nativa" data-k="${k}" value="${iso}">
    </span></label>`;
}

const ordenCodigo = (a, b) => (Number(a) - Number(b)) || String(a).localeCompare(String(b), 'es', { numeric: true });

/** Aviso: proveedores con facturas por pagar que no tienen la cuenta IBAN de esa moneda. */
function avisoFaltaIban(n) {
  return `<div class="aviso-iban"><div><b>⚠ ${n} ${n === 1 ? 'proveedor con facturas por pagar no tiene' : 'proveedores con facturas por pagar no tienen'} cuenta IBAN.</b>
    <span class="sub">Si Norman les programa un pago, no se podrá generar el archivo del banco (sí se puede pagar Manual).</span></div>
    <button class="btn primario chico" data-act="ir-falta-iban">Completar cuentas</button></div>`;
}

/** Si el mismo proveedor aparece con otros códigos: ofrecer pasar todo a este código. */
function seccionUnir(p) {
  const g = S.proveedoresRepetidos().find((x) => x.codigos.includes(String(p.codigo)));
  if (!g) return '';
  const otros = g.codigos.filter((c) => c !== String(p.codigo));
  const nF = (c) => S.listaFacturas().filter((f) => String(f.codigo) === c).length;
  return `<div class="ancho unir-prov">
    <b>Este proveedor también aparece con ${otros.length === 1 ? 'el código' : 'los códigos'} ${otros.map((c) => `<span class="mono">${esc(c)}</span> (${nF(c)} ${nF(c) === 1 ? 'factura' : 'facturas'})`).join(', ')}.</b>
    <span class="sub">Si es el mismo, sus facturas pasan al código <b>${esc(p.codigo)}</b> y los otros códigos dejan de aparecer. No se borra ninguna factura.</span>
    <button type="button" class="btn chico" data-act="pv-unir" data-v="${esc(p.codigo)}" data-de="${esc(otros.join(','))}">Dejar todo en el código ${esc(p.codigo)}</button></div>`;
}

function dialogoProveedor(codigo) {
  const nuevo = !codigo;
  const p = nuevo ? { codigo: '', nombre: '', alias: '', ibanCRC: '', ibanUSD: '', plazo: 30 } : S.proveedor(codigo);
  abrirDialogo(`
    <header class="dlg-cab"><h2>${nuevo ? 'Nuevo proveedor' : esc(p.nombre)}</h2><button class="btn-cerrar" data-act="cerrar" aria-label="Cerrar">×</button></header>
    <form class="dlg-cuerpo form-grid" data-form="pv-guardar" data-v="${esc(p.codigo)}">
      <label>${nuevo ? 'Código (el del sistema contable)' : 'Código'} <input name="codigo" value="${esc(p.codigo)}" ${nuevo ? 'required inputmode="numeric" autocomplete="off" data-in="pv-cod" placeholder="Ej. 366"' : 'readonly'}>
        ${nuevo ? '<span class="cod-estado" aria-live="polite"></span>' : ''}</label>
      <label>Plazo habitual (días) <input type="number" name="plazo" min="0" value="${esc(p.plazo ?? 30)}"></label>
      <label class="ancho">Nombre <input name="nombre" value="${esc(p.nombre)}" required ${nuevo ? 'data-in="pv-nom" autocomplete="off"' : ''}></label>
      ${nuevo ? '<div class="ancho pv-parecido" hidden></div>' : ''}
      <label class="ancho">Alias para la descripción del banco <input name="alias" value="${esc(p.alias)}" placeholder="Ej. Resusa, DAC"></label>
      <label class="ancho">IBAN en colones <input name="ibanCRC" class="mono" value="${esc(fmtIBAN(p.ibanCRC))}" placeholder="CR00 0000 0000 0000 0000 00" data-in="iban"><span class="ayuda" data-ayuda></span></label>
      <label class="ancho">IBAN en dólares <input name="ibanUSD" class="mono" value="${esc(fmtIBAN(p.ibanUSD))}" placeholder="CR00 0000 0000 0000 0000 00" data-in="iban"><span class="ayuda" data-ayuda></span></label>
      ${S.esNorman() ? '' : camposBCT(nuevo ? {} : S.bctProv(p.codigo))}
      ${nuevo ? '' : seccionUnir(p)}
      <div class="ancho"><button class="btn primario" type="submit">Guardar</button></div>
    </form>`);
  $dialog.querySelectorAll('[data-in="iban"]').forEach(validarCampoIBAN);
}

const TIPOS_ID = [['0', 'Física nacional'], ['1', 'Física residente / DIMEX'], ['2', 'Gobierno'], ['3', 'Jurídica'], ['4', 'Institución autónoma']];
function seccionCargarBCT() {
  if (S.esNorman()) return '';
  const n = S.proveedoresActivos().filter((p) => S.bctProv(p.codigo).cedula).length;
  return `<section class="bloque">
    <h2>Banco BCT: cargar datos de proveedores</h2>
    <p class="sub">Suba los .txt que genera la plantilla del BCT (colones y dólares). La aplicación toma de ahí la cédula, el correo y el concepto de cada proveedor, para no digitarlos. Hoy ${n} ${n === 1 ? 'proveedor tiene' : 'proveedores tienen'} datos BCT.</p>
    <label class="btn primario">📎 Subir los .txt del BCT<input type="file" accept=".txt,text/plain" multiple data-in="bct-cargar" hidden></label>
  </section>`;
}

/** Nombre sin S.A., SRL, LTDA ni palabras cortas: «EL COLONO AGROPECUARIO, S.A.» → {COLONO, AGROPECUARIO}. */
const PALABRAS_VACIAS = new Set(['S', 'A', 'SA', 'SRL', 'R', 'L', 'LTDA', 'LIMITADA', 'SOCIEDAD', 'ANONIMA', 'EIRL', 'DE', 'DEL', 'LA', 'LAS', 'LOS', 'EL', 'Y', 'E', 'CR', 'C', 'RESP', 'RESPONSABILIDAD', 'INDIVIDUAL', 'INDIVUAL', 'EMPRESA']);
const palabrasBCT = (t) => new Set(BCT.nombreBCT(t).replace(/[^A-Z0-9 ]+/g, ' ').split(/\s+/).filter((w) => w && !PALABRAS_VACIAS.has(w)));
function parecidoBCT(nombre, provs) {
  const a = palabrasBCT(nombre);
  if (!a.size) return null;
  const iguales = [], contenidos = [];
  for (const p of provs) {
    const b = palabrasBCT(p.nombre);
    if (!b.size) continue;
    const comunes = [...a].filter((w) => b.has(w)).length;
    if (comunes === a.size && comunes === b.size) iguales.push(p);
    else if (Math.min(a.size, b.size) >= 2 && (comunes === a.size || comunes === b.size)) contenidos.push(p);
  }
  if (iguales.length === 1) return iguales[0];
  if (!iguales.length && contenidos.length === 1) return contenidos[0];
  return null;
}

/** Empareja cada línea del .txt con un proveedor: por cuenta (IBAN), después por nombre. */
async function cargarArchivosBCT(files) {
  const filas = [];
  for (const f of files) filas.push(...BCT.leerArchivoBCT(new TextDecoder('windows-1252').decode(await f.arrayBuffer())));
  if (!filas.length) { avisar('Esos archivos no tienen el formato del BCT', 'error'); return; }
  const provs = S.proveedoresActivos();
  const porCuenta = new Map();
  for (const p of provs) for (const m of ['CRC', 'USD']) { const c = BCT.cuentaCliente(p['iban' + m]); if (c) porCuenta.set(c, p); }
  let cedProv = {};
  try { cedProv = contextoRecibidas().cedProv || {}; } catch { /* sin datos de Recibidas */ }
  const yaBct = new Map(provs.map((p) => [String(S.bctProv(p.codigo).cedula || '').replace(/\D/g, ''), p]).filter(([c]) => c));
  ui.bct = filas.map((x, i) => {
    const ced = x.cedula.replace(/\D/g, '');
    const porCed = yaBct.get(ced) || (cedProv[ced] && S.datos().proveedores[cedProv[ced]] ? S.proveedor(cedProv[ced]) : null);
    const p = porCuenta.get(x.cuenta) || porCed || parecidoBCT(x.nombre, provs) || buscarPorNombre(x.nombre, provs);
    return { i, ...x, codigo: p?.codigo || '' };
  });
  dialogoCargarBCT();
}
function dialogoCargarBCT() {
  const provs = S.proveedoresActivos().slice().sort((a, b) => a.nombre.localeCompare(b.nombre));
  const filas = ui.bct || [];
  const estado = (x) => {
    if (!x.codigo) return '<span class="malo">? elija el proveedor</span>';
    const p = S.proveedor(x.codigo), iban = p['iban' + x.moneda], c = BCT.cuentaCliente(iban);
    if (!c) return '<span class="bien">✓ · se agrega el IBAN</span>';
    if (c !== x.cuenta) return '<span class="malo">⚠ cuenta distinta al IBAN guardado (no se cambia)</span>';
    return '<span class="bien">✓</span>';
  };
  const ok = filas.filter((x) => x.codigo).length;
  abrirDialogo(`<header class="dlg-cab"><div><h2>Cargar datos BCT</h2><p class="sub">${filas.length} líneas leídas · ${ok} con proveedor. Revise las que no se encontraron.</p></div><button class="btn-cerrar" data-act="cerrar" aria-label="Cerrar">×</button></header>
    <form class="dlg-cuerpo" data-form="bct-guardar">
      <div class="tabla-scroll"><table class="tabla"><thead><tr><th>En el .txt</th><th>Mon.</th><th>Correo · concepto</th><th>Proveedor en la aplicación</th><th></th></tr></thead><tbody>
      ${filas.map((x) => `<tr><td>${esc(x.nombre)}<div class="sub mono">${esc(x.cedula)} · ${esc(x.cuenta)}</div></td><td>${x.moneda === 'USD' ? '$' : '₡'}</td>
        <td class="sub">${esc(x.correo)}<br>${esc(x.concepto)}</td>
        <td><select data-in="bct-prov" data-v="${x.i}"><option value="">— No guardar —</option>${provs.map((p) => `<option value="${esc(p.codigo)}" ${p.codigo === x.codigo ? 'selected' : ''}>${esc(p.codigo)} · ${esc(p.nombre)}</option>`).join('')}</select></td>
        <td>${estado(x)}</td></tr>`).join('')}</tbody></table></div>
      <div class="acciones-fila"><button class="btn primario" type="submit">Guardar datos de ${ok} ${ok === 1 ? 'línea' : 'líneas'}</button><button class="btn" type="button" data-act="cerrar">Cancelar</button></div>
    </form>`);
}
function guardarCargaBCT() {
  const porProv = new Map();
  for (const x of (ui.bct || []).filter((y) => y.codigo)) {
    const a = porProv.get(x.codigo) || { ...S.bctProv(x.codigo) };
    a.cedula = BCT.cedulaBCT(x.cedula); a.tipo = x.tipo;
    if (x.correo) a['correo' + x.moneda] = x.correo;
    if (x.concepto) a['concepto' + x.moneda] = x.concepto.toUpperCase();
    porProv.set(x.codigo, a);
  }
  let n = 0, ibans = 0, error = '';
  for (const [codigo, a] of porProv) {
    const r = S.guardarBctProv(codigo, a);
    if (r.error) { error = r.error; break; }
    n++;
    const p = S.proveedor(codigo), cambios = {};
    for (const x of ui.bct.filter((y) => y.codigo === codigo)) if (!p['iban' + x.moneda] && !cambios['iban' + x.moneda]) cambios['iban' + x.moneda] = BCT.ibanDeCuenta(x.cuenta);
    if (Object.keys(cambios).length) {
      const r2 = S.guardarProveedor(codigo, { nombre: p.nombre, alias: p.alias || '', ibanCRC: p.ibanCRC || '', ibanUSD: p.ibanUSD || '', plazo: p.plazo ?? 30, ...cambios }, false);
      if (!r2.error) ibans += Object.keys(cambios).length;
    }
  }
  if (error) { avisar(error, 'error'); return; }
  ui.bct = null;
  cerrarDialogo(); render();
  avisar(`Datos BCT guardados en ${n} ${n === 1 ? 'proveedor' : 'proveedores'}${ibans ? ` · ${ibans} IBAN agregados` : ''}`);
}

function camposBCT(x) {
  return `<fieldset class="ancho form-grid bct-campos"><legend>Datos para el banco BCT <span class="sub-inline">(solo pagos de Santa Eduviges por BCT)</span></legend>
    <label>Cédula <input name="bctCedula" value="${esc(x.cedula || '')}" placeholder="3-101-268981" autocomplete="off"></label>
    <label>Tipo <select name="bctTipo"><option value="">Según la cédula</option>${TIPOS_ID.map(([v, n]) => `<option value="${v}" ${x.tipo === v ? 'selected' : ''}>${v} · ${n}</option>`).join('')}</select></label>
    <label>Correo (colones) <input name="bctCorreoCRC" type="email" value="${esc(x.correoCRC || '')}" autocomplete="off"></label>
    <label>Correo (dólares) <input name="bctCorreoUSD" type="email" value="${esc(x.correoUSD || '')}" placeholder="si es otro" autocomplete="off"></label>
    <label>Concepto habitual (colones) <input name="bctConceptoCRC" value="${esc(x.conceptoCRC || '')}" placeholder="COMPRA DE INSUMOS"></label>
    <label>Concepto habitual (dólares) <input name="bctConceptoUSD" value="${esc(x.conceptoUSD || '')}" placeholder="si es otro"></label>
  </fieldset>`;
}
function leerCamposBCT(d) {
  if (!('bctCedula' in d)) return null;
  return { cedula: BCT.cedulaBCT(d.bctCedula), tipo: d.bctTipo || '', correoCRC: d.bctCorreoCRC.trim(), correoUSD: d.bctCorreoUSD.trim(), conceptoCRC: d.bctConceptoCRC.trim().toUpperCase(), conceptoUSD: d.bctConceptoUSD.trim().toUpperCase() };
}

/** Banco según el código del IBAN (solo los confirmados con cuentas reales). */
const BANCOS_IBAN = { '152': 'Banco de Costa Rica' };
function bancoDeIban(iban) {
  const limpio = String(iban || '').replace(/\s+/g, '').toUpperCase();
  return BANCOS_IBAN[limpio.slice(5, 8)] || '';
}
function validarCampoIBAN(input) {
  const ayuda = input.parentElement.querySelector('[data-ayuda]');
  const v = input.value.trim();
  const err = v ? errorIBAN(v) : null;
  input.classList.toggle('malo', !!err);
  const banco = !err && v ? bancoDeIban(v) : '';
  if (ayuda) { ayuda.textContent = !v ? '' : err || ('IBAN válido' + (banco ? ' · ' + banco : '')); ayuda.className = 'ayuda ' + (err ? 'malo' : 'bien'); }
  return !err;
}

/** Agregar la cuenta IBAN sin salir de la pantalla (Por aplicar). */
function dialogoIbanRapido(codigo, moneda, docs) {
  const p = S.proveedor(codigo);
  const campo = (mon) => {
    const k = mon === 'USD' ? 'ibanUSD' : 'ibanCRC', esta = mon === moneda;
    return `<label class="${esta ? 'ancho' : ''}">IBAN en ${mon === 'USD' ? 'dólares' : 'colones'} <span class="sub-inline">${esta ? `este pago es en ${mon === 'USD' ? 'dólares' : 'colones'}` : 'opcional'}</span>
      <input name="${k}" class="mono" value="${esc(fmtIBAN(p[k]))}" placeholder="CR00 0000 0000 0000 0000 00" data-in="iban" ${esta ? 'required autofocus' : ''} autocomplete="off"><span class="ayuda" data-ayuda></span></label>`;
  };
  const aliasDef = p.nombre.split(/\s+/).slice(0, 2).join(' ');
  abrirDialogo(`
    <header class="dlg-cab"><div><h2>Agregar cuenta IBAN</h2><p class="sub">${esc(p.nombre)} · código ${esc(p.codigo)}</p></div><button class="btn-cerrar" data-act="cerrar" aria-label="Cerrar">×</button></header>
    <form class="dlg-cuerpo form-grid" data-form="pv-iban" data-v="${esc(codigo)}">
      ${campo(moneda)}${campo(moneda === 'USD' ? 'CRC' : 'USD')}
      <label>Alias para el banco <span class="sub-inline">opcional</span><input name="alias" value="${esc(p.alias)}" placeholder="${esc(aliasDef)}" data-in="iban-alias" data-docs="${esc(docs || '')}" data-def="${esc(aliasDef)}"></label>
      ${docs ? `<p class="ancho sub" id="iban-desc">La descripción quedaría: <b>${esc(`Pago Fact ${docs} ${p.alias || aliasDef}`)}</b></p>` : ''}
      <div class="ancho acciones-fila"><button class="btn primario" type="submit">Guardar y volver al pago</button><button class="btn" type="button" data-act="cerrar">Cancelar</button></div>
    </form>`);
  $dialog.querySelectorAll('[data-in="iban"]').forEach(validarCampoIBAN);
  setTimeout(() => $dialog.querySelector('input[required]')?.focus(), 0);
}

// ---------------------------------------------------------------- Tablero

// Color de cada sociedad (en el orden en que aparecen) y de cada tramo de antigüedad.
const COLORES_SOC = ['soc-1', 'soc-2', 'soc-3', 'soc-4', 'soc-5', 'soc-6'];
const colorSociedad = (s) => COLORES_SOC[Object.keys(S.sociedades()).indexOf(s) % COLORES_SOC.length] || 'soc-1';

function barra(valor, max, clase) {
  const pct = max > 0 ? Math.max(valor > 0 ? 2 : 0, Math.round((valor / max) * 100)) : 0;
  return `<span class="barra ${clase}" aria-hidden="true"><span style="width:${pct}%"></span></span>`;
}

function vistaTablero() {
  const pend = S.conSaldo();
  const venc = pend.filter((f) => S.diasVencida(f) > 0);
  const semana = pend.filter((f) => { const d = S.diasVencida(f); return d != null && d <= 0 && d > -7; });
  const tramos = [['Por vencer', (d) => d <= 0, 't-0'], ['1–30 días', (d) => d >= 1 && d <= 30, 't-1'], ['31–60 días', (d) => d > 30 && d <= 60, 't-2'], ['61–90 días', (d) => d > 60 && d <= 90, 't-3'], ['Más de 90', (d) => d > 90, 't-4']];
  const socs = Object.keys(S.sociedades());
  const porSoc = socs.map((s) => ({ s, t: S.totales(pend.filter((f) => f.sociedad === s)) }));
  const maxCRC = Math.max(0, ...porSoc.map((x) => x.t.CRC)), maxUSD = Math.max(0, ...porSoc.map((x) => x.t.USD));
  const porTramo = tramos.map(([n, fn, c]) => ({ n, c, t: S.totales(pend.filter((f) => { const d = S.diasVencida(f); return d != null && fn(d); })) }));
  const maxTC = Math.max(0, ...porTramo.map((x) => x.t.CRC)), maxTU = Math.max(0, ...porTramo.map((x) => x.t.USD));
  const nFalta = S.usuarioActual()?.rol === 'aprueba' ? 0 : S.faltaIban().length;
  return `
  <div class="titulo-vista"><div><h1>Tablero</h1><p class="sub">Al ${fmtFecha(hoyISO())}</p></div></div>
  ${nFalta ? avisoFaltaIban(nFalta) : ''}
  <div class="kpis">
    <div class="kpi k-total"><span>Total por pagar</span><strong>${money(S.totales(pend).CRC, 'CRC')}</strong><strong class="usd">${money(S.totales(pend).USD, 'USD')}</strong><small>${pend.length} facturas</small></div>
    <div class="kpi alerta"><span>Vencido</span><strong>${money(S.totales(venc).CRC, 'CRC')}</strong><strong class="usd">${money(S.totales(venc).USD, 'USD')}</strong><small>${venc.length} facturas</small></div>
    <div class="kpi k-semana"><span>Vence en 7 días</span><strong>${money(S.totales(semana).CRC, 'CRC')}</strong><strong class="usd">${money(S.totales(semana).USD, 'USD')}</strong><small>${semana.length} facturas</small></div>
  </div>
  <div class="dos-col">
    <section class="bloque"><h2>Saldo por sociedad</h2>
      <div class="tarjetas-soc">${porSoc.map(({ s, t }) => `
        <a class="tarjeta-soc ${colorSociedad(s)}" href="#/facturas" data-act="ir-sociedad" data-v="${esc(s)}">
          <span class="soc-cab"><span class="soc-punto" aria-hidden="true"></span><strong>${esc(S.nombreSociedad(s))}</strong><span class="soc-n">${t.n} ${t.n === 1 ? 'factura' : 'facturas'}</span></span>
          <span class="soc-fila"><span class="soc-et">Colones</span><span class="soc-monto">${money(t.CRC, 'CRC')}</span></span>${barra(t.CRC, maxCRC, 'b-soc')}
          <span class="soc-fila"><span class="soc-et">Dólares</span><span class="soc-monto">${money(t.USD, 'USD')}</span></span>${barra(t.USD, maxUSD, 'b-soc b-claro')}
        </a>`).join('')}</div>
    </section>
    <section class="bloque"><h2>Antigüedad de saldos</h2>
      <div class="tramos">${porTramo.map(({ n, c, t }) => `
        <div class="tramo ${c}">
          <span class="soc-cab"><span class="soc-punto" aria-hidden="true"></span><strong>${n}</strong><span class="soc-n">${t.n} ${t.n === 1 ? 'factura' : 'facturas'}</span></span>
          <span class="soc-fila"><span class="soc-et">Colones</span><span class="soc-monto">${money(t.CRC, 'CRC')}</span></span>${barra(t.CRC, maxTC, 'b-tramo')}
          <span class="soc-fila"><span class="soc-et">Dólares</span><span class="soc-monto">${money(t.USD, 'USD')}</span></span>${barra(t.USD, maxTU, 'b-tramo b-claro')}
        </div>`).join('')}</div>
      <p class="sub">EST: ${pend.filter((f) => f.venceEstimado).length} facturas con saldo usan vencimiento estimado (factura + 30 días).</p>
    </section>
  </div>
  ${seccionAutorizados()}`;
}

// ---------------------------------------------------------------- Reportes

/** 1.33.2: orden de las sociedades en los reportes: Santa Eduviges, Nosavar, Loma Bonita, La Hilda (las demás al final). */
const ORDEN_SOCIEDADES = [/eduviges|beneficiadora/i, /nosavar/i, /loma\s*bonita/i, /hilda/i];
function sociedadesOrdenadas() {
  const pos = (k) => { const i = ORDEN_SOCIEDADES.findIndex((re) => re.test(k + ' ' + S.nombreSociedad(k))); return i < 0 ? 99 : i; };
  return Object.keys(S.sociedades()).sort((a, b) => pos(a) - pos(b));
}

/** "SOC, AGRICOLA COMERCIAL LA HILDA S,A" → "SOC. AGRICOLA COMERCIAL LA HILDA S.A." */
function nombreLegalSociedad(clave) {
  let n = String(clave).replace(/,/g, '.').replace(/\s+/g, ' ').trim();
  if (/S\.A$/.test(n)) n += '.';
  return n;
}

/** Facturas con saldo cuyo vencimiento está en el rango, agrupadas por sociedad y proveedor. */
function datosReporte() {
  const R = ui.rep;
  const socs = R.soc ? [R.soc] : sociedadesOrdenadas();
  const lista = S.conSaldo().filter((f) => f.moneda === R.mon && socs.includes(f.sociedad) && (!R.prov || f.codigo === R.prov)
    && (!R.desde || (f.fechaVence || '') >= R.desde) && (!R.hasta || (f.fechaVence || '') <= R.hasta));
  return socs.map((soc) => {
    const facts = lista.filter((f) => f.sociedad === soc);
    const porProv = new Map();
    for (const f of facts) {
      if (!porProv.has(f.codigo)) porProv.set(f.codigo, { prov: S.proveedor(f.codigo), facturas: [] });
      porProv.get(f.codigo).facturas.push(f);
    }
    const proveedores = [...porProv.values()].sort((a, b) => a.prov.nombre.localeCompare(b.prov.nombre));
    for (const g of proveedores) {
      g.facturas.sort((a, b) => (a.fechaVence || '').localeCompare(b.fechaVence || '') || String(a.documento).localeCompare(String(b.documento)));
      g.monto = round2(g.facturas.reduce((t, f) => t + f.monto, 0));
      g.saldo = round2(g.facturas.reduce((t, f) => t + S.saldo(f), 0));
    }
    return { soc, proveedores, cantidad: facts.length, monto: round2(proveedores.reduce((t, g) => t + g.monto, 0)), saldo: round2(proveedores.reduce((t, g) => t + g.saldo, 0)) };
  }).filter((x) => R.soc || x.cantidad);
}

/** Días respecto a hoy: negativo si está vencida, positivo si falta para vencer. */
function diasReporte(f) { const d = S.diasVencida(f); return d == null ? null : -d; }
function celdaDias(f) {
  const d = diasReporte(f);
  if (d == null) return '';
  if (d === 0) return '<span class="d-hoy">Hoy</span>';
  return d < 0 ? `<span class="d-venc">−${fmtNum(-d).replace(/,00$/, '')}</span>` : `<span class="d-porv">+${fmtNum(d).replace(/,00$/, '')}</span>`;
}

/** Lista de proveedores tipo filtro de Excel: botón + casilla para escribir + lista. */
function dropProveedor(k, actual, lista, textoTodos) {
  const abierto = ui.provDrop === k;
  return `<div class="rep-prov-drop"><span class="lbl">Proveedor</span>
    <button type="button" class="rep-prov-boton ${actual ? 'elegido' : ''}" data-act="r-prov-abrir" data-v="${k}" aria-expanded="${abierto}">
      <span>${esc(actual ? S.proveedor(actual).nombre : textoTodos)}</span><span aria-hidden="true">▾</span></button>
    ${abierto ? `<div class="rep-prov-panel">
      <input type="search" data-in="r-provfiltro" placeholder="Escriba para buscar…" autocomplete="off" autocorrect="off" autocapitalize="characters" spellcheck="false">
      <ul class="rep-prov-lista">
        ${textoTodos === 'Todos los proveedores' ? `<li><button type="button" data-act="r-prov-set" data-k="${k}" data-v="" class="${actual ? '' : 'on'}">(Todos los proveedores)</button></li>` : ''}
        ${lista.map((p) => `<li data-nombre="${esc(p.nombre.toLowerCase())}"><button type="button" data-act="r-prov-set" data-k="${k}" data-v="${esc(p.codigo)}" class="${actual === p.codigo ? 'on' : ''}">${esc(p.nombre)}</button></li>`).join('')}
      </ul>
      <p class="sub rep-prov-nada" ${lista.length ? 'hidden' : ''}>Ningún proveedor coincide.</p>
    </div>` : ''}
  </div>`;
}

/** Proveedores con saldo en la moneda (y sociedad) elegidas, para el filtro. */
function proveedoresReporte() {
  const R = ui.rep;
  const cods = new Set(S.conSaldo().filter((f) => f.moneda === R.mon && (!R.soc || f.sociedad === R.soc)).map((f) => f.codigo));
  if (R.prov) cods.add(R.prov);
  return [...cods].map((c) => S.proveedor(c)).sort((a, b) => a.nombre.localeCompare(b.nombre));
}

function textoRango() {
  const R = ui.rep;
  if (R.desde && R.hasta) return `Facturas con vencimiento del ${fmtFecha(R.desde)} al ${fmtFecha(R.hasta)}`;
  if (R.hasta) return `Facturas con vencimiento hasta el ${fmtFecha(R.hasta)}`;
  if (R.desde) return `Facturas con vencimiento desde el ${fmtFecha(R.desde)}`;
  return 'Todas las facturas con saldo';
}

function pestanasReportes() {
  const t = ui.rep.tipo;
  return `<div class="rep-pestanas no-imprimir" role="tablist">
    <button class="rep-pestana ${t === 'cxp' ? 'on' : ''}" data-act="r-tipo" data-v="cxp" role="tab" aria-selected="${t === 'cxp'}">Reportes</button>
    <button class="rep-pestana ${t === 'ec' ? 'on' : ''}" data-act="r-tipo" data-v="ec" role="tab" aria-selected="${t === 'ec'}">Estado de cuenta</button>
    <button class="rep-pestana ${t === 'res' ? 'on' : ''}" data-act="r-tipo" data-v="res" role="tab" aria-selected="${t === 'res'}">Resumen por sociedad</button>
  </div>`;
}

/** Número para las tablas de reporte: bloque de ancho fijo, centrado bajo el título y alineado por los decimales. */
const cifra = (n) => `<span class="cifra">${fmtNum(n)}</span>`;
/**
 * Ancho del bloque de cifras = la cifra más larga del reporte (medida en pantalla), para que quede
 * centrado bajo «Saldo». Los totales usan el mismo borde derecho y, si son más largos, crecen a la izquierda.
 */
function ajustarCifras() {
  for (const h of document.querySelectorAll('.reporte-hojas')) {
    h.classList.add('midiendo');
    let max = 0;
    for (const el of h.querySelectorAll('.cifra:not(.cifra-total)')) max = Math.max(max, el.getBoundingClientRect().width);
    h.classList.remove('midiendo');
    if (max) h.style.setProperty('--cifra', Math.ceil(max + 1) + 'px'); else h.style.removeProperty('--cifra');
  }
}
let tCifras;
window.addEventListener('resize', () => { clearTimeout(tCifras); tCifras = setTimeout(ajustarCifras, 150); });
/** Total con el signo de la moneda (₡ o $). */
const cifraM = (n, mon) => `<span class="cifra cifra-total">${money(n, mon)}</span>`;

function vistaReportes() { return pestanasReportes() + (ui.rep.tipo === 'ec' ? vistaEstadoCuenta() : ui.rep.tipo === 'res' ? vistaResumen() : vistaCxp()); }

/** Íconos de los botones de salida (en el celular se ven sobre el texto corto). */
const ICO = {
  compartir: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v12M7 8l5-5 5 5M5 13v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6"/></svg>',
  pdf: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4v11M7 10l5 5 5-5M5 20h14"/></svg>',
  excel: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="4" width="16" height="16" rx="2"/><path d="M4 10h16M4 15h16M10 4v16"/></svg>',
  lista: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6h11M9 12h11M9 18h11"/><circle cx="4.5" cy="6" r="1"/><circle cx="4.5" cy="12" r="1"/><circle cx="4.5" cy="18" r="1"/></svg>',
  imprimir: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 9V4h10v5M7 17H5a1 1 0 0 1-1-1v-5a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v5a1 1 0 0 1-1 1h-2"/><rect x="7" y="14" width="10" height="6"/></svg>',
};
/** Botón de salida: texto completo en computadora; ícono y texto corto en el celular. */
const botonSalida = (act, largo, corto, ico, hay, extra = '') =>
  `<button class="btn sal" data-act="${act}" ${extra} ${hay ? '' : 'disabled'} title="${esc(largo)}"><span class="sal-ico">${ICO[ico]}</span><span class="sal-largo">${largo}</span><span class="sal-corto">${corto}</span></button>`;

function botonesSalida(prefijo, hay, extrasExcel) {
  const compartir = puedeCompartirArchivos();
  return `<div class="acciones rep-acciones">
      ${compartir ? `<button class="btn primario sal-grande" data-act="${prefijo}-compartir" ${hay ? '' : 'disabled'}><span class="sal-ico">${ICO.compartir}</span>Compartir PDF</button>` : ''}
      <div class="sal-fila">
        ${compartir ? botonSalida(`${prefijo}-pdf`, 'Descargar PDF', 'PDF', 'pdf', hay)
          : `<button class="btn primario sal-grande" data-act="${prefijo}-pdf" ${hay ? '' : 'disabled'}><span class="sal-ico">${ICO.pdf}</span>Descargar PDF</button>`}
        ${extrasExcel}
        ${botonSalida('r-imprimir', 'Imprimir', 'Imprimir', 'imprimir', hay, `data-v="${prefijo}"`)}
      </div></div>`;
}

function vistaCxp() {
  const R = ui.rep;
  const socs = sociedadesOrdenadas();
  const grupos = datosReporte();
  const emitido = new Date();
  const mon = MONEDAS[R.mon];
  const hoy = hoyISO();
  const preset = (n, d, h) => `<button class="chip ${R.desde === d && R.hasta === h ? 'on' : ''}" data-act="r-preset" data-v="${d}|${h}">${n}</button>`;
  const total = { n: grupos.reduce((t, g) => t + g.cantidad, 0), monto: round2(grupos.reduce((t, g) => t + g.monto, 0)), saldo: round2(grupos.reduce((t, g) => t + g.saldo, 0)) };
  return `
  <div class="titulo-vista no-imprimir"><div><h1>Cuentas por pagar</h1><p class="sub">Facturas con saldo, por fecha de vencimiento. Un reporte por moneda.</p></div>
    ${botonesSalida('r', total.n, botonSalida('r-excel', 'Excel reporte', 'Excel', 'excel', total.n) + botonSalida('r-excel-lista', 'Excel lista', 'Lista', 'lista', total.n))}</div>
  <section class="filtros no-imprimir">
    <div class="form-grid rep-filtros">
      <label>Sociedad <select data-in="r-soc"><option value="">Todas las sociedades</option>${socs.map((x) => `<option value="${esc(x)}" ${R.soc === x ? 'selected' : ''}>${esc(S.nombreSociedad(x))}</option>`).join('')}</select></label>
      ${dropProveedor('rep', R.prov, proveedoresReporte(), 'Todos los proveedores')}
      <div><span class="lbl">Moneda</span><div class="chips">
        <button class="chip ${R.mon === 'CRC' ? 'on' : ''}" data-act="r-mon" data-v="CRC">Colones</button>
        <button class="chip ${R.mon === 'USD' ? 'on' : ''}" data-act="r-mon" data-v="USD">Dólares</button></div></div>
      ${campoFecha('r-desde', R.desde, 'Vence desde')}
      ${campoFecha('r-hasta', R.hasta, 'Vence hasta')}
    </div>
    <div class="chips rep-presets"><span class="lbl">Rápido:</span>
      ${preset('Vencidas a hoy', '', hoy)}${preset('Próximos 7 días', hoy, sumarDias(hoy, 7))}${preset('Próximos 30 días', hoy, sumarDias(hoy, 30))}${preset('Todo', '', '')}
      <button type="button" class="btn chico rep-limpiar" data-act="r-limpiar">Limpiar filtros</button></div>
  </section>
  ${total.n ? '' : '<p class="vacio grande no-imprimir">No hay facturas con saldo en ese rango.</p>'}
  <div class="reporte-hojas ${R.prov ? 'seguido' : ''}">${grupos.filter((g) => g.cantidad).map((g, i) => `
    <article class="reporte">
      ${R.prov && i > 0 ? `<header class="rep-cab rep-cab-corta"><h2 class="rep-soc">${esc(nombreLegalSociedad(g.soc))}</h2></header>` : `<header class="rep-cab">
        <div><h2 class="rep-soc">${esc(nombreLegalSociedad(g.soc))}</h2>
          <p class="rep-titulo">Reporte de Cuentas por Pagar</p>
          <p class="rep-rango">${textoRango()} · <strong class="rep-moneda">${mon.nombre}</strong></p>
          <p class="rep-leyenda">Días: <span class="d-venc">−</span> vencida hace esos días · <span class="d-porv">+</span> faltan esos días para vencer</p></div>
        <div class="rep-emitido">Emitido<br><strong>${fmtFecha(hoy)}</strong><br>${String(emitido.getHours()).padStart(2, '0')}:${String(emitido.getMinutes()).padStart(2, '0')}</div>
      </header>`}
      ${g.proveedores.map((x) => `
      <section class="rep-prov ${x.facturas.length > 14 ? 'rep-prov-largo' : ''}">
        <h3 class="rep-prov-nombre">${esc(x.prov.nombre)}</h3>
        <table class="rep-tabla">
          <thead><tr><th class="w-doc">N°<span class="larga"> Factura</span></th><th class="c-ff w-ff">Fecha de<br>factura</th><th class="w-fv"><span class="larga">Fecha de<br>vencimiento</span><span class="corta">Vence</span></th><th class="w-dias">Días</th><th class="num w-saldo">Saldo</th><th class="c-mon w-mon">Moneda</th></tr></thead>
          <tbody>${x.facturas.map((f) => `<tr><td>${esc(f.documento)}</td><td class="c-ff">${fmtFecha(f.fechaFactura)}</td><td><span class="larga">${fmtFecha(f.fechaVence)}</span><span class="corta">${fmtFecha(f.fechaVence).replace(/\/20(\d\d)$/, '/$1')}</span></td><td class="c-dias">${celdaDias(f)}</td>
            <td class="num">${cifra(S.saldo(f))}</td><td class="c-mon">${mon.nombre}</td></tr>`).join('')}</tbody>
          ${R.prov ? '' : `<tfoot><tr class="rep-tot-num"><td></td><td class="c-ff"></td><td></td><td class="rep-tot-junto"><span>Total Cliente · ${x.facturas.length} ${x.facturas.length === 1 ? 'factura' : 'facturas'}</span></td><td class="num">${cifraM(x.saldo, R.mon)}</td><td class="c-mon"></td></tr></tfoot>`}
        </table>
      </section>`).join('')}
      <table class="rep-tabla rep-tabla-total rep-total-soc"><tbody><tr><td class="w-doc"></td><td class="c-ff w-ff"></td><td class="w-fv"></td><td class="w-dias rep-tot-junto"><span>Total ${esc(S.nombreSociedad(g.soc))} · ${g.cantidad} ${g.cantidad === 1 ? 'factura' : 'facturas'}</span></td><td class="num w-saldo">${cifraM(g.saldo, R.mon)}</td><td class="c-mon w-mon"></td></tr></tbody></table>
    </article>`).join('')}</div>
  ${!R.soc && grupos.filter((g) => g.cantidad).length > 1 ? `<div class="reporte rep-general"><table class="rep-tabla rep-tabla-total rep-total-soc"><tbody><tr><td class="w-doc"></td><td class="c-ff w-ff"></td><td class="w-fv"></td><td class="w-dias rep-tot-junto"><span>Total todas las sociedades · ${total.n} facturas</span></td><td class="num w-saldo">${cifraM(total.saldo, R.mon)}</td><td class="c-mon w-mon"></td></tr></tbody></table></div>` : ''}`;
}

const limpioArchivo = (t) => String(t).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9 .-]+/g, ' ').replace(/\s+/g, ' ').trim();

/** Nombre del archivo: "Reporte CxP - DON CORLEONE S.A. - COLONES" (con la sociedad si se eligió una). */
function nombreArchivoReporte() {
  const R = ui.rep;
  const partes = ['Reporte CxP'];
  if (R.prov) partes.push(limpioArchivo(S.proveedor(R.prov).nombre).slice(0, 60));
  else if (!R.soc) partes.push('Todas');
  if (R.soc) partes.push(limpioArchivo(S.nombreSociedad(R.soc)));
  partes.push(R.mon === 'USD' ? 'DOLARES' : 'COLONES');
  return partes.join(' - ');
}

async function compartirArchivo(crear) {
  let archivo;
  try { archivo = crear(); } catch (err) { avisar('No se pudo crear el PDF: ' + err.message, 'error'); return; }
  try { await navigator.share({ files: [archivo], title: archivo.name.replace(/\.pdf$/, '') }); }
  catch (err) { if (err.name !== 'AbortError') { descargar(archivo.name, archivo); avisar('No se pudo compartir; se descargó el PDF'); } }
}

function puedeCompartirArchivos() {
  try { return !!(navigator.canShare && navigator.canShare({ files: [new File(['x'], 'x.pdf', { type: 'application/pdf' })] })); } catch { return false; }
}

function pdfReporte() {
  const R = ui.rep;
  const grupos = datosReporte().filter((g) => g.cantidad);
  const ahora = new Date();
  const doc = crearPdfReporte({
    titulo: nombreArchivoReporte(), simbolo: R.mon === 'USD' ? '$' : '¢', grupos, porProveedor: !!R.prov, rango: textoRango(), moneda: MONEDAS[R.mon].nombre,
    emitido: { fecha: fmtFecha(hoyISO()), hora: `${String(ahora.getHours()).padStart(2, '0')}:${String(ahora.getMinutes()).padStart(2, '0')}` },
    nombreSociedad: nombreLegalSociedad, nombreCorto: (c) => S.nombreSociedad(c), fmtNum, fmtFecha, dias: diasReporte, saldo: (f) => S.saldo(f),
    total: !R.soc && grupos.length > 1 ? { n: grupos.reduce((t, g) => t + g.cantidad, 0), saldo: round2(grupos.reduce((t, g) => t + g.saldo, 0)) } : null,
  });
  return new File([doc.output('blob')], nombreArchivoReporte() + '.pdf', { type: 'application/pdf' });
}

const fechaExcel = (iso) => { if (!iso) return ''; const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d); };

function guardarExcel(filas, anchos, nombre, formatos = {}, filtro = null, moneda = null) {
  const XLSX = window.XLSX;
  const ws = XLSX.utils.aoa_to_sheet(filas, { cellDates: true });
  ws['!cols'] = anchos.map((wch) => ({ wch }));
  const rango = XLSX.utils.decode_range(ws['!ref']);
  for (let r = rango.s.r; r <= rango.e.r; r++) {
    for (let c = rango.s.c; c <= rango.e.c; c++) {
      const celda = ws[XLSX.utils.encode_cell({ r, c })];
      if (!celda) continue;
      if (celda.t === 'd' || celda.v instanceof Date) celda.z = 'dd/mm/yyyy';
      else if (celda.t === 'n' && moneda && /^Total/.test(String(filas[r]?.find((x) => typeof x === 'string' && /^Total/.test(x)) || ''))) celda.z = `"${moneda}"#,##0.00`;
      else if (celda.t === 'n' && formatos[c]) celda.z = formatos[c];
    }
  }
  if (filtro) ws['!autofilter'] = { ref: filtro };
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Reporte');
  const buf = XLSX.write(wb, { type: 'array', bookType: 'xlsx', cellDates: true });
  descargar(nombre + '.xlsx', new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
}

/** Excel "lista": una fila por factura con todas sus columnas, para filtrar u ordenar en Excel. */
function excelListaReporte() {
  const R = ui.rep;
  const filas = [['Proveedor', 'N° Factura', 'Fecha de vencimiento', 'Días', 'Saldo', 'Moneda', 'Sociedad (origen de la factura)']];
  for (const g of datosReporte().filter((x) => x.cantidad)) {
    for (const x of g.proveedores) {
      for (const f of x.facturas) filas.push([x.prov.nombre, String(f.documento), fechaExcel(f.fechaVence), diasReporte(f) ?? '', round2(S.saldo(f)), MONEDAS[R.mon].nombre, nombreLegalSociedad(f.sociedad)]);
    }
  }
  guardarExcel(filas, [44, 14, 20, 8, 16, 10, 40], nombreArchivoReporte() + ' (lista)', { 3: '+0;-0;"Hoy"', 4: '#,##0.00' }, `A1:G${filas.length}`);
}

function excelReporte() {
  const R = ui.rep;
  const filas = [];
  const hoy = hoyISO();
  for (const g of datosReporte().filter((x) => x.cantidad)) {
    filas.push([nombreLegalSociedad(g.soc)], ['Reporte de Cuentas por Pagar'], [`${textoRango()} · ${MONEDAS[R.mon].nombre}`], [`Emitido: ${fmtFecha(hoy)}`], []);
    for (const x of g.proveedores) {
      filas.push([x.prov.nombre]);
      filas.push(['N° Factura', 'Fecha de factura', 'Fecha de vencimiento', 'Días (− vencida / + por vencer)', 'Saldo', 'Moneda']);
      for (const f of x.facturas) filas.push([String(f.documento), fmtFecha(f.fechaFactura), fmtFecha(f.fechaVence), diasReporte(f) ?? '', round2(S.saldo(f)), MONEDAS[R.mon].nombre]);
      if (!R.prov) filas.push(['', '', '', `Total Cliente · ${x.facturas.length} ${x.facturas.length === 1 ? 'factura' : 'facturas'}`, x.saldo, '']);
      filas.push([]);
    }
    filas.push(['', '', '', `Total ${S.nombreSociedad(g.soc)} · ${g.cantidad} ${g.cantidad === 1 ? 'factura' : 'facturas'}`, g.saldo, ''], [], []);
  }
  const conDatos = datosReporte().filter((x) => x.cantidad);
  if (!R.soc && conDatos.length > 1) {
    filas.push(['', '', '', `Total todas las sociedades · ${conDatos.reduce((t, g) => t + g.cantidad, 0)} facturas`, round2(conDatos.reduce((t, g) => t + g.saldo, 0)), '']);
  }
  const XLSX = window.XLSX;
  const ws = XLSX.utils.aoa_to_sheet(filas);
  ws['!cols'] = [{ wch: 44 }, { wch: 16 }, { wch: 20 }, { wch: 34 }, { wch: 18 }, { wch: 10 }];
  // Formato: montos con miles y céntimos; días con signo (+ por vencer, − vencida)
  const rango = XLSX.utils.decode_range(ws['!ref']);
  for (let r = rango.s.r; r <= rango.e.r; r++) {
    for (const c of [3, 4]) {
      const celda = ws[XLSX.utils.encode_cell({ r, c })];
      const esTotal = /^Total/.test(String(filas[r]?.[3] || ''));
      if (celda && celda.t === 'n') celda.z = c === 3 ? '+0;-0;"Hoy"' : esTotal ? `"${MONEDAS[R.mon].simbolo}"#,##0.00` : '#,##0.00';
    }
  }
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Reporte');
  const buf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' });
  descargar(nombreArchivoReporte() + '.xlsx', new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
}

// ---------------------------------------------------------------- Resumen por sociedad (1.33.3)

/** Lo que debe cada sociedad en colones y en dólares (facturas con saldo, con los mismos filtros de vencimiento del reporte). */
function datosResumen() {
  const R = ui.rep;
  const lista = S.conSaldo().filter((f) => (!R.desde || (f.fechaVence || '') >= R.desde) && (!R.hasta || (f.fechaVence || '') <= R.hasta));
  const filas = sociedadesOrdenadas().map((soc) => {
    const x = { soc, CRC: 0, USD: 0, nCRC: 0, nUSD: 0 };
    for (const f of lista) if (f.sociedad === soc && (f.moneda === 'CRC' || f.moneda === 'USD')) { x[f.moneda] += S.saldo(f); x['n' + f.moneda]++; }
    x.CRC = round2(x.CRC); x.USD = round2(x.USD);
    return x;
  });
  const total = { CRC: round2(filas.reduce((t, x) => t + x.CRC, 0)), USD: round2(filas.reduce((t, x) => t + x.USD, 0)), n: filas.reduce((t, x) => t + x.nCRC + x.nUSD, 0) };
  return { filas, total };
}

function nombreArchivoResumen() {
  const R = ui.rep;
  return 'Resumen CxP por sociedad' + (R.desde || R.hasta ? ' - ' + limpioArchivo(textoRango().replace(/^Facturas con vencimiento /, 'vence ')) : '');
}

function vistaResumen() {
  const R = ui.rep;
  const { filas, total } = datosResumen();
  const hoy = hoyISO(), ahora = new Date();
  const preset = (n, d, h) => `<button class="chip ${R.desde === d && R.hasta === h ? 'on' : ''}" data-act="r-preset" data-v="${d}|${h}">${n}</button>`;
  const monto = (n, mon) => (n ? cifraM(n, mon) : '<span class="tenue">—</span>');
  return `
  <div class="titulo-vista no-imprimir"><div><h1>Resumen por sociedad</h1><p class="sub">Lo que debe cada sociedad, en colones y en dólares.</p></div>
    ${botonesSalida('rs', total.n, botonSalida('rs-excel', 'Excel', 'Excel', 'excel', total.n))}</div>
  <section class="filtros no-imprimir">
    <div class="form-grid rep-filtros">
      ${campoFecha('r-desde', R.desde, 'Vence desde')}
      ${campoFecha('r-hasta', R.hasta, 'Vence hasta')}
    </div>
    <div class="chips rep-presets"><span class="lbl">Rápido:</span>
      ${preset('Vencidas a hoy', '', hoy)}${preset('Próximos 7 días', hoy, sumarDias(hoy, 7))}${preset('Próximos 30 días', hoy, sumarDias(hoy, 30))}${preset('Todo', '', '')}</div>
  </section>
  <div class="reporte-hojas"><article class="reporte rep-resumen">
    <header class="rep-cab">
      <div><h2 class="rep-soc">GRUPO BSE</h2>
        <p class="rep-titulo">Resumen de Cuentas por Pagar por sociedad</p>
        <p class="rep-rango">${textoRango()}</p></div>
      <div class="rep-emitido">Emitido<br><strong>${fmtFecha(hoy)}</strong><br>${String(ahora.getHours()).padStart(2, '0')}:${String(ahora.getMinutes()).padStart(2, '0')}</div>
    </header>
    <table class="rep-tabla res-tabla">
      <thead><tr><th class="res-soc">Sociedad</th><th class="num">Colones</th><th class="num">Dólares</th></tr></thead>
      <tbody>${filas.map((x) => `<tr><td class="res-soc">${esc(nombreLegalSociedad(x.soc))}</td><td class="num">${monto(x.CRC, 'CRC')}</td><td class="num">${monto(x.USD, 'USD')}</td></tr>`).join('')}</tbody>
      <tfoot><tr><td class="res-soc">Total Grupo BSE</td><td class="num">${cifraM(total.CRC, 'CRC')}</td><td class="num">${cifraM(total.USD, 'USD')}</td></tr></tfoot>
    </table>
  </article></div>`;
}

function pdfResumen() {
  const { filas, total } = datosResumen();
  const ahora = new Date();
  const doc = crearPdfResumen({
    titulo: nombreArchivoResumen(), rango: textoRango(),
    emitido: { fecha: fmtFecha(hoyISO()), hora: `${String(ahora.getHours()).padStart(2, '0')}:${String(ahora.getMinutes()).padStart(2, '0')}` },
    filas: filas.map((x) => ({ nombre: nombreLegalSociedad(x.soc), crc: x.CRC, usd: x.USD })), total, fmtNum,
  });
  return new File([doc.output('blob')], nombreArchivoResumen() + '.pdf', { type: 'application/pdf' });
}

function excelResumen() {
  const { filas, total } = datosResumen();
  const datos = [['GRUPO BSE'], ['Resumen de Cuentas por Pagar por sociedad'], [textoRango()], [`Emitido: ${fmtFecha(hoyISO())}`], [],
    ['Sociedad', 'Colones', 'Dólares'], ...filas.map((x) => [nombreLegalSociedad(x.soc), x.CRC, x.USD]), ['Total Grupo BSE', total.CRC, total.USD]];
  const XLSX = window.XLSX;
  const ws = XLSX.utils.aoa_to_sheet(datos);
  ws['!cols'] = [{ wch: 44 }, { wch: 20 }, { wch: 18 }];
  for (let r = 6; r < datos.length; r++) {
    const ult = r === datos.length - 1;
    for (const [c, sim] of [[1, '₡'], [2, '$']]) { const celda = ws[XLSX.utils.encode_cell({ r, c })]; if (celda) celda.z = ult ? `"${sim}"#,##0.00` : '#,##0.00'; }
  }
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Resumen');
  const buf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' });
  descargar(nombreArchivoResumen() + '.xlsx', new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
}

// ---------------------------------------------------------------- Estado de cuenta

const TIPOS_MOV = { pago: 'Pago', abono: 'Abono', nc: 'Nota de crédito', cargo: 'Intereses / otros cargos' };

/** Proveedores con facturas en la moneda (y sociedad) elegidas. */
function proveedoresEstado() {
  const E = ui.ec;
  const base = E.alcance === 'saldo' ? S.conSaldo() : S.listaFacturas();
  const cods = new Set(base.filter((f) => f.moneda === E.mon && (!E.soc || f.sociedad === E.soc)).map((f) => f.codigo));
  if (E.prov) cods.add(E.prov);
  return [...cods].map((c) => S.proveedor(c)).sort((a, b) => a.nombre.localeCompare(b.nombre));
}

/** Por sociedad: cada factura con su monto y, debajo, sus movimientos con el saldo después de cada uno. */
function datosEstadoCuenta() {
  const E = ui.ec;
  if (!E.prov) return [];
  const socs = E.soc ? [E.soc] : sociedadesOrdenadas();
  const facts = S.listaFacturas().filter((f) => f.codigo === E.prov && f.moneda === E.mon && socs.includes(f.sociedad)
    && (E.alcance !== 'saldo' || S.saldo(f) > 0.004)
    && (!E.desde || (f.fechaFactura || '') >= E.desde) && (!E.hasta || (f.fechaFactura || '') <= E.hasta));
  return socs.map((soc) => {
    const lista = facts.filter((f) => f.sociedad === soc)
      .sort((a, b) => (a.fechaFactura || '').localeCompare(b.fechaFactura || '') || String(a.documento).localeCompare(String(b.documento), 'es', { numeric: true }));
    const t = { facturado: 0, abonos: 0, nc: 0, cargos: 0, saldo: 0 };
    const facturas = lista.map((f) => {
      let saldo = round2(f.monto);
      const lineas = [{ fecha: f.fechaFactura, tipo: 'factura', detalle: `Factura ${f.documento}` + (f.fechaVence ? ` · vence ${fmtFecha(f.fechaVence)}` : ''), cargo: round2(f.monto), abono: null, saldo }];
      const movs = [...S.movimientosDe(f)].sort((a, b) => (a.fecha || '9999').localeCompare(b.fecha || '9999'));
      for (const m of movs) {
        const monto = round2(m.monto);
        const comp = m.comprobante ? (m.tipo === 'nc' ? ` N° ${m.comprobante}` : ` · Comp. ${m.comprobante}`) : '';
        const ref = m.tipo === 'nc' ? `aplicada a la factura ${f.documento}` : `a la factura ${f.documento}`;
        if (m.tipo === 'cargo') {
          t.cargos = round2(t.cargos + monto);
          lineas.push({ fecha: m.fecha, tipo: 'cargo', detalle: TIPOS_MOV.cargo + ' (pagados)' + comp, ref, cargo: monto, abono: monto, saldo, arch: S.comprobanteDe(m) });
        } else {
          saldo = round2(saldo - monto);
          if (m.tipo === 'nc') t.nc = round2(t.nc + monto); else t.abonos = round2(t.abonos + monto);
          lineas.push({ fecha: m.fecha, tipo: m.tipo, detalle: (TIPOS_MOV[m.tipo] || m.tipo) + comp, ref, cargo: null, abono: monto, saldo, arch: S.comprobanteDe(m) });
        }
      }
      t.facturado = round2(t.facturado + f.monto);
      t.saldo = round2(t.saldo + S.saldo(f));
      return { f, lineas };
    });
    return { soc, facturas, t };
  }).filter((g) => g.facturas.length);
}

function textoRangoEstado() {
  const E = ui.ec;
  const alc = E.alcance === 'saldo' ? 'Facturas con saldo' : 'Todas las facturas';
  if (E.desde && E.hasta) return `${alc} del ${fmtFecha(E.desde)} al ${fmtFecha(E.hasta)} (fecha de factura)`;
  if (E.desde) return `${alc} desde el ${fmtFecha(E.desde)}`;
  if (E.hasta) return `${alc} hasta el ${fmtFecha(E.hasta)}`;
  return alc;
}

function totalesEstado(grupos) {
  const z = { facturado: 0, abonos: 0, nc: 0, cargos: 0, saldo: 0 };
  for (const g of grupos) for (const k in z) z[k] = round2(z[k] + g.t[k]);
  return z;
}

function nombreArchivoEstado() {
  const E = ui.ec;
  const partes = ['Estado de cuenta', limpioArchivo(S.proveedor(E.prov).nombre).slice(0, 60)];
  if (E.soc) partes.push(limpioArchivo(S.nombreSociedad(E.soc)));
  partes.push(E.mon === 'USD' ? 'DOLARES' : 'COLONES');
  return partes.join(' - ');
}

function vistaEstadoCuenta() {
  const E = ui.ec;
  const socs = Object.keys(S.sociedades());
  const grupos = datosEstadoCuenta();
  const z = totalesEstado(grupos);
  const hay = grupos.length > 0;
  const ahora = new Date();
  const fechaCorta = (iso) => (iso ? `<span class="larga">${fmtFecha(iso)}</span><span class="corta">${fmtFecha(iso).replace(/\/20(\d\d)$/, '/$1')}</span>` : '<span class="sub">sin fecha</span>');
  const filaTotales = (etq, t, cls = '') => `<tr class="ec-tot ${cls}"><td colspan="2" class="ec-tot-lbl">${etq}</td><td class="num">${cifraM(t.facturado + t.cargos, E.mon)}</td><td class="num">${cifraM(t.abonos + t.nc + t.cargos, E.mon)}</td><td class="num">${cifraM(t.saldo, E.mon)}</td></tr>`;
  return `
  <div class="titulo-vista no-imprimir"><div><h1>Estado de cuenta</h1><p class="sub">Todos los movimientos de un proveedor: cada factura con su monto, abonos, pagos, notas de crédito y el saldo.</p></div>
    ${botonesSalida('ec', hay, botonSalida('ec-excel', 'Descargar Excel', 'Excel', 'excel', hay))}</div>
  <section class="filtros no-imprimir">
    <div class="form-grid rep-filtros">
      ${dropProveedor('ec', E.prov, proveedoresEstado(), 'Elija un proveedor')}
      <label>Sociedad <select data-in="ec-soc"><option value="">Todas las sociedades</option>${socs.map((x) => `<option value="${esc(x)}" ${E.soc === x ? 'selected' : ''}>${esc(S.nombreSociedad(x))}</option>`).join('')}</select></label>
      <div><span class="lbl">Moneda</span><div class="chips">
        <button class="chip ${E.mon === 'CRC' ? 'on' : ''}" data-act="ec-mon" data-v="CRC">Colones</button>
        <button class="chip ${E.mon === 'USD' ? 'on' : ''}" data-act="ec-mon" data-v="USD">Dólares</button></div></div>
      <div><span class="lbl">Facturas</span><div class="chips">
        <button class="chip ${E.alcance === 'saldo' ? 'on' : ''}" data-act="ec-alcance" data-v="saldo">Con saldo</button>
        <button class="chip ${E.alcance === 'todas' ? 'on' : ''}" data-act="ec-alcance" data-v="todas">Todas</button></div></div>
      ${campoFecha('ec-desde', E.desde, 'Fecha de factura desde')}
      ${campoFecha('ec-hasta', E.hasta, 'Hasta')}
    </div>
    <div class="chips rep-presets"><button type="button" class="btn chico rep-limpiar" data-act="ec-limpiar">Limpiar filtros</button></div>
  </section>
  ${!E.prov ? '<p class="vacio grande no-imprimir">Elija un proveedor para ver su estado de cuenta.</p>' : !hay ? '<p class="vacio grande no-imprimir">Ese proveedor no tiene facturas con esos filtros.</p>' : `
  <div class="reporte-hojas seguido">
    <article class="reporte estado-cuenta">
      <header class="rep-cab">
        <div><h2 class="rep-soc">${esc(S.proveedor(E.prov).nombre)}</h2>
          <p class="rep-titulo">Estado de Cuenta</p>
          <p class="rep-rango">${E.soc ? esc(nombreLegalSociedad(E.soc)) : 'Todas las sociedades'} · ${MONEDAS[E.mon].nombre}</p>
          <p class="rep-rango">${textoRangoEstado()}</p></div>
        <div class="rep-emitido">Emitido<br><strong>${fmtFecha(hoyISO())}</strong><br>${String(ahora.getHours()).padStart(2, '0')}:${String(ahora.getMinutes()).padStart(2, '0')}</div>
      </header>
      ${grupos.map((g) => `
      <section class="ec-soc">
        <h3 class="ec-soc-nombre">${esc(nombreLegalSociedad(g.soc))}</h3>
        <table class="rep-tabla ec-tabla">
          <thead><tr><th class="ec-w-fecha">Fecha</th><th class="ec-w-det">Detalle</th><th class="ec-w-num">Monto</th><th class="ec-w-num">Abonos</th><th class="ec-w-num">Saldo</th></tr></thead>
          ${g.facturas.map(({ lineas }) => `<tbody class="ec-factura">${lineas.map((l) => `<tr class="ec-${l.tipo === 'factura' ? 'fact' : 'mov'} ${l.tipo === 'nc' ? 'ec-nc' : ''}">
            <td>${fechaCorta(l.fecha)}</td><td class="ec-det">${l.tipo === 'factura' ? esc(l.detalle).replace(' · vence ', '<span class="ec-vence"> · vence ').replace(/(vence [0-9/]+)$/, '$1</span>') : `<span class="ec-flecha">↳</span> ${esc(l.detalle)} <span class="ec-ref">· ${esc(l.ref)}</span>${linkComprobante(l.arch)}`}</td>
            <td class="num">${l.cargo == null ? '' : cifra(l.cargo)}</td><td class="num">${l.abono == null ? '' : cifra(l.abono)}</td><td class="num">${cifra(l.saldo)}</td></tr>`).join('')}</tbody>`).join('')}
          <tfoot>${filaTotales(`Total ${esc(S.nombreSociedad(g.soc))} · ${g.facturas.length} ${g.facturas.length === 1 ? 'factura' : 'facturas'}`, g.t)}</tfoot>
        </table>
        <p class="ec-resumen">Facturado ${fmtNum(g.t.facturado)} · Abonos y pagos ${fmtNum(g.t.abonos)} · Notas de crédito ${fmtNum(g.t.nc)}${g.t.cargos ? ` · Intereses pagados ${fmtNum(g.t.cargos)}` : ''} · <strong>Saldo ${fmtNum(g.t.saldo)}</strong></p>
      </section>`).join('')}
      ${grupos.length > 1 ? `<table class="rep-tabla ec-tabla ec-general"><colgroup><col class="ec-w-fecha"><col class="ec-w-det"><col class="ec-w-num"><col class="ec-w-num"><col class="ec-w-num"></colgroup><tbody>${filaTotales(`Total todas las sociedades · ${grupos.reduce((n, g) => n + g.facturas.length, 0)} facturas`, z, 'ec-tot-general')}</tbody></table>` : ''}
    </article>
  </div>`}`;
}

function excelEstado() {
  const E = ui.ec;
  const grupos = datosEstadoCuenta();
  const filas = [[S.proveedor(E.prov).nombre], ['Estado de Cuenta'], [`${E.soc ? nombreLegalSociedad(E.soc) : 'Todas las sociedades'} · ${MONEDAS[E.mon].nombre}`], [textoRangoEstado()], [`Emitido: ${fmtFecha(hoyISO())}`], [],
    ['Sociedad', 'Factura', 'Fecha', 'Detalle', 'Monto', 'Abonos', 'Saldo']];
  for (const g of grupos) {
    for (const { f, lineas } of g.facturas) {
      for (const l of lineas) filas.push([S.nombreSociedad(g.soc), String(f.documento), fechaExcel(l.fecha), l.tipo === 'factura' ? l.detalle : `   ↳ ${l.detalle} · ${l.ref}`, l.cargo ?? '', l.abono ?? '', l.saldo]);
    }
    filas.push(['', '', '', `Total ${S.nombreSociedad(g.soc)} · ${g.facturas.length} facturas`, round2(g.t.facturado + g.t.cargos), round2(g.t.abonos + g.t.nc + g.t.cargos), g.t.saldo], []);
  }
  if (grupos.length > 1) { const z = totalesEstado(grupos); filas.push(['', '', '', 'Total todas las sociedades', round2(z.facturado + z.cargos), round2(z.abonos + z.nc + z.cargos), z.saldo]); }
  guardarExcel(filas, [18, 12, 12, 60, 16, 16, 16], nombreArchivoEstado(), { 4: '#,##0.00', 5: '#,##0.00', 6: '#,##0.00' }, null, MONEDAS[E.mon].simbolo);
}

function pdfEstado() {
  const E = ui.ec;
  const grupos = datosEstadoCuenta();
  const ahora = new Date();
  const doc = crearPdfEstadoCuenta({
    titulo: nombreArchivoEstado(), simbolo: E.mon === 'USD' ? '$' : '¢', proveedor: S.proveedor(E.prov).nombre, grupos,
    subtitulo: `${E.soc ? nombreLegalSociedad(E.soc) : 'Todas las sociedades'} · ${MONEDAS[E.mon].nombre}`, rango: textoRangoEstado(),
    emitido: { fecha: fmtFecha(hoyISO()), hora: `${String(ahora.getHours()).padStart(2, '0')}:${String(ahora.getMinutes()).padStart(2, '0')}` },
    nombreSociedad: nombreLegalSociedad, nombreCorto: (c) => S.nombreSociedad(c), fmtNum, fmtFecha,
    total: grupos.length > 1 ? { n: grupos.reduce((n, g) => n + g.facturas.length, 0), ...totalesEstado(grupos) } : null,
  });
  return new File([doc.output('blob')], nombreArchivoEstado() + '.pdf', { type: 'application/pdf' });
}

// ---------------------------------------------------------------- Configuración

const MOTIVOS_ANULAR = ['Es de contado', 'Duplicada', 'Venía por error en el archivo inicial', 'No es de cuentas por pagar'];
function dialogoAnular(id) {
  const f = S.factura(id);
  if (!f || !S.puedeAnular(f)) { avisar('Esta factura no se puede anular (tiene pagos, notas de crédito o está programada)', 'error'); return; }
  abrirDialogo(`<header class="dlg-cab"><div><h2>¿Anular la factura ${esc(f.documento)}?</h2>
      <p class="sub">${esc(S.proveedor(f.codigo).nombre)} · ${esc(S.nombreSociedad(f.sociedad))} · ${money(f.monto, f.moneda)}</p></div>
      <button class="btn-cerrar" data-act="cerrar" aria-label="Cerrar">×</button></header>
    <form class="dlg-cuerpo form-grid" data-form="anular" data-v="${f.id}">
      <label class="ancho">Motivo <select name="motivo" data-in="anular-motivo">${MOTIVOS_ANULAR.map((m) => `<option>${esc(m)}</option>`).join('')}<option value="otro">Otro (escribir)</option></select></label>
      <label class="ancho anular-otro" hidden>Escriba el motivo <input name="otro" maxlength="120" autocomplete="off"></label>
      <div class="ancho aviso">Deja de contar en saldos, Tablero, Programar pagos, reportes y estados de cuenta, en todos los dispositivos. Se puede <b>restaurar</b> después desde Configuración → Facturas anuladas.</div>
      <div class="ancho acciones-fila"><button class="btn btn-anular-ok" type="submit">Anular factura</button><button class="btn" type="button" data-act="cerrar">Cancelar</button></div>
    </form>`);
}

function seccionAnuladas() {
  const l = S.listaAnuladas();
  return `<section class="bloque">
    <h2>Facturas anuladas</h2>
    <p class="sub">Solo usted ve esta lista. Las anuladas no cuentan en saldos, reportes ni estados de cuenta. «Restaurar» la devuelve tal como estaba.</p>
    ${l.length ? `<div class="tabla-scroll"><table class="tabla"><thead><tr><th>Factura</th><th>Sociedad</th><th>Proveedor</th><th class="num">Monto</th><th>Motivo</th><th>Anuló</th><th></th></tr></thead><tbody>
      ${l.map((f) => `<tr><td class="tachado">${esc(f.documento)}</td><td>${esc(S.nombreSociedad(f.sociedad))}</td><td>${esc(S.proveedor(f.codigo).nombre)}</td><td class="num">${money(f.monto, f.moneda)}</td>
        <td>${esc(f.anulada.motivo || '')}</td><td>${esc(f.anulada.por || '')}${f.anulada.fecha ? ' · ' + fmtFecha(String(f.anulada.fecha).slice(0, 10)) : ''}</td>
        <td><button class="btn chico" data-act="f-restaurar" data-v="${esc(f.id)}">Restaurar</button></td></tr>`).join('')}</tbody></table></div>`
      : '<p class="vacio">No hay facturas anuladas.</p>'}
  </section>`;
}

function seccionPines() {
  const lista = (Sync.usuariosConocidos() || USUARIOS).filter((u) => PINES[u.usuario]);
  return `<section class="bloque">
    <h2>PIN de entrada</h2>
    <p class="sub">Fijos: no cambian ni vencen y son los mismos en todos los dispositivos. Se piden al tocar el nombre en la pantalla de inicio. Solo usted ve esta lista.</p>
    <div class="tabla-scroll"><table class="tabla"><thead><tr><th>Nombre</th><th>Rol</th><th>PIN</th></tr></thead>
      <tbody>${lista.map((u) => `<tr><td>${esc(u.nombre)}</td><td>${esc(ROLES[u.rol] || u.rol || '')}</td><td><span class="pin-ver">${esc(PINES[u.usuario])}</span></td></tr>`).join('')}</tbody></table></div>
  </section>`;
}

function seccionUsuarios() {
  if (!Sync.gestionUsuarios()) {
    return `<section class="bloque">
      <h2>Usuarios</h2>
      <p class="sub">Los usuarios se administran en la pestaña <strong>Usuarios</strong> de la hoja de Google:</p>
      <ul class="lista-pasos">
        <li><strong>Agregar a alguien:</strong> fila nueva con usuario (en minúsculas), nombre, rol (<span class="mono">admin</span>, <span class="mono">aplica</span> o <span class="mono">aprueba</span>), <span class="mono">TRUE</span> y la palabra <span class="mono">${esc(Sync.CLAVE_INICIAL)}</span> en <em>contrasenaTemporal</em>. Para que aparezca en la pantalla de inicio, avíseme y lo agrego a la lista de la aplicación.</li>
        <li><strong>Si alguien no puede entrar:</strong> escriba <span class="mono">${esc(Sync.CLAVE_INICIAL)}</span> en su columna <em>contrasenaTemporal</em>.</li>
        <li><strong>Quitar el acceso:</strong> ponga <span class="mono">FALSE</span> en <em>activo</em>.</li>
      </ul>
      <p class="sub">Roles: <strong>admin</strong> ve todo, incluida Configuración completa; <strong>aplica</strong> registra facturas y aplica pagos; <strong>aprueba</strong> programa pagos.</p>
    </section>`;
  }
  const lista = Sync.usuariosConocidos() || [];
  return `<section class="bloque">
    <h2>Usuarios</h2>
    <p class="sub">Cada persona entra tocando su nombre en la pantalla de inicio.</p>
    <div class="tabla-scroll"><table class="tabla">
      <thead><tr><th>Usuario</th><th>Nombre</th><th>Rol</th><th>Estado</th><th></th></tr></thead>
      <tbody>${lista.map((u) => `<tr>
        <td class="mono">${esc(u.usuario)}</td><td>${esc(u.nombre)}</td><td>${esc(ROLES[u.rol] || u.rol)}</td>
        <td>${u.activo === false ? '<span class="estado rev">Desactivado</span>' : u.pendiente ? '<span class="estado abon">Con PIN temporal</span>' : '<span class="estado canc">Activo</span>'}</td>
        <td class="nowrap"><button class="btn chico" data-act="u-pin" data-v="${esc(u.usuario)}">PIN temporal nuevo</button>
          ${u.usuario === S.usuarioActual()?.usuario ? '' : `<button class="btn chico" data-act="u-activo" data-v="${esc(u.usuario)}" data-activo="${u.activo === false ? '1' : '0'}">${u.activo === false ? 'Activar' : 'Desactivar'}</button>`}</td>
      </tr>`).join('') || '<tr><td colspan="5" class="sub">Sincronice para ver la lista.</td></tr>'}</tbody>
    </table></div>
    <h3>Agregar usuario</h3>
    <form class="form-grid" data-form="u-crear">
      <label>Usuario <input name="usuario" required placeholder="Ej. fernando" autocapitalize="none" spellcheck="false" pattern="[a-z][a-z0-9._-]{1,29}"></label>
      <label>Nombre completo <input name="nombre" required placeholder="Ej. Fernando Pérez"></label>
      <label>Rol <select name="rol"><option value="admin">Administra y aplica</option><option value="aplica">Aplica pagos</option><option value="aprueba">Aprueba pagos</option></select></label>
      <div class="ancho"><button class="btn primario" type="submit">Crear usuario</button></div>
    </form>
  </section>`;
}

function mostrarPin(nombre, pin) {
  abrirDialogo(`
    <header class="dlg-cab"><div><h2>PIN temporal de ${esc(nombre)}</h2></div><button class="btn-cerrar" data-act="cerrar" aria-label="Cerrar">×</button></header>
    <div class="dlg-cuerpo centro-txt">
      <p class="pin-grande">${esc(pin)}</p>
      <p class="sub">Entrégueselo en privado. Al entrar con este PIN, la aplicación le pedirá crear el suyo. También queda anotado en la pestaña Usuarios de la hoja hasta que lo cambie.</p>
      <button class="btn primario" data-act="cerrar">Listo</button>
    </div>`);
}

function vistaConfig() {
  const socs = Object.entries(S.sociedades());
  const e = Sync.estado;
  const imp = S.cfg('importado');
  return `
  <div class="titulo-vista"><div><h1>Configuración</h1><p class="sub">${imp ? 'Excel cargado: ' + esc(imp) : 'Aún no se ha cargado el Excel'}</p></div></div>

  <section class="bloque">
    <h2>Google Sheets</h2>
    <p class="sub">Toda la información se guarda en la hoja de Google. Cada computadora tiene además una copia para trabajar sin internet.</p>
    <div class="acciones-fila">
      ${e.hoja ? `<a class="btn" href="${esc(e.hoja)}" target="_blank" rel="noopener">Abrir la hoja de Google</a>` : ''}
      <button class="btn" data-act="sync-ahora">Sincronizar ahora</button>
      <button class="btn" data-act="cfg-excel" ${S.hayDatos() ? '' : 'disabled'}>Exportar facturas a Excel</button>
    </div>
    ${S.esAdmin() ? `<h3>Conexión de este dispositivo</h3>
    <p class="sub">${Sync.conexion() ? 'Conectado. La dirección y la contraseña del servicio se ven con la contraseña del servicio.' : 'Sin conexión configurada.'}</p>
    <button class="btn" data-act="conexion">Ver o cambiar la conexión</button>` : ''}
    <p class="sub">${e.pendientes.length ? `${e.pendientes.length} cambios esperando conexión para enviarse.` : 'No hay cambios pendientes de enviar.'}${e.error ? ' Último error: ' + esc(e.error) : ''}</p>
  </section>

  <section class="bloque">
    <h2>Banco</h2>
    <form class="form-grid" data-form="cfg-banco">
      <label>Cédula del empleado que sube el archivo <input name="controlEncabezado" inputmode="numeric" value="${esc(String(S.cfg('controlEncabezado')).replace(/^0+/, ''))}" placeholder="Ej. 205470116"></label>
      <p class="ancho sub">Es la «Cédula Empleado» de la plantilla del BCR (hoy la de Daniel). Va en todos los archivos, de todas las sociedades. La «Cédula jurídica», la cuenta y el consecutivo de cada sociedad están más abajo.</p>
      <div class="ancho"><button class="btn primario" type="submit">Guardar</button></div>
    </form>
  </section>

  ${seccionCargarBCT()}

  <section class="bloque">
    <h2>Sociedades: datos para el archivo del BCR</h2>
    ${socs.length ? socs.map(([k, s]) => `
    <form class="form-grid sociedad-form" data-form="cfg-soc" data-v="${esc(k)}">
      <h3 class="ancho">${esc(k)}</h3>
      <label>Nombre corto <input name="corto" value="${esc(s.corto)}"></label>
      <label>Descripción en la línea de débito <input name="descripcionBanco" value="${esc(s.descripcionBanco)}" placeholder="Ej. PROVEE ${esc(String(s.corto).toUpperCase())}"></label>
      <label>IBAN colones <input name="cuentaCRC" class="mono" value="${esc(fmtIBAN(s.cuentaCRC))}" data-in="iban"><span class="ayuda" data-ayuda></span></label>
      <label>IBAN dólares <input name="cuentaUSD" class="mono" value="${esc(fmtIBAN(s.cuentaUSD))}" data-in="iban"><span class="ayuda" data-ayuda></span></label>
      <label>Cédula jurídica (como en la plantilla del BCR) <input name="cedulaBCR" inputmode="numeric" value="${esc(S.bancoSoc(k).cedula || '')}" placeholder="Ej. 6133"></label>
      <label>Último consecutivo usado <input name="ultimoConsec" inputmode="numeric" maxlength="3" value="${esc(S.bancoSoc(k).ultimo ?? '')}" placeholder="Ej. 5">
        <span class="sub">El próximo archivo usará el ${S.siguienteConsecutivo(k)}.</span></label>
      <div class="ancho"><button class="btn" type="submit">Guardar ${esc(s.corto)}</button></div>
    </form>`).join('') : '<p class="sub">Aparecerán al cargar el Excel.</p>'}
  </section>

  ${S.esAdmin() ? seccionUsuarios() + seccionPines() + seccionAnuladas() : ''}

  ${S.esAdmin() ? `<section class="bloque">
    <h2>Volver a cargar el Excel</h2>
    <p class="sub">Reemplaza en Google Sheets todas las facturas, pagos y programaciones por los del Excel. Se conservan IBAN, alias y cuentas. Úselo solo para empezar de nuevo.</p>
    <label class="btn">Elegir archivo de Excel<input type="file" accept=".xlsx,.xls" data-in="importar" hidden></label>
    <p class="nota" id="progreso-import"></p>
  </section>` : ''}`;
}

// ---------------------------------------------------------------- Diálogo

function abrirDialogo(html) {
  $dialog.innerHTML = html;
  etiquetarTablas($dialog);
  if (!$dialog.open) $dialog.showModal();
}
function cerrarDialogo() { if ($dialog.open) $dialog.close(); }
// 1.39.4: cerrar al tocar fuera del recuadro SOLO si el clic empezó y terminó fuera. Antes, al seleccionar
// el texto de una casilla arrastrando el mouse y soltarlo fuera del recuadro, la ventana se cerraba sola.
let dlgDownFuera = false;
$dialog.addEventListener('pointerdown', (e) => { dlgDownFuera = e.target === $dialog && fueraDelRecuadro(e); });
$dialog.addEventListener('click', (e) => { if (e.target === $dialog && dlgDownFuera && fueraDelRecuadro(e)) cerrarDialogo(); dlgDownFuera = false; });
function fueraDelRecuadro(e) {
  const r = $dialog.getBoundingClientRect();
  return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
}

function avisar(msg, tipo = 'ok') {
  const t = document.createElement('div');
  t.className = 'toast ' + tipo;
  t.setAttribute('role', 'status');
  t.textContent = msg;
  document.body.appendChild(t);
  setTimeout(() => t.remove(), tipo === 'error' ? 6000 : 3500);
}

// ---------------------------------------------------------------- Eventos

/** Copia el título de cada columna a sus celdas: en el celular cada fila se ve como tarjeta. */
function etiquetarTablas(raiz = document) {
  raiz.querySelectorAll('table.tabla').forEach((t) => {
    const titulos = [...t.querySelectorAll('thead th')].map((th) => th.textContent.trim());
    t.querySelectorAll('tbody tr').forEach((tr) => {
      let col = 0;
      [...tr.children].forEach((td) => {
        if (!td.hasAttribute('data-label')) td.setAttribute('data-label', titulos[col] || '');
        col += Number(td.getAttribute('colspan') || 1);
      });
    });
  });
}

function despuesDeRender(ruta) {
  etiquetarTablas($app);
  if (ruta === 'programar') actualizarBarra();
  if (ruta === 'aplicar') $app.querySelectorAll('[data-in="ap-sel-prov"]').forEach((x) => { x.indeterminate = x.hasAttribute('data-parcial'); });
  if (ruta === 'reportes') ajustarCifras();
  if (ruta === 'recibidas') cargarRecibidas();
  if (ruta === 'reportes') { const f = document.querySelector('[data-in="r-provfiltro"]'); if (f?.value) f.dispatchEvent(new Event('input', { bubbles: true })); }
  if (ruta === 'config') document.querySelectorAll('[data-in="iban"]').forEach(validarCampoIBAN);
}

/** 1.29.1: si nadie usa la aplicación durante 1 hora, se sale sola (pide el PIN al volver). */
const MINUTOS_INACTIVIDAD = 60;
let ultimaActividad = Date.now(), saliendoSolo = false;
const marcarActividad = () => { ultimaActividad = Date.now(); };
['pointerdown', 'keydown', 'wheel', 'touchstart', 'input'].forEach((t) => document.addEventListener(t, marcarActividad, { passive: true, capture: true }));
async function revisarInactividad() {
  if (saliendoSolo || !S.usuarioActual() || Date.now() - ultimaActividad < MINUTOS_INACTIVIDAD * 60000) return;
  saliendoSolo = true;
  try { await acciones['salir-usuario']('inactividad'); } finally { saliendoSolo = false; marcarActividad(); }
}
setInterval(revisarInactividad, 60000);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') revisarInactividad(); });

/**
 * 1.28.0: arrastrar archivos desde una carpeta y soltarlos sobre cualquier botón de adjuntar/subir.
 * Sigue funcionando igual tocando el botón para buscarlos. Lo que se suelta fuera de un botón no hace nada
 * (antes el navegador abría el archivo y se salía de la aplicación).
 */
const llevaArchivos = (e) => [...(e.dataTransfer?.types || [])].includes('Files');
const destinoArchivo = (el) => {
  const lbl = el?.closest?.('label');
  const inp = lbl?.querySelector('input[type=file]');
  return inp && !inp.disabled ? { lbl, inp } : null;
};
function aceptaArchivo(inp, f) {
  const acc = (inp.accept || '').split(',').map((x) => x.trim().toLowerCase()).filter(Boolean);
  if (!acc.length) return true;
  const nom = f.name.toLowerCase(), tipo = (f.type || '').toLowerCase();
  return acc.some((a) => (a.startsWith('.') ? nom.endsWith(a) : a.endsWith('/*') ? tipo.startsWith(a.slice(0, -1)) : tipo === a));
}
let arrastres = 0;
const limpiarArrastre = () => { arrastres = 0; document.body.classList.remove('arrastrando'); document.querySelectorAll('.soltar-aqui').forEach((x) => x.classList.remove('soltar-aqui')); };
document.addEventListener('dragenter', (e) => { if (!llevaArchivos(e)) return; arrastres++; document.body.classList.add('arrastrando'); });
document.addEventListener('dragleave', (e) => { if (!llevaArchivos(e)) return; if (--arrastres <= 0) limpiarArrastre(); });
document.addEventListener('dragover', (e) => {
  if (!llevaArchivos(e)) return;
  e.preventDefault();
  const d = destinoArchivo(e.target);
  e.dataTransfer.dropEffect = d ? 'copy' : 'none';
  document.querySelectorAll('.soltar-aqui').forEach((x) => { if (x !== d?.lbl) x.classList.remove('soltar-aqui'); });
  d?.lbl.classList.add('soltar-aqui');
});
document.addEventListener('drop', (e) => {
  if (!llevaArchivos(e)) return;
  e.preventDefault();
  const d = destinoArchivo(e.target);
  limpiarArrastre();
  if (!d) { avisar('Suelte el archivo encima del botón para adjuntar o subir', 'error'); return; }
  const todos = [...e.dataTransfer.files];
  const ok = todos.filter((f) => aceptaArchivo(d.inp, f));
  if (!ok.length) { avisar(`Ese archivo no corresponde aquí (${esc(d.inp.accept.replace(/application\/|text\/|image\//g, '').replace(/,/g, ', '))})`, 'error'); return; }
  if (ok.length < todos.length) avisar(`Se ignoraron ${todos.length - ok.length} ${todos.length - ok.length === 1 ? 'archivo que no corresponde' : 'archivos que no corresponden'}`, 'error');
  const dt = new DataTransfer();
  (d.inp.multiple ? ok : ok.slice(0, 1)).forEach((f) => dt.items.add(f));
  try { d.inp.files = dt.files; } catch { avisar('Este navegador no permite soltar archivos aquí: toque el botón para buscarlo', 'error'); return; }
  d.inp.dispatchEvent(new Event('change', { bubbles: true }));
});
document.addEventListener('dragend', limpiarArrastre);

/**
 * Elegir archivos sin perderlos: mientras la ventana de Windows está abierta, una sincronización puede
 * redibujar la pantalla y cambiar el <input type=file> por otro; el archivo elegido quedaba en el viejo y
 * no pasaba nada (había que subirlo dos veces). Se abre un campo aparte, fuera de la pantalla que se redibuja.
 */
const ARCHIVO_APARTE = new Set(['rc-subir', 'rc-gti', 'ap-pdf', 'ap-gen', 'imp-archivo', 'importar', 'rc-pdf', 'fact-pdf', 'mov-pdf', 'bct-cargar']);
document.addEventListener('click', (e) => {
  const lbl = e.target.closest?.('label');
  const orig = lbl?.querySelector('input[type=file]');
  if (!orig || !ARCHIVO_APARTE.has(orig.dataset.in) || e.target === orig) return;
  e.preventDefault();
  document.querySelectorAll('input.archivo-aparte').forEach((x) => x.remove());
  const inp = document.createElement('input');
  inp.type = 'file'; inp.hidden = true; inp.className = 'archivo-aparte';
  if (orig.accept) inp.accept = orig.accept;
  inp.multiple = orig.multiple;
  Object.assign(inp.dataset, orig.dataset);
  inp.addEventListener('change', () => setTimeout(() => inp.remove(), 0));
  document.body.append(inp);
  inp.click();
}, true);

document.addEventListener('click', (e) => {
  if (ui.provDrop && !e.target.closest('.rep-prov-drop')) { ui.provDrop = null; render(); }
  const el = e.target.closest('[data-act]');
  if (!el) return;
  const act = el.dataset.act, v = el.dataset.v;
  if (el.tagName === 'A' || el.tagName === 'TR') e.preventDefault();
  acciones[act]?.(v, el, e);
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && e.target.matches('tr[data-act]')) acciones[e.target.dataset.act]?.(e.target.dataset.v);
  // «Buscar» en el teclado del celular: muestra los resultados ya y cierra el teclado
  if (e.key === 'Enter' && e.target.matches('[data-in="r-provfiltro"]')) {
    e.preventDefault();
    const vis = [...document.querySelectorAll('.rep-prov-lista li[data-nombre]:not([hidden]) button')];
    if (vis.length === 1) vis[0].click();
    return;
  }
  if (e.key === 'Escape' && ui.provDrop) { ui.provDrop = null; render(); return; }
  if (e.key === 'Enter' && e.target.matches('input[type="search"]')) { e.preventDefault(); clearTimeout(tBusqueda); render(); e.target.blur(); }
});

const acciones = {
  'sync-ahora': () => Sync.sincronizar(),
  'p-revisar': (v) => {
    const f = S.factura(v);
    if (f.revision) resultado(S.actualizarFactura(v, { revision: false }), 'Se quitó la revisión');
    else dialogoPedirRevision(v);
  },
  revisado: (v) => {
    const f = S.factura(v);
    resultado(S.actualizarFactura(v, { revision: false }), S.programacionDe(f) ? 'Revisada: ya está lista para pagar en «Por aplicar»' : 'Revisada');
  },
  'rev-devolver': (v) => dialogoDevolverRevision(v),
  'c-soc': (v) => { ui.canc.soc = v; ui.canc.limite = 100; render(); },
  'c-mas': () => { ui.canc.limite += 300; render(); },
  actualizar: () => actualizarApp(),
  'u-pin': (v) => {
    if (!confirm(`¿Generar un PIN temporal nuevo para ${v}? Su PIN actual dejará de funcionar cuando entre con el nuevo.`)) return;
    Sync.adminUsuarios({ op: 'pin', usuario: v }).then((r) => mostrarPin(v, r.pin)).catch((e) => avisar(e.message, 'error'));
  },
  'u-activo': (v, el) => {
    const activar = el.dataset.activo === '1';
    if (!confirm(activar ? `¿Activar a ${v}?` : `¿Desactivar a ${v}? No podrá entrar hasta que se active de nuevo.`)) return;
    Sync.adminUsuarios({ op: 'activo', usuario: v, activo: activar }).then(() => avisar(activar ? 'Usuario activado' : 'Usuario desactivado')).catch((e) => avisar(e.message, 'error'));
  },
  conexion: () => dialogoConexion(),
  elegir: (v) => {
    if (!v) { ui.login = ''; Object.assign(PINUI, { usuario: '', valor: '', error: false }); render(); return; }
    if (PINES[v]) {
      Object.assign(PINUI, { usuario: v, valor: '', error: false });
      render();
      setTimeout(() => { document.querySelector('.pin-real')?.focus({ preventScroll: true }); if (matchMedia('(max-width: 760px)').matches) scrollTo(0, 0); else document.querySelector('.panel-pin')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }, 0);
      return;
    }
    if (!Sync.conexion()) { ui.login = v; render(); return; }
    entrarComo(v);
  },
  'pin-tecla': (v) => {
    if (v === 'borrar') ponerPin('');
    else if (v === 'atras') ponerPin(PINUI.valor.slice(0, -1));
    else ponerPin(PINUI.valor + v);
  },
  'cambiar-usuario': () => acciones['salir-usuario'](),
  'salir-usuario': async (v, el) => {
    if (el) { el.disabled = true; el.textContent = 'Saliendo…'; }
    cerrarDialogo();
    // Antes de salir se envía a Google lo que esté pendiente (si hay internet).
    if (navigator.onLine && Sync.pendientesPropios()) { try { await Sync.sincronizar(); } catch { /* se envía después */ } }
    const quedan = Sync.pendientesPropios(), porInactividad = v === 'inactividad';
    Sync.cambiarUsuario();
    Object.assign(PINUI, { usuario: '', valor: '', error: false });
    ui.login = '';
    ui.avisoSalida = quedan
      ? { ok: false, texto: `Salió de la aplicación. ${quedan} ${quedan === 1 ? 'cambio se enviará' : 'cambios se enviarán'} a Google cuando haya internet (no se pierden). Ya puede cerrar la ventana.` }
      : { ok: true, texto: 'Salió de la aplicación. Ya puede cerrar la ventana.', sub: 'Los cambios ya están en Google.' };
    if (porInactividad) { ui.avisoSalida.texto = 'Se cerró la sesión porque pasó 1 hora sin usar la aplicación. Toque su nombre y escriba su PIN para volver a entrar.'; ui.avisoSalida.sub = quedan ? 'Los cambios pendientes se enviarán solos.' : 'Los cambios ya están en Google.'; }
    location.hash = '';
    render();
    clearTimeout(ui.tAvisoSalida);
    if (!porInactividad) ui.tAvisoSalida = setTimeout(() => { ui.avisoSalida = null; if (!S.usuarioActual()) render(); }, 60000);
  },
  cuenta: () => acciones['cambiar-usuario'](),
  salir: async () => {
    const n = Sync.estado.pendientes.length;
    if (!confirm(n ? `Hay ${n} cambios que aún no llegan a Google Sheets y se perderán. ¿Cerrar sesión de todos modos?` : '¿Cerrar sesión en esta computadora?')) return;
    cerrarDialogo();
    await Sync.cerrarSesion();
    location.hash = '';
  },
  cerrar: cerrarDialogo,

  'p-soc': (v) => { ui.prog.soc = v; render(); },
  'p-mon': (v) => { ui.prog.mon = v; render(); },
  'p-tramo': (v) => { ui.prog.tramo = v; render(); },
  'f-tramo': (v) => { ui.fact.tramo = v; ui.fact.limite = 150; render(); },
  'nada': () => {},
  'f-sel-quitar': () => { ui.fact.sel.clear(); render(); },
  'f-anular': (v) => dialogoAnular(v),
  'f-restaurar': (v) => {
    const f = S.datos().anuladas?.[v];
    if (!f || !confirm(`¿Restaurar la factura ${f.documento} de ${S.proveedor(f.codigo).nombre}? Vuelve a contar en saldos y reportes.`)) return;
    if (resultado(S.restaurarFactura(v), 'Factura restaurada')) render();
  },
  'f-pagar-varias': () => dialogoPagarVarias(),
  'p-todas': (v) => { for (const id of v.split(',')) { const f = S.factura(id); if (!S.programacionDe(f) && !ui.prog.sel.has(id)) ui.prog.sel.set(id, fmtNum(S.saldo(f))); } render(); },
  'p-quitar': (v) => { if (confirm('¿Quitar este pago de lo programado?')) resultado(S.quitarProgramacion(v, 'Quitado por Norman'), 'Pago quitado'); },
  'p-enviar': () => {
    const items = [...ui.prog.sel].map(([facturaId, txt]) => ({ facturaId, monto: parseMonto(txt) }));
    const r = S.programarPagos(items, ui.prog.fecha);
    if (r.error) { avisar(r.error, 'error'); return; }
    ui.prog.sel.clear();
    render();
    avisar(`${items.length} ${items.length === 1 ? 'pago programado' : 'pagos programados'} para el ${fmtFecha(ui.prog.fecha)}` + (r.avisos.length ? ' · ' + r.avisos.join(' · ') : ''));
  },

  'a-devolver': (v) => { if (confirm('¿Devolver esta factura a Norman? Saldrá de este lote.')) resultado(S.quitarProgramacion(v, 'Devuelto'), 'Devuelta a Norman'); },
  'a-forma': (v) => { const i = v.lastIndexOf('|'); ui.forma[decodeURIComponent(v.slice(0, i))] = v.slice(i + 1); render(); },
  'a-banco': (v) => { const i = v.lastIndexOf('|'); ui.bancoLote = { ...(ui.bancoLote || {}), [decodeURIComponent(v.slice(0, i))]: v.slice(i + 1) }; render(); },
  'a-txt': (v) => {
    const l = loteDe(v);
    if (!l) return;
    const { banco } = partesLote(l);
    const sub = { ...l, fecha: fechaTxt(l), lineas: banco, total: round2(banco.reduce((t, x) => t + x.total, 0)) };
    if (bancoDe(l) === 'BCT') {
      const prob = problemasBCT(sub);
      if (prob.length) { avisar(prob.join(' '), 'error'); return; }
      try {
        descargarBCT(sub);
        if (resultado(S.enviarLineas(banco, { fecha: sub.fecha, banco: 'BCT' }), 'Archivo para el BCT descargado · quedó «Enviado al banco · esperando comprobante»')) render();
      } catch (err) { avisar(err.message, 'error'); }
      return;
    }
    try {
      const prob = S.problemasLote(sub);
      if (prob.length) { avisar(prob.join(' '), 'error'); return; }
      const n = leerConsecutivo(document.getElementById('consec-' + v));
      if (!n) return;
      descargarTxt(sub, n);
      const r = S.enviarLineas(banco, { fecha: sub.fecha, consecutivo: n });
      if (resultado(r, `Archivo descargado con fecha ${fmtFecha(sub.fecha)} (consecutivo ${c3(n)}) · quedó «Enviado al banco · esperando comprobante»`)) render();
    } catch (err) { avisar(err.message, 'error'); }
  },
  'a-txt-otra': (v, el) => {
    const l = loteDe(v);
    if (!l) return;
    const { enviadas } = partesLote(l, el.dataset.g), e0 = enviadas[0]?.e;
    if (!enviadas.length) return;
    if (!confirm(`Este archivo ya lo generó ${e0?.por || 'alguien'} (${fechaHora(Date.parse(e0?.fecha))}).\n\nSi ya se subió al banco, subirlo otra vez PAGARÍA DOS VECES.\n\n¿Descargarlo de nuevo de todos modos?`)) return;
    try {
      if (e0?.banco === 'BCT') descargarBCT({ ...l, lineas: enviadas.map((x) => x.ln) });
      else descargarTxt({ ...l, lineas: enviadas.map((x) => x.ln) }, e0?.consecutivo || S.siguienteConsecutivo(l.sociedad));
    } catch (err) { avisar(err.message, 'error'); }
  },
  'a-txt-rechazo': (v, el) => {
    const l = loteDe(v);
    if (!l) return;
    const { enviadas } = partesLote(l, el.dataset.g), e0 = enviadas[0]?.e;
    if (!enviadas.length) return;
    const n = S.siguienteConsecutivo(l.sociedad);
    if (!confirm(`Se generará el mismo archivo con el consecutivo ${c3(n)}${e0?.consecutivo ? ` (en lugar del ${c3(e0.consecutivo)})` : ''}.\n\nÚselo solo si el banco rechazó el archivo por consecutivo repetido. ¿Continuar?`)) return;
    try {
      const lineas = enviadas.map((x) => x.ln), fecha = fechaTxt(l);
      descargarTxt({ ...l, fecha, lineas }, n);
      if (resultado(S.enviarLineas(lineas, { fecha, consecutivo: n }), `Archivo descargado con el consecutivo ${c3(n)}`)) render();
    } catch (err) { avisar(err.message, 'error'); }
  },
  'a-volver': (v, el) => {
    const l = loteDe(v);
    if (!l) return;
    const { enviadas } = partesLote(l, el.dataset.g);
    if (!confirm('¿Volver a pendiente? Úselo solo si el banco rechazó el archivo o no se llegó a subir. Después podrá generar el archivo otra vez.')) return;
    if (resultado(S.volverPendiente(enviadas.flatMap(({ ln }) => ln.items.map(({ p }) => p.id))), 'Volvió a pendiente')) render();
  },
  'a-ver-txt': (v) => {
    const l = loteDe(v);
    try {
      const { banco } = partesLote(l);
      if (bancoDe(l) === 'BCT') {
        abrirDialogo(`<header class="dlg-cab"><h2>Contenido del archivo BCT</h2><button class="btn-cerrar" data-act="cerrar" aria-label="Cerrar">×</button></header>
          <div class="dlg-cuerpo"><pre class="txt">${esc(BCT.archivoBCT(lineasBCT({ ...l, lineas: banco })).texto)}</pre></div>`);
        return;
      }
      const txt = textoArchivo({ ...l, fecha: fechaTxt(l), lineas: banco }, Number(document.getElementById('consec-' + v)?.value) || S.siguienteConsecutivo(l.sociedad));
      abrirDialogo(`<header class="dlg-cab"><h2>Contenido del archivo</h2><button class="btn-cerrar" data-act="cerrar" aria-label="Cerrar">×</button></header>
        <div class="dlg-cuerpo"><pre class="txt">${esc(txt.replace(/ +\r\n/g, '\r\n'))}</pre><p class="sub">Los espacios al final de cada línea no se muestran; el archivo descargado sí los lleva (214 caracteres por línea).</p></div>`);
    } catch (err) { avisar(err.message, 'error'); }
  },
  'a-aplicar': (v, el) => {
    const l = loteDe(v), g = el.dataset.g;
    if (!l) return;
    const { enviadas } = partesLote(l, g);
    const lineas = enviadas.map((x) => x.ln);
    const sub = { ...l, lineas, total: round2(lineas.reduce((t, x) => t + x.total, 0)) };
    const comp = document.getElementById(`comp-${v}-${g}`).value.trim();
    const fecha = document.getElementById(`fecha-${v}-${g}`).value;
    if (!comp) { avisar('Escriba el comprobante general del débito', 'error'); return; }
    if (!confirm(`¿Aplicar el pago de ${money(sub.total, l.moneda)} (${lineas.length} ${lineas.length === 1 ? 'proveedor' : 'proveedores'}) con el comprobante ${comp}?`)) return;
    const r = S.aplicarLote(sub, { comprobante: comp, fecha });
    if (!resultado(r, 'Pago aplicado')) return;
    ui.apAbierto[r.loteId] = true;
    render();
    adjuntarDespues('gen|' + l.clave + '|' + g, `Debito ${comp}`, (a) => S.guardarAdjLote(r.loteId, a));
  },
  'a-aplicar-manual': (v) => {
    const k = decodeURIComponent(v), i = k.lastIndexOf('|');
    const l = S.lotesPendientes().find((x) => x.clave === k.slice(0, i)), codigo = k.slice(i + 1);
    if (!l) return;
    const ln = partesLote(l).pendientes.find((x) => x.codigo === codigo);
    if (!ln) return;
    const comp = document.getElementById('mc-' + v)?.value.trim();
    if (!comp) { avisar('Escriba el N° de comprobante del pago manual', 'error'); return; }
    const fecha = leerFechaComp(document.getElementById('mf-' + v)?.value);
    if (!fecha) { document.getElementById('mf-' + v)?.focus(); return; }
    if (!confirm(`¿Aplicar el pago manual a ${ln.prov.nombre} por ${money(ln.total, l.moneda)} con el comprobante ${comp} del ${fmtFecha(fecha)}?`)) return;
    const r = S.aplicarLote({ ...l, lineas: [ln], total: ln.total }, { comprobante: comp, fecha });
    if (!resultado(r, 'Pago manual aplicado')) return;
    delete ui.forma[k];
    render();
    adjuntarDespues('man|' + k, `${limpioArchivo(ln.prov.nombre).slice(0, 40)} ${comp}`, (a) => S.guardarDocLinea(r.loteId, codigo, { archivo: a }));
  },
  'av-soc': (v) => { ui.apVer.soc = v; render(); },
  'av-mon': (v) => { ui.apVer.mon = v; render(); },
  'ap-sel-quitar': () => { ui.apSel.clear(); render(); },
  'ap-sel-txt': () => dialogoMarcados(),
  'am-ver': () => {
    const r = leerMarcados(), $t = document.getElementById('am-txt');
    if (!r || r.l.error) return;
    if (!$t.hidden) { $t.hidden = true; return; }
    try {
      $t.textContent = r.bct ? BCT.archivoBCT(lineasBCT(r.l)).texto : textoArchivo(r.l, Number(r.form.consecutivo.value) || S.siguienteConsecutivo(r.l.sociedad)).replace(/ +\r\n/g, '\r\n');
      $t.hidden = false; $t.scrollIntoView({ block: 'nearest' });
    } catch (err) { avisar(err.message, 'error'); }
  },
  'ap-toggle': (v) => { ui.apAbierto[v] = !ui.apAbierto[v]; render(); },
  'ap-aviso': async (v) => {
    const i = v.indexOf('|'), loteId = v.slice(0, i), codigo = v.slice(i + 1);
    abrirDialogo(`<header class="dlg-cab"><h2>Aviso de pago</h2><button class="btn-cerrar" data-act="cerrar" aria-label="Cerrar">×</button></header>
      <div class="dlg-cuerpo"><p class="vacio">Preparando el aviso de pago…</p></div>`);
    try { mostrarArchivo(await avisoPago(loteId, codigo), 'Aviso de pago', 'Revíselo y compártalo con el proveedor.'); }
    catch (err) { cerrarDialogo(); avisar('No se pudo crear el aviso: ' + err.message, 'error'); }
  },
  'ver-arch': (v) => verComprobante(v),
  'arch-compartir': async () => {
    const a = ui.archivoAbierto;
    if (!a) return;
    try { await navigator.share({ files: [a], title: a.name.replace(/\.[a-z]+$/i, '') }); }
    catch (err) { if (err.name !== 'AbortError') { descargar(a.name, a); avisar('No se pudo compartir; se descargó el archivo'); } }
  },
  'arch-descargar': () => { if (ui.archivoAbierto) descargar(ui.archivoAbierto.name, ui.archivoAbierto); },
  'iban-rapido': (v, el) => dialogoIbanRapido(v, el.dataset.mon, el.dataset.docs),
  'ir-falta-iban': () => { ui.prov.filtro = 'sin-iban'; ui.prov.q = ''; location.hash = '#/proveedores'; },
  'ir-prov': (v) => { location.hash = '#/proveedores'; setTimeout(() => dialogoProveedor(v), 0); },

  'f-soc': (v) => { ui.fact.soc = v; ui.fact.limite = 150; render(); },
  'f-mas': () => { ui.fact.limite += 300; render(); },
  'f-abrir': (v) => dialogoFactura(v),
  'r-mon': (v) => { ui.rep.mon = v; render(); },
  'r-prov-abrir': (k) => {
    ui.provDrop = ui.provDrop === k ? null : k; render();
    if (ui.provDrop) setTimeout(() => document.querySelector('[data-in="r-provfiltro"]')?.focus(), 0);
  },
  'r-prov-set': (v, el) => {
    const k = el.dataset.k;
    ({ ec: ui.ec, p: ui.prog, f: ui.fact }[k] || ui.rep).prov = v;
    if (k === 'f') ui.fact.limite = 150;
    ui.provDrop = null; render();
  },
  'r-limpiar': () => { Object.assign(ui.rep, { soc: '', prov: '', desde: '', hasta: '' }); ui.provDrop = null; render(); },
  'r-preset': (v) => { const [d, h] = v.split('|'); ui.rep.desde = d; ui.rep.hasta = h; render(); },
  'r-tipo': (v) => { ui.rep.tipo = v; ui.provDrop = null; render(); },
  'ec-mon': (v) => { ui.ec.mon = v; render(); },
  'ec-alcance': (v) => { ui.ec.alcance = v; render(); },
  'ec-limpiar': () => { Object.assign(ui.ec, { prov: '', soc: '', desde: '', hasta: '', alcance: 'saldo' }); ui.provDrop = null; render(); },
  'ec-excel': () => { try { excelEstado(); } catch (err) { avisar('No se pudo crear el Excel: ' + err.message, 'error'); } },
  'ec-pdf': () => { try { const f = pdfEstado(); descargar(f.name, f); } catch (err) { avisar('No se pudo crear el PDF: ' + err.message, 'error'); } },
  'ec-compartir': () => compartirArchivo(pdfEstado),
  'r-excel-lista': () => { try { excelListaReporte(); } catch (err) { avisar('No se pudo crear el Excel: ' + err.message, 'error'); } },
  'r-imprimir': (v) => {
    const antes = document.title;
    document.title = v === 'ec' ? nombreArchivoEstado() : v === 'rs' ? nombreArchivoResumen() : nombreArchivoReporte(); // nombre sugerido al guardar como PDF
    window.print();
    setTimeout(() => { document.title = antes; }, 1000);
  },
  'r-pdf': () => { try { const f = pdfReporte(); descargar(f.name, f); } catch (err) { avisar('No se pudo crear el PDF: ' + err.message, 'error'); } },
  'r-compartir': () => compartirArchivo(pdfReporte),
  'rs-pdf': () => { try { const f = pdfResumen(); descargar(f.name, f); } catch (err) { avisar('No se pudo crear el PDF: ' + err.message, 'error'); } },
  'rs-compartir': () => compartirArchivo(pdfResumen),
  'rs-excel': () => { try { excelResumen(); } catch (err) { avisar('No se pudo crear el Excel: ' + err.message, 'error'); } },
  'r-excel': () => { try { excelReporte(); } catch (err) { avisar('No se pudo crear el Excel: ' + err.message, 'error'); } },
  'pn-abrir': (v) => dialogoPagoNorman(v),
  'f-nueva': () => dialogoNuevaFactura(),
  'imp-confirmar': () => confirmarImportacion(),
  'ir-sociedad': (v) => { ui.fact.soc = v; ui.fact.est = 'saldo'; ui.fact.limite = 150; location.hash = '#/facturas'; },

  'pv-filtro': (v) => { ui.prov.filtro = v; render(); },
  'pv-abrir': (v) => dialogoProveedor(v),
  'pv-nuevo': () => dialogoProveedor(null),
  'tot-prog': () => { ui.totProgAbierto = !ui.totProgAbierto; render(); },
  'ap-filtro': (v) => { ui.apFiltro = v; ui.apLimite = 15; render(); },
  'ap-mas': () => { ui.apLimite = (ui.apLimite || 15) + 15; render(); },
  'ap-conta': (v) => { const r = S.marcarConta(v); if (r?.error) avisar(r.error, 'error'); else { avisar('Marcado como registrado en el sistema contable'); render(); } },
  'ap-conta-no': (v) => { const r = S.desmarcarConta(v); if (r?.error) avisar(r.error, 'error'); else render(); },
  'rc-tab': (v) => { REC.tab = v; REC.sel.clear(); render(); },
  'rc-pasadas': (v) => { REC.pasadas = v; if (v !== 'fecha') REC.pasadasFecha = ''; REC.sel.clear(); render(); },
  'rc-bloque-marcar': (v) => marcarBloque(v),
  'rc-bloque-csv': (v) => {
    const claves = new Set(REC.bloques.get(String(v)) || []);
    const filas = REC.filas.filter((r) => claves.has(r.clave));
    if (filas.length) dialogoArchivosContables(filas, 'Archivo contable del bloque');
  },
  'rc-actualizar': () => cargarRecibidas(true),
  'rc-credito': (v) => dialogoCreditoRecibida(v),
  'rc-descartar': async (v) => { try { await cambiarRecibidas([v], { estado: 'descartada' }); avisar('Descartada: quedó en «Descartadas»'); } catch (e) { avisar(e.message, 'error'); } },
  'rc-descartar-sel': async () => {
    const c = [...REC.sel];
    if (!c.length || !confirm(`¿Descartar ${c.length} ${c.length === 1 ? 'factura' : 'facturas'}? Quedan en «Descartadas» y se pueden recuperar.`)) return;
    try { await cambiarRecibidas(c, { estado: 'descartada' }); } catch (e) { avisar(e.message, 'error'); }
  },
  'rc-recuperar': async (v) => { try { await cambiarRecibidas([v], { estado: 'nueva' }); avisar('Recuperada'); } catch (e) { avisar(e.message, 'error'); } },
  'rc-pasar': () => pasarRecibidas(),
  'rc-nc': (v) => aplicarNCRecibida(v),
  'rc-csv': () => {
    const filas = REC.filas.filter((r) => REC.sel.has(r.clave));
    if (filas.length) dialogoArchivosContables(filas, 'Archivo para el sistema contable');
  },
  'rc-bajar': (v) => bajarArchivoContable(Number(v)),
  'carpeta-guardar': () => guardarEnCarpeta(),
  'carpeta-permiso': async () => {
    try {
      const p = await Carpeta.permiso(true);
      ui.carpetaPermiso = p;
      avisar(p === 'granted' ? 'Permiso dado: los archivos se guardarán solos en su carpeta' : 'Chrome no dio el permiso (' + p + ')', p === 'granted' ? 'ok' : 'error');
      render();
    } catch (err) { avisar('No se pudo pedir el permiso: ' + (err?.name || '') + ' ' + (err?.message || err), 'error'); }
  },
  'carpeta-elegir': async () => {
    try {
      const c = await Carpeta.elegir();
      ui.carpetaInfo = c;
      avisar(`Carpeta elegida: ${c.handle.name}`);
      if (document.getElementById('rc-carpeta')) await guardarEnCarpeta(); else { render(); probarPermisoCarpeta(); }
    } catch (err) {
      // 1.39.1: mostrar siempre qué respondió Chrome (antes «AbortError» no mostraba nada).
      console.warn('[carpeta]', err);
      avisar(err?.name === 'AbortError'
        ? 'Chrome no entregó la carpeta (se canceló o Chrome no permite esa carpeta). Pruebe con una carpeta nueva creada por usted, por ejemplo en el Escritorio. Detalle: ' + (err.message || err.name)
        : 'No se pudo elegir la carpeta: ' + (err?.name || '') + ' ' + (err?.message || err), 'error');
    }
  },
  'carpeta-quitar': async () => { await Carpeta.quitar(); ui.carpetaInfo = null; avisar('Ya no se guardan en una carpeta: se descargan como antes'); render(); },
  'rc-bajar-todos': () => REC.archivos.forEach((a, i) => setTimeout(() => bajarArchivoContable(i), i * 400)),
  'fecha-borrar': (v) => ponerFiltroFecha(v, ''),
  'fecha-cal': (v, el) => {
    const n = el.parentElement.querySelector('.cf-nativo');
    try { n.showPicker(); } catch { n.focus(); n.click(); }
  },
  'pv-unificar': () => {
    const pend = unificacionPendiente();
    if (!pend.length || !confirm(`¿Unificar ${pend.length} ${pend.length === 1 ? 'proveedor' : 'proveedores'}?\n\n${pend.map((x) => `${S.proveedor(x.a).nombre}: queda ${x.a} (se unen ${x.de.join(', ')})`).join('\n')}`)) return;
    let n = 0;
    for (const x of pend) { const r = S.unirProveedores(x.a, x.de); if (r.error) { avisar(`${S.proveedor(x.a).nombre}: ${r.error}`, 'error'); break; } n++; }
    if (n) avisar(`Listo: ${n} ${n === 1 ? 'proveedor unificado' : 'proveedores unificados'}`);
    render();
  },
  'pv-unir': (v, el) => {
    const de = el.dataset.de.split(',');
    if (!confirm(`¿Pasar las facturas de ${de.length === 1 ? 'el código' : 'los códigos'} ${de.join(', ')} al código ${v}?\n\n${de.length === 1 ? 'Ese código deja' : 'Esos códigos dejan'} de aparecer en Proveedores. No se borra ninguna factura.`)) return;
    const r = S.unirProveedores(v, de);
    if (r.error) { avisar(r.error, 'error'); return; }
    avisar(`Listo: todo quedó en el código ${v}`); dialogoProveedor(v); render();
  },

  'cfg-excel': () => exportarExcel(),
};

let tBusqueda;
/** Puntos de miles mientras se escribe, sin mover el cursor. Un "." tecleado se toma como coma de céntimos. */
function formatearCampoMonto(el, e) {
  let v = el.value, pos = el.selectionStart ?? v.length;
  if (e.data === '.' && pos > 0 && v[pos - 1] === '.') v = v.slice(0, pos - 1) + ',' + v.slice(pos);
  const antes = v.slice(0, pos).replace(/[^\d,]/g, '').length; // dígitos y coma antes del cursor
  const nuevo = formatearMontoEscrito(v);
  if (nuevo === el.value) return;
  el.value = nuevo;
  let i = 0, cuenta = 0;
  while (i < nuevo.length && cuenta < antes) { if (/[\d,]/.test(nuevo[i])) cuenta++; i++; }
  try { el.setSelectionRange(i, i); } catch { /* sin cursor */ }
}

// Al tocar un monto se selecciona todo (para escribir encima); al salir se completan los céntimos.
document.addEventListener('focusin', (e) => {
  const el = e.target;
  if (!el.matches?.('[data-monto]')) return;
  try { el.select(); } catch { /* */ }
  el.dataset.seleccionar = '1'; // el clic que dio el foco no debe quitar la selección
});
document.addEventListener('mouseup', (e) => {
  const el = e.target;
  if (el.matches?.('[data-monto]') && el.dataset.seleccionar) { e.preventDefault(); delete el.dataset.seleccionar; try { el.select(); } catch { /* */ } }
});
document.addEventListener('touchend', (e) => {
  const el = e.target;
  if (el.matches?.('[data-monto]') && el.dataset.seleccionar) { delete el.dataset.seleccionar; setTimeout(() => { try { el.setSelectionRange(0, el.value.length); } catch { /* */ } }, 0); }
});
document.addEventListener('focusout', (e) => {
  const el = e.target;
  if (!el.matches?.('[data-monto]') || !el.value.trim()) return;
  const n = parseMonto(el.value);
  if (!(n >= 0)) return;
  const v = fmtNum(n);
  if (v !== el.value) { el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); }
});

document.addEventListener('input', (e) => {
  const el = e.target, k = el.dataset.in;
  if (el.matches?.('[data-monto]')) formatearCampoMonto(el, e);
  if (!k) return;
  if (k === 'am') { pintarMarcados(); return; }
  if (k === 'am-desc') { el.dataset.auto = el.value.trim() ? '' : '1'; return; }
  if (k === 'p-monto') { ui.prog.sel.set(el.dataset.v, el.value); actualizarBarra(); return; }
  if (k === 'iban') { validarCampoIBAN(el); return; }
  if (k === 'r-provfiltro') {
    const t = el.value.trim().toLowerCase();
    let n = 0;
    document.querySelectorAll('.rep-prov-lista li[data-nombre]').forEach((li) => { const ok = !t || li.dataset.nombre.includes(t); li.hidden = !ok; if (ok) n++; });
    const nada = document.querySelector('.rep-prov-nada'); if (nada) nada.hidden = n > 0;
    return;
  }
  if (k === 'fm-monto') { actualizarRestoMov(); return; }
  if (k === 'pin') { ponerPin(el.value); return; }
  if (k === 'pv-cod' || k === 'rc-cod') { const sp = el.parentElement.querySelector('.cod-estado'); if (sp) sp.innerHTML = estadoCodigo(el.value).html; return; }
  if (k === 'pv-nom') {
    const box = el.form?.querySelector('.pv-parecido');
    if (!box) return;
    const par = el.value.trim().length >= 6 ? proveedoresParecidos(el.value) : [];
    box.hidden = !par.length;
    box.innerHTML = par.length ? `<div class="aviso">⚠ <b>Parecido a ${par.length === 1 ? 'un proveedor que ya existe' : 'proveedores que ya existen'}:</b> ${par.map((x) => `<button type="button" class="btn chico" data-act="pv-abrir" data-v="${esc(x.codigo)}">Abrir el ${esc(x.codigo)} · ${esc(x.nombre)}</button>`).join(' ')} <span class="sub">¿Es el mismo? Si es otro, siga y guarde.</span></div>` : '';
    return;
  }
  if (k === 'fecha-comp') {
    const borrando = e.inputType?.startsWith('delete');
    const v = borrando ? el.value : mascaraFecha(el.value);
    if (v !== el.value) { el.value = v; try { el.setSelectionRange(v.length, v.length); } catch { /* */ } }
    el.classList.toggle('malo', v.length === 10 && (!isoDeTexto(v) || isoDeTexto(v) > hoyISO()));
    return;
  }
  if (k === 'fecha-txt') {
    const borrando = e.inputType?.startsWith('delete');
    const v = borrando ? el.value : mascaraFecha(el.value);
    if (v !== el.value) { el.value = v; try { el.setSelectionRange(v.length, v.length); } catch { /* */ } }
    const iso = isoDeTexto(v);
    el.classList.toggle('malo', v.length === 10 && !iso);
    if (iso) ponerFiltroFecha(el.dataset.k, iso);
    else if (!v) ponerFiltroFecha(el.dataset.k, '');
    return;
  }
  if (k === 'rc-plazo') { const t = document.getElementById('rc-vence'); if (t) t.innerHTML = `Vence el <b>${fmtFecha(sumarDias(el.dataset.fecha, Number(el.value) || 0))}</b>`; return; }
  if (k === 'iban-alias') { const t = document.getElementById('iban-desc'); if (t) t.innerHTML = `La descripción quedaría: <b>${esc(`Pago Fact ${el.dataset.docs} ${el.value.trim() || el.dataset.def}`)}</b>`; return; }
  if (k === 'imp-iban') {
    const I = ui.imp; if (!I) return;
    (I.ibans ||= {})[el.dataset.v] = { ...(I.ibans[el.dataset.v] || {}), [el.dataset.mon]: el.value };
    validarCampoIBAN(el);
    return;
  }
  if (k === 'pn-monto') { const r = document.getElementById('pn-resto'); if (r) r.innerHTML = textoResto(S.factura(el.dataset.v), parseMonto(el.value)); return; }
  if (k === 'nf-fecha' || k === 'nf-plazo') {
    const form = el.form;
    const ff = form.fechaFactura.value, pl = Number(form.plazo.value) || 0;
    if (ff) form.fechaVence.value = sumarDias(ff, pl);
    return;
  }
  const busquedas = { 'c-q': (x) => { ui.canc.q = x; ui.canc.limite = 100; }, 'p-q': (x) => { ui.prog.q = x; }, 'f-q': (x) => { ui.fact.q = x; ui.fact.limite = 150; }, 'pv-q': (x) => { ui.prov.q = x; }, 'rc-q': (x) => { REC.q = x; } };
  if (busquedas[k]) {
    busquedas[k](el.value);
    clearTimeout(tBusqueda);
    tBusqueda = setTimeout(render, 300);
  }
});

document.addEventListener('change', async (e) => {
  const el = e.target, k = el.dataset.in;
  if (!k) return;
  if (k === 'fm-tipo') { actualizarRestoMov(); return; }
  if (k === 'pn-forma') { el.form.dataset.forma = el.value; return; }
  if (k === 'adj-file') {
    const file = el.files[0], lbl = el.closest('.adjuntar');
    if (!file) return;
    if (file.size > 8 * 1024 * 1024) { avisar('El archivo pesa más de 8 MB', 'error'); el.value = ''; return; }
    ui.adj[el.dataset.k] = file;
    if (lbl) { lbl.classList.add('listo'); lbl.querySelector('span').innerHTML = `<b>${esc(file.name)}</b> · ${Math.max(1, Math.round(file.size / 1024))} KB`; }
    return;
  }
  if (k === 'ap-doc') {
    const i = el.dataset.v.indexOf('|');
    resultado(S.guardarDocLinea(el.dataset.v.slice(0, i), el.dataset.v.slice(i + 1), { documento: el.value.trim() }), 'N° de documento guardado');
    return;
  }
  if (k === 'ap-pdf' || k === 'ap-gen') {
    const file = el.files[0];
    el.value = '';
    if (!file) return;
    const v = el.dataset.v, i = v.indexOf('|');
    const loteId = k === 'ap-gen' ? v : v.slice(0, i), codigo = v.slice(i + 1);
    const l = S.datos().lotes[loteId];
    avisar('Subiendo comprobante…');
    try {
      const nombre = k === 'ap-gen' ? `Debito ${l?.comprobante || ''}` : `${limpioArchivo(S.proveedor(codigo).nombre).slice(0, 40)} ${l?.comprobante || ''}`;
      const a = await subirComprobante(file, nombre);
      const r = k === 'ap-gen' ? S.guardarAdjLote(loteId, a) : S.guardarDocLinea(loteId, codigo, { archivo: a });
      if (resultado(r, 'Comprobante adjuntado')) render();
    } catch (err) { avisar('No se pudo adjuntar: ' + err.message, 'error'); }
    return;
  }
  if (k === 'r-soc') { ui.rep.soc = el.value; render(); return; }
  if (k === 'carpeta-sub') { Carpeta.ponerSubcarpetas(el.checked).then(async () => { ui.carpetaInfo = await Carpeta.carpeta(); render(); }); return; }
  if (k === 'rc-bloque-ck') { marcarBloque(el.dataset.v, el.checked); return; }
  if (k === 'rc-pasadas-fecha') { REC.pasadasFecha = el.value; REC.pasadas = el.value ? 'fecha' : 'todas'; REC.sel.clear(); render(); return; }
  if (k === 'rc-sel') { if (el.checked) REC.sel.add(el.dataset.v); else REC.sel.delete(el.dataset.v); render(); return; }
  if (k === 'rc-todas') {
    const lista = buscarRecibidas(listaRecibidas()).filter((x) => x.tab === REC.tab && (REC.tab === 'cxp' || seleccionable(x)));
    for (const x of lista) { if (el.checked) REC.sel.add(x.r.clave); else REC.sel.delete(x.r.clave); }
    render(); return;
  }
  if (k === 'rc-pdf' || k === 'fact-pdf' || k === 'mov-pdf') {
    const file = el.files[0];
    el.value = '';
    if (!file) return;
    if (file.size > 8 * 1024 * 1024) { avisar('El archivo pesa más de 8 MB', 'error'); return; }
    let nombre, guardar, despues;
    if (k === 'rc-pdf') {
      const r = REC.filas.find((y) => y.clave === el.dataset.k);
      if (!r) return;
      nombre = `Factura ${r.consecutivo || r.clave} ${limpioArchivo(r.nombreEmisor || '').slice(0, 40)}`;
      guardar = (a) => {
        const x = S.guardarPdfRecibida(r.clave, a);
        const f = r.facturaId && S.factura(r.facturaId);
        if (f && !S.pdfFactura(f.id)?.id && r.tipo !== 'NC') S.guardarPdfFactura(f.id, a);
        return x;
      };
      despues = () => render();
    } else if (k === 'fact-pdf') {
      const f = S.factura(el.dataset.v);
      if (!f) return;
      nombre = `Factura ${f.documento} ${limpioArchivo(S.proveedor(f.codigo).nombre).slice(0, 40)}`;
      guardar = (a) => S.guardarPdfFactura(f.id, a);
      despues = () => dialogoFactura(f.id);
    } else {
      const f = S.factura(el.dataset.f), m = S.movimientosDe(f || {}).find((y) => y.id === el.dataset.v);
      if (!f || !m) return;
      nombre = `${m.tipo === 'nc' ? 'NC' : 'Pago'} ${limpioArchivo(S.proveedor(f.codigo).nombre).slice(0, 40)} ${m.comprobante || ''}`;
      guardar = (a) => S.guardarPdfMov(m.id, a);
      despues = () => dialogoFactura(f.id);
    }
    avisar('Subiendo PDF…');
    try {
      const a = await subirComprobante(file, nombre.trim());
      if (resultado(guardar(a), 'PDF guardado')) despues();
    } catch (err) { avisar('No se pudo subir: ' + err.message, 'error'); }
    return;
  }
  if (k === 'bct-cargar') { const fs = [...el.files]; el.value = ''; if (fs.length) cargarArchivosBCT(fs).catch((err) => avisar('No se pudo leer: ' + err.message, 'error')); return; }
  if (k === 'bct-prov') { const x = ui.bct?.[Number(el.dataset.v)]; if (x) { x.codigo = el.value; dialogoCargarBCT(); } return; }
  if (k === 'banco-dlg') {
    const bct = el.value === 'BCT', fm = el.form;
    fm.querySelectorAll('.solo-bct').forEach((x) => { x.hidden = !bct; x.style.display = bct ? '' : 'none'; });
    const cons = fm.querySelector('[name=consecutivo]')?.closest('label');
    if (cons) cons.style.display = bct ? 'none' : '';
    fm.querySelectorAll('.pn-banco .aviso').forEach((x) => { x.style.display = bct ? 'none' : ''; });
    fm.querySelectorAll('button.solo-banco[type=submit]').forEach((b) => { if (bct) { b.dataset.dis = b.disabled ? '1' : ''; b.disabled = false; } else if (b.dataset.dis) b.disabled = true; });
    return;
  }
  if (k === 'anular-motivo') { const o = el.form.querySelector('.anular-otro'); o.hidden = el.value !== 'otro'; if (!o.hidden) o.querySelector('input').focus(); return; }
  if (k === 'rc-modo') { const b = el.closest('.rc-nuevo'); if (b) { b.dataset.modo = el.value; if (el.value === 'nuevo') b.querySelector('[data-in="rc-cod"]')?.focus(); } return; }
  if (k === 'rc-subir') { const files = [...el.files]; el.value = ''; if (files.length) await subirXmlRecibidas(files); return; }
  if (k === 'rc-gti') { const f = el.files[0]; el.value = ''; if (f) await compararGTI(f); return; }
  if (k === 'fecha-nativa') { ponerFiltroFecha(el.dataset.k, el.value); return; }
  if (k === 'fecha-txt') {
    // Al salir del campo con una fecha incompleta o inválida, vuelve a la que está puesta.
    if (el.value && !isoDeTexto(el.value)) { avisar('Fecha no válida: escríbala como dd/mm/aaaa (ej. 15/03/2026)', 'error'); el.value = fmtFecha(FILTRO_FECHA[el.dataset.k][0]()[FILTRO_FECHA[el.dataset.k][1]]); el.classList.remove('malo'); }
    return;
  }
  if (k === 'r-desde') { ui.rep.desde = el.value; render(); return; }
  if (k === 'ec-soc') { ui.ec.soc = el.value; render(); return; }
  if (k === 'ec-desde') { ui.ec.desde = el.value; render(); return; }
  if (k === 'ec-hasta') { ui.ec.hasta = el.value; render(); return; }
  if (k === 'r-hasta') { ui.rep.hasta = el.value; render(); return; }
  if (k === 'p-sel') {
    const f = S.factura(el.dataset.v);
    if (el.checked) ui.prog.sel.set(f.id, fmtNum(S.saldo(f))); else ui.prog.sel.delete(f.id);
    render();
    // En computadora el cursor salta al monto para cambiarlo; en el celular no, para que no se abra el teclado.
    if (el.checked && matchMedia('(hover: hover) and (pointer: fine)').matches) document.querySelector(`[data-in="p-monto"][data-v="${f.id}"]`)?.select();
    return;
  }
  if (k === 'p-prov') { ui.prog.prov = el.value; render(); return; }
  if (k === 'p-orden') { ui.prog.orden = el.value; render(); return; }
  if (k === 'ap-sel' || k === 'ap-sel-prov') {
    for (const id of el.dataset.v.split(',')) { if (el.checked) ui.apSel.add(id); else ui.apSel.delete(id); }
    render(); return;
  }
  if (k === 'am') { pintarMarcados(); return; }
  if (k === 'f-sel' || k === 'f-todas') {
    const F = ui.fact;
    const nuevas = k === 'f-sel' ? [S.factura(el.dataset.v)].filter(Boolean)
      : [...document.querySelectorAll('[data-in="f-sel"]')].map((x) => S.factura(x.dataset.v)).filter(Boolean);
    if (!el.checked) { for (const f of nuevas) F.sel.delete(f.id); render(); return; }
    const pr = S.problemaVarias([...facturasMarcadas(), ...nuevas]);
    if (pr) {
      el.checked = false;
      avisar(k === 'f-todas' ? 'Las facturas que se ven son de varias sociedades o monedas: filtre por sociedad y moneda, o márquelas una por una' : pr + (F.sel.size ? '. Quite las marcas para empezar con otra' : ''), 'error');
      return;
    }
    for (const f of nuevas) F.sel.add(f.id);
    render(); return;
  }
  if (k === 'f-prov') { ui.fact.prov = el.value; ui.fact.limite = 150; render(); return; }
  if (k === 'f-orden') { ui.fact.orden = el.value; render(); return; }
  if (k === 'p-fecha') { ui.prog.fecha = el.value; return; }
  if (k === 'f-est') { ui.fact.est = el.value; ui.fact.limite = 150; render(); return; }
  if (k === 'f-mon') { ui.fact.mon = el.value; render(); return; }
  if (k === 'c-mon') { ui.canc.mon = el.value; ui.canc.limite = 100; render(); return; }
  if (k === 'imp-col') { ui.imp.mapeo[el.dataset.v] = el.value === '' ? '' : Number(el.value); dialogoImportar(); return; }
  if (k === 'imp-prov') { ui.imp.asignados[el.dataset.v] = el.value; dialogoImportar(); return; }
  if (k === 'imp-fijo') { ui.imp.fijos[el.dataset.v] = el.value; dialogoImportar(); return; }
  if (k === 'imp-archivo') {
    const file = el.files[0];
    el.value = '';
    if (!file) return;
    try { await cargarArchivoImportar(file); } catch (err) { avisar('No se pudo leer el archivo: ' + err.message, 'error'); }
    return;
  }
  // Sin redibujar: si se escribe el concepto y enseguida se toca «Descargar», el clic no se pierde.
  if (k === 'a-concepto') { S.guardarBorrador(decodeURIComponent(el.dataset.lote), el.dataset.v, { concepto: el.value }); return; }
  if (k === 'a-extra' || k === 'a-desc') {
    const clave = decodeURIComponent(el.dataset.lote);
    if (k === 'a-extra') {
      const n = el.value.trim() ? parseMonto(el.value) : 0;
      if (!(n >= 0)) { avisar('Monto de intereses inválido', 'error'); return; }
      S.guardarBorrador(clave, el.dataset.v, { extra: round2(n), descripcion: undefined });
    } else S.guardarBorrador(clave, el.dataset.v, { descripcion: el.value });
    render();
    return;
  }
  if (k === 'importar') {
    const file = el.files[0];
    el.value = '';
    if (!file) return;
    if (S.hayDatos() && !confirm('Esto reemplaza en Google Sheets todas las facturas, pagos y programaciones por los del Excel. Se conservan IBAN, alias y cuentas. ¿Continuar?')) return;
    const $p = document.getElementById('progreso-import');
    const paso = (t) => { if ($p) $p.textContent = t; };
    try {
      paso('Leyendo el Excel…');
      const res = importarExcel(await file.arrayBuffer(), window.XLSX);
      paso(`Enviando ${res.facturas.length} facturas a Google Sheets… (puede tardar un minuto)`);
      await Sync.importar(S.paqueteImportacion(res));
      paso('');
      avisar(`Se cargaron ${res.facturas.length} facturas en Google Sheets` + (res.avisos.length ? ` (${res.avisos.length} avisos)` : ''));
    } catch (err) { paso(''); avisar('No se pudo cargar el Excel: ' + err.message, 'error'); }
  }
});

document.addEventListener('submit', (e) => {
  const form = e.target, k = form.dataset.form;
  if (!k) return;
  e.preventDefault();
  const d = Object.fromEntries(new FormData(form));
  if (k === 'ap-marcados') { enviarMarcados(); return; }
  if (k === 'login') {
    const btn = form.querySelector('button[type=submit]');
    btn.disabled = true;
    btn.textContent = 'Entrando…';
    Sync.configurarConexion(d.url || API_URL, d.servicio).then(() => entrarComo(d.usuario)).catch((err) => {
      avisar(navigator.onLine ? err.message : 'La primera vez en este dispositivo se necesita internet', 'error');
      btn.disabled = false;
      btn.textContent = 'Entrar';
    });
  } else if (k === 'pedir-revision') {
    const id = form.dataset.v, nota = d.nota.trim();
    const f = S.factura(id);
    if (!S.programacionDe(f)) {
      const monto = parseMonto(d.monto);
      if (!(monto > 0) || monto > S.saldo(f) + 0.004) { avisar('Revise el monto: debe ser mayor que cero y no más que el saldo', 'error'); return; }
      const r = S.programarPagos([{ facturaId: id, monto }], d.fecha);
      if (r.error) { avisar(r.error, 'error'); return; }
      ui.prog.sel.delete(id);
    }
    if (resultado(S.actualizarFactura(id, { revision: true, observaciones: nota }), 'Revisión pedida: no se paga hasta que la revisen')) { cerrarDialogo(); render(); }
  } else if (k === 'devolver-revision') {
    const id = form.dataset.v, motivo = d.motivo.trim();
    const p = S.programacionDe(S.factura(id));
    if (p) { const r = S.quitarProgramacion(p.id, 'Revisión: ' + motivo); if (r.error) { avisar(r.error, 'error'); return; } }
    if (resultado(S.actualizarFactura(id, { revision: false, observaciones: 'Revisión: ' + motivo }), 'Devuelta a Norman')) { cerrarDialogo(); render(); }
  } else if (k === 'u-crear') {
    Sync.adminUsuarios({ op: 'crear', usuario: d.usuario.trim().toLowerCase(), nombre: d.nombre.trim(), rol: d.rol })
      .then((r) => { form.reset(); mostrarPin(d.nombre.trim(), r.pin); })
      .catch((e) => avisar(navigator.onLine ? e.message : 'Para crear usuarios se necesita internet', 'error'));
  } else if (k === 'ver-conexion') {
    if (Sync.verificarClaveServicio(d.clave)) dialogoConexion(true);
    else avisar('La contraseña del servicio no es correcta', 'error');
  } else if (k === 'conexion') {
    const btn = form.querySelector('button[type=submit]');
    btn.disabled = true;
    btn.textContent = 'Conectando…';
    Sync.configurarConexion(d.url, d.clave).then(() => {
      cerrarDialogo();
      avisar('Computadora conectada con Google Sheets');
      render();
    }).catch((err) => {
      avisar(navigator.onLine ? err.message : 'Para conectar la computadora se necesita internet', 'error');
      btn.disabled = false;
      btn.textContent = 'Conectar';
    });
  } else if (k === 'nueva-clave' || k === 'cambiar-clave') {
    if (d.nueva !== d.repetir) { avisar('Los dos PIN nuevos no coinciden', 'error'); return; }
    if (!/^\d{4}$/.test(d.nueva)) { avisar('El PIN debe tener exactamente 4 números', 'error'); return; }
    if (/^(\d)\1{3}$/.test(d.nueva) || '0123456789'.includes(d.nueva) || '9876543210'.includes(d.nueva)) {
      avisar('Elija un PIN menos fácil de adivinar (no 1111, 1234, 4321…)', 'error'); return;
    }
    const btn = form.querySelector('button[type=submit]');
    btn.disabled = true;
    Sync.cambiarContrasena(d.actual || '', d.nueva).then(() => {
      cerrarDialogo();
      avisar('PIN guardado');
      render();
    }).catch((err) => { avisar(navigator.onLine ? err.message : 'Para cambiar el PIN se necesita internet', 'error'); btn.disabled = false; });
  } else if (k === 'f-fechas') {
    const f = S.factura(form.dataset.v);
    const cambios = { fechaFactura: d.fechaFactura || '', observaciones: d.observaciones, fechaVence: d.fechaVence || '' };
    if (resultado(S.actualizarFactura(f.id, cambios), 'Cambios guardados')) dialogoFactura(f.id);
  } else if (k === 'pago-norman') {
    const f = S.factura(form.dataset.v);
    const x = valoresPagoNorman(form);
    if (x.forma === 'banco' && form.bancoArchivo?.value === 'BCT') {
      const l = S.loteDirecto(f, x.monto, x.fecha, x.descripcion);
      if (form.concepto?.value.trim()) l.lineas[0].concepto = form.concepto.value.trim();
      const prob = problemasBCT(l);
      if (prob.length) { avisar(prob.join(' '), 'error'); return; }
      const r = S.pagarAhoraBanco(f, { ...x, consecutivo: null, banco: 'BCT', concepto: form.concepto?.value });
      if (r.error) { avisar(r.error, 'error'); return; }
      try { descargarBCT(r.lote, '_FACT' + String(f.documento).replace(/[^A-Za-z0-9]+/g, '')); } catch (err) { avisar(err.message, 'error'); }
      avisar('Archivo para el BCT descargado · el pago quedó en «Por aplicar» esperando el comprobante del banco');
      cerrarDialogo(); render();
    } else if (x.forma === 'banco') {
      const l = S.loteDirecto(f, x.monto, x.fecha, x.descripcion);
      const prob = S.problemasLote(l);
      if (prob.length) { avisar(prob.join(' '), 'error'); return; }
      const n = leerConsecutivo(form.consecutivo);
      if (!n) return;
      try { textoArchivo(l, n); } catch (err) { avisar(err.message, 'error'); return; }
      const r = S.pagarAhoraBanco(f, { ...x, consecutivo: n });
      if (r.error) { avisar(r.error, 'error'); return; }
      try { descargarTxt(r.lote, n, '_FACT' + String(f.documento).replace(/[^A-Za-z0-9]+/g, '')); } catch (err) { avisar(err.message, 'error'); }
      avisar(`Archivo descargado (consecutivo ${c3(n)}) · el pago quedó en «Por aplicar» esperando el comprobante del banco`);
      cerrarDialogo(); render();
    } else {
      if (!String(x.comprobante || '').trim()) { avisar('Escriba el N° de comprobante', 'error'); return; }
      x.fecha = leerFechaComp(form.fechaComp.value);
      if (!x.fecha) { form.fechaComp.focus(); return; }
      const r = S.pagarAutorizadoNorman(f, x);
      if (!resultado(r, `${r.tipo === 'abono' ? 'Abono' : 'Pago'} aplicado`)) return;
      cerrarDialogo(); render();
      adjuntarDespues('pn|' + f.id, `${limpioArchivo(S.proveedor(f.codigo).nombre).slice(0, 40)} ${x.comprobante}`, (a) => S.guardarDocLinea(r.loteId, r.codigo, { archivo: a }));
    }
  } else if (k === 'bct-guardar') {
    guardarCargaBCT();
  } else if (k === 'anular') {
    const motivo = form.motivo.value === 'otro' ? form.otro.value.trim() : form.motivo.value;
    if (!motivo) { avisar('Escriba el motivo', 'error'); form.otro.focus(); return; }
    const f = S.factura(form.dataset.v);
    if (resultado(S.anularFactura(form.dataset.v, motivo), `Factura ${f?.documento || ''} anulada`)) { cerrarDialogo(); render(); }
  } else if (k === 'pagar-varias') {
    const fs = facturasMarcadas();
    const pr = S.problemaVarias(fs);
    if (pr) { avisar(pr, 'error'); return; }
    const clave = 'varias|' + fs.map((f) => f.id).join(',');
    const docs = fs.map((f) => f.documento).join(', ');
    // Descripción y concepto de cada proveedor (con un solo proveedor vienen de los campos únicos).
    const cods = S.codigosDe(fs), descs = {}, conceptos = {};
    for (const c of cods) {
      descs[c] = form.elements['desc_' + c]?.value ?? (cods.length === 1 ? form.descripcion?.value : '');
      conceptos[c] = form.elements['conc_' + c]?.value ?? (cods.length === 1 ? form.concepto?.value : '');
    }
    const sufijo = '_' + (cods.length === 1 ? limpioArchivo(S.proveedor(fs[0].codigo).nombre).replace(/\s+/g, '').slice(0, 20) : cods.length + 'PROV') + '_' + fs.length + 'FACT';
    if (form.dataset.forma === 'banco' && form.bancoArchivo?.value === 'BCT') {
      const l = S.loteVarias(fs, hoyISO(), descs, conceptos);
      const prob = problemasBCT(l);
      if (prob.length) { avisar(prob.join(' '), 'error'); return; }
      const r = S.pagarVariasBanco(fs, { fecha: hoyISO(), descs, conceptos, consecutivo: null, banco: 'BCT' });
      if (r.error) { avisar(r.error, 'error'); return; }
      try { descargarBCT(r.lote, sufijo); } catch (err) { avisar(err.message, 'error'); }
      ui.fact.sel.clear();
      avisar(`Archivo para el BCT descargado · ${fs.length} ${fs.length === 1 ? 'factura quedó' : 'facturas quedaron'} en «Por aplicar» esperando el comprobante del banco`);
      cerrarDialogo(); render();
    } else if (form.dataset.forma === 'banco') {
      const n = leerConsecutivo(form.consecutivo);
      if (!n) return;
      const l = S.loteVarias(fs, hoyISO(), descs);
      const prob = S.problemasLote(l);
      if (prob.length) { avisar(prob.join(' '), 'error'); return; }
      try { textoArchivo(l, n); } catch (err) { avisar(err.message, 'error'); return; }
      const r = S.pagarVariasBanco(fs, { fecha: hoyISO(), descs, consecutivo: n });
      if (r.error) { avisar(r.error, 'error'); return; }
      try { descargarTxt(r.lote, n, sufijo); } catch (err) { avisar(err.message, 'error'); }
      ui.fact.sel.clear();
      avisar(`Archivo descargado (consecutivo ${c3(n)}) · ${fs.length} ${fs.length === 1 ? 'factura quedó' : 'facturas quedaron'} en «Por aplicar» esperando el comprobante del banco`);
      cerrarDialogo(); render();
    } else {
      const comp = String(form.comprobante.value || '').trim();
      if (!comp) { avisar('Escriba el N° de comprobante', 'error'); form.comprobante.focus(); return; }
      const fecha = leerFechaComp(form.fechaComp.value);
      if (!fecha) { form.fechaComp.focus(); return; }
      const total = round2(fs.reduce((t, f) => t + S.saldo(f), 0));
      if (!confirm(`¿Aplicar el pago de ${money(total, fs[0].moneda)} a ${S.proveedor(fs[0].codigo).nombre} (facturas ${docs}) con el comprobante ${comp} del ${fmtFecha(fecha)}?`)) return;
      const r = S.pagarVariasManual(fs, { fecha, comprobante: comp });
      if (!resultado(r, `Pago aplicado a ${fs.length} ${fs.length === 1 ? 'factura' : 'facturas'}`)) return;
      ui.fact.sel.clear();
      cerrarDialogo(); render();
      adjuntarDespues(clave, `${limpioArchivo(S.proveedor(fs[0].codigo).nombre).slice(0, 40)} ${comp}`, (a) => S.guardarDocLinea(r.loteId, r.codigo, { archivo: a }));
    }
  } else if (k === 'f-mov') {
    const fid = form.dataset.v, f = S.factura(fid);
    const r = S.registrarMovimiento(fid, { tipo: d.tipo, monto: parseMonto(d.monto), fecha: d.fecha, comprobante: d.comprobante });
    if (resultado(r, 'Movimiento registrado')) {
      dialogoFactura(fid);
      const nombre = `${d.tipo === 'nc' ? 'NC' : 'Pago'} ${limpioArchivo(S.proveedor(f.codigo).nombre).slice(0, 40)} ${d.comprobante}`;
      if (r.movId) adjuntarDespues('mov|' + fid, nombre, (a) => { S.guardarPdfMov(r.movId, a); if (S.factura(fid) && document.querySelector('dialog[open] .cifras')) dialogoFactura(fid); });
      else if (r.loteId) adjuntarDespues('mov|' + fid, nombre, (a) => { S.guardarDocLinea(r.loteId, r.codigo, { archivo: a }); if (document.querySelector('dialog[open] .cifras')) dialogoFactura(fid); });
      else delete ui.adj['mov|' + fid];
    }
  } else if (k === 'f-crear') {
    const codigo = (d.proveedor.match(/·\s*(\S+)$/) || [])[1];
    if (!codigo || !S.datos().proveedores[codigo]) { avisar('Elija el proveedor de la lista (o créelo en Proveedores)', 'error'); return; }
    const monto = parseMonto(d.monto);
    if (!(monto > 0)) { avisar('Monto inválido', 'error'); return; }
    const r = S.nuevaFactura({ sociedad: d.sociedad, codigo, documento: d.documento.trim(), moneda: d.moneda, fechaFactura: d.fechaFactura, fechaVence: d.fechaVence || sumarDias(d.fechaFactura, 30), monto, observaciones: d.observaciones });
    if (resultado(r, 'Factura guardada')) cerrarDialogo();
  } else if (k === 'rc-credito') {
    const clave = form.dataset.v, plazo = Math.max(0, Math.round(Number(d.plazo) || 0));
    cerrarDialogo();
    cambiarRecibidas([clave], { condicionManual: 'credito', plazoManual: String(plazo), nota: 'Venía de contado' })
      .then(() => {
        const x = listaRecibidas().find((y) => y.r.clave === clave);
        REC.tab = 'credito';
        if (x && seleccionable(x)) { REC.sel.add(clave); avisar('Pasó a «Crédito», ya marcada'); }
        else avisar(x?.rechazada ? 'Pasó a «Crédito», pero Hacienda la rechazó: no se puede pasar a cuentas por pagar' : 'Pasó a «Crédito»');
        render();
      })
      .catch((e) => avisar(e.message, 'error'));
  } else if (k === 'rc-provs') {
    const elegidos = {}, codigosNuevos = {}, usados = new Set();
    for (const bloque of form.querySelectorAll('.rc-nuevo')) {
      const ced = bloque.dataset.ced, nombre = bloque.querySelector('strong').textContent;
      if (bloque.dataset.modo === 'existe') {
        const v = form.elements['p_' + ced].value;
        if (!v) { avisar(`Elija el proveedor de ${nombre}, o marque «Es nuevo»`, 'error'); return; }
        elegidos[ced] = v;
      } else {
        const c = form.elements['c_' + ced].value.trim(), e = estadoCodigo(c);
        if (!c) { avisar(`Escriba el código del sistema contable de ${nombre}`, 'error'); form.elements['c_' + ced].focus(); return; }
        if (!e.ok || usados.has(c)) { avisar(usados.has(c) ? `El código ${c} está repetido en esta lista` : `${nombre}: ${e.html.replace(/<[^>]+>/g, '')}`, 'error'); form.elements['c_' + ced].focus(); return; }
        usados.add(c); codigosNuevos[ced] = c;
      }
    }
    const items = REC.provsPend || [];
    REC.provsPend = null;
    pasarRecibidasConfirmado(items, elegidos, codigosNuevos);
  } else if (k === 'pv-iban') {
    const p = S.proveedor(form.dataset.v);
    if ([...form.querySelectorAll('[data-in="iban"]')].some((i) => !validarCampoIBAN(i))) { avisar('Revise la cuenta IBAN', 'error'); return; }
    if (resultado(S.guardarProveedor(p.codigo, { ...p, ibanCRC: d.ibanCRC, ibanUSD: d.ibanUSD, alias: d.alias }, false), 'Cuenta guardada · ya se puede generar el archivo')) { cerrarDialogo(); render(); }
  } else if (k === 'pv-guardar') {
    const nuevo = !form.querySelector('[name=codigo]').readOnly;
    if (nuevo) {
      const e = estadoCodigo(d.codigo);
      if (!e.ok) { avisar(d.codigo.trim() ? e.html.replace(/<[^>]+>/g, '') : 'Escriba el código del sistema contable', 'error'); form.codigo.focus(); return; }
      const par = proveedoresParecidos(d.nombre);
      if (par.length && !form.dataset.confirmado && !confirm(`Se parece a ${par.map((x) => x.codigo + ' · ' + x.nombre).join(', ')}. ¿Crear de todos modos el ${d.codigo.trim()} como proveedor distinto?`)) return;
    }
    const datosProv = { nombre: d.nombre, alias: d.alias, ibanCRC: d.ibanCRC, ibanUSD: d.ibanUSD, plazo: d.plazo };
    if (resultado(nuevo ? S.crearProveedorConCodigo(d.codigo.trim(), datosProv) : S.guardarProveedor(d.codigo.trim(), datosProv, false), 'Proveedor guardado')) {
      const bct = leerCamposBCT(d), antes = S.bctProv(d.codigo.trim());
      if (bct && Object.keys(bct).some((k) => (antes[k] || '') !== bct[k])) S.guardarBctProv(d.codigo.trim(), bct);
      cerrarDialogo(); render();
    }
  } else if (k === 'cfg-banco') {
    const ced = d.controlEncabezado.replace(/\D/g, '');
    if (d.controlEncabezado.trim() && (!ced || ced.length > 12)) { avisar('La cédula del empleado debe tener solo números (hasta 12)', 'error'); return; }
    if (resultado(S.guardarConfig({ controlEncabezado: ced }), 'Configuración guardada')) { render(); limpiarEdiciones('form[data-form="cfg-banco"]'); }
  } else if (k === 'cfg-soc') {
    const soc = form.dataset.v;
    const cedula = d.cedulaBCR.replace(/\D/g, '');
    if (d.cedulaBCR.trim() && (!cedula || cedula.length > 15)) { avisar('La cédula jurídica debe tener solo números', 'error'); return; }
    const ultimo = d.ultimoConsec.trim() === '' ? null : Number(d.ultimoConsec.trim());
    if (ultimo != null && !(Number.isInteger(ultimo) && ultimo >= 0 && ultimo <= 999)) { avisar('El consecutivo debe ser un número de 0 a 999', 'error'); return; }
    const r = S.guardarSociedad(soc, d);
    if (r.error) { avisar(r.error, 'error'); return; }
    const b = S.bancoSoc(soc);
    if (b.cedula !== cedula || (b.ultimo ?? null) !== ultimo) { const r2 = S.guardarBancoSoc(soc, { cedula, ultimo }); if (r2.error) { avisar(r2.error, 'error'); return; } }
    avisar('Sociedad guardada'); render();
    limpiarEdiciones(`form[data-form="cfg-soc"][data-v="${CSS.escape(soc)}"]`);
  }
});

function exportarExcel() {
  const filas = S.listaFacturas().map((f) => {
    const ultimo = [...S.movimientosDe(f)].reverse().find((m) => m.tipo !== 'cargo');
    return {
      'Origen de la Factura': f.sociedad, 'Código': f.codigo, 'Nombre del Proveedor': S.proveedor(f.codigo).nombre,
      'Fec/Factura': fmtFecha(f.fechaFactura), 'Fec/Vence': fmtFecha(f.fechaVence), 'Vence estimado': f.venceEstimado ? 'Sí' : '',
      'Número Documento': f.documento, 'Moneda': f.moneda === 'USD' ? 'USD' : 'COL', 'Monto': f.monto, 'Pagado': S.pagado(f), 'Saldo': S.saldo(f),
      'Estado': S.estado(f), 'Último pago': fmtFecha(ultimo?.fecha), 'N° Comprobante': ultimo?.comprobante || '', 'Observaciones': f.observaciones,
    };
  });
  const XLSX = window.XLSX;
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(filas), 'Facturas');
  XLSX.writeFile(wb, `cuentas-por-pagar-${hoyISO()}.xlsx`);
}

/** Entra como la persona elegida y abre el Tablero. */
let entrando = false;
async function entrarComo(usuario) {
  if (entrando) return;
  entrando = true;
  document.querySelectorAll('.tarjeta-usuario').forEach((b) => { b.disabled = true; });
  const t = document.querySelector(`[data-act=elegir][data-v="${CSS.escape(usuario)}"] small`);
  if (t) t.textContent = 'Entrando…';
  try {
    await Sync.entrarDirecto(usuario);
    ui.login = '';
    location.hash = '#/tablero';
    render();
  } catch (e) {
    avisar(e.message, 'error');
    ui.login = '';
    render();
  } finally {
    entrando = false;
  }
}

/** Muestra el resultado de un cambio. Devuelve true si se aplicó. */
function resultado(r, okMsg) {
  if (r.error) { avisar(r.error, 'error'); return false; }
  avisar(okMsg + (r.avisos?.length ? ' · ' + r.avisos.join(' · ') : ''));
  return true;
}

document.getElementById('pie').textContent = `Cuentas por Pagar · Grupo BSE · Versión ${VERSION}`;

// ---------------------------------------------------------------- Aviso de versión nueva

let avisoVersion = false, revisandoVersion = false;
async function revisarVersion() {
  // El celular avisa «volvió a la pantalla» y «tiene el foco» casi a la vez: una sola revisión a la vez.
  if (avisoVersion || revisandoVersion || !navigator.onLine) return;
  revisandoVersion = true;
  try {
    const r = await fetch('version.json?t=' + Date.now(), { cache: 'no-store' });
    if (!r.ok) return;
    const { version } = await r.json();
    if (version && version !== VERSION) mostrarAvisoVersion(version);
  } catch { /* sin conexión */ } finally { revisandoVersion = false; }
}

function mostrarAvisoVersion(version) {
  avisoVersion = true;
  if (document.querySelector('.aviso-version')) return; // ya hay un aviso a la vista
  const b = document.createElement('div');
  b.className = 'aviso-version';
  b.setAttribute('role', 'status');
  b.innerHTML = `<span>Hay una versión nueva de la aplicación (${esc(version)}).</span><button class="btn primario chico" data-act="actualizar">Actualizar</button>`;
  document.body.prepend(b);
}

async function actualizarApp() {
  if (Sync.estado.pendientes.length && navigator.onLine) await Sync.sincronizar();
  try {
    const ks = await caches.keys();
    await Promise.all(ks.map((k) => caches.delete(k)));
    const reg = await navigator.serviceWorker?.getRegistration();
    await reg?.update();
  } catch { /* sin caché */ }
  location.reload();
}

setTimeout(revisarVersion, 4000);
setInterval(revisarVersion, 5 * 60 * 1000);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') revisarVersion(); });

Sync.alAvisar((msg, tipo) => avisar(msg, tipo === 'aviso' ? 'ok' : tipo));
Sync.iniciar();
render();

if ('serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register('sw.js').catch((e) => console.warn('Sin modo sin internet:', e));
}

// 1.37.0: al bajar, la barra de arriba se achica a una sola línea; al volver arriba, se ve completa.
(() => {
  const cab = document.querySelector('.cabecera');
  if (!cab) return;
  // 1.37.1: espacio con el alto de la barra completa (la barra está fija, fuera del flujo).
  const espacio = document.createElement('div');
  espacio.className = 'cab-espacio';
  espacio.setAttribute('aria-hidden', 'true');
  cab.after(espacio);
  const medir = () => { if (!cab.classList.contains('compacta')) espacio.style.height = cab.offsetHeight + 'px'; };
  medir();
  if (window.ResizeObserver) new ResizeObserver(medir).observe(cab);
  window.addEventListener('resize', medir);
  let compacta = false, pendiente = false;
  const revisar = () => {
    pendiente = false;
    const y = window.scrollY || document.documentElement.scrollTop || 0;
    const debe = compacta ? y > 20 : y > 90; // margen para que no parpadee
    if (debe !== compacta) { compacta = debe; cab.classList.toggle('compacta', compacta); }
  };
  window.addEventListener('scroll', () => { if (!pendiente) { pendiente = true; requestAnimationFrame(revisar); } }, { passive: true });
  revisar();
})();

