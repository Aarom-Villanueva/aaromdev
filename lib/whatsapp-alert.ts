/* ---------------------------------------------------------------------------------
 * Aviso a TU WhatsApp cuando alguien deja sus datos, con CallMeBot (gratis, uso personal:
 * solo puede escribirte a ti, no a tus clientes).
 *
 * Activación (una vez):
 *  1. Guarda en tus contactos el número del bot que indica https://www.callmebot.com/blog/free-api-whatsapp-messages/
 *  2. Envíale por WhatsApp: I allow callmebot to send me messages
 *  3. Te responde con tu apikey.
 *
 * Variables de entorno:
 *   CALLMEBOT_PHONE   tu número con código de país, sin espacios (ej. +51987164141)
 *   CALLMEBOT_APIKEY  la apikey que te mandó el bot
 * --------------------------------------------------------------------------------- */

export async function sendWhatsAppAlert(text: string): Promise<boolean> {
  const phone = process.env.CALLMEBOT_PHONE;
  const apikey = process.env.CALLMEBOT_APIKEY;
  if (!phone || !apikey) return false;

  const url = new URL('https://api.callmebot.com/whatsapp.php');
  url.searchParams.set('phone', phone);
  url.searchParams.set('apikey', apikey);
  url.searchParams.set('text', text.slice(0, 1500));

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10_000);
  try {
    const response = await fetch(url, { signal: controller.signal });
    const body = await response.text();
    // CallMeBot responde 200 incluso con algunos errores; los indica en el texto.
    return response.ok && !/error|invalid|not allowed/i.test(body.slice(0, 500));
  } catch {
    return false;
  } finally {
    clearTimeout(timeout);
  }
}
