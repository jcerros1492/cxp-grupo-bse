// Acceso a los datos para las pantallas. Las reglas viven en logica.js y la
// sincronización con Google Sheets en sync.js.

import * as Sync from './sync.js';
import { round2, diasDesde } from './util.js';

const L = window.Logica;
export const datos = () => Sync.datos();
export const suscribir = Sync.suscribir;

// ---------------------------------------------------------------- Sesión

export const usuarioActual = () => Sync.estado.sesion;
export const esNorman = () => Sync.estado.sesion?.rol === 'aprueba';
export const esAdmin = () => Sync.estado.sesion?.rol === 'admin';
export const hayDatos = () => Object.keys(datos().facturas).length > 0;

// ---------------------------------------------------------------- Consultas

export const listaFacturas = () => Object.values(datos().facturas);
export const factura = (id) => datos().facturas[id];
export const proveedor = (codigo) => datos().proveedores[codigo] || { codigo, nombre: String(codigo), alias: '', ibanCRC: '', ibanUSD: '', plazo: 30 };
export const sociedades = () => datos().sociedades;
export const nombreSociedad = (s) => datos().sociedades[s]?.corto || s;
export const cfg = (k) => L.cfg(datos(), k);

export const movimientosDe = (f) => L.movimientosDe(datos(), f.id);
export const pagado = (f) => L.pagado(datos(), f);
export const saldo = (f) => L.saldo(datos(), f);
export const estado = (f) => L.estado(datos(), f);
export const programacionDe = (f) => L.programacionDe(datos(), f.id);
export const diasVencida = (f) => (f.fechaVence ? diasDesde(f.fechaVence) : null);
export const conSaldo = () => listaFacturas().filter((f) => saldo(f) > 0.004);

export const programacionesPendientes = () => Object.values(datos().programaciones).filter((p) => p.estado === 'programado');
// 1.38.0: del más nuevo al más viejo por la fecha del pago (y, el mismo día, por la hora en que se aplicó).
const msAplicado = (l) => Date.parse(l.aplicado || '') || 0;
export const lotesAplicados = () => Object.values(datos().lotes)
  .sort((a, b) => String(b.fecha || '').localeCompare(String(a.fecha || '')) || msAplicado(b) - msAplicado(a));

// 1.38.0: control de lo que ya se registró en el sistema contable (nota doc:conta:<loteId>).
// Lo aplicado antes del 27/11/2026 cuenta como ya registrado (el control empieza ese día).
export const INICIO_CONTA = Date.parse('2026-11-27T00:00:00-06:00');
export function contaDe(l) {
  const n = nota('doc:conta:' + l.id);
  if (n && n.fecha) return n;
  const t = msAplicado(l);
  return !t || t < INICIO_CONTA ? { anterior: true } : null;
}
export const marcarConta = (loteId) => anotar('doc:conta:' + loteId, { por: usuarioActual()?.nombre || '', fecha: new Date().toISOString() });
export const desmarcarConta = (loteId) => anotar('doc:conta:' + loteId, '');

export function totales(lista) {
  const t = { CRC: 0, USD: 0, n: lista.length };
  for (const f of lista) t[f.moneda] = round2(t[f.moneda] + saldo(f));
  return t;
}

// ---------------------------------------------------------------- Programar (Norman)

/** items: [{facturaId, monto}] → devuelve { error } o { avisos } */
export function programarPagos(items, fechaPago, nota = '') {
  return Sync.ejecutar({
    tipo: 'programar', fechaPago, nota,
    items: items.map((it) => ({ progId: Sync.nuevoId(), facturaId: it.facturaId, monto: round2(it.monto) })),
  });
}

export const quitarProgramacion = (progId, motivo) => Sync.ejecutar({ tipo: 'quitarProgramacion', progId, motivo });

// ---------------------------------------------------------------- Lotes por aplicar

const borradores = (() => { try { return JSON.parse(localStorage.getItem('cxp-borradores') || '{}'); } catch { return {}; } })();

export function guardarBorrador(loteClave, codigo, cambios) {
  const k = loteClave + '|' + codigo;
  borradores[k] = { ...(borradores[k] || {}), ...cambios };
  try { localStorage.setItem('cxp-borradores', JSON.stringify(borradores)); } catch { /* sin almacenamiento */ }
}

