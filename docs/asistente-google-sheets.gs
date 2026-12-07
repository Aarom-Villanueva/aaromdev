/**
 * ASISTENTE DE LA WEB → GOOGLE SHEETS + GMAIL
 *
 * Qué hace:
 *  - Pestaña "Visitantes": una fila por persona que usó el chat. Ahí ves qué necesitaba,
 *    si llegó a ver un precio y si se fue sin dejar sus datos (filtra "Vio precio = Sí" y
 *    "Dejó sus datos = No" para ver a quién le pareció caro o no se convenció).
 *  - Pestaña "Conversaciones": cada pregunta del visitante y la respuesta del asistente.
 *  - Pestaña "Clientes": quien dejó sus datos para contratar, con el resumen de la IA.
 *  El aviso inmediato te llega a tu WhatsApp desde la web (CallMeBot). Si además quieres
 *  un correo, pon SEND_EMAIL = true.
 *
 * Instalación (una sola vez):
 *  1. Crea una hoja nueva en sheets.google.com, por ejemplo "Clientes de mi web".
 *  2. Menú Extensiones → Apps Script. Borra lo que haya y pega TODO este archivo.
 *  3. Guarda (icono de disco). Arriba elige la función "configurar" y dale a Ejecutar:
 *     Google te pedirá permisos: acéptalos con tu cuenta. En el registro de ejecución
 *     aparece tu clave secreta (se guarda sola en el script, no hay que escribirla aquí).
 *  4. Elige la función "probar" y Ejecutar: debe aparecer una fila de prueba en
 *     "Visitantes", "Conversaciones" y "Clientes" (bórralas luego).
 *  5. Implementar → Nueva implementación → tipo "Aplicación web".
 *     Ejecutar como: Yo. Quién tiene acceso: Cualquier usuario.
 *     Copia la URL que termina en /exec.
 *  6. En Vercel pon esa URL en LEADS_WEBHOOK_URL y la clave del paso 3 en LEADS_WEBHOOK_SECRET.
 *     Si olvidaste la clave, ejecuta "verClave".
 *
 * Si cambias este script, vuelve a Implementar → Gestionar implementaciones → editar →
 * Nueva versión, para que la URL use el código nuevo.
 */

/** La clave secreta vive en las propiedades del script, no en el código. */
function secret() {
  return PropertiesService.getScriptProperties().getProperty('SECRET') || '';
}

/** Ejecuta esto una vez: crea la clave secreta y la muestra en el registro. */
function configurar() {
  let value = secret();
  if (!value) {
    value = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
    PropertiesService.getScriptProperties().setProperty('SECRET', value);
  }
  Logger.log('Tu clave secreta (LEADS_WEBHOOK_SECRET): ' + value);
}

function verClave() {
  Logger.log('LEADS_WEBHOOK_SECRET: ' + (secret() || '(aún no creada: ejecuta configurar)'));
}
const SEND_EMAIL = true;
const NOTIFY_EMAIL = 'aaromvillanueva18@gmail.com';

const CHAT_HEADERS = ['Fecha', 'Conversación', 'Origen', 'Pregunta del visitante', 'Respuesta del asistente', '¿Vio precio?', '¿Se mostró el formulario?'];
const VISITOR_HEADERS = ['Primera visita', 'Última actividad', 'Conversación', 'Origen', 'Mensajes', 'Primera pregunta (lo que buscaba)', 'Última pregunta', 'Vio precio', 'Se le ofreció contacto', 'Dejó sus datos', 'Nombre', 'Notas'];
const LEAD_HEADERS = ['Fecha', 'Estado', 'Nombre', 'Negocio', 'WhatsApp', 'Correo', 'Le interesa', 'Origen', 'Resumen', 'Conversación', 'ID conversación'];

