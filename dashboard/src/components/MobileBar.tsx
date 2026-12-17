'use client';

/**
 * Mobilna traka — na ekranima manjim od `lg` sidebar se skriva, a navigacija
 * ide u vodoravnu traku na vrhu. Bez ovoga je sadržaj bio stisnut na 140 px
 * jer je sidebar od 248 px ostajao na telefonu.
 */

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { BrandLogo, GigaMark } from './BrandLogo';

const NAV = [
  { href: '/', label: 'Test' },
  { href: '/calls', label: 'Pozivi' },
  { href: '/orders', label: 'Narudžbe' },
  { href: '/rules', label: 'Pravila' },
  { href: '/products', label: 'Katalog' },
  { href: '/config', label: 'Postavke' },
];

export function MobileBar() {
  const pathname = usePathname();

  return (
    <div className="lg:hidden">
      <div className="flex items-center justify-center gap-3 border-b border-line/[0.08] px-4 pb-2.5 pt-3">
        <BrandLogo className="h-12 w-auto max-w-[210px]" />
        <span className="h-8 w-px bg-line/[0.14]" />
        <GigaMark className="h-10 w-auto opacity-90" />
      </div>
      <nav className="scroll-thin flex gap-1 overflow-x-auto px-3 py-2">
        {NAV.map((item) => {
          const active = item.href === '/' ? pathname === '/' : pathname.startsWith(item.href);
          return (
            <Link
              key={item.href}
              href={item.href}
              className={`shrink-0 rounded-md px-3 py-1.5 text-[12px] transition-colors ${
                active
                  ? 'bg-brand-600/12 text-brand-500 ring-1 ring-inset ring-brand-600/25'
                  : 'text-fg-muted hover:text-fg'
              }`}
            >
              {item.label}
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