/** Agrupa lo programado: sociedad + moneda + fecha; dentro, una línea por proveedor. */
export function lotesPendientes() {
  const mapa = new Map();
  for (const p of programacionesPendientes()) {
    const f = factura(p.facturaId);
    if (!f || f.revision) continue; // en revisión: espera a que la marquen como revisada
    // 1.41.0: lo ya enviado al banco se agrupa por la fecha que llevó el .txt (puede juntar pagos programados en fechas distintas).
    const fecha = envioDe(p.id)?.fechaPago || p.fechaPago;
    const clave = [f.sociedad, f.moneda, fecha].join('|');
    if (!mapa.has(clave)) mapa.set(clave, { clave, sociedad: f.sociedad, moneda: f.moneda, fecha, lineas: new Map() });
    const lote = mapa.get(clave);
    if (!lote.lineas.has(f.codigo)) lote.lineas.set(f.codigo, { codigo: f.codigo, items: [] });
    lote.lineas.get(f.codigo).items.push({ p, f });
  }
  const lotes = [...mapa.values()].sort((a, b) => a.fecha.localeCompare(b.fecha) || a.sociedad.localeCompare(b.sociedad));
  for (const l of lotes) {
    l.lineas = [...l.lineas.values()].map((ln) => completarLinea(l, ln));
    l.total = round2(l.lineas.reduce((s, x) => s + x.total, 0));
    l.cuentaDebito = cuentaDebitoDe(l.sociedad, l.moneda);
  }
  return lotes;
}
const cuentaDebitoDe = (soc, mon) => datos().sociedades[soc]?.[mon === 'USD' ? 'cuentaUSD' : 'cuentaCRC'] || '';

/** Descripción para el banco: «Pago Fact 1 2 [mas Intereses] ALIAS». */
export function sugerirDescripcion(prov, items, extra) {
  const alias = prov.alias || prov.nombre.split(/\s+/).slice(0, 2).join(' ');
  return `Pago Fact ${items.map((x) => x.f.documento).join(' ')}${extra > 0 ? ' mas Intereses' : ''} ${alias}`.replace(/\s+/g, ' ').trim();
}

function completarLinea(lote, ln) {
  const prov = proveedor(ln.codigo);
  const b = borradores[lote.clave + '|' + ln.codigo] || {};
  const facturas = round2(ln.items.reduce((s, x) => s + x.p.monto, 0));
  const extra = round2(b.extra || 0);
  const sugerida = sugerirDescripcion(prov, ln.items, extra);
  return {
    ...ln, prov, extra, facturas, total: round2(facturas + extra),
    descripcion: b.descripcion ?? sugerida, sugerida,
    iban: prov[lote.moneda === 'USD' ? 'ibanUSD' : 'ibanCRC'] || '',
    ...datosBCTLinea(ln.codigo, lote.moneda, b),
  };
}

export function aplicarLote(lote, { comprobante, fecha }) {
  const loteId = Sync.nuevoId();
  const r = Sync.ejecutar({
    tipo: 'aplicarLote', loteId, comprobante, fecha, sociedad: lote.sociedad, moneda: lote.moneda,
    progIds: lote.lineas.flatMap((ln) => ln.items.map((x) => x.p.id)),
    extras: lote.lineas.filter((ln) => ln.extra > 0).map((ln) => ({ facturaId: ln.items[0].f.id, monto: ln.extra })),
    lineas: lote.lineas.map((ln) => ({ codigo: ln.codigo, total: ln.total, extra: ln.extra, descripcion: ln.descripcion, documentos: ln.items.map((x) => x.f.documento) })),
  });
  if (!r.error) {
    for (const ln of lote.lineas) if (!ln.enviada) delete borradores[lote.clave + '|' + ln.codigo]; // lo enviado ya no usa el borrador
    try { localStorage.setItem('cxp-borradores', JSON.stringify(borradores)); } catch { /* sin almacenamiento */ }
  }
  return { ...r, loteId };
}

// ---------------------------------------------------------------- Anotaciones compartidas (1.18)
// Se guardan en la pestaña Config: envío al banco, N° de documento por proveedor y comprobantes adjuntos.

export const anotar = (clave, valor) => Sync.ejecutar({ tipo: 'anotar', clave, valor: valor == null ? '' : typeof valor === 'string' ? valor : JSON.stringify(valor) });
export function nota(clave) {
  const v = datos().config[clave]?.valor;
  if (!v) return null;
  try { return JSON.parse(v); } catch { return null; }
}

/** Envío al banco de un pago programado: { por, fecha, grupo } o null. */
export const envioDe = (progId) => nota('envio:' + progId);
export function marcarEnviado(progIds, consecutivo, banco = 'BCR') {
  const grupo = Sync.nuevoId();
  const v = { por: usuarioActual()?.nombre || '', fecha: new Date().toISOString(), grupo, consecutivo: consecutivo || null, banco };
  for (const id of progIds) { const r = anotar('envio:' + id, v); if (r.error) return r; }
  return { ok: true };
}
/**
 * 1.41.0: marca como enviadas las líneas de un .txt. Guarda en cada pago la fecha del archivo y lo que se escribió
 * (descripción, intereses, concepto), para que el archivo y el monto a aplicar sean iguales en cualquier computadora.
 */
