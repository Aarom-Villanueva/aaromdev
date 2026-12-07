import { NextResponse } from 'next/server';
import { summarizeLead } from '@/lib/lead-summary';
import { cleanSessionId, cleanSource, saveToSheet } from '@/lib/leads-store';
import { sendWhatsAppAlert } from '@/lib/whatsapp-alert';
import { clientIp, createRateLimiter, sameOrigin } from '@/lib/rate-limit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/* ---------------------------------------------------------------------------------
 * Recibe las consultas del asistente de la web y te las manda a ti.
 *
 * Canales (configura al menos uno en las variables de entorno de Vercel):
 *   WhatsApp a tu número (recomendado): CALLMEBOT_PHONE y CALLMEBOT_APIKEY (ver lib/whatsapp-alert.ts)
 *   Google Sheets (guarda todo): LEADS_WEBHOOK_URL y LEADS_WEBHOOK_SECRET (ver docs/asistente-google-sheets.gs)
 *   Telegram: TELEGRAM_BOT_TOKEN y TELEGRAM_CHAT_ID
 *   Correo (Resend): RESEND_API_KEY, LEAD_TO_EMAIL y LEAD_FROM_EMAIL
 *
 * Si no hay ningún canal configurado o todos fallan, responde con error para que el
 * asistente le ofrezca al visitante escribirte por WhatsApp: así nunca se pierde un
 * contacto sin que lo sepas.
 * --------------------------------------------------------------------------------- */

const ALLOWED_INTERESTS = ['chat', 'trama', 'landing', 'ecommerce', 'sistemas', 'otra'] as const;
const INTEREST_LABEL: Record<(typeof ALLOWED_INTERESTS)[number], string> = {
  chat: 'Conversación con el asistente',
  trama: 'Tienda de ropa o zapatillas (TRAMA)',
  landing: 'Página web',
  ecommerce: 'Tienda online',
  sistemas: 'Sistema para el negocio',
  otra: 'Otra consulta',
};

const limited = createRateLimiter(5, 10 * 60 * 1000);

function clean(value: unknown, max: number): string {
  if (typeof value !== 'string') return '';
  return value.replace(/[\u0000-\u0009\u000B-\u001F\u007F]+/g, ' ').trim().slice(0, max);
}

function normalizePhone(raw: string): string | null {
  const digits = raw.replace(/\D/g, '');
  if (digits.length === 9 && digits.startsWith('9')) return `51${digits}`;
  if (digits.length === 11 && digits.startsWith('51')) return digits;
  if (digits.length >= 8 && digits.length <= 15) return digits;
  return null;
}

function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

type Lead = {
  interest: (typeof ALLOWED_INTERESTS)[number];
  name: string;
  business: string;
  phone: string;
  email: string;
  businessType: string;
  orderChannel: string;
  message: string;
  summary: string;
  sessionId: string;
  source: string;
};

function leadLines(lead: Lead, when: string): string[] {
  return [
    `Interés: ${INTEREST_LABEL[lead.interest]}`,
    `Nombre: ${lead.name}`,
    `Negocio: ${lead.business || 'no indicó'}`,
    `WhatsApp: +${lead.phone}  (https://wa.me/${lead.phone})`,
    ...(lead.email ? [`Correo: ${lead.email}`] : []),
    ...(lead.businessType ? [`Rubro: ${lead.businessType}`] : []),
    ...(lead.orderChannel ? [`Hoy recibe pedidos por: ${lead.orderChannel}`] : []),
    ...(lead.summary ? ['', 'Resumen:', lead.summary] : []),
    ...(lead.message ? ['', 'Conversación:', lead.message, ''] : []),
    `Llegó desde: ${lead.source}`,
    `Recibido: ${when}`,
  ];
}

async function sendTelegram(lead: Lead, when: string): Promise<boolean> {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const chatId = process.env.TELEGRAM_CHAT_ID;
  if (!token || !chatId) return false;
  try {
    const response = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        text: ['Nueva consulta desde tu web', '', ...leadLines(lead, when)].join('\n'),
        disable_web_page_preview: true,
      }),
    });
    return response.ok;
  } catch {
    return false;
  }
}

async function sendEmail(lead: Lead, when: string): Promise<boolean> {
  const key = process.env.RESEND_API_KEY;
  const to = process.env.LEAD_TO_EMAIL;
  const from = process.env.LEAD_FROM_EMAIL;
  if (!key || !to || !from) return false;
  try {
    const lines = leadLines(lead, when);
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from,
        to: [to],
        reply_to: lead.email || undefined,
        subject: `Nueva consulta: ${INTEREST_LABEL[lead.interest]} · ${lead.name}`,
        text: lines.join('\n'),
        html: `<p>${lines.map((line) => escapeHtml(line).replace(/\n/g, '<br>')).join('<br>')}</p>`,
      }),
    });
    return response.ok;
  } catch {
    return false;
  }
}

export async function POST(request: Request) {
  if (!sameOrigin(request)) {
    return NextResponse.json({ error: 'forbidden' }, { status: 403 });
  }

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: 'invalid' }, { status: 400 });
  }

  // Campo trampa: las personas no lo ven; los bots sí lo llenan. Fingimos éxito.
  if (clean(body.website, 100)) return NextResponse.json({ ok: true });

  if (limited(clientIp(request))) {
    return NextResponse.json({ error: 'rate_limited' }, { status: 429 });
  }

  const interest = ALLOWED_INTERESTS.find((item) => item === body.interest) ?? 'otra';
  const name = clean(body.name, 80);
  const phone = normalizePhone(clean(body.phone, 30));
  const email = clean(body.email, 120);

  if (name.length < 2) return NextResponse.json({ error: 'name' }, { status: 400 });
  if (!phone) return NextResponse.json({ error: 'phone' }, { status: 400 });
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return NextResponse.json({ error: 'email' }, { status: 400 });
  }

  const lead: Lead = {
    interest,
    name,
    business: clean(body.business, 120),
    phone,
    email,
    businessType: clean(body.businessType, 60),
    orderChannel: clean(body.orderChannel, 60),
    message: clean(body.message, 4000),
    summary: '',
    sessionId: cleanSessionId(body.sessionId),
    source: cleanSource(body.source),
  };
  lead.summary = await summarizeLead(lead.message);

  const when = new Date().toLocaleString('es-PE', { timeZone: 'America/Lima', dateStyle: 'short', timeStyle: 'short' });
  const results = await Promise.all([
    saveToSheet({
      type: 'lead',
      sessionId: lead.sessionId,
      source: lead.source,
      interest: INTEREST_LABEL[lead.interest],
      name: lead.name,
      business: lead.business,
      phone: lead.phone,
      email: lead.email,
      summary: lead.summary,
      transcript: lead.message,
    }),
    sendWhatsAppAlert(
      [
        '🟢 *Quiere contratar* (asistente de tu web)',
        `*${lead.name}*${lead.business ? ` · ${lead.business}` : ''}`,
        `WhatsApp: https://wa.me/${lead.phone}`,
        `Llegó desde: ${lead.source}`,
        ...(lead.summary ? ['', lead.summary] : []),
        '',
        'La conversación completa está en tu Google Sheets.',
      ].join('\n')
    ),
    sendTelegram(lead, when),
    sendEmail(lead, when),
  ]);

  if (!results.some(Boolean)) {
    console.error('[consulta] No se pudo avisar por ningún canal. Revisa las variables de entorno.');
    return NextResponse.json({ error: 'delivery' }, { status: 503 });
  }
  return NextResponse.json({ ok: true });
}
