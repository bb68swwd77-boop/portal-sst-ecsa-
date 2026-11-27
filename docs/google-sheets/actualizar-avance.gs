/**
 * Portal SST ECSA -> Google Sheets
 * Trae el avance de capacitación por usuario y curso y lo escribe en la pestaña "Datos".
 * Power BI lee esa pestaña. La clave se guarda en Propiedades del script (EXPORT_TOKEN),
 * nunca en este código ni en una celda.
 */

var URL_EXPORTACION = "https://ecsa-sst-backend.onrender.com/api/export/training";
var HOJA_DATOS = "Datos";
var HOJA_REGISTRO = "Registro";
var ZONA = "America/Guayaquil";

function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu("Portal SST")
    .addItem("Actualizar ahora", "actualizarAvance")
    .addItem("Programar lunes y viernes", "programarActualizacion")
    .addToUi();
}

/** Deja la actualización automática los lunes y viernes entre las 6 y las 7 de la mañana. */
function programarActualizacion() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === "actualizarAvance") ScriptApp.deleteTrigger(t);
  });
  [ScriptApp.WeekDay.MONDAY, ScriptApp.WeekDay.FRIDAY].forEach(function (dia) {
    ScriptApp.newTrigger("actualizarAvance")
      .timeBased()
      .onWeekDay(dia)
      .atHour(6)
      .inTimezone(ZONA)
      .create();
  });
  SpreadsheetApp.getActive().toast("Programado: lunes y viernes, de 6 a 7 a. m.", "Portal SST");
}

function actualizarAvance() {
  var candado = LockService.getDocumentLock();
  candado.waitLock(30000);
  try {
    var filas = Utilities.parseCsv(descargarCsv_());
    // Si no llegan datos, se conserva lo que ya había en la hoja.
    if (filas.length < 2) throw new Error("El portal no devolvió filas. No se cambió la hoja.");
    escribirDatos_(filas);
    registrar_("Correcto", filas.length - 1, "");
  } catch (e) {
    registrar_("Error", 0, e.message);
    throw e; // Google avisa por correo cuando falla una ejecución programada.
  } finally {
    candado.releaseLock();
  }
}

/** El servidor gratuito puede estar dormido: se reintenta mientras despierta. */
function descargarCsv_() {
  var clave = PropertiesService.getScriptProperties().getProperty("EXPORT_TOKEN");
  if (!clave) throw new Error("Falta EXPORT_TOKEN en Configuración del proyecto > Propiedades del script.");

  var ultimoError = "";
  for (var intento = 1; intento <= 4; intento++) {
    try {
      var r = UrlFetchApp.fetch(URL_EXPORTACION, {
        headers: { Authorization: "Bearer " + clave.trim() },
        muteHttpExceptions: true
      });
      var codigo = r.getResponseCode();
      if (codigo === 200) return r.getContentText("UTF-8");
      if (codigo === 401) { ultimoError = "La clave no coincide con la del servidor (401)."; break; }
      if (codigo === 404) { ultimoError = "La exportación está apagada: falta EXPORT_API_TOKEN en Render (404)."; break; }
      if (codigo === 429) { ultimoError = "Demasiados intentos fallidos. Espere una hora (429)."; break; }
      ultimoError = "El portal respondió con el código " + codigo + ".";
    } catch (e) {
      ultimoError = e.message;
    }
    if (intento < 4) Utilities.sleep(20000);
  }
  throw new Error(ultimoError);
}

/** Columnas del CSV del portal + "Código" y "Actualizado" al final. */
function escribirDatos_(filas) {
  var encabezado = filas[0];
  var iCorreo = encabezado.indexOf("Correo");
  var numericas = ["Progreso (%)", "Mejor puntaje", "Tiempo de conexión (min)"];
  var fechas = ["Fecha límite", "Fecha de aprobación"];
  var ahora = new Date();

  var salida = [encabezado.concat(["Código", "Actualizado"])];
  for (var f = 1; f < filas.length; f++) {
    var fila = filas[f].map(function (valor, c) {
      if (valor === "") return "";
      if (numericas.indexOf(encabezado[c]) >= 0) return Number(valor);
      if (fechas.indexOf(encabezado[c]) >= 0) return new Date(valor);
      return textoSeguro_(valor);
    });
    var correo = filas[f][iCorreo] || "";
    var codigo = /@ecsa\.local$/i.test(correo) ? correo.split("@")[0] : "";
    salida.push(fila.concat([textoSeguro_(codigo), ahora]));
  }

  var libro = SpreadsheetApp.getActive();
  var hoja = libro.getSheetByName(HOJA_DATOS) || libro.insertSheet(HOJA_DATOS);
  hoja.clearContents();
  hoja.getRange(1, 1, salida.length, salida[0].length).setValues(salida);
  hoja.getRange(1, 1, 1, salida[0].length).setFontWeight("bold");
  hoja.setFrozenRows(1);
}

/** Evita que un texto que empiece con = + - @ se interprete como fórmula. */
function textoSeguro_(valor) {
  return /^[=+\-@]/.test(valor) ? "'" + valor : valor;
}

function registrar_(resultado, filas, detalle) {
  var libro = SpreadsheetApp.getActive();
  var hoja = libro.getSheetByName(HOJA_REGISTRO);
  if (!hoja) {
    hoja = libro.insertSheet(HOJA_REGISTRO);
    hoja.appendRow(["Fecha", "Resultado", "Filas", "Detalle"]);
    hoja.setFrozenRows(1);
  }
  hoja.appendRow([new Date(), resultado, filas, textoSeguro_(detalle)]);
}
