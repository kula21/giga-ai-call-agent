'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { motion } from 'motion/react';
import { useEffect, useState } from 'react';
import { useTheme } from './ThemeProvider';
import { playCurtain } from './Curtain';
import { api } from '@/lib/api';

const NAV = [
  { href: '/', label: 'Live test', icon: 'M12 18.25a6.25 6.25 0 0 0 6.25-6.25V5.5a6.25 6.25 0 1 0-12.5 0V12A6.25 6.25 0 0 0 12 18.25Zm0 0V21m-4.5 0h9' },
  { href: '/calls', label: 'Pozivi', icon: 'M3 5.5A1.5 1.5 0 0 1 4.5 4h2.2a1.5 1.5 0 0 1 1.45 1.11l.7 2.5a1.5 1.5 0 0 1-.6 1.6l-1.2.85a11 11 0 0 0 5.84 5.84l.85-1.2a1.5 1.5 0 0 1 1.6-.6l2.5.7A1.5 1.5 0 0 1 20 16.3v2.2A1.5 1.5 0 0 1 18.5 20h-1A14.5 14.5 0 0 1 3 6.5v-1Z' },
  { href: '/orders', label: 'Narudžbe', icon: 'M6 3.75h12a1.5 1.5 0 0 1 1.5 1.5v15l-3-2-3 2-3-2-3 2v-15a1.5 1.5 0 0 1 1.5-1.5Zm2.25 5.25h7.5m-7.5 3.75h7.5m-7.5 3h4.5' },
  { href: '/rules', label: 'Pravila', icon: 'M9 6.75h9m-9 5.25h9m-9 5.25h5M4.5 6.75h.008v.008H4.5V6.75Zm0 5.25h.008v.008H4.5V12Zm0 5.25h.008v.008H4.5v-.008Z' },
  { href: '/products', label: 'Katalog', icon: 'M4 8.5 12 4l8 4.5v7L12 20l-8-4.5v-7Zm0 0L12 13m8-4.5L12 13m0 0v7' },
  { href: '/config', label: 'Postavke', icon: 'M10.34 3.94a1.5 1.5 0 0 1 3.32 0l.1.35a1.5 1.5 0 0 0 2.2.91l.32-.17a1.5 1.5 0 0 1 2.35 2.35l-.17.32a1.5 1.5 0 0 0 .91 2.2l.35.1a1.5 1.5 0 0 1 0 3.32l-.35.1a1.5 1.5 0 0 0-.91 2.2l.17.32a1.5 1.5 0 0 1-2.35 2.35l-.32-.17a1.5 1.5 0 0 0-2.2.91l-.1.35a1.5 1.5 0 0 1-3.32 0l-.1-.35a1.5 1.5 0 0 0-2.2-.91l-.32.17a1.5 1.5 0 0 1-2.35-2.35l.17-.32a1.5 1.5 0 0 0-.91-2.2l-.35-.1a1.5 1.5 0 0 1 0-3.32l.35-.1a1.5 1.5 0 0 0 .91-2.2l-.17-.32A1.5 1.5 0 0 1 6.5 5.2l.32.17a1.5 1.5 0 0 0 2.2-.91l.1-.35Z M12 14.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Z' },
];

function ThemeToggle() {
  const { theme, toggle } = useTheme();
  const isDark = theme === 'dark';
  return (
    <button
      type="button"
      onClick={toggle}
      aria-label={isDark ? 'Svijetla tema' : 'Tamna tema'}
      className="group flex h-8 w-8 items-center justify-center rounded-[3px] border border-line/12 text-fg-muted transition-colors hover:border-brand-600/50 hover:text-brand-500"
    >
      {isDark ? (
        <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.6">
          <circle cx="12" cy="12" r="4" />
          <path d="M12 3v1.5M12 19.5V21M4.6 4.6l1 1M18.4 18.4l1 1M3 12h1.5M19.5 12H21M4.6 19.4l1-1M18.4 5.6l1-1" strokeLinecap="round" />
        </svg>
      ) : (
        <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.6">
          <path d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5Z" strokeLinecap="round" />
        </svg>
      )}
    </button>
  );
}

interface MiniStatus {
  calls: number;
  orders: number;
  online: boolean;
}

