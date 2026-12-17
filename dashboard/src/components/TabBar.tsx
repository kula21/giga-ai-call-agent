'use client';

/**
 * TABOVI — segmentni prekidač, ne "pilula koja lebdi".
 *
 * Pravila (vidi docs/FRONTEND-2026.md):
 *   • sjedi u redu sa naslovom strane (desno), da ne visi sam iznad sadržaja
 *   • bez blur-a, bez sjena — samo tanka linija i jedna aktivna površina
 *   • broj je tih: mono, mala veličina, bez obojenog "badge" balona
 *   • aktivni indikator klizne (jedina animacija, 180 ms)
 */

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { motion } from 'motion/react';

export interface TabDef {
  href: string;
  label: string;
  badge?: number;
}

export function TabBar({ tabs }: { tabs: TabDef[] }) {
  const pathname = usePathname();

  return (
    <div
      role="tablist"
      className="inline-flex items-center gap-0.5 rounded-lg border border-line/[0.10] bg-ink-900/60 p-1"
    >
      {tabs.map((tab) => {
        const active = pathname === tab.href || pathname.startsWith(`${tab.href}/`);
        return (
          <Link
            key={tab.href}
            href={tab.href}
            role="tab"
            aria-selected={active}
            className={`relative rounded-[5px] px-3 py-1.5 text-[12.5px] font-medium transition-colors duration-150 ${
              active ? 'text-fg' : 'text-fg-muted hover:text-fg'
            }`}
          >
            {active && (
              <motion.span
                layoutId="tab-active"
                className="absolute inset-0 rounded-[5px] bg-ink-800 ring-1 ring-inset ring-line/[0.12]"
                transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
              />
            )}
            <span className="relative z-10 flex items-baseline gap-1.5">
              {tab.label}
              {typeof tab.badge === 'number' && tab.badge > 0 && (
                <span className={`mono text-[10.5px] tabular-nums ${active ? 'text-brand-500' : 'text-fg-faint'}`}>
                  {tab.badge}
                </span>
              )}
            </span>
          </Link>
        );
      })}
    </div>
  );
}
