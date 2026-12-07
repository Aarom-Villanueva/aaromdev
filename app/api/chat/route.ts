import { NextResponse } from 'next/server';
import { buildSystemPrompt } from '@/lib/assistant-knowledge';
import { clientIp, createRateLimiter, sameOrigin } from '@/lib/rate-limit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 30;

/* ---------------------------------------------------------------------------------
 * Chat con IA del asistente de la web (Google Gemini, plan gratuito).
 *
 * Variables de entorno (Vercel → Settings → Environment Variables):
 *   GEMINI_API_KEY  (obligatoria) clave creada en https://aistudio.google.com
 *   GEMINI_MODEL    (opcional) por defecto "gemini-flash-lite-latest"
 *   GEMINI_FALLBACK_MODELS (opcional) respaldos separados por coma si el principal está saturado
 *
 * Sin clave, responde 503 y la web ofrece escribir por WhatsApp.
 * --------------------------------------------------------------------------------- */

const MAX_TURNS = 12;
const MAX_CHARS = 500;
const DEFAULT_MODEL = 'gemini-flash-lite-latest';
/** Modelos de respaldo si el principal está saturado. Se pueden cambiar con GEMINI_FALLBACK_MODELS (separados por coma). */
const FALLBACK_MODELS = 'gemini-3.5-flash-lite,gemini-flash-latest,gemini-3.6-flash';
const ATTEMPT_TIMEOUT_MS = 7_000;
/** Si todos los modelos están saturados, espera esto y hace una segunda vuelta. */
const RETRY_DELAY_MS = 1_500;
/** Tiempo máximo total buscando respuesta antes de rendirse. */
const TOTAL_BUDGET_MS = 22_000;
const CONTACT_TAG = '[[CONTACTO]]';
/** Antes de esta cantidad de mensajes del visitante, el formulario solo sale si lo pide. */
const MIN_TURNS_FOR_FORM = 3;
/** Frases con las que el visitante pide claramente hablar con Aarom o avanzar. */
const CONTACT_INTENT = /(hablar|contact|whats|wsp|llam|escrib|empez|empiez|contrat|me interesa|lo quiero|la quiero|c[oó]mo (hago|sigo|empiezo|empezamos|contrato|pago)|separar|agendar|mis datos|mi n[uú]mero|reuni[oó]n|videollamada)/i;

const perMinute = createRateLimiter(8, 60 * 1000);
const perDay = createRateLimiter(60, 24 * 60 * 60 * 1000);

type Turn = { role: 'user' | 'assistant'; content: string };

function parseTurns(raw: unknown): Turn[] | null {
  if (!Array.isArray(raw) || raw.length === 0) return null;
  const turns: Turn[] = [];
  for (const item of raw.slice(-MAX_TURNS)) {
    if (!item || typeof item !== 'object') return null;
    const { role, content } = item as Record<string, unknown>;
    if ((role !== 'user' && role !== 'assistant') || typeof content !== 'string') return null;
    const text = content.replace(/[\u0000-\u0008\u000B-\u001F\u007F]+/g, ' ').trim().slice(0, MAX_CHARS);
    if (text) turns.push({ role, content: text });
  }
  // Gemini exige empezar por el usuario y terminar con una pregunta del usuario.
  while (turns.length && turns[0].role !== 'user') turns.shift();
  if (!turns.length || turns[turns.length - 1].role !== 'user') return null;
  return turns;
}

export async function POST(request: Request) {
  if (!sameOrigin(request)) return NextResponse.json({ error: 'forbidden' }, { status: 403 });

  const ip = clientIp(request);
  if (perMinute(ip) || perDay(ip)) return NextResponse.json({ error: 'rate_limited' }, { status: 429 });

  let turns: Turn[] | null = null;
  try {
    turns = parseTurns(((await request.json()) as { messages?: unknown }).messages);
  } catch {
    turns = null;
  }
  if (!turns) return NextResponse.json({ error: 'invalid' }, { status: 400 });

  const key = process.env.GEMINI_API_KEY;
  if (!key) {
    console.error('[chat] Falta GEMINI_API_KEY.');
    return NextResponse.json({ error: 'unavailable' }, { status: 503 });
  }
  // Si un modelo está saturado (503), limitado (429) o tarda demasiado, se prueba el siguiente.
  const models = Array.from(
    new Set(
      [process.env.GEMINI_MODEL || DEFAULT_MODEL, ...(process.env.GEMINI_FALLBACK_MODELS ?? FALLBACK_MODELS).split(',')]
        .map((name) => name.trim())
        .filter(Boolean)
    )
  );
  const basePayload = {
    systemInstruction: { parts: [{ text: buildSystemPrompt() }] },
    contents: turns.map((turn) => ({ role: turn.role === 'assistant' ? 'model' : 'user', parts: [{ text: turn.content }] })),
  };
  // Los modelos Gemini más nuevos rechazan "temperature"; si un modelo responde 400, se reintenta sin ella.
  const withTemperature = { ...basePayload, generationConfig: { temperature: 0.2, maxOutputTokens: 300 } };
  const withoutTemperature = { ...basePayload, generationConfig: { maxOutputTokens: 300 } };

  const started = Date.now();
  let busy = false;

  /** Pide una respuesta a un modelo. Devuelve el texto, o el código de error. */
  async function ask(model: string, payload: object): Promise<{ reply?: string; status?: number }> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), ATTEMPT_TIMEOUT_MS);
    try {
      const response = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key as string },
          signal: controller.signal,
          body: JSON.stringify(payload),
        }
      );
      if (!response.ok) {
        console.error(`[chat] ${model} respondió`, response.status, (await response.text()).slice(0, 300));
        return { status: response.status };
      }
      const data = (await response.json()) as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
      const reply = (data.candidates?.[0]?.content?.parts ?? []).map((part) => part.text ?? '').join('').trim();
      return reply ? { reply } : { status: 0 };
    } catch (error) {
      console.error(`[chat] Error llamando a ${model}:`, error instanceof Error ? error.message : error);
      return { status: 0 };
    } finally {
      clearTimeout(timeout);
    }
  }

  // Dos vueltas: si en la primera todos están saturados, se espera un momento y se reintenta.
  let pending = models;
  for (let round = 0; round < 2 && pending.length; round++) {
    if (round > 0) await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS));
    const retryLater: string[] = [];
    for (const model of pending) {
      if (Date.now() - started > TOTAL_BUDGET_MS) break;
      let result = await ask(model, withTemperature);
      if (result.status === 400) result = await ask(model, withoutTemperature);
      if (result.reply) {
        const userTurns = turns.filter((turn) => turn.role === 'user');
        const lastQuestion = userTurns[userTurns.length - 1]?.content ?? '';
        // No saltar al formulario al inicio: solo si ya conversaron o si la persona lo pide.
        const showContact =
          result.reply.includes(CONTACT_TAG) && (userTurns.length >= MIN_TURNS_FOR_FORM || CONTACT_INTENT.test(lastQuestion));
        const reply = result.reply.split(CONTACT_TAG).join('').trim();
        return NextResponse.json({ reply, showContact });
      }
      // 401/403 = la clave no sirve: ningún modelo lo va a arreglar.
      if (result.status === 401 || result.status === 403) {
        return NextResponse.json({ error: 'unavailable' }, { status: 503 });
      }
      if (result.status === 429) busy = true;
      // 404 = el modelo ya no existe: no vale la pena reintentarlo.
      if (result.status !== 404 && result.status !== 400) retryLater.push(model);
    }
    pending = retryLater;
  }

  return NextResponse.json({ error: busy ? 'busy' : 'unavailable' }, { status: 503 });
}