export function enviarLineas(lineas, { fecha, consecutivo, banco = 'BCR' }) {
  const v = { por: usuarioActual()?.nombre || '', fecha: new Date().toISOString(), grupo: Sync.nuevoId(), consecutivo: consecutivo || null, banco, fechaPago: fecha };
  for (const ln of lineas) {
    for (const [i, { p }] of ln.items.entries()) {
      const r = anotar('envio:' + p.id, { ...v, desc: ln.descripcion, extra: i ? 0 : round2(ln.extra || 0), ...(banco === 'BCT' ? { conc: ln.concepto } : {}) });
      if (r.error) return r;
    }
    for (const { p, f } of ln.items) delete borradores[claveOriginal(p, f)];
  }
  guardarBorradores();
  return { ok: true };
}
const claveOriginal = (p, f) => [f.sociedad, f.moneda, p.fechaPago, f.codigo].join('|');
function guardarBorradores() { try { localStorage.setItem('cxp-borradores', JSON.stringify(borradores)); } catch { /* sin almacenamiento */ } }

/** Pagos pendientes que todavía no van en ningún archivo ni están en revisión. */
export const porEnviar = () => programacionesPendientes().map((p) => ({ p, f: factura(p.facturaId) })).filter(({ p, f }) => f && !f.revision && !envioDe(p.id));

/**
 * 1.41.0: lote con los pagos marcados en «Por aplicar» (de una o varias fechas), una línea por proveedor.
 * `campos`: { codigo: { extra, descripcion, concepto } } con lo escrito en la ventana; sin campos usa los borradores.
 */
export function loteMarcados(progIds, fecha, campos = {}) {
  const ids = new Set(progIds), todos = porEnviar(), items = todos.filter((x) => ids.has(x.p.id));
  if (!items.length) return { error: 'No hay pagos marcados' };
  if (items.length < ids.size) return { error: 'Alguno de los pagos marcados ya se envió, se aplicó o se devolvió. Quite las marcas y vuelva a marcar.' };
  const f0 = items[0].f;
  if (items.some(({ f }) => f.sociedad !== f0.sociedad || f.moneda !== f0.moneda)) return { error: 'Solo se pueden pagar juntos pagos de la misma sociedad y moneda' };
  const lote = { clave: 'marcados', sociedad: f0.sociedad, moneda: f0.moneda, fecha, cuentaDebito: cuentaDebitoDe(f0.sociedad, f0.moneda) };
  const porProv = new Map();
  for (const x of items) { if (!porProv.has(x.f.codigo)) porProv.set(x.f.codigo, []); porProv.get(x.f.codigo).push(x); }
  lote.lineas = [...porProv].map(([codigo, its]) => {
    const ln = completarLinea(lote, { codigo, items: its }), c = campos[codigo];
    const previos = [...new Set(its.map(({ p, f }) => claveOriginal(p, f)))].map((k) => borradores[k]).filter(Boolean);
    const extra = round2(c ? c.extra || 0 : previos.reduce((t, b) => t + (b.extra || 0), 0));
    const sugerida = sugerirDescripcion(ln.prov, its, extra);
    // Descripción ya escrita en el grupo: se respeta si va ese mismo proveedor completo (si no, nombraría otras facturas).
    const k0 = claveOriginal(its[0].p, its[0].f), suyos = todos.filter((x) => claveOriginal(x.p, x.f) === k0);
    const escrita = c ? c.descripcion : suyos.length === its.length && suyos.every((x) => ids.has(x.p.id)) ? borradores[k0]?.descripcion : '';
    return { ...ln, extra, total: round2(ln.facturas + extra), sugerida, descripcion: String(escrita || '').trim() || sugerida, concepto: String((c ? c.concepto : previos.find((b) => b.concepto)?.concepto) || '').trim() || ln.concepto };
  });
  lote.total = round2(lote.lineas.reduce((t, x) => t + x.total, 0));
  return lote;
}

export function volverPendiente(progIds) {
  // Los intereses que iban en el archivo vuelven a la casilla del grupo original.
  for (const id of progIds) {
    const e = envioDe(id), p = datos().programaciones[id], f = p && factura(p.facturaId);
    if (f && e?.extra > 0) { const k = claveOriginal(p, f); borradores[k] = { ...(borradores[k] || {}), extra: round2((borradores[k]?.extra || 0) + e.extra) }; }
  }
  guardarBorradores();
  for (const id of progIds) { const r = anotar('envio:' + id, ''); if (r.error) return r; }
  return { ok: true };
}

