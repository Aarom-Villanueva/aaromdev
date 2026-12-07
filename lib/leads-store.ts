/* ---------------------------------------------------------------------------------
 * Guarda conversaciones y contactos en tu Google Sheets (y te avisa por Gmail),
 * a través del script de docs/asistente-google-sheets.gs.
 *
 * Variables de entorno:
 *   LEADS_WEBHOOK_URL     URL de la "aplicación web" del script (termina en /exec)
 *   LEADS_WEBHOOK_SECRET  la misma clave secreta que pusiste en el script
 * --------------------------------------------------------------------------------- */

export type SheetRecord =
  | {
      type: 'chat';
      sessionId: string;
      source: string;
      question: string;
      reply: string;
      contactShown: boolean;
      /** La respuesta incluyó un precio (S/…). */
      sawPrice: boolean;
    }
  | {
      type: 'lead';
      sessionId: string;
      source: string;
      interest: string;
      name: string;
      business: string;
      phone: string;
      email: string;
      summary: string;
      transcript: string;
    };

export function sheetConfigured(): boolean {
  return Boolean(process.env.LEADS_WEBHOOK_URL && process.env.LEADS_WEBHOOK_SECRET);
}

export async function saveToSheet(record: SheetRecord): Promise<boolean> {
  const url = process.env.LEADS_WEBHOOK_URL;
  const secret = process.env.LEADS_WEBHOOK_SECRET;
  if (!url || !secret) return false;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8_000);
  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ ...record, secret }),
      redirect: 'follow',
      signal: controller.signal,
    });
    if (!response.ok) return false;
    const data = (await response.json().catch(() => null)) as { ok?: boolean } | null;
    return data?.ok === true;
  } catch (error) {
    console.error('[sheet] No se pudo guardar:', error instanceof Error ? error.message : error);
    return false;
  } finally {
    clearTimeout(timeout);
  }
}

/** Identificador de conversación generado en el navegador. */
export function cleanSessionId(value: unknown): string {
  return typeof value === 'string' && /^[A-Za-z0-9-]{8,64}$/.test(value) ? value : 'sin-id';
}

/** De dónde llegó el visitante (tiktok, instagram, google…), corto y sin datos personales. */
export function cleanSource(value: unknown): string {
  if (typeof value !== 'string') return 'directo';
  const text = value.toLowerCase().replace(/[^a-z0-9._-]/g, '').slice(0, 40);
  return text || 'directo';
}
