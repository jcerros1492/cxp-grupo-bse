// =====================================================================================
// RESPALDO SEMANAL (versión 1.38.1)
// Todos los viernes a las 5 p.m. (hora de Costa Rica) guarda en la carpeta de Drive
// «Respaldos CxP» de esta cuenta:
//   · una copia de la hoja «CXP Grupo BSE» (Google Sheets), y
//   · la misma información en Excel (.xlsx).
// Guarda los últimos 12 viernes de cada uno y borra los más viejos (van a la papelera de Drive).
// No toca la hoja original ni la aplicación.
//
// Se instala UNA vez: elegir «instalarRespaldo» arriba y tocar «Ejecutar» (con cxp.grupobse@gmail.com).
// =====================================================================================

var RESPALDO_CARPETA = 'Respaldos CxP';
var RESPALDO_GUARDAR = 12;          // cuántos viernes se guardan
var RESPALDO_HORA = 17;             // 5 p.m.
var RESPALDO_ZONA = 'America/Costa_Rica';

/** Ejecutar UNA vez: programa el respaldo de los viernes y hace uno de prueba ya mismo. */
function instalarRespaldo() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'respaldoSemanal') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('respaldoSemanal').timeBased()
    .onWeekDay(ScriptApp.WeekDay.FRIDAY).atHour(RESPALDO_HORA).nearMinute(0)
    .inTimezone(RESPALDO_ZONA).create();
  respaldoSemanal();
  Logger.log('Listo: respaldo programado todos los viernes a las 5 p.m. y primer respaldo hecho en la carpeta «' + RESPALDO_CARPETA + '».');
}

/** Lo llama el reloj cada viernes (también se puede ejecutar a mano). */
function respaldoSemanal() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var carpeta = carpetaRespaldo_();
  var hoy = Utilities.formatDate(new Date(), RESPALDO_ZONA, 'yyyy-MM-dd');
  var nombre = 'Respaldo CxP ' + hoy;

  // 1) Copia de la hoja (Google Sheets)
  DriveApp.getFileById(ss.getId()).makeCopy(nombre, carpeta);

  // 2) La misma información en Excel
  var url = 'https://docs.google.com/spreadsheets/d/' + ss.getId() + '/export?format=xlsx';
  var resp = UrlFetchApp.fetch(url, { headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() }, muteHttpExceptions: true });
  if (resp.getResponseCode() === 200) {
    carpeta.createFile(resp.getBlob().setName(nombre + '.xlsx'));
  } else {
    Logger.log('No se pudo crear el Excel (código ' + resp.getResponseCode() + '); la copia de la hoja sí se hizo.');
  }

  limpiarRespaldos_(carpeta);
  Logger.log('Respaldo hecho: ' + nombre);
}

function carpetaRespaldo_() {
  var it = DriveApp.getFoldersByName(RESPALDO_CARPETA);
  return it.hasNext() ? it.next() : DriveApp.createFolder(RESPALDO_CARPETA);
}

/** Deja solo los últimos RESPALDO_GUARDAR de cada tipo (hoja y Excel); los demás van a la papelera. */
function limpiarRespaldos_(carpeta) {
  var hojas = [], excels = [];
  var it = carpeta.getFiles();
  while (it.hasNext()) {
    var f = it.next();
    if (f.getName().indexOf('Respaldo CxP ') !== 0) continue;
    (/\.xlsx$/i.test(f.getName()) ? excels : hojas).push(f);
  }
  [hojas, excels].forEach(function (lista) {
    lista.sort(function (a, b) { return b.getDateCreated() - a.getDateCreated(); });
    lista.slice(RESPALDO_GUARDAR).forEach(function (f) { f.setTrashed(true); });
  });
}