// ---------------------------------------------------------------- Banco BCT (1.32.0, solo Santa Eduviges)
/** Datos del proveedor para el .txt del BCT: { tipo, cedula, correoCRC, correoUSD, conceptoCRC, conceptoUSD }. */
export const bctProv = (codigo) => nota('doc:bct:' + codigo) || {};
export const guardarBctProv = (codigo, cambios) => anotar('doc:bct:' + codigo, { ...bctProv(codigo), ...cambios });
export const esBeneficiadora = (soc) => /eduviges/i.test(nombreSociedad(soc) + ' ' + (datos().sociedades[soc]?.nombre || ''));
function datosBCTLinea(codigo, moneda, b = {}) {
  const x = bctProv(codigo), otra = moneda === 'USD' ? 'CRC' : 'USD';
  const concepto = x['concepto' + moneda] || x['concepto' + otra] || 'PAGO A PROVEEDORES';
  return { tipo: x.tipo || '', cedula: x.cedula || '', correo: x['correo' + moneda] || x['correo' + otra] || '', concepto: b.concepto ?? concepto, conceptoHabitual: concepto };
}

/** Datos del BCR por sociedad: { cedula (la «Cédula jurídica» de la plantilla), ultimo (último consecutivo usado) }. */
export const bancoSoc = (soc) => nota('banco:soc:' + soc) || {};
export const guardarBancoSoc = (soc, cambios) => anotar('banco:soc:' + soc, { ...bancoSoc(soc), ...cambios });
/** Consecutivo que sigue (1-999; después de 999 vuelve a 1). */
export const siguienteConsecutivo = (soc) => ((Number(bancoSoc(soc).ultimo) || 0) % 999) + 1;

/** Datos de un proveedor dentro de un pago aplicado: { documento, archivo: {id, nombre} }. */
export const docLinea = (loteId, codigo) => nota(`doc:${loteId}:${codigo}`) || {};
export const guardarDocLinea = (loteId, codigo, cambios) => anotar(`doc:${loteId}:${codigo}`, { ...docLinea(loteId, codigo), ...cambios });
/** Comprobante general del débito (solo uso interno): { id, nombre }. */
export const adjLote = (loteId) => nota('adj:lote:' + loteId);
export const guardarAdjLote = (loteId, archivo) => anotar('adj:lote:' + loteId, archivo);
/** PDF de la factura (el que llegó por correo a «Recibidas»): { id, nombre }. */
export const pdfFactura = (facturaId) => nota('adj:fact:' + facturaId);
// ---------------------------------------------------------------- Anular facturas (1.30.0, solo administrador)
/** Se puede anular: sin pagos, abonos ni notas de crédito, y sin programar. */
export const puedeAnular = (f) => esAdmin() && !!f && !movimientosDe(f).length && !programacionDe(f);
export function anularFactura(id, motivo) {
  const f = factura(id);
  if (!esAdmin()) return { error: 'Solo el administrador puede anular facturas' };
  if (!f) return { error: 'La factura no existe' };
  if (movimientosDe(f).length) return { error: 'La factura tiene pagos o notas de crédito: corrija primero esos movimientos' };
  if (programacionDe(f)) return { error: 'La factura está programada: quítela primero de Por aplicar' };
  return anotar('doc:anulada:' + id, { motivo: String(motivo || '').trim() || 'Sin motivo', por: Sync.estado.sesion?.nombre || '', fecha: new Date().toISOString() });
}
export function restaurarFactura(id) {
  if (!esAdmin()) return { error: 'Solo el administrador puede restaurar facturas' };
  return anotar('doc:anulada:' + id, '');
}
export const listaAnuladas = () => Object.values(datos().anuladas || {})
  .sort((a, b) => String(b.anulada?.fecha || '').localeCompare(String(a.anulada?.fecha || '')));
export const guardarPdfFactura = (facturaId, archivo) => anotar('adj:fact:' + facturaId, archivo);
/** PDF propio de un movimiento (p. ej. la nota de crédito): { id, nombre }. */
export const pdfMov = (movId) => nota('adj:mov:' + movId);
export const guardarPdfMov = (movId, archivo) => anotar('adj:mov:' + movId, archivo);
/** PDF subido a mano para una factura de «Recibidas» que llegó sin PDF: { id, nombre }. */
export const pdfRecibida = (clave) => nota('adj:rec:' + clave);
export const guardarPdfRecibida = (clave, archivo) => anotar('adj:rec:' + clave, archivo);

/** Comprobante para ver desde un movimiento: el individual del proveedor o, si no hay, el general (interno). */
export function comprobanteDe(m) {
  const propio = m?.id ? pdfMov(m.id) : null;
  if (propio?.id) return { ...propio, individual: true };
  if (!m?.loteId) return null;
  const f = factura(m.facturaId);
  const ind = f ? docLinea(m.loteId, f.codigo).archivo : null;
  if (ind?.id) return { ...ind, individual: true };
  const gen = adjLote(m.loteId);
  return gen?.id ? { ...gen, individual: false } : null;
}

/** Parte de un lote: solo los proveedores indicados. */
export function subLote(l, codigos) {
  const lineas = l.lineas.filter((ln) => codigos.includes(ln.codigo));
  return { ...l, lineas, total: round2(lineas.reduce((t, x) => t + x.total, 0)) };
}

