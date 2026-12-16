'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { motion } from 'motion/react';
import { useTheme } from './ThemeProvider';
import { playCurtain } from './Curtain';

const NAV = [
  { href: '/', label: 'Live Voice Test', icon: 'M12 18.25a6.25 6.25 0 0 0 6.25-6.25V5.5a6.25 6.25 0 1 0-12.5 0V12A6.25 6.25 0 0 0 12 18.25Zm0 0V21m-4.5 0h9' },
  { href: '/calls', label: 'Historija poziva', icon: 'M3 5.5A1.5 1.5 0 0 1 4.5 4h2.2a1.5 1.5 0 0 1 1.45 1.11l.7 2.5a1.5 1.5 0 0 1-.6 1.6l-1.2.85a11 11 0 0 0 5.84 5.84l.85-1.2a1.5 1.5 0 0 1 1.6-.6l2.5.7A1.5 1.5 0 0 1 20 16.3v2.2A1.5 1.5 0 0 1 18.5 20h-1A14.5 14.5 0 0 1 3 6.5v-1Z' },
  { href: '/rules', label: 'Pravila za AI', icon: 'M9 6.75h9m-9 5.25h9m-9 5.25h5M4.5 6.75h.008v.008H4.5V6.75Zm0 5.25h.008v.008H4.5V12Zm0 5.25h.008v.008H4.5v-.008Z' },
  { href: '/config', label: 'AI konfiguracija', icon: 'M10.34 3.94a1.5 1.5 0 0 1 3.32 0l.1.35a1.5 1.5 0 0 0 2.2.91l.32-.17a1.5 1.5 0 0 1 2.35 2.35l-.17.32a1.5 1.5 0 0 0 .91 2.2l.35.1a1.5 1.5 0 0 1 0 3.32l-.35.1a1.5 1.5 0 0 0-.91 2.2l.17.32a1.5 1.5 0 0 1-2.35 2.35l-.32-.17a1.5 1.5 0 0 0-2.2.91l-.1.35a1.5 1.5 0 0 1-3.32 0l-.1-.35a1.5 1.5 0 0 0-2.2-.91l-.32.17a1.5 1.5 0 0 1-2.35-2.35l.17-.32a1.5 1.5 0 0 0-.91-2.2l-.35-.1a1.5 1.5 0 0 1 0-3.32l.35-.1a1.5 1.5 0 0 0 .91-2.2l-.17-.32A1.5 1.5 0 0 1 6.5 5.2l.32.17a1.5 1.5 0 0 0 2.2-.91l.1-.35Z M12 14.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Z' },
  { href: '/products', label: 'Baza proizvoda', icon: 'M4 8.5 12 4l8 4.5v7L12 20l-8-4.5v-7Zm0 0L12 13m8-4.5L12 13m0 0v7' },
  { href: '/orders', label: 'Narudžbe', icon: 'M6 3.75h12a1.5 1.5 0 0 1 1.5 1.5v15l-3-2-3 2-3-2-3 2v-15a1.5 1.5 0 0 1 1.5-1.5Zm2.25 5.25h7.5m-7.5 3.75h7.5m-7.5 3h4.5' },
];

