'use client';

import type { ReactNode } from 'react';
import { motion } from 'motion/react';

export type Tone = 'ok' | 'warn' | 'bad' | 'idle' | 'info';

const TONES: Record<Tone, string> = {
  ok: 'bg-emerald-500/12 text-emerald-500 ring-emerald-500/30',
  warn: 'bg-amber-500/12 text-amber-500 ring-amber-500/30',
  bad: 'bg-brand-600/12 text-brand-500 ring-brand-600/30',
  idle: 'bg-fg/5 text-fg-muted ring-fg/15',
  info: 'bg-brand-600/10 text-brand-500 ring-brand-600/25',
};

const DOTS: Record<Tone, string> = {
  ok: 'bg-emerald-500',
  warn: 'bg-amber-500',
  bad: 'bg-brand-600',
  idle: 'bg-fg-faint',
  info: 'bg-brand-600',
};

export function Badge({ tone = 'idle', children }: { tone?: Tone; children: ReactNode }) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-medium ring-1 ring-inset transition-colors ${TONES[tone]}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${DOTS[tone]} ${tone !== 'idle' ? 'animate-pulse' : ''}`} />
      {children}
    </span>
  );
}

export function Panel({
  title,
  subtitle,
  right,
  children,
  className = '',
  bodyClassName = 'p-5',
  delay = 0,
}: {
  title?: string;
  subtitle?: string;
  right?: ReactNode;
  children: ReactNode;
  className?: string;
  bodyClassName?: string;
  delay?: number;
}) {
  return (
    <motion.section
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.4, delay, ease: [0.22, 1, 0.36, 1] }}
      className={`panel edge-glow ${className}`}
    >
      {(title || right) && (
        <div className="panel-header">
          <div>
            {title && <h2 className="panel-title">{title}</h2>}
            {subtitle && <p className="mt-1 text-xs text-fg-faint">{subtitle}</p>}
          </div>
          {right}
        </div>
      )}
      <div className={bodyClassName}>{children}</div>
    </motion.section>
  );
}

export function Stat({
  label,
  value,
  hint,
  tone,
  delay = 0,
}: {
  label: string;
  value: ReactNode;
  hint?: string;
  tone?: Tone;
  delay?: number;
}) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.45, delay, ease: [0.22, 1, 0.36, 1] }}
      whileHover={{ y: -2 }}
      className="panel edge-glow px-4 py-3.5"
    >
      <div className="text-[11px] font-medium uppercase tracking-[0.14em] text-fg-faint">{label}</div>
      <div
        className={`tnum mt-1 text-xl font-semibold ${tone === 'bad' ? 'text-brand-500' : tone === 'ok' ? 'text-emerald-500' : 'text-fg'}`}
      >
        {value}
      </div>
      {hint && <div className="mt-0.5 text-[11px] text-fg-faint">{hint}</div>}
    </motion.div>
  );
}

export function Row({ k, v }: { k: string; v: ReactNode }) {
  return (
    <div className="kv">
      <span className="kv-key">{k}</span>
      <span className="kv-val">{v}</span>
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return (
    <div className="rounded-xl border border-dashed border-line/15 px-4 py-8 text-center text-sm text-fg-faint">
      {children}
    </div>
  );
}

export function Spinner({ className = 'h-4 w-4' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={`animate-spin ${className}`} fill="none">
      <circle cx="12" cy="12" r="9" stroke="currentColor" strokeOpacity="0.2" strokeWidth="3" />
      <path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}

/** Naslov stranice: veliki serif, mono oznaka i crvena linija. */
export function PageHeader({
  title,
  tag,
  subtitle,
  right,
}: {
  title: string;
  tag?: string;
  subtitle?: string;
  right?: ReactNode;
}) {
  return (
    <header className="flex flex-wrap items-start justify-between gap-4">
      <div>
        <div className="flex items-baseline gap-3">
          {tag && <span className="mono text-[10px] uppercase tracking-[0.22em] text-fg-faint">{tag}</span>}
          <motion.h1
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
            className="display text-[32px] leading-[1.05] text-fg"
          >
            {title}
          </motion.h1>
        </div>
        {subtitle && <p className="mt-2 max-w-2xl text-[13px] leading-relaxed text-fg-muted">{subtitle}</p>}
        <div className="rule mt-3 w-16 opacity-70" />
      </div>
      {right}
    </header>
  );
}