// ---------------------------------------------------------------- Pago autorizado por Norman
// Norman indica de palabra que se pague o abone una factura y se paga de inmediato.
// Por dentro es un pago programado y aplicado en el mismo momento: queda con comprobante,
// lote y bitácora como cualquier otro, y la nota de la programación dice "Autorizado por Norman".

export const NOTA_NORMAN = 'Autorizado por Norman';
export const NOTA_PAGAR_AHORA = 'Pagar ahora';
export const esAutorizadoNorman = (p) => String(p?.nota || '').startsWith(NOTA_NORMAN) || String(p?.nota || '').startsWith(NOTA_PAGAR_AHORA);

/** Lote de una sola factura (para el .txt del banco y para aplicar). */
export function loteDirecto(f, monto, fecha, descripcion) {
  const lote = { clave: 'directo|' + f.id, sociedad: f.sociedad, moneda: f.moneda, fecha };
  const ln = completarLinea(lote, { codigo: f.codigo, items: [{ p: { id: null, monto: round2(monto) }, f }] });
  if (descripcion != null && String(descripcion).trim()) ln.descripcion = String(descripcion).trim();
  lote.lineas = [ln];
  lote.total = ln.total;
  lote.cuentaDebito = datos().sociedades[f.sociedad]?.[f.moneda === 'USD' ? 'cuentaUSD' : 'cuentaCRC'] || '';
  return lote;
}

export function pagarAutorizadoNorman(f, { monto, fecha, comprobante, nota, descripcion }) {
  return pagoDirecto(f, { monto, fecha, comprobante, descripcion, notaProg: NOTA_PAGAR_AHORA + ' · manual' + (nota ? ' · ' + String(nota).trim() : '') });
}

/** Pagar ahora por banco: se programa para hoy, queda «enviado al banco» y se devuelve el lote para el .txt. */
export function pagarAhoraBanco(f, { monto, fecha, nota, descripcion, consecutivo, banco, concepto }) {
  monto = round2(monto);
  const ya = programacionDe(f);
  if (ya) return { error: `Esta factura ya está programada por ${ya.por}. Aplíquela o devuélvala en «Por aplicar» primero.` };
  if (!(monto > 0)) return { error: 'Monto inválido' };
  if (monto > saldo(f) + 0.004) return { error: 'El monto es mayor que el saldo' };
  const progId = Sync.nuevoId();
  const r = Sync.ejecutar({ tipo: 'programar', fechaPago: fecha, nota: NOTA_PAGAR_AHORA + ' · banco' + (nota ? ' · ' + String(nota).trim() : ''), items: [{ progId, facturaId: f.id, monto }] });
  if (r.error) return r;
  const m = marcarEnviado([progId], consecutivo, banco);
  if (m.error) return m;
  if (descripcion != null && String(descripcion).trim()) guardarBorrador([f.sociedad, f.moneda, fecha].join('|'), f.codigo, { descripcion: String(descripcion).trim() });
  if (concepto != null && String(concepto).trim()) guardarBorrador([f.sociedad, f.moneda, fecha].join('|'), f.codigo, { concepto: String(concepto).trim() });
  const lote = loteDirecto(f, monto, fecha, descripcion);
  if (concepto != null && String(concepto).trim()) lote.lineas[0].concepto = String(concepto).trim();
  return { ok: true, lote };
}

/** Programa y aplica en un solo paso el pago (o abono) de una factura. */
function pagoDirecto(f, { monto, fecha, comprobante, descripcion, notaProg }) {
  monto = round2(monto);
  const ya = programacionDe(f);
  if (ya) return { error: `Esta factura ya está programada por ${ya.por}. Aplíquela o devuélvala en «Por aplicar» primero.` };
  if (!(monto > 0)) return { error: 'Monto inválido' };
  if (monto > saldo(f) + 0.004) return { error: 'El monto es mayor que el saldo' };
  if (!fecha) return { error: 'Falta la fecha de pago' };
  if (!String(comprobante || '').trim()) return { error: 'Falta el número de comprobante' };
  const progId = Sync.nuevoId();
  const r1 = Sync.ejecutar({
    tipo: 'programar', fechaPago: fecha, nota: notaProg,
    items: [{ progId, facturaId: f.id, monto }],
  });
  if (r1.error) return r1;
  const lote = loteDirecto(f, monto, fecha, descripcion);
  const ln = lote.lineas[0];
  const loteId = Sync.nuevoId();
  const r2 = Sync.ejecutar({
    tipo: 'aplicarLote', loteId, comprobante: String(comprobante).trim(), fecha,
    sociedad: f.sociedad, moneda: f.moneda, progIds: [progId], extras: [],
    lineas: [{ codigo: ln.codigo, total: ln.total, extra: 0, descripcion: ln.descripcion, documentos: [f.documento] }],
  });
  if (r2.error) { Sync.ejecutar({ tipo: 'quitarProgramacion', progId, motivo: 'No se pudo aplicar' }); return r2; }
  return { ok: true, tipo: saldo(f) <= 0.004 ? 'pago' : 'abono', avisos: r2.avisos || [], loteId, codigo: f.codigo };
}

