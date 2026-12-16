'use client';

/**
 * TABOVI — aktivni tab ima crveni "pilul" koji klizne na novo mjesto (layoutId).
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
    <div className="inline-flex items-center gap-1 rounded-2xl border border-line/10 bg-ink-900/60 p-1 backdrop-blur">
      {tabs.map((tab) => {
        const active = pathname === tab.href || pathname.startsWith(`${tab.href}/`);
        return (
          <Link
            key={tab.href}
            href={tab.href}
            className={`relative rounded-xl px-4 py-2 text-[13px] font-medium transition-colors duration-200 ${
              active ? 'text-white' : 'text-fg-muted hover:text-fg'
            }`}
          >
            {active && (
              <motion.span
                layoutId="tab-pill"
                className="absolute inset-0 rounded-xl bg-brand-600 shadow-[0_8px_24px_-10px_rgba(233,36,46,0.9)]"
                transition={{ type: 'spring', stiffness: 380, damping: 32 }}
              />
            )}
            <span className="relative z-10 flex items-center gap-2">
              {tab.label}
              {typeof tab.badge === 'number' && tab.badge > 0 && (
                <span
                  className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${
                    active ? 'bg-white/20 text-white' : 'bg-brand-600/15 text-brand-500'
                  }`}
                >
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
