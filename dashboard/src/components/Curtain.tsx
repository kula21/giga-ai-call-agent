'use client';

/**
 * ZAVJESA — dvije crne ploče koje se otvaraju VERTIKALNO (gornja gore, donja dolje).
 *
 * Kada se igra:
 *   • prvi ulazak u sesiju (sessionStorage), ili
 *   • dio URL-a `?curtain=1`, ili
 *   • window.dispatchEvent(new Event('giga:curtain'))
 *
 * Sadrži giga.ba logo i crvenu liniju koja se "upali" prije otvaranja.
 */

import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';

export const CURTAIN_SEEN_KEY = 'giga-curtain-seen';

export function playCurtain(): void {
  window.dispatchEvent(new Event('giga:curtain'));
}

export function Curtain() {
  const [open, setOpen] = useState(false);
  // `closing` = ploče su preko ekrana; `revealing` = počinje otvaranje
  const [visible, setVisible] = useState(false);

  const start = () => {
    setVisible(true);
    setOpen(false);
    // kratka pauza da se logo i linija vide, pa otvaranje
    window.setTimeout(() => setOpen(true), 520);
    window.setTimeout(() => setVisible(false), 1900);
  };

  useEffect(() => {
    let shouldPlay = false;
    try {
      if (!sessionStorage.getItem(CURTAIN_SEEN_KEY)) {
        sessionStorage.setItem(CURTAIN_SEEN_KEY, '1');
        shouldPlay = true;
      }
    } catch {
      shouldPlay = true;
    }
    if (new URLSearchParams(window.location.search).has('curtain')) shouldPlay = true;

    if (shouldPlay) {
      // malo odgode da se prvi frame naslika prije zavjese
      const t = window.setTimeout(start, 120);
      return () => window.clearTimeout(t);
    }
  }, []);

  useEffect(() => {
    const handler = () => start();
    window.addEventListener('giga:curtain', handler);
    return () => window.removeEventListener('giga:curtain', handler);
  }, []);

  return (
    <AnimatePresence>
      {visible && (
        <div className="pointer-events-none fixed inset-0 z-[100]" aria-hidden="true">
          {/* gornja ploča */}
          <motion.div
            className="absolute inset-x-0 top-0 h-1/2 bg-[#08080a]"
            initial={{ y: 0 }}
            animate={{ y: open ? '-100%' : 0 }}
            transition={{ duration: 0.95, ease: [0.7, 0, 0.2, 1] }}
          >
            <div className="absolute inset-x-0 bottom-0 h-px bg-brand-600/70 shadow-[0_0_24px_4px_rgba(233,36,46,0.5)]" />
          </motion.div>

          {/* donja ploča */}
          <motion.div
            className="absolute inset-x-0 bottom-0 h-1/2 bg-[#08080a]"
            initial={{ y: 0 }}
            animate={{ y: open ? '100%' : 0 }}
            transition={{ duration: 0.95, ease: [0.7, 0, 0.2, 1] }}
          >
            <div className="absolute inset-x-0 top-0 h-px bg-brand-600/70 shadow-[0_0_24px_4px_rgba(233,36,46,0.5)]" />
          </motion.div>

          {/* logo + linija napretka */}
          <motion.div
            className="absolute inset-0 grid place-items-center"
            initial={{ opacity: 1, scale: 1 }}
            animate={{ opacity: open ? 0 : 1, scale: open ? 1.08 : 1 }}
            transition={{ duration: 0.5, ease: 'easeOut' }}
          >
            <div className="flex flex-col items-center gap-5">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/giga-logo.jpg"
                alt="GIGA.ba"
                className="h-14 w-auto rounded-lg bg-white px-3 py-2 shadow-[0_0_60px_-10px_rgba(233,36,46,0.6)]"
              />
              <div className="h-[2px] w-40 overflow-hidden rounded-full bg-white/10">
                <motion.div
                  className="h-full bg-brand-600"
                  initial={{ x: '-100%' }}
                  animate={{ x: open ? '100%' : '0%' }}
                  transition={{ duration: 0.9, ease: 'easeInOut' }}
                />
              </div>
              <span className="text-[11px] uppercase tracking-[0.4em] text-white/35">AI CALL AGENT</span>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