// ---------------------------------------------------------------- Pagar varias facturas juntas (1.23)
// Desde «Facturas»: varias facturas del mismo proveedor, sociedad y moneda, por su saldo completo,
// en una sola transferencia (Banco .txt) o con un solo comprobante (Manual).

/** Revisa que las facturas se puedan pagar juntas. Devuelve el texto del problema o ''. */
export function problemaVarias(fs) {
  if (!fs.length) return 'No hay facturas marcadas';
  const f0 = fs[0];
  // 1.33.0: pueden ser de varios proveedores (una línea del .txt por proveedor), pero de la misma sociedad y moneda.
  if (fs.some((f) => f.sociedad !== f0.sociedad || f.moneda !== f0.moneda)) return 'Solo se pueden pagar juntas facturas de la misma sociedad y moneda (el archivo sale de una sola cuenta)';
  const prog = fs.find((f) => programacionDe(f));
  if (prog) return `La factura ${prog.documento} ya está programada: se aplica en «Por aplicar»`;
  const sin = fs.find((f) => !(saldo(f) > 0.004));
  if (sin) return `La factura ${sin.documento} no tiene saldo`;
  return '';
}

/** Proveedores (códigos) de las facturas marcadas, en el orden en que aparecen. */
export const codigosDe = (fs) => [...new Set(fs.map((f) => String(f.codigo)))];

/**
 * Lote de facturas de una sociedad y moneda: una línea del .txt por proveedor, cada factura por su saldo.
 * `descs` y `conceptos`: { codigo: texto } para cambiar la descripción del banco o el concepto BCT de cada proveedor.
 */
export function loteVarias(fs, fecha, descs = {}, conceptos = {}) {
  const f0 = fs[0];
  const lote = { clave: [f0.sociedad, f0.moneda, fecha].join('|'), sociedad: f0.sociedad, moneda: f0.moneda, fecha };
  lote.lineas = codigosDe(fs).map((cod) => {
    const suyas = fs.filter((f) => String(f.codigo) === cod);
    const ln = completarLinea({ ...lote, clave: 'varias|' + suyas.map((f) => f.id).join(',') }, { codigo: suyas[0].codigo, items: suyas.map((f) => ({ p: { id: null, monto: round2(saldo(f)) }, f })) });
    if (String(descs[cod] ?? '').trim()) ln.descripcion = String(descs[cod]).trim();
    if (String(conceptos[cod] ?? '').trim()) ln.concepto = String(conceptos[cod]).trim();
    return ln;
  });
  lote.total = round2(lote.lineas.reduce((t, ln) => t + ln.total, 0));
  lote.cuentaDebito = datos().sociedades[f0.sociedad]?.[f0.moneda === 'USD' ? 'cuentaUSD' : 'cuentaCRC'] || '';
  return lote;
}

function programarVarias(fs, fecha, nota) {
  const items = fs.map((f) => ({ progId: Sync.nuevoId(), facturaId: f.id, monto: round2(saldo(f)) }));
  const r = Sync.ejecutar({ tipo: 'programar', fechaPago: fecha, nota, items });
  if (r.error) return r;
  if ((r.avisos || []).length) {
    for (const it of items) if (datos().programaciones[it.progId]?.estado === 'programado') Sync.ejecutar({ tipo: 'quitarProgramacion', progId: it.progId, motivo: 'No se pudo programar todo junto' });
    return { error: r.avisos.join(' · ') };
  }
  return { ok: true, items };
}

/** Banco: se programan para la fecha, quedan «enviado al banco» con un mismo envío y se devuelve el lote para el .txt. */
export function pagarVariasBanco(fs, { fecha, descs = {}, conceptos = {}, consecutivo, banco }) {
  const pr = problemaVarias(fs);
  if (pr) return { error: pr };
  const lote = loteVarias(fs, fecha, descs, conceptos);
  const r = programarVarias(fs, fecha, NOTA_PAGAR_AHORA + ' · banco · ' + fs.length + ' facturas');
  if (r.error) return r;
  const m = marcarEnviado(r.items.map((x) => x.progId), consecutivo, banco);
  if (m.error) return m;
  // Lo escrito en la ventana queda para «Descargar archivo otra vez» en Por aplicar.
  for (const ln of lote.lineas) {
    const b = {};
    if (String(descs[ln.codigo] ?? '').trim()) b.descripcion = ln.descripcion;
    if (String(conceptos[ln.codigo] ?? '').trim()) b.concepto = ln.concepto;
    if (Object.keys(b).length) guardarBorrador(lote.clave, ln.codigo, b);
  }
  return { ok: true, lote };
}

