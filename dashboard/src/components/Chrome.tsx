'use client';

/**
 * "Chrome" slojevi aplikacije: glatko skrolovanje (Lenis) i svjetlo koje prati kursor.
 * Oba su čisto kozmetička — ako nešto ne uspije, stranica radi normalno.
 */

import { useEffect, useRef } from 'react';

export function SmoothScroll({ targetId }: { targetId: string }) {
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    const wrapper = document.getElementById(targetId);
    if (!wrapper) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    let lenis: { destroy: () => void; raf: (t: number) => void } | null = null;
    let cancelled = false;

    void (async () => {
      try {
        const { default: Lenis } = await import('lenis');
        if (cancelled) return;
        const instance = new Lenis({
          wrapper,
          content: wrapper.firstElementChild as HTMLElement,
          duration: 0.9,
          smoothWheel: true,
          wheelMultiplier: 1,
          touchMultiplier: 1.6,
        });
        const raf = (time: number) => {
          instance.raf(time);
          rafRef.current = requestAnimationFrame(raf);
        };
        rafRef.current = requestAnimationFrame(raf);
        lenis = instance as unknown as { destroy: () => void; raf: (t: number) => void };
      } catch {
        /* lenis nije dostupan — obično skrolovanje */
      }
    })();

    return () => {
      cancelled = true;
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      lenis?.destroy();
    };
  }, [targetId]);

  return null;
}

export function Spotlight() {
  useEffect(() => {
    if (window.matchMedia('(pointer: coarse)').matches) return;
    const el = document.getElementById('giga-spotlight');
    if (!el) return;
    let frame = 0;
    const onMove = (e: PointerEvent) => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        el.style.setProperty('--mx', `${e.clientX}px`);
        el.style.setProperty('--my', `${e.clientY}px`);
      });
    };
    window.addEventListener('pointermove', onMove, { passive: true });
    return () => {
      window.removeEventListener('pointermove', onMove);
      if (frame) cancelAnimationFrame(frame);
    };
  }, []);

  return <div id="giga-spotlight" className="spotlight" aria-hidden="true" />;
}
