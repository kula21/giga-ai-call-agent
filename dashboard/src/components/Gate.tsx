'use client';

/**
 * ULAZ U SISTEM — šifra se provjerava na gatewayu (DASHBOARD_PASSWORD, default 8730),
 * pa se panel otvori i pusti zavjesa.
 *
 * Token se čuva u localStorage (12 h); „Odjavi se" ga briše.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { GATEWAY_URL } from '@/lib/api';
import { CURTAIN_SEEN_KEY } from './Curtain';

const TOKEN_KEY = 'giga-auth-token';

export function getAuthToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function clearAuthToken(): void {
  try {
    localStorage.removeItem(TOKEN_KEY);
  } catch {
    /* ignore */
  }
}

type Status = 'checking' | 'locked' | 'unlocked';

export function Gate({ children }: { children: React.ReactNode }) {
  const [status, setStatus] = useState<Status>('checking');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [shake, setShake] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  // provjeri postojeći token
  useEffect(() => {
    const token = getAuthToken();
    if (!token) {
      setStatus('locked');
      return;
    }
    fetch(`${GATEWAY_URL}/api/auth/check?token=${encodeURIComponent(token)}`)
      .then((r) => r.json())
      .then((d: { ok: boolean }) => setStatus(d.ok ? 'unlocked' : 'locked'))
      .catch(() => setStatus('locked'));
  }, []);

  useEffect(() => {
    if (status === 'locked') {
      const t = setTimeout(() => inputRef.current?.focus(), 350);
      return () => clearTimeout(t);
    }
  }, [status]);

  // osluškuj odjavu iz sidebara
  useEffect(() => {
    const handler = () => {
      clearAuthToken();
      setStatus('locked');
      setPassword('');
    };
    window.addEventListener('giga:logout', handler);
    return () => window.removeEventListener('giga:logout', handler);
  }, []);

  const submit = useCallback(
    async (value: string) => {
      if (busy) return;
      setBusy(true);
      setError(null);
      try {
        const res = await fetch(`${GATEWAY_URL}/api/auth/login`, {
          method: 'POST',
          headers: { 'content-type': 'application/json; charset=utf-8' },
          body: JSON.stringify({ password: value }),
        });
        const data = (await res.json()) as { ok: boolean; token?: string; error?: string };
        if (data.ok && data.token) {
          localStorage.setItem(TOKEN_KEY, data.token);
          // poslije prijave zavjesa se igra ponovo
          try {
            sessionStorage.removeItem(CURTAIN_SEEN_KEY);
          } catch {
            /* ignore */
          }
          setStatus('unlocked');
        } else {
          setError(data.error ?? 'Pogrešna šifra.');
          setShake((s) => s + 1);
          setPassword('');
          inputRef.current?.focus();
        }
      } catch {
        setError('Gateway nije dostupan. Pokreni sistem (scripts/start.ps1).');
        setShake((s) => s + 1);
      } finally {
        setBusy(false);
      }
    },
    [busy],
  );

  if (status === 'checking') {
    return (
      <div className="grid h-screen place-items-center bg-ink-950">
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          className="mono text-[11px] uppercase tracking-[0.4em] text-fg-faint"
        >
          provjera sesije…
        </motion.div>
      </div>
    );
  }

  if (status === 'locked') {
    return (
      <AnimatePresence>
        <motion.div
          key="gate"
          className="relative grid h-screen w-full overflow-hidden bg-ink-950 lg:grid-cols-[1.15fr_1fr]"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
        >
          {/* LIJEVA STRANA — brend */}
          <div className="relative hidden flex-col justify-between border-r border-line/10 p-12 lg:flex">
            <div className="pointer-events-none absolute inset-0 opacity-[0.5]">
              <div className="absolute -left-24 top-1/4 h-[520px] w-[520px] rounded-full bg-brand-600/20 blur-[120px]" />
            </div>

            <div className="relative flex items-center gap-3">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/giga-logo.jpg" alt="GIGA.ba" className="h-11 w-11 rounded-[3px] bg-white object-contain p-1" />
              <div className="mono text-[10px] uppercase tracking-[0.3em] text-fg-faint">giga.ba</div>
            </div>

            <div className="relative">
              <motion.h1
                initial={{ opacity: 0, y: 24 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.7, ease: [0.22, 1, 0.36, 1] }}
                className="display text-[clamp(44px,6vw,86px)] leading-[0.92] text-fg"
              >
                AI Call
                <br />
                <span className="italic text-brand-600">Agent.</span>
              </motion.h1>
              <motion.p
                initial={{ opacity: 0, y: 16 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.7, delay: 0.12, ease: [0.22, 1, 0.36, 1] }}
                className="mt-6 max-w-sm text-[13px] leading-relaxed text-fg-muted"
              >
                Telefonska korisnička služba koja razumije bosanski, poznaje katalog i prima narudžbe —
                dvadeset i četiri sata, bez reda za čekanje.
              </motion.p>
            </div>

            <div className="relative flex items-end justify-between border-t border-line/10 pt-5">
              <div className="mono text-[10px] uppercase leading-relaxed tracking-[0.22em] text-fg-faint">
                Asterisk 22 · SIP 5160
                <br />
                Gemini Live · bs-BA
              </div>
              <div className="mono text-[10px] uppercase tracking-[0.22em] text-brand-600">interno</div>
            </div>
          </div>

          {/* DESNA STRANA — šifra */}
          <div className="relative flex flex-col justify-center px-8 sm:px-14">
            <motion.div
              key={shake}
              initial={{ x: 0 }}
              animate={{ x: error ? [0, -9, 9, -6, 6, 0] : 0 }}
              transition={{ duration: 0.42 }}
              className="mx-auto w-full max-w-[360px]"
            >
              <div className="mb-10 lg:hidden">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src="/giga-logo.jpg" alt="GIGA.ba" className="h-10 w-auto rounded-[3px] bg-white p-1" />
              </div>

              <div className="meta mb-3">pristup sistemu</div>
              <h2 className="display text-3xl text-fg">Unesite šifru</h2>
              <div className="rule mt-5 mb-8" />

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void submit(password);
                }}
              >
                <input
                  ref={inputRef}
                  type="password"
                  inputMode="numeric"
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    setError(null);
                  }}
                  placeholder="••••"
                  aria-label="Šifra"
                  className={`input mono h-14 text-center text-2xl tracking-[0.6em] ${
                    error ? 'border-brand-600 shadow-[0_0_0_3px_rgba(233,36,46,0.18)]' : ''
                  }`}
                />

                <AnimatePresence>
                  {error && (
                    <motion.p
                      initial={{ opacity: 0, height: 0 }}
                      animate={{ opacity: 1, height: 'auto' }}
                      exit={{ opacity: 0, height: 0 }}
                      className="mt-3 text-[12px] text-brand-500"
                    >
                      {error}
                    </motion.p>
                  )}
                </AnimatePresence>

                <button type="submit" disabled={busy || !password} className="btn-primary mt-5 h-11 w-full">
                  {busy ? 'Provjeravam…' : 'Otvori panel'}
                </button>
              </form>

              <p className="mono mt-8 text-[10px] uppercase leading-relaxed tracking-[0.2em] text-fg-faint">
                pristup je zabilježen · sesija traje 12 h
              </p>
            </motion.div>
          </div>
        </motion.div>
      </AnimatePresence>
    );
  }

  return <>{children}</>;
}