/** Manual: se programan y se aplican en un paso, con un solo comprobante y fecha. */
export function pagarVariasManual(fs, { fecha, comprobante }) {
  const pr = problemaVarias(fs);
  if (pr) return { error: pr };
  if (codigosDe(fs).length > 1) return { error: 'Manual se paga proveedor por proveedor: deje marcadas solo las facturas de uno' };
  if (!fecha) return { error: 'Falta la fecha del comprobante' };
  if (!String(comprobante || '').trim()) return { error: 'Falta el número de comprobante' };
  const lote = loteVarias(fs, fecha);
  const ln = lote.lineas[0];
  const r = programarVarias(fs, fecha, NOTA_PAGAR_AHORA + ' · manual · ' + fs.length + ' facturas');
  if (r.error) return r;
  const loteId = Sync.nuevoId();
  const r2 = Sync.ejecutar({
    tipo: 'aplicarLote', loteId, comprobante: String(comprobante).trim(), fecha,
    sociedad: lote.sociedad, moneda: lote.moneda, progIds: r.items.map((x) => x.progId), extras: [],
    lineas: [{ codigo: ln.codigo, total: ln.total, extra: 0, descripcion: ln.descripcion, documentos: fs.map((f) => f.documento) }],
  });
  if (r2.error) { for (const it of r.items) Sync.ejecutar({ tipo: 'quitarProgramacion', progId: it.progId, motivo: 'No se pudo aplicar' }); return r2; }
  return { ok: true, avisos: r2.avisos || [], loteId, codigo: ln.codigo };
}

/** Pagos autorizados por Norman de los últimos `dias` días, del más reciente al más antiguo. */
export function autorizadosNorman(dias = 30) {
  const desde = new Date(Date.now() - dias * 864e5).toISOString();
  return Object.values(datos().programaciones)
    .filter((p) => esAutorizadoNorman(p) && p.estado === 'aplicado' && String(p.creado) >= desde)
    .map((p) => ({ p, f: factura(p.facturaId) }))
    .filter((x) => x.f)
    .sort((a, b) => String(b.p.creado).localeCompare(String(a.p.creado)));
}

/** Revisa que el lote se pueda pasar al banco. Devuelve la lista de problemas. */
export function problemasLote(lote) {
  const out = [];
  const mon = lote.moneda === 'USD' ? 'dólares' : 'colones';
  if (!bancoSoc(lote.sociedad).cedula) out.push(`Falta la cédula jurídica de ${nombreSociedad(lote.sociedad)} para el BCR (Configuración → Sociedades).`);
  if (!cfg('controlEncabezado')) out.push('Falta la cédula del empleado que sube el archivo (Configuración → Banco).');
  if (!lote.cuentaDebito) out.push(`Falta la cuenta IBAN en ${mon} de ${nombreSociedad(lote.sociedad)} (Configuración).`);
  else if (L.errorIBAN(lote.cuentaDebito)) out.push(`La cuenta de ${nombreSociedad(lote.sociedad)} no es un IBAN válido.`);
  for (const ln of lote.lineas) {
    if (!ln.iban) out.push(`${ln.prov.nombre} no tiene IBAN en ${mon}.`);
    else if (L.errorIBAN(ln.iban)) out.push(`El IBAN de ${ln.prov.nombre} no es válido.`);
  }
  return out;
}

// ---------------------------------------------------------------- Facturas y catálogos

export const nuevaFactura = (campos) => Sync.ejecutar({ tipo: 'nuevaFactura', factura: { id: Sync.nuevoId(), ...campos } });
/**
 * Abono o nota de crédito registrado desde la ventana de la factura.
 * El script publicado no acepta la operación "movimiento" (su tipo se confunde con el del abono),
 * así que se registra como un pago de una sola factura programado y aplicado a la vez.
 */
