import { NextResponse } from 'next/server';
import { cleanSessionId, cleanSource, saveToSheet } from '@/lib/leads-store';
import { clientIp, createRateLimiter, sameOrigin } from '@/lib/rate-limit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Guarda cada intercambio del chat en Google Sheets. El navegador lo llama después de
 * mostrar la respuesta, para que guardar no haga más lento el chat. */
const limited = createRateLimiter(20, 60 * 1000);

function clean(value: unknown, max: number): string {
  return typeof value === 'string' ? value.replace(/[\u0000-\u0009\u000B-\u001F\u007F]+/g, ' ').trim().slice(0, max) : '';
}

export async function POST(request: Request) {
  if (!sameOrigin(request)) return NextResponse.json({ error: 'forbidden' }, { status: 403 });
  if (limited(clientIp(request))) return NextResponse.json({ error: 'rate_limited' }, { status: 429 });

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: 'invalid' }, { status: 400 });
  }

  const question = clean(body.question, 500);
  const reply = clean(body.reply, 2000);
  if (!question || !reply) return NextResponse.json({ error: 'invalid' }, { status: 400 });

  const saved = await saveToSheet({
    type: 'chat',
    sessionId: cleanSessionId(body.sessionId),
    source: cleanSource(body.source),
    question,
    reply,
    contactShown: body.contactShown === true,
    sawPrice: /S\/\s?\d/.test(reply),
  });
  return NextResponse.json({ ok: saved });
}
