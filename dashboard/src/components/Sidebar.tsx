'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

const NAV = [
  { href: '/', label: 'Live Voice Test', icon: 'M12 18.25a6.25 6.25 0 0 0 6.25-6.25V5.5a6.25 6.25 0 1 0-12.5 0V12A6.25 6.25 0 0 0 12 18.25Zm0 0V21m-4.5 0h9' },
  { href: '/calls', label: 'Historija poziva', icon: 'M3 5.5A1.5 1.5 0 0 1 4.5 4h2.2a1.5 1.5 0 0 1 1.45 1.11l.7 2.5a1.5 1.5 0 0 1-.6 1.6l-1.2.85a11 11 0 0 0 5.84 5.84l.85-1.2a1.5 1.5 0 0 1 1.6-.6l2.5.7A1.5 1.5 0 0 1 20 16.3v2.2A1.5 1.5 0 0 1 18.5 20h-1A14.5 14.5 0 0 1 3 6.5v-1Z' },
  { href: '/rules', label: 'Pravila za AI', icon: 'M9 6.75h9m-9 5.25h9m-9 5.25h5M4.5 6.75h.008v.008H4.5V6.75Zm0 5.25h.008v.008H4.5V12Zm0 5.25h.008v.008H4.5v-.008Z' },
  { href: '/config', label: 'AI konfiguracija', icon: 'M10.34 3.94a1.5 1.5 0 0 1 3.32 0l.1.35a1.5 1.5 0 0 0 2.2.91l.32-.17a1.5 1.5 0 0 1 2.35 2.35l-.17.32a1.5 1.5 0 0 0 .91 2.2l.35.1a1.5 1.5 0 0 1 0 3.32l-.35.1a1.5 1.5 0 0 0-.91 2.2l.17.32a1.5 1.5 0 0 1-2.35 2.35l-.32-.17a1.5 1.5 0 0 0-2.2.91l-.1.35a1.5 1.5 0 0 1-3.32 0l-.1-.35a1.5 1.5 0 0 0-2.2-.91l-.32.17a1.5 1.5 0 0 1-2.35-2.35l.17-.32a1.5 1.5 0 0 0-.91-2.2l-.35-.1a1.5 1.5 0 0 1 0-3.32l.35-.1a1.5 1.5 0 0 0 .91-2.2l-.17-.32A1.5 1.5 0 0 1 6.5 5.2l.32.17a1.5 1.5 0 0 0 2.2-.91l.1-.35Z M12 14.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Z' },
  { href: '/products', label: 'Baza proizvoda', icon: 'M4 8.5 12 4l8 4.5v7L12 20l-8-4.5v-7Zm0 0L12 13m8-4.5L12 13m0 0v7' },
  { href: '/orders', label: 'Narudžbe', icon: 'M6 3.75h12a1.5 1.5 0 0 1 1.5 1.5v15l-3-2-3 2-3-2-3 2v-15a1.5 1.5 0 0 1 1.5-1.5Zm2.25 5.25h7.5m-7.5 3.75h7.5m-7.5 3h4.5' },
];

export function Sidebar() {
  const pathname = usePathname();
  return (
    <aside className="flex h-full w-[240px] shrink-0 flex-col border-r border-white/[0.06] bg-ink-900/60">
      <div className="flex items-center gap-3 px-5 py-5">
        <div className="relative grid h-9 w-9 place-items-center rounded-xl bg-accent/15 ring-1 ring-accent/25">
          <span className="text-[15px] font-bold tracking-tight text-accent">G</span>
        </div>
        <div className="leading-tight">
          <div className="text-sm font-semibold text-slate-100">GIGA AI VOICE</div>
          <div className="text-[11px] uppercase tracking-[0.16em] text-slate-500">Faza 1 · lokalno</div>
        </div>
      </div>

      <nav className="mt-2 flex-1 space-y-1 px-3">
        {NAV.map((item) => {
          const active = item.href === '/' ? pathname === '/' : pathname.startsWith(item.href);
          return (
            <Link
              key={item.href}
              href={item.href}
              className={`flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm transition-colors ${
                active
                  ? 'bg-accent/10 text-accent ring-1 ring-inset ring-accent/20'
                  : 'text-slate-400 hover:bg-white/[0.04] hover:text-slate-200'
              }`}
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" className="h-[18px] w-[18px]">
                {item.icon.split(' M').map((d, i) => (
                  <path key={i} d={i === 0 ? d : `M${d}`} strokeLinecap="round" strokeLinejoin="round" />
                ))}
              </svg>
              <span>{item.label}</span>
            </Link>
          );
        })}
      </nav>

      <div className="border-t border-white/[0.06] px-4 py-4 text-[11px] leading-relaxed text-slate-500">
        <div className="font-medium text-slate-400">Giga.ba · interni prototip</div>
        <div>Samo javni podaci sa giga.ba</div>
        <div className="mt-1">Bez 3CX / BH Telecom / GigaHub</div>
      </div>
    </aside>
  );
}