export const NOTA_NC = 'Nota de crédito';
export const NOTA_MANUAL = 'Registrado en la factura';
export function registrarMovimiento(facturaId, m) {
  const f = factura(facturaId);
  if (!f) return { error: 'La factura no existe' };
  const nc = m.tipo === 'nc';
  // Nota de crédito: movimiento propio de la factura (no pasa por el banco ni por Lotes).
  if (nc) {
    if (!String(m.comprobante || '').trim()) return { error: 'Falta el número de la nota de crédito' };
    const movId = Sync.nuevoId();
    const r = Sync.ejecutar({ tipo: 'movimiento', tipoMov: 'nc', movId, facturaId, monto: round2(m.monto), fecha: m.fecha, comprobante: String(m.comprobante).trim() });
    return r.error ? r : { ...r, ok: true, movId };
  }
  return pagoDirecto(f, {
    monto: m.monto, fecha: m.fecha, comprobante: m.comprobante, notaProg: nc ? NOTA_NC : NOTA_MANUAL,
    descripcion: nc ? `Nota de credito ${m.comprobante || ''}` : undefined,
  });
}
export const actualizarFactura = (id, cambios) => Sync.ejecutar({ tipo: 'editarFactura', id, cambios });
/** Proveedores con facturas por pagar en una moneda sin cuenta IBAN: [{ prov, falta: ['CRC'|'USD'], n }]. */
export function faltaIban() {
  const m = new Map();
  for (const f of conSaldo()) {
    const p = proveedor(f.codigo);
    if (p[f.moneda === 'USD' ? 'ibanUSD' : 'ibanCRC']) continue;
    if (!m.has(f.codigo)) m.set(f.codigo, { prov: p, falta: new Set(), n: 0 });
    const x = m.get(f.codigo); x.falta.add(f.moneda); x.n++;
  }
  return [...m.values()].map((x) => ({ ...x, falta: [...x.falta] })).sort((a, b) => a.prov.nombre.localeCompare(b.prov.nombre));
}
/** Códigos ocultos porque se unieron a otro (1.20). */
export const unidoA = (codigo) => {
  const u = datos().config['unido:' + codigo]?.valor || '';
  if (!u) return '';
  // 1.26.1: un código que se unió a otro y después se volvió a usar para un proveedor distinto.
  const r = nota('doc:reuso:' + codigo);
  return r && String(r.antes) === String(u) ? '' : u;
};
/** El código está ocupado solo por un repetido ya unido a otro y sin facturas: se puede volver a usar. */
export function codigoReutilizable(codigo) {
  const c = String(codigo || '').trim();
  return !!(c && datos().proveedores[c] && unidoA(c) && !Object.values(datos().facturas).some((f) => String(f.codigo) === c));
}
/** Crea un proveedor; si el código es un repetido ya unido y sin facturas, lo vuelve a usar para este proveedor. */
export function crearProveedorConCodigo(codigo, datosProv) {
  const c = String(codigo || '').trim();
  if (codigoReutilizable(c)) {
    const antes = unidoA(c);
    const r = guardarProveedor(c, datosProv, false);
    if (r.error) return r;
    return anotar('doc:reuso:' + c, { antes, fecha: new Date().toISOString() });
  }
  return guardarProveedor(c, datosProv, true);
}
/** Proveedores visibles (sin los códigos unidos a otro). */
export const proveedoresActivos = () => Object.values(datos().proveedores).filter((p) => !unidoA(p.codigo));
const nombreClave = (n) => String(n || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[^A-Z0-9]+/g, '');
/** Grupos de proveedores con el mismo nombre y varios códigos: [{ nombre, codigos: [...] }] (de menor a mayor). */
export function proveedoresRepetidos() {
  const m = new Map();
  for (const p of proveedoresActivos()) {
    const k = nombreClave(p.nombre);
    if (!m.has(k)) m.set(k, []);
    m.get(k).push(p);
  }
  return [...m.values()].filter((l) => l.length > 1)
    .map((l) => ({ nombre: l[0].nombre, codigos: l.map((p) => p.codigo).sort((x, y) => Number(x) - Number(y) || String(x).localeCompare(String(y))) }));
}
export const unirProveedores = (a, de) => Sync.ejecutar({ tipo: 'unirProveedores', a: String(a), de: de.map(String) });
export const guardarProveedor = (codigo, datosProv, nuevo) => Sync.ejecutar({ tipo: 'guardarProveedor', codigo, datos: datosProv, nuevo });
export const guardarSociedad = (clave, d) => Sync.ejecutar({ tipo: 'guardarSociedad', clave, datos: d });
export const guardarConfig = (cambios) => Sync.ejecutar({ tipo: 'guardarConfig', cambios });

export function siguienteCodigoProveedor() {
  return String(Math.max(0, ...Object.keys(datos().proveedores).map(Number).filter(Number.isFinite)) + 1);
}

/** Convierte el resultado del importador al formato de la hoja. */
export function paqueteImportacion(res) {
  const facturas = [], movimientos = [];
  for (const f of res.facturas) {
    const { movimientos: movs, proveedorExcel, ...resto } = f;
    facturas.push({ ...resto, proveedor: proveedorExcel, creadaPor: 'Excel' });
    for (const m of movs) movimientos.push({ ...m, facturaId: f.id, programadoPor: '', loteId: '' });
  }
  return {
    facturas, movimientos,
    proveedores: Object.values(res.proveedores),
    sociedades: Object.values(res.sociedades).map((s) => ({ clave: s.nombre, corto: s.corto, cuentaCRC: '', cuentaUSD: '', descripcionBanco: '' })),
  };
}