function ThemeToggle() {
  const { theme, toggle } = useTheme();
  const isDark = theme === 'dark';
  return (
    <button
      type="button"
      onClick={toggle}
      aria-label={isDark ? 'Uključi svijetlu temu' : 'Uključi tamnu temu'}
      className="group relative flex h-9 w-[76px] items-center rounded-full border border-line/12 bg-ink-800/70 px-1 transition-colors hover:border-brand-600/40"
    >
      <motion.span
        layout
        transition={{ type: 'spring', stiffness: 500, damping: 34 }}
        className="grid h-7 w-7 place-items-center rounded-full bg-brand-600 text-white shadow-[0_6px_18px_-6px_rgba(233,36,46,0.9)]"
        style={{ marginLeft: isDark ? 0 : 38 }}
      >
        {isDark ? (
          <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="1.8">
            <path d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5Z" strokeLinecap="round" />
          </svg>
        ) : (
          <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="1.8">
            <circle cx="12" cy="12" r="4" />
            <path d="M12 3v1.5M12 19.5V21M4.6 4.6l1 1M18.4 18.4l1 1M3 12h1.5M19.5 12H21M4.6 19.4l1-1M18.4 5.6l1-1" strokeLinecap="round" />
          </svg>
        )}
      </motion.span>
      <span className="pointer-events-none absolute inset-0 flex items-center justify-between px-2 text-[10px] font-semibold uppercase tracking-wider text-fg-faint">
        <span className={isDark ? 'opacity-0' : 'opacity-100'}>D</span>
        <span className={isDark ? 'opacity-100' : 'opacity-0'}>N</span>
      </span>
    </button>
  );
}

export function Sidebar() {
  const pathname = usePathname();

  return (
    <aside className="flex h-full w-[250px] shrink-0 flex-col border-r border-line/[0.08] bg-ink-900/50 backdrop-blur-xl">
      <div className="flex items-center gap-3 px-5 py-5">
        <div className="relative">
          <div className="absolute -inset-1 rounded-xl bg-brand-600/25 blur-md" />
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/giga-logo.jpg"
            alt="GIGA.ba"
            className="relative h-10 w-10 rounded-xl bg-white object-contain p-1 ring-1 ring-brand-600/40"
          />
        </div>
        <div className="leading-tight">
          <div className="text-[13px] font-semibold tracking-tight text-fg">GIGA AI VOICE</div>
          <div className="mt-0.5 flex items-center gap-1.5">
            <span className="h-1.5 w-1.5 rounded-full bg-brand-600 shadow-[0_0_8px_1px_rgba(233,36,46,0.8)]" />
            <span className="text-[10px] uppercase tracking-[0.18em] text-fg-faint">Faza 1 · lokalno</span>
          </div>
        </div>
      </div>

      <nav className="mt-1 flex-1 space-y-1 px-3">
        {NAV.map((item) => {
          const active = item.href === '/' ? pathname === '/' : pathname.startsWith(item.href);
          return (
            <Link
              key={item.href}
              href={item.href}
              className={`group relative flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm transition-colors duration-200 ${
                active ? 'text-brand-500' : 'text-fg-muted hover:text-fg'
              }`}
            >
              {active && (
                <motion.span
                  layoutId="nav-active"
                  className="absolute inset-0 rounded-xl bg-brand-600/[0.12] ring-1 ring-inset ring-brand-600/25"
                  transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                />
              )}
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.6"
                className={`relative h-[18px] w-[18px] transition-transform duration-300 group-hover:scale-110 ${
                  active ? 'drop-shadow-[0_0_6px_rgba(233,36,46,0.6)]' : ''
                }`}
              >
                <path d={item.icon} strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              <span className="relative">{item.label}</span>
            </Link>
          );
        })}
      </nav>

      <div className="space-y-3 border-t border-line/[0.07] px-4 py-4">
        <div className="flex items-center justify-between">
          <span className="text-[10px] uppercase tracking-[0.16em] text-fg-faint">Tema</span>
          <ThemeToggle />
        </div>
        <button
          type="button"
          onClick={playCurtain}
          className="flex w-full items-center justify-center gap-2 rounded-xl border border-line/10 bg-line/[0.03] px-3 py-2 text-[11px] text-fg-muted transition-colors hover:border-brand-600/40 hover:text-brand-500"
        >
          <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="1.7">
            <path d="M4 4h16M4 20h16M8 4v16M16 4v16" strokeLinecap="round" />
          </svg>
          Pusti zavjesu
        </button>
        <p className="text-center text-[10px] text-fg-faint">giga.ba · {new Date().getFullYear()}</p>
      </div>
    </aside>
  );
}
