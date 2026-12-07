import { NextResponse } from 'next/server';
import { buildSystemPrompt } from '@/lib/assistant-knowledge';
import { clientIp, createRateLimiter, sameOrigin } from '@/lib/rate-limit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/* ---------------------------------------------------------------------------------
 * Chat con IA del asistente de la web (Google Gemini, plan gratuito).
 *
 * Variables de entorno (Vercel → Settings → Environment Variables):
 *   GEMINI_API_KEY  (obligatoria) clave creada en https://aistudio.google.com
 *   GEMINI_MODEL    (opcional) por defecto "gemini-flash-lite-latest"
 *
 * Sin clave, responde 503 y la web ofrece escribir por WhatsApp.
 * --------------------------------------------------------------------------------- */

const MAX_TURNS = 12;
const MAX_CHARS = 500;
const DEFAULT_MODEL = 'gemini-flash-lite-latest';
const CONTACT_TAG = '[[CONTACTO]]';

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
  const model = process.env.GEMINI_MODEL || DEFAULT_MODEL;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15_000);
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
  const payload = {
    systemInstruction: { parts: [{ text: buildSystemPrompt() }] },
    contents: turns.map((turn) => ({ role: turn.role === 'assistant' ? 'model' : 'user', parts: [{ text: turn.content }] })),
    generationConfig: { temperature: 0.2, maxOutputTokens: 300 },
  };
  const call = (body: object) =>
    fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      signal: controller.signal,
      body: JSON.stringify(body),
    });
  try {
    const response = await call(payload);

    if (!response.ok) {
      console.error('[chat] Gemini respondió', response.status, (await response.text()).slice(0, 300));
      return NextResponse.json({ error: response.status === 429 ? 'busy' : 'unavailable' }, { status: 503 });
    }

    const data = (await response.json()) as {
      candidates?: { content?: { parts?: { text?: string }[] } }[];
    };
    let reply = (data.candidates?.[0]?.content?.parts ?? [])
      .map((part) => part.text ?? '')
      .join('')
      .trim();
    if (!reply) return NextResponse.json({ error: 'unavailable' }, { status: 503 });

    const showContact = reply.includes(CONTACT_TAG);
    reply = reply.split(CONTACT_TAG).join('').trim();
    return NextResponse.json({ reply, showContact });
  } catch (error) {
    console.error('[chat] Error llamando a Gemini:', error instanceof Error ? error.message : error);
    return NextResponse.json({ error: 'unavailable' }, { status: 503 });
  } finally {
    clearTimeout(timeout);
  }
}
