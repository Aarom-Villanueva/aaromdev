'use client';

import { useEffect, useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { MessageCircle, Send, Sparkles, X } from 'lucide-react';
import { useHeroReady } from '@/components/HeroReadyProvider';
import { WhatsAppIcon } from '@/components/social/SocialLinks';
import { buildWhatsAppUrl } from '@/data/contact';
import { usePrefersReducedMotion } from '@/hooks/usePrefersReducedMotion';

type Turn = { role: 'user' | 'assistant'; content: string };
type Notice = 'unavailable' | 'rate_limited' | null;
type LeadStatus = 'idle' | 'sending' | 'sent' | 'error';

const GREETING =
  '¡Hola! 👋 Soy el asistente de Aarom. Pregúntame lo que quieras sobre páginas web, tiendas online o sistemas para tu negocio.';
const SUGGESTIONS = ['¿Cuánto cuesta una página web?', '¿Qué es TRAMA?', '¿En cuánto tiempo entregas?'];
const TALK_TO_AAROM = 'Quiero hablar con Aarom';
const MAX_CHARS = 500;
const BUBBLE_KEY = 'assistant-bubble-seen';
const BUBBLE_DELAY_MS = 12_000;

function storageGet(key: string): boolean {
  try {
    return window.sessionStorage.getItem(key) === '1';
  } catch {
    return false;
  }
}

function storageSet(key: string) {
  try {
    window.sessionStorage.setItem(key, '1');
  } catch {
    // Sin almacenamiento (modo privado): el globo solo dura esta visita.
  }
}

function newSessionId(): string {
  try {
    return window.crypto.randomUUID();
  } catch {
    return `s-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  }
}

/** De dónde llegó el visitante: ?utm_source=tiktok o la web anterior (tiktok, instagram, google…). */
function detectSource(): string {
  try {
    const utm = new URLSearchParams(window.location.search).get('utm_source');
    if (utm) return utm;
    if (!document.referrer) return 'directo';
    const host = new URL(document.referrer).hostname.replace(/^www\./, '');
    if (host === window.location.hostname) return 'directo';
    return host.split('.').slice(-2, -1)[0] || host;
  } catch {
    return 'directo';
  }
}

/** Convierte las URLs del texto en enlaces, sin interpretar HTML. */
function linkify(text: string): ReactNode[] {
  return text.split(/(https?:\/\/[^\s)]+)/g).map((part, index) =>
    /^https?:\/\//.test(part) ? (
      <a key={index} href={part} target="_blank" rel="noopener noreferrer" className="break-all underline decoration-[#789DFF] underline-offset-2 hover:text-white">
        {part.replace(/^https?:\/\//, '')}
      </a>
    ) : (
      part
    )
  );
}

const field =
  'w-full rounded-lg border border-white/12 bg-white/[0.04] px-3 py-2.5 text-base text-white sm:text-sm placeholder:text-white/30 focus:border-[#789DFF] focus:outline-none';
const chip =
  'rounded-full border border-white/12 bg-white/[0.03] px-3 py-1.5 text-[13px] text-white/80 transition-colors hover:border-[#789DFF]/50 hover:bg-[#789DFF]/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#789DFF]';

export default function ChatAssistant() {
  const { preloaderDone } = useHeroReady();
  const reducedMotion = usePrefersReducedMotion();

  const [open, setOpen] = useState(false);
  const [bubble, setBubble] = useState(false);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [input, setInput] = useState('');
  const [thinking, setThinking] = useState(false);
  const [notice, setNotice] = useState<Notice>(null);
  const [showForm, setShowForm] = useState(false);

  const [name, setName] = useState('');
  const [business, setBusiness] = useState('');
  const [phone, setPhone] = useState('');
  const [trap, setTrap] = useState('');
  const [leadStatus, setLeadStatus] = useState<LeadStatus>('idle');
  const [fieldError, setFieldError] = useState('');

  const sessionRef = useRef('');
  const sourceRef = useRef('directo');
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const launcherRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!preloaderDone || open || storageGet(BUBBLE_KEY)) return;
    const timer = window.setTimeout(() => setBubble(true), BUBBLE_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [preloaderDone, open]);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: reducedMotion ? 'auto' : 'smooth' });
  }, [turns, thinking, notice, showForm, leadStatus, reducedMotion]);

  useEffect(() => {
    if (!open) return;
    inputRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
        launcherRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  function openPanel() {
    if (!sessionRef.current) {
      sessionRef.current = newSessionId();
      sourceRef.current = detectSource();
    }
    setOpen(true);
    setBubble(false);
    storageSet(BUBBLE_KEY);
  }

  const firstQuestion = turns.find((turn) => turn.role === 'user')?.content;
  const whatsappUrl = buildWhatsAppUrl(
    firstQuestion
      ? `Hola Aarom, te escribo desde tu web. Le pregunté a tu asistente: "${firstQuestion.slice(0, 160)}"`
      : 'Hola Aarom, te escribo desde tu web y quisiera conversar sobre mi negocio.'
  );

  async function ask(text: string) {
    const question = text.trim().slice(0, MAX_CHARS);
    if (!question || thinking) return;
    if (question === TALK_TO_AAROM) {
      setTurns((current) => [...current, { role: 'user', content: question }, { role: 'assistant', content: '¡Claro! Déjame tu nombre y tu WhatsApp, y Aarom te escribe hoy mismo.' }]);
      setShowForm(true);
      return;
    }

    const next: Turn[] = [...turns, { role: 'user', content: question }];
    setTurns(next);
    setInput('');
    setNotice(null);
    setThinking(true);
    try {
      const response = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ messages: next }),
      });
      const data = (await response.json().catch(() => ({}))) as { reply?: string; showContact?: boolean; error?: string };
      if (response.ok && data.reply) {
        const reply = data.reply;
        setTurns((current) => [...current, { role: 'assistant', content: reply }]);
        if (data.showContact) setShowForm(true);
        // Se guarda en segundo plano: el visitante ya tiene su respuesta.
        void fetch('/api/registro', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          keepalive: true,
          body: JSON.stringify({
            sessionId: sessionRef.current,
            source: sourceRef.current,
            question,
            reply,
            contactShown: Boolean(data.showContact),
          }),
        }).catch(() => undefined);
      } else {
        setNotice(data.error === 'rate_limited' ? 'rate_limited' : 'unavailable');
      }
    } catch {
      setNotice('unavailable');
    } finally {
      setThinking(false);
    }
  }

  async function submitLead(event: FormEvent) {
    event.preventDefault();
    if (leadStatus === 'sending') return;
    setFieldError('');
    if (name.trim().length < 2) return setFieldError('Escribe tu nombre.');
    if (phone.replace(/\D/g, '').length < 8) return setFieldError('Revisa tu número de WhatsApp.');

    const transcript = turns
      .slice(-24)
      .map((turn) => `${turn.role === 'user' ? 'Cliente' : 'Asistente'}: ${turn.content}`)
      .join('\n');

    setLeadStatus('sending');
    try {
      const response = await fetch('/api/consulta', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          interest: 'chat',
          name,
          business,
          phone,
          message: transcript,
          sessionId: sessionRef.current,
          source: sourceRef.current,
          website: trap,
        }),
      });
      if (response.ok) {
        setLeadStatus('sent');
        setShowForm(false);
        setTurns((current) => [...current, { role: 'assistant', content: `¡Listo, ${name.trim().split(' ')[0]}! 🎉 Aarom ya tiene tu consulta y te escribe por WhatsApp hoy mismo.` }]);
        return;
      }
      const data = (await response.json().catch(() => ({}))) as { error?: string };
      if (data.error === 'phone') setFieldError('Revisa tu número de WhatsApp.');
      else if (data.error === 'name') setFieldError('Escribe tu nombre.');
      setLeadStatus('error');
    } catch {
      setLeadStatus('error');
    }
  }

  if (!preloaderDone) return null;

  const started = turns.length > 0;

  return (
    <>
      <AnimatePresence>
        {bubble && !open ? (
          <motion.div
            key="bubble"
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 10 }}
            className="fixed bottom-24 right-4 z-[57] flex max-w-[260px] items-start gap-2 rounded-2xl rounded-br-sm border border-white/10 bg-[#111318] p-3 pr-2 text-[13px] leading-snug text-white/85 shadow-xl sm:right-6"
          >
            <button type="button" onClick={openPanel} className="text-left">
              ¿Tienes un negocio? Pregúntame lo que quieras sobre tu página o tienda online 👋
            </button>
            <button
              type="button"
              aria-label="Cerrar invitación"
              onClick={() => {
                setBubble(false);
                storageSet(BUBBLE_KEY);
              }}
              className="shrink-0 rounded-full p-1 text-white/40 hover:text-white"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </motion.div>
        ) : null}
      </AnimatePresence>

      <button
        ref={launcherRef}
        type="button"
        onClick={() => (open ? setOpen(false) : openPanel())}
        aria-label={open ? 'Cerrar asistente' : 'Abrir asistente de Aarom'}
        aria-expanded={open}
        className="fixed bottom-4 right-4 z-[57] flex h-14 w-14 items-center justify-center rounded-full bg-[#789DFF] text-[#030303] shadow-[0_8px_30px_rgba(120,157,255,0.35)] transition-transform hover:scale-105 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white sm:right-6"
      >
        {open ? <X className="h-6 w-6" /> : <MessageCircle className="h-6 w-6" />}
      </button>

      <AnimatePresence>
        {open ? (
          <motion.section
            key="panel"
            role="dialog"
            aria-label="Asistente de Aarom"
            initial={reducedMotion ? false : { opacity: 0, y: 16, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 16 }}
            transition={{ duration: 0.25, ease: [0.16, 1, 0.3, 1] }}
            className="fixed inset-x-2 bottom-[5.25rem] top-[calc(var(--promo-bar-h,0px)+0.5rem)] z-[58] flex flex-col overflow-hidden rounded-2xl border border-white/10 bg-[#0B0D11] shadow-2xl sm:inset-x-auto sm:right-6 sm:top-auto sm:h-[min(600px,calc(100dvh-7rem))] sm:w-[380px]"
          >
            <header className="flex items-center gap-3 border-b border-white/10 bg-[#111318] px-4 py-3">
              <div className="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#789DFF] text-sm font-bold text-[#030303]">
                AV
                <Sparkles className="absolute -bottom-1 -right-1 h-4 w-4 rounded-full bg-[#111318] p-0.5 text-[#A9C5FF]" aria-hidden="true" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold text-white">Asistente de Aarom</p>
                <p className="truncate text-xs text-white/50">Responde al instante</p>
              </div>
              <a href={whatsappUrl} target="_blank" rel="noopener noreferrer" aria-label="Escribir a Aarom por WhatsApp" className="rounded-full p-2 text-white/60 hover:text-white">
                <WhatsAppIcon className="h-5 w-5" />
              </a>
              <button type="button" onClick={() => setOpen(false)} aria-label="Cerrar asistente" className="rounded-full p-2 text-white/50 hover:text-white">
                <X className="h-4 w-4" />
              </button>
            </header>

            <div ref={scrollRef} className="assistant-scroll flex-1 space-y-3 overflow-y-auto overscroll-contain px-4 py-4" aria-live="polite">
              <Bubble role="assistant">{GREETING}</Bubble>

              {!started ? (
                <div className="flex flex-wrap gap-2 pt-1">
                  {[...SUGGESTIONS, TALK_TO_AAROM].map((suggestion) => (
                    <button key={suggestion} type="button" className={chip} onClick={() => ask(suggestion)}>
                      {suggestion}
                    </button>
                  ))}
                </div>
              ) : null}

              {turns.map((turn, index) => (
                <Bubble key={index} role={turn.role}>
                  {turn.role === 'assistant' ? linkify(turn.content) : turn.content}
                </Bubble>
              ))}

              {thinking ? (
                <div className="flex justify-start" aria-label="Escribiendo">
                  <div className="flex gap-1 rounded-2xl rounded-bl-sm bg-white/[0.06] px-4 py-3">
                    {[0, 1, 2].map((dot) => (
                      <span key={dot} className="h-1.5 w-1.5 animate-bounce rounded-full bg-white/50" style={{ animationDelay: `${dot * 150}ms` }} />
                    ))}
                  </div>
                </div>
              ) : null}

              {notice ? (
                <div className="space-y-2 rounded-xl border border-white/10 bg-white/[0.03] p-3 text-[13px] leading-relaxed text-white/70">
                  <p>
                    {notice === 'rate_limited'
                      ? 'Enviaste muchos mensajes seguidos. Espera un momento o escríbele directo a Aarom.'
                      : 'Ahora no puedo responder. Escríbele directo a Aarom por WhatsApp y te contesta él.'}
                  </p>
                  <a href={whatsappUrl} target="_blank" rel="noopener noreferrer" className="btn-secondary min-h-[40px] w-full justify-center">
                    <WhatsAppIcon />
                    Escribir por WhatsApp
                  </a>
                </div>
              ) : null}

              {showForm && leadStatus !== 'sent' ? (
                <form onSubmit={submitLead} className="space-y-2.5 rounded-2xl border border-[#789DFF]/30 bg-[#789DFF]/[0.06] p-3.5" noValidate>
                  <p className="text-[13px] font-medium text-white">Deja tus datos y Aarom te escribe hoy</p>
                  <label htmlFor="assistant-name" className="sr-only">
                    Tu nombre
                  </label>
                  <input id="assistant-name" value={name} onChange={(event) => setName(event.target.value)} placeholder="Tu nombre *" maxLength={80} autoComplete="name" className={field} />
                  <label htmlFor="assistant-business" className="sr-only">
                    Nombre de tu negocio
                  </label>
                  <input id="assistant-business" value={business} onChange={(event) => setBusiness(event.target.value)} placeholder="Tu negocio" maxLength={120} autoComplete="organization" className={field} />
                  <label htmlFor="assistant-phone" className="sr-only">
                    Tu WhatsApp
                  </label>
                  <input id="assistant-phone" value={phone} onChange={(event) => setPhone(event.target.value)} placeholder="Tu WhatsApp *  (987 654 321)" inputMode="tel" autoComplete="tel" maxLength={30} className={field} />
                  <div aria-hidden="true" className="absolute -left-[9999px] h-0 w-0 overflow-hidden">
                    <label htmlFor="assistant-website">Sitio web</label>
                    <input id="assistant-website" tabIndex={-1} autoComplete="off" value={trap} onChange={(event) => setTrap(event.target.value)} />
                  </div>
                  {fieldError ? <p className="text-xs text-red-300">{fieldError}</p> : null}
                  {leadStatus === 'error' && !fieldError ? (
                    <p className="text-xs leading-relaxed text-red-200">No pude enviarlo ahora. Escríbele directo por WhatsApp.</p>
                  ) : null}
                  <button type="submit" disabled={leadStatus === 'sending'} className="btn-primary min-h-[42px] w-full justify-center">
                    {leadStatus === 'sending' ? 'Enviando…' : 'Enviar mis datos'}
                  </button>
                  <a href={whatsappUrl} target="_blank" rel="noopener noreferrer" className="btn-secondary min-h-[42px] w-full justify-center">
                    <WhatsAppIcon />
                    Prefiero escribir por WhatsApp
                  </a>
                  <p className="text-[11px] leading-relaxed text-white/35">Uso tus datos solo para responder tu consulta.</p>
                </form>
              ) : null}
            </div>

            <form
              onSubmit={(event) => {
                event.preventDefault();
                ask(input);
              }}
              className="border-t border-white/10 bg-[#0B0D11] p-3"
            >
              <div className="flex items-end gap-2">
                <label htmlFor="assistant-input" className="sr-only">
                  Escribe tu pregunta
                </label>
                <textarea
                  id="assistant-input"
                  ref={inputRef}
                  rows={1}
                  value={input}
                  maxLength={MAX_CHARS}
                  onChange={(event) => setInput(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' && !event.shiftKey) {
                      event.preventDefault();
                      ask(input);
                    }
                  }}
                  placeholder="Escribe tu pregunta…"
                  className={`${field} assistant-scroll max-h-28 resize-none`}
                />
                <button
                  type="submit"
                  disabled={thinking || !input.trim()}
                  aria-label="Enviar pregunta"
                  className="flex h-[42px] w-[42px] shrink-0 items-center justify-center rounded-lg bg-[#789DFF] text-[#030303] transition-opacity disabled:opacity-40"
                >
                  <Send className="h-4 w-4" />
                </button>
              </div>
              <p className="mt-2 text-center text-[10.5px] text-white/30">Asistente con IA: puede equivocarse y Aarom confirma precios. La conversación se guarda para poder atenderte.</p>
            </form>
          </motion.section>
        ) : null}
      </AnimatePresence>
    </>
  );
}

function Bubble({ role, children }: { role: Turn['role']; children: ReactNode }) {
  return (
    <div className={role === 'user' ? 'flex justify-end' : 'flex justify-start'}>
      <p
        className={`max-w-[85%] whitespace-pre-line rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed ${
          role === 'user' ? 'rounded-br-sm bg-[#789DFF] text-[#030303]' : 'rounded-bl-sm bg-white/[0.06] text-white/85'
        }`}
      >
        {children}
      </p>
    </div>
  );
}