export function Sidebar() {
  const pathname = usePathname();
  const [status, setStatus] = useState<MiniStatus>({ calls: 0, orders: 0, online: false });

  useEffect(() => {
    let alive = true;
    const load = async () => {
      try {
        const [s, o] = await Promise.all([api.status(), api.orders()]);
        if (!alive) return;
        setStatus({
          calls: s.calls?.active?.length ?? 0,
          orders: o.stats?.novo ?? 0,
          online: Boolean(s.asterisk?.ariConnected),
        });
      } catch {
        if (alive) setStatus((v) => ({ ...v, online: false }));
      }
    };
    void load();
    const t = setInterval(load, 20000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, []);

  const logout = () => {
    window.dispatchEvent(new Event('giga:logout'));
  };

  return (
    <aside className="relative z-[3] flex h-full w-[238px] shrink-0 flex-col border-r border-line/[0.08] bg-ink-950/60 backdrop-blur-xl">
      {/* brend */}
      <div className="flex items-center gap-3 border-b border-line/[0.08] px-5 py-[18px]">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src="/giga-logo.jpg"
          alt="GIGA.ba"
          className="h-9 w-9 rounded-[3px] bg-white object-contain p-[3px] ring-1 ring-line/15"
        />
        <div className="leading-none">
          <div className="text-[12.5px] font-semibold tracking-[0.16em] text-fg">AI CALL AGENT</div>
          <div className="mono mt-1 text-[9px] uppercase tracking-[0.26em] text-fg-faint">giga.ba · podrška</div>
        </div>
      </div>

      {/* navigacija */}
      <nav className="mt-4 flex-1 space-y-0.5 px-2">
        {NAV.map((item, i) => {
          const active = item.href === '/' ? pathname === '/' : pathname.startsWith(item.href);
          return (
            <Link
              key={item.href}
              href={item.href}
              className={`group relative flex items-center gap-3 rounded-[3px] px-3 py-2.5 text-[13px] transition-colors duration-200 ${
                active ? 'text-brand-500' : 'text-fg-muted hover:text-fg'
              }`}
            >
              {active && (
                <motion.span
                  layoutId="nav-active"
                  className="absolute inset-0 rounded-[3px] border-l-2 border-brand-600 bg-brand-600/[0.09]"
                  transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                />
              )}
              <span className="mono relative w-4 text-[9px] text-fg-faint">
                {String(i + 1).padStart(2, '0')}
              </span>
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.5"
                className="relative h-[17px] w-[17px] transition-transform duration-300 group-hover:translate-x-0.5"
              >
                <path d={item.icon} strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              <span className="relative tracking-wide">{item.label}</span>
              {item.href === '/orders' && status.orders > 0 && (
                <span className="mono relative ml-auto rounded-[2px] bg-brand-600 px-1.5 text-[10px] font-semibold leading-4 text-white">
                  {status.orders}
                </span>
              )}
            </Link>
          );
        })}
      </nav>

      {/* status */}
      <div className="px-4 pb-3">
        <div className="border-t border-line/[0.08] pt-3">
          <div className="flex items-center justify-between">
            <span className="meta">sistem</span>
            <ThemeToggle />
          </div>
          <dl className="mono mt-2 space-y-1 text-[10px] uppercase tracking-[0.14em] text-fg-faint">
            <div className="flex items-center justify-between">
              <dt>SIP</dt>
              <dd className={status.online ? 'text-emerald-500' : 'text-brand-500'}>
                {status.online ? 'online' : 'offline'}
              </dd>
            </div>
            <div className="flex items-center justify-between">
              <dt>pozivi</dt>
              <dd className="tnum text-fg-muted">{status.calls}</dd>
            </div>
            <div className="flex items-center justify-between">
              <dt>narudžbe</dt>
              <dd className="tnum text-fg-muted">{status.orders}</dd>
            </div>
          </dl>
        </div>
      </div>

      {/* akcije */}
      <div className="space-y-1 border-t border-line/[0.08] px-3 py-3">
        <button
          type="button"
          onClick={playCurtain}
          className="flex w-full items-center gap-2 rounded-[3px] px-2 py-1.5 text-[11px] text-fg-faint transition-colors hover:text-brand-500"
        >
          <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="1.6">
            <path d="M4 4h16M4 20h16M8 4v16M16 4v16" strokeLinecap="round" />
          </svg>
          Pusti zavjesu
        </button>
        <button
          type="button"
          onClick={logout}
          className="flex w-full items-center gap-2 rounded-[3px] px-2 py-1.5 text-[11px] text-fg-faint transition-colors hover:text-brand-500"
        >
          <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="1.6">
            <path d="M15 17l5-5-5-5M20 12H9M12 4H5.5A1.5 1.5 0 0 0 4 5.5v13A1.5 1.5 0 0 0 5.5 20H12" strokeLinecap="round" />
          </svg>
          Odjavi se
        </button>
        <div className="mono px-2 pt-1 text-[9px] uppercase tracking-[0.2em] text-fg-faint/70">
          faza 1 · {new Date().getFullYear()}
        </div>
      </div>
    </aside>
  );
}
