'use client';

import { Fragment } from 'react';
import { Reveal, StaggerReveal, fadeUp } from '@/components/motion/Reveal';
import { motion } from 'framer-motion';
import { processSteps } from '@/data/process';
import { usePrefersReducedMotion } from '@/hooks/usePrefersReducedMotion';

/** The step that sets the offer apart gets the accent border. */
const HIGHLIGHT_STEP = '02';

function StepCard({ step }: { step: (typeof processSteps)[number] }) {
  const highlighted = step.num === HIGHLIGHT_STEP;
  return (
    <div
      className={`rounded-2xl border p-5 transition-colors duration-300 lg:p-6 ${
        highlighted
          ? 'border-[#789DFF]/40 bg-[#789DFF]/[0.06] hover:border-[#789DFF]/60'
          : 'border-white/[0.08] bg-white/[0.02] hover:border-white/20'
      }`}
    >
      <div className="mb-3 flex items-center gap-3">
        <span
          className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full border font-mono text-[13px] ${
            highlighted ? 'border-[#789DFF]/50 bg-[#789DFF]/15 text-[#A9C5FF]' : 'border-white/10 bg-white/[0.03] text-[#789DFF]'
          }`}
        >
          {step.num}
        </span>
        <h3 className="text-lg font-semibold text-white/90">{step.title}</h3>
      </div>
      <p className="text-sm leading-relaxed text-white/50">{step.description}</p>
    </div>
  );
}

/** Continuous curve from the bottom of one card to the top of the next.
 * Cards sit at 0–60% and 40–100% of the column, so their centres are at 30% and 70%.
 * The line fades in instead of being drawn: drawing it with pathLength left gaps. */
function Connector({ toRight }: { toRight: boolean }) {
  const reducedMotion = usePrefersReducedMotion();
  const from = toRight ? 30 : 70;
  const to = toRight ? 70 : 30;
  return (
    <motion.div
      aria-hidden="true"
      className="relative h-16"
      initial={reducedMotion ? false : { opacity: 0 }}
      whileInView={{ opacity: 1 }}
      viewport={{ once: true, margin: '-40px' }}
      transition={{ duration: 0.6 }}
    >
      <svg viewBox="0 0 100 64" preserveAspectRatio="none" className="absolute inset-0 h-full w-full overflow-visible">
        <path
          d={`M${from} 0 C${from} 40, ${to} 24, ${to} 64`}
          fill="none"
          stroke="#789DFF"
          strokeOpacity={0.5}
          strokeWidth={1.5}
          strokeLinecap="round"
          vectorEffect="non-scaling-stroke"
        />
      </svg>
      <span className="absolute top-0 h-2 w-2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-[#789DFF]" style={{ left: `${from}%` }} />
      <span className="absolute bottom-0 h-2 w-2 -translate-x-1/2 translate-y-1/2 rounded-full bg-[#789DFF]" style={{ left: `${to}%` }} />
    </motion.div>
  );
}

export default function ProcessSection() {
  return (
    <section id="proceso" className="relative overflow-hidden bg-[#08090B] py-28 lg:py-36">
      <div className="relative z-10 mx-auto grid max-w-7xl gap-14 px-6 lg:grid-cols-12 lg:items-center lg:gap-10 lg:px-10">
        <div className="lg:col-span-5">
          <Reveal>
            <span className="section-label">Cómo trabajo</span>
          </Reveal>
          <Reveal delay={0.05}>
            <h2 className="text-headline mb-6 text-white">
              Simple y sin sorpresas. <span className="text-white/50">Ves tu página antes de pagar.</span>
            </h2>
          </Reveal>
          <Reveal delay={0.1}>
            <p className="text-body-large max-w-md text-white/45">
              Cuatro pasos desde el primer mensaje hasta tu página en línea, tratando siempre directo conmigo.
            </p>
          </Reveal>
        </div>

        {/* Desktop: zigzag path of cards joined by curved lines. */}
        <StaggerReveal className="hidden lg:col-span-7 lg:block">
          {processSteps.map((step, index) => (
            <Fragment key={step.num}>
              <motion.div variants={fadeUp} className={`w-[60%] ${index % 2 === 0 ? '' : 'ml-[40%]'}`}>
                <StepCard step={step} />
              </motion.div>
              {index < processSteps.length - 1 ? <Connector toRight={index % 2 === 0} /> : null}
            </Fragment>
          ))}
        </StaggerReveal>

        {/* Mobile and tablet: vertical timeline. */}
        <StaggerReveal className="lg:hidden">
          <div className="space-y-4">
            {processSteps.map((step, index) => (
              <motion.div key={step.num} variants={fadeUp} className="relative">
                <StepCard step={step} />
                {index < processSteps.length - 1 ? (
                  <div aria-hidden="true" className="ml-[1.6rem] h-4 w-px border-l border-dashed border-[#789DFF]/40" />
                ) : null}
              </motion.div>
            ))}
          </div>
        </StaggerReveal>
      </div>
    </section>
  );
}