function doPost(e) {
  let data;
  try {
    data = JSON.parse(e.postData.contents);
  } catch (err) {
    return reply({ ok: false, error: 'json' });
  }
  if (!data || !secret() || data.secret !== secret()) return reply({ ok: false, error: 'secret' });

  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const now = Utilities.formatDate(new Date(), 'America/Lima', 'yyyy-MM-dd HH:mm');
    if (data.type === 'chat') {
      sheet('Conversaciones', CHAT_HEADERS).appendRow(
        [now, data.sessionId, data.source, data.question, data.reply, data.sawPrice ? 'Sí' : 'No', data.contactShown ? 'Sí' : 'No'].map(safe)
      );
      updateVisitor(data.sessionId, now, function (row, isNew) {
        if (isNew) {
          row[0] = now; row[2] = data.sessionId; row[3] = data.source; row[4] = 0;
          row[5] = data.question; row[7] = 'No'; row[8] = 'No'; row[9] = 'No';
        }
        row[1] = now;
        row[4] = Number(row[4] || 0) + 1;
        row[6] = data.question;
        if (data.sawPrice) row[7] = 'Sí';
        if (data.contactShown) row[8] = 'Sí';
      });
      return reply({ ok: true });
    }
    if (data.type === 'lead') {
      const phone = String(data.phone || '');
      sheet('Clientes', LEAD_HEADERS).appendRow(
        [now, 'Nuevo', data.name, data.business, '+' + phone, data.email, data.interest, data.source, data.summary, data.transcript, data.sessionId].map(safe)
      );
      updateVisitor(data.sessionId, now, function (row, isNew) {
        if (isNew) {
          row[0] = now; row[2] = data.sessionId; row[3] = data.source; row[4] = 0;
          row[5] = '(fue directo al formulario)'; row[7] = 'No'; row[8] = 'Sí';
        }
        row[1] = now; row[9] = 'Sí'; row[10] = data.name;
      });
      if (SEND_EMAIL) MailApp.sendEmail({
        to: NOTIFY_EMAIL,
        subject: '🟢 Quiere contratar: ' + data.name + (data.business ? ' (' + data.business + ')' : ''),
        body: [
          'Alguien dejó sus datos en el asistente de tu web.',
          '',
          'Nombre: ' + data.name,
          'Negocio: ' + (data.business || 'no indicó'),
          'WhatsApp: +' + phone + '  →  https://wa.me/' + phone,
          data.email ? 'Correo: ' + data.email : '',
          'Le interesa: ' + data.interest,
          'Llegó desde: ' + data.source,
          '',
          data.summary ? 'RESUMEN\n' + data.summary + '\n' : '',
          'CONVERSACIÓN',
          data.transcript || '(sin conversación: fue directo al formulario)',
          '',
          'Todo queda guardado en la pestaña "Clientes" de tu hoja.',
        ].filter(String).join('\n'),
      });
      return reply({ ok: true });
    }
    return reply({ ok: false, error: 'type' });
  } finally {
    lock.releaseLock();
  }
}

/** Ejecuta esto una vez desde el editor para dar permisos y comprobar que todo funciona. */
function probar() {
  doPost({
    postData: {
      contents: JSON.stringify({
        secret: secret(), type: 'chat', sessionId: 'prueba', source: 'prueba',
        question: '¿Cuánto cuesta una tienda online?', reply: 'Desde S/1,499 hasta el 10 de diciembre.', sawPrice: true, contactShown: false,
      }),
    },
  });
  const result = doPost({
    postData: {
      contents: JSON.stringify({
        secret: secret(), type: 'lead', sessionId: 'prueba', source: 'prueba', interest: 'Prueba del asistente',
        name: 'Cliente de prueba', business: 'Tienda de prueba', phone: '51900000000', email: '',
        summary: 'Rubro: prueba\nNecesita: comprobar la instalación\nServicio sugerido: ninguno\nInterés: bajo, es una prueba',
        transcript: 'Cliente: Hola\nAsistente: ¡Hola! Esto es una prueba.',
      }),
    },
  });
  Logger.log(result.getContent());
}

/** Crea o actualiza la fila del visitante en "Visitantes" (una por conversación). */
function updateVisitor(sessionId, now, edit) {
  const tab = sheet('Visitantes', VISITOR_HEADERS);
  const id = String(sessionId || 'sin-id');
  const found = tab.getRange('C:C').createTextFinder(id).matchEntireCell(true).findNext();
  const isNew = !found || id === 'sin-id';
  const rowIndex = isNew ? tab.getLastRow() + 1 : found.getRow();
  const row = isNew ? new Array(VISITOR_HEADERS.length).fill('') : tab.getRange(rowIndex, 1, 1, VISITOR_HEADERS.length).getValues()[0];
  edit(row, isNew);
  tab.getRange(rowIndex, 1, 1, VISITOR_HEADERS.length).setValues([row.map(safe)]);
}

function sheet(name, headers) {
  const book = SpreadsheetApp.getActiveSpreadsheet();
  let tab = book.getSheetByName(name);
  if (!tab) {
    tab = book.insertSheet(name);
    tab.appendRow(headers);
    tab.setFrozenRows(1);
    tab.getRange(1, 1, 1, headers.length).setFontWeight('bold');
  }
  return tab;
}

/** Evita que un texto que empiece con = + - @ se ejecute como fórmula en la hoja. */
function safe(value) {
  const text = value === undefined || value === null ? '' : String(value).slice(0, 5000);
  return /^[=+\-@]/.test(text) ? "'" + text : text;
}

function reply(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
